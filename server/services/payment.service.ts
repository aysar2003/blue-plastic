import 'server-only'
import type { Prisma } from '@prisma/client'

import { isCalendarDate, toCalendarDate, toDate, type CalendarDate } from '@/lib/date'
import { isCollectionOverdue, overdueClock, partyFromContact } from '@/lib/invoice-overdue'
import { Decimal, parseMoneyInput, toMoneyString, ZERO } from '@/lib/money'
import { allocatePaymentToInvoices, sortInvoicesForAllocation } from '@/lib/payment-allocate'
import { type ListQuery, paged, paginate } from '@/lib/validation/common'
import type { PaymentInput } from '@/lib/validation/sales'
import { systemAccountId } from '@/server/accounting/chart-of-accounts'
import { buildCustomerPaymentJournal } from '@/server/accounting/builders/sales'
import { CLEAR_DELETION, restoreSoftDeletedDocument, softDeleteDocument } from '@/server/accounting/deletion'
import { removeDepositWithin } from '@/server/services/banking.service'
import { postJournal, reverseJournal } from '@/server/accounting/posting'
import { requestMeta, writeAudit } from '@/server/audit'
import type { OrgContext } from '@/server/auth/context'
import { db, type Tx } from '@/server/db'
import { conflict, notFound, precondition, validation } from '@/server/errors'
import { assignDocumentNumber, numberTaken } from '@/server/sequences'
import * as approvalService from '@/server/services/approval.service'
import { outstandingBalances, refreshStatus } from '@/server/services/sales.service'
import { realisedFxResidual } from '@/lib/erp/fx-payment'
import { resolvePaymentDateRate } from '@/server/services/fx-rate.service'

const PAYMENT_SELECT = {
  id: true, number: true, date: true, createdAt: true, amount: true, method: true, reference: true,
  memo: true, status: true, journalId: true, voidedAt: true, voidReason: true,
  customer: { select: { id: true, displayName: true, email: true, phone: true } },
  depositAccount: { select: { id: true, code: true, name: true } },
} satisfies Prisma.CustomerPaymentSelect

/** Orderings the list screen offers. Sorting happens here, over every row. */
const PAYMENT_ORDER: Record<
  string,
  (dir: 'asc' | 'desc') => Prisma.CustomerPaymentOrderByWithRelationInput[]
> = {
  number: (dir) => [{ number: dir }],
  date: (dir) => [{ date: dir }, { number: dir }],
  customer: (dir) => [{ customer: { displayName: dir } }, { date: 'desc' }],
  amount: (dir) => [{ amount: dir }, { date: 'desc' }],
  method: (dir) => [{ method: dir }, { date: 'desc' }],
}

export async function list(
  ctx: OrgContext,
  query: ListQuery,
  options: {
    customerId?: string
    sort?: string
    dir?: 'asc' | 'desc'
    from?: CalendarDate
    to?: CalendarDate
  } = {},
) {
  const where: Prisma.CustomerPaymentWhereInput = {
    orgId: ctx.orgId,
    ...(options.customerId ? { customerId: options.customerId } : {}),
    ...(options.from || options.to
      ? {
          date: {
            ...(options.from ? { gte: toDate(options.from) } : {}),
            ...(options.to ? { lte: toDate(options.to) } : {}),
          },
        }
      : {}),
    ...(query.q
      ? {
          OR: [
            { number: { contains: query.q, mode: 'insensitive' } },
            { reference: { contains: query.q, mode: 'insensitive' } },
            { customer: { displayName: { contains: query.q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  }

  const [rows, total] = await Promise.all([
    db.customerPayment.findMany({
      where,
      select: {
        ...PAYMENT_SELECT,
        applications: { select: { amount: true, discountAmount: true } },
      },
      orderBy:
        (options.sort ? PAYMENT_ORDER[options.sort]?.(options.dir ?? 'asc') : undefined) ??
        [{ date: 'desc' }, { number: 'desc' }],
      ...paginate(query),
    }),
    db.customerPayment.count({ where }),
  ])

  return paged(
    rows.map((row) => {
      const applied = row.applications.reduce((sum, a) => sum.plus(a.amount.toString()), ZERO)
      const discounts = row.applications.reduce(
        (sum, a) => sum.plus(a.discountAmount.toString()),
        ZERO,
      )
      const amount = new Decimal(row.amount.toString())
      const cashApplied = applied.minus(discounts)
      return {
        ...row,
        amount: amount.toString(),
        applied: toMoneyString(applied, 2),
        unapplied: toMoneyString(amount.minus(cashApplied), 2),
      }
    }),
    total,
    query,
  )
}

export type PaymentFindAmountOp = 'eq' | 'gt' | 'lt' | 'gte' | 'lte'

function parsePaymentAmountFilter(
  amountRaw?: string,
  amountOp?: PaymentFindAmountOp,
): { money: Decimal; op: PaymentFindAmountOp } | null {
  const text = amountRaw?.trim() ?? ''
  if (!text) return null
  const matched = text.match(/^(>=|<=|>|<|=)\s*(.+)$/)
  const opFromText =
    matched?.[1] === '>='
      ? 'gte'
      : matched?.[1] === '<='
        ? 'lte'
        : matched?.[1] === '>'
          ? 'gt'
          : matched?.[1] === '<'
            ? 'lt'
            : matched?.[1] === '='
              ? 'eq'
              : null
  const valueText = matched?.[2]?.trim() ?? text
  const money = parseMoneyInput(valueText)
  if (!money) return null
  return {
    money: money.toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
    op: opFromText ?? amountOp ?? 'eq',
  }
}

function paymentAmountFilter(money: Decimal, op: PaymentFindAmountOp): Prisma.DecimalFilter {
  switch (op) {
    case 'gt':
      return { gt: money }
    case 'lt':
      return { lt: money }
    case 'gte':
      return { gte: money }
    case 'lte':
      return { lte: money }
    case 'eq':
    default:
      return { gte: money, lt: money.plus('0.005') }
  }
}

/** QuickBooks-style Find on Receive Payment: number, date, and/or amount. */
export async function find(
  ctx: OrgContext,
  input: {
    number?: string
    date?: string
    amount?: string
    amountOp?: PaymentFindAmountOp
  },
) {
  const number = input.number?.trim()
  const date = input.date?.trim()
  const amountFilter = parsePaymentAmountFilter(input.amount, input.amountOp)
  const where: Prisma.CustomerPaymentWhereInput = {
    orgId: ctx.orgId,
    deletedAt: null,
    ...(number ? { number: { contains: number, mode: 'insensitive' } } : {}),
    ...(date && isCalendarDate(date) ? { date: toDate(date) } : {}),
    ...(amountFilter ? { amount: paymentAmountFilter(amountFilter.money, amountFilter.op) } : {}),
  }

  const rows = await db.customerPayment.findMany({
    where,
    select: {
      id: true,
      number: true,
      date: true,
      amount: true,
      customer: { select: { displayName: true } },
    },
    orderBy: [{ date: 'desc' }, { number: 'desc' }],
    take: 20,
  })

  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    date: toCalendarDate(row.date),
    amount: row.amount.toString(),
    customerName: row.customer.displayName,
  }))
}

export async function get(ctx: OrgContext, id: string) {
  const payment = await db.customerPayment.findFirst({
    where: { id, orgId: ctx.orgId },
    select: {
      ...PAYMENT_SELECT,
      applications: {
        select: {
          id: true,
          amount: true,
          discountAmount: true,
          discountAccountId: true,
          discountAccount: { select: { id: true, code: true, name: true } },
          invoice: { select: { id: true, number: true, date: true, total: true, dueDate: true } },
        },
      },
      journal: { select: { id: true, journalNumber: true } },
    },
  })
  if (!payment) throw notFound('Payment')

  const applied = payment.applications.reduce((sum, a) => sum.plus(a.amount.toString()), ZERO)
  const discounts = payment.applications.reduce(
    (sum, a) => sum.plus(a.discountAmount.toString()),
    ZERO,
  )
  const amount = new Decimal(payment.amount.toString())
  const cashApplied = applied.minus(discounts)

  return {
    ...payment,
    amount: amount.toString(),
    applied: toMoneyString(applied, 2),
    discounts: toMoneyString(discounts, 2),
    unapplied: toMoneyString(amount.minus(cashApplied), 2),
    applications: payment.applications.map((a) => ({
      ...a,
      amount: a.amount.toString(),
      discountAmount: a.discountAmount.toString(),
      cashAmount: toMoneyString(new Decimal(a.amount.toString()).minus(a.discountAmount.toString()), 2),
      invoice: { ...a.invoice, total: a.invoice.total.toString() },
    })),
  }
}

type AllocatableRow = {
  id: string
  number: string
  date: Date
  dueDate: Date | null
  total: string
  balance: string
  overdue: boolean
}

/** Open invoices for a customer, overdue first, then oldest remaining. */
export async function openInvoicesFor(ctx: OrgContext, customerId: string, client: Tx | typeof db = db) {
  return loadAllocatableInvoices(client, ctx, customerId)
}

async function loadAllocatableInvoices(
  client: Tx | typeof db,
  ctx: OrgContext,
  customerId: string,
): Promise<AllocatableRow[]> {
  const [invoices, customer] = await Promise.all([
    client.salesDocument.findMany({
      where: {
        orgId: ctx.orgId,
        customerId,
        type: 'INVOICE',
        status: { in: ['OPEN', 'PARTIAL'] },
      },
      select: {
        id: true,
        number: true,
        date: true,
        dueDate: true,
        promisedDate: true,
        excludeFromOverdue: true,
        total: true,
        status: true,
      },
      orderBy: { date: 'asc' },
    }),
    client.customer.findFirst({
      where: { id: customerId, orgId: ctx.orgId },
      select: { balanceDate: true, agreementDate: true, balanceTime: true },
    }),
  ])

  const balances = await outstandingBalances(client, invoices.map((invoice) => invoice.id))
  const clock = overdueClock(ctx.organization.timeZone)
  const party = partyFromContact(customer)

  const rows = invoices
    .map((invoice) => {
      const balance = toMoneyString(balances.get(invoice.id) ?? ZERO, 2)
      return {
        id: invoice.id,
        number: invoice.number,
        date: invoice.date,
        dueDate: invoice.dueDate,
        total: invoice.total.toString(),
        balance,
        overdue: isCollectionOverdue(
          {
            status: invoice.status,
            dueDate: invoice.dueDate,
            promisedDate: invoice.promisedDate,
            excludeFromOverdue: invoice.excludeFromOverdue,
            date: invoice.date,
            ...party,
          },
          clock.asOf,
          clock,
        ),
      }
    })
    .filter((invoice) => Number(invoice.balance) > 0)

  return sortInvoicesForAllocation(rows)
}

type ResolvedApplication = {
  invoiceId: string
  /** Cash from the payment amount. */
  cash: Decimal
  discountAmount: Decimal
  discountAccountId: string | null
  /** AR relief stored on SalesApplication (= cash + discount). */
  amount: Decimal
}

function applicationsFromOpen(amount: Decimal, invoices: AllocatableRow[]): ResolvedApplication[] {
  return allocatePaymentToInvoices(amount, invoices).map((row) => {
    const cash = new Decimal(row.amount)
    return {
      invoiceId: row.invoiceId,
      cash,
      discountAmount: ZERO,
      discountAccountId: null,
      amount: cash,
    }
  })
}

/** Turn form applications into cash + discount rows; drop empty lines. */
function resolveApplications(
  rows: PaymentInput['applications'],
): ResolvedApplication[] {
  return rows
    .map((row) => {
      const cash = new Decimal(row.amount)
      const discountAmount = new Decimal(row.discountAmount ?? '0')
      return {
        invoiceId: row.invoiceId,
        cash,
        discountAmount,
        discountAccountId: discountAmount.greaterThan(0) ? (row.discountAccountId ?? null) : null,
        amount: cash.plus(discountAmount),
      }
    })
    .filter((row) => row.amount.greaterThan(0))
}

const DISCOUNT_ACCOUNT_SUBTYPES = new Set([
  'SALES_DISCOUNTS',
  'OPERATING_EXPENSE',
  'OTHER_EXPENSE',
  'COST_OF_GOODS_SOLD',
  'DEPRECIATION',
])

async function assertDiscountAccounts(
  tx: Tx,
  ctx: OrgContext,
  applications: ResolvedApplication[],
) {
  for (const application of applications) {
    if (!application.discountAmount.greaterThan(0)) continue
    if (!application.discountAccountId) {
      throw validation('A discount needs an expense or sales-discount account.', {
        applications: ['Choose a discount account'],
      })
    }
    const account = await tx.ledgerAccount.findFirst({
      where: { id: application.discountAccountId, orgId: ctx.orgId, isActive: true },
      select: { id: true, name: true, subtype: true },
    })
    if (!account) {
      throw notFound('Discount account')
    }
    if (!DISCOUNT_ACCOUNT_SUBTYPES.has(account.subtype)) {
      throw validation(
        `"${account.name}" is not an expense or sales-discount account.`,
        { applications: ['Choose an expense or sales-discount account'] },
      )
    }
  }
}

function discountJournalLines(applications: ResolvedApplication[], rate: Decimal) {
  const byAccount = new Map<string, Decimal>()
  for (const application of applications) {
    if (!application.discountAmount.greaterThan(0) || !application.discountAccountId) continue
    const base = application.discountAmount.times(rate)
    byAccount.set(
      application.discountAccountId,
      (byAccount.get(application.discountAccountId) ?? ZERO).plus(base),
    )
  }
  return [...byAccount.entries()].map(([accountId, amount]) => ({ accountId, amount }))
}

/**
 * Outstanding invoices for editing a payment: current open balances, plus what
 * this payment already applied (so those invoices stay on the form to re-apply).
 */
export async function invoicesForEdit(ctx: OrgContext, paymentId: string) {
  const payment = await get(ctx, paymentId)
  const open = await openInvoicesFor(ctx, payment.customer.id)
  const byId = new Map(
    open.map((invoice) => [
      invoice.id,
      {
        id: invoice.id,
        number: invoice.number,
        date: invoice.date,
        dueDate: invoice.dueDate,
        total: invoice.total,
        balance: invoice.balance,
      },
    ]),
  )

  for (const application of payment.applications) {
    const applied = new Decimal(application.amount)
    const existing = byId.get(application.invoice.id)
    if (existing) {
      byId.set(application.invoice.id, {
        ...existing,
        balance: toMoneyString(new Decimal(existing.balance).plus(applied), 2),
      })
      continue
    }
    byId.set(application.invoice.id, {
      id: application.invoice.id,
      number: application.invoice.number,
      date: application.invoice.date,
      dueDate: application.invoice.dueDate,
      total: application.invoice.total,
      balance: toMoneyString(applied, 2),
    })
  }

  const extraIds = [...byId.keys()].filter((id) => !open.some((row) => row.id === id))
  const extraOverdue = new Map<string, boolean>()
  if (extraIds.length > 0) {
    const [docs, customer] = await Promise.all([
      db.salesDocument.findMany({
        where: { id: { in: extraIds }, orgId: ctx.orgId },
        select: {
          id: true,
          dueDate: true,
          promisedDate: true,
          excludeFromOverdue: true,
          date: true,
        },
      }),
      db.customer.findFirst({
        where: { id: payment.customer.id, orgId: ctx.orgId },
        select: { balanceDate: true, agreementDate: true, balanceTime: true },
      }),
    ])
    const clock = overdueClock(ctx.organization.timeZone)
    const party = partyFromContact(customer)
    for (const doc of docs) {
      extraOverdue.set(
        doc.id,
        isCollectionOverdue(
          {
            status: 'OPEN',
            dueDate: doc.dueDate,
            promisedDate: doc.promisedDate,
            excludeFromOverdue: doc.excludeFromOverdue,
            date: doc.date,
            ...party,
          },
          clock.asOf,
          clock,
        ),
      )
    }
  }

  const rows = [...byId.values()].map((invoice) => {
    const match = open.find((row) => row.id === invoice.id)
    return {
      ...invoice,
      overdue: match?.overdue ?? extraOverdue.get(invoice.id) ?? false,
    }
  })
  return sortInvoicesForAllocation(rows)
}

/**
 * Record money received.
 *
 * A payment is its own document, not a flag on an invoice. Entered applications
 * are kept. When none are given, the amount settles overdue invoices first, then
 * the oldest remaining ones. Leftover after every open invoice stays as a
 * customer credit.
 */
/**
 * Same customer, same day, same amount is usually the receipt entered twice.
 * A deleted or voided payment is ignored. Saving again after the warning records it.
 */
async function assertDuplicateCustomerPayment(
  tx: Tx,
  ctx: OrgContext,
  input: PaymentInput,
  amount: Decimal,
  excludeId?: string,
) {
  if (input.acknowledgeDuplicate) return
  const existing = await tx.customerPayment.findFirst({
    where: {
      orgId: ctx.orgId,
      customerId: input.customerId,
      date: toDate(input.date),
      amount: amount.toFixed(4),
      deletedAt: null,
      voidedAt: null,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true, number: true },
  })
  if (!existing) return
  throw conflict(
    `${existing.number} is already ${toMoneyString(amount, 2)} from this customer on this date. Save again to record another.`,
    { duplicate: ['true'], existingId: [existing.id], existingNumber: [existing.number] },
  )
}

export async function create(ctx: OrgContext, input: PaymentInput) {
  const meta = await requestMeta()

  return db.$transaction(async (tx) => {
    const customer = await tx.customer.findFirst({
      where: { id: input.customerId, orgId: ctx.orgId },
      select: { id: true, displayName: true, isActive: true, currencyCode: true },
    })
    if (!customer) throw notFound('Customer')

    const deposit = await tx.ledgerAccount.findFirst({
      where: { id: input.depositAccountId, orgId: ctx.orgId, isActive: true },
      select: { id: true, name: true, subtype: true },
    })
    if (!deposit) throw notFound('Deposit account')
    if (deposit.subtype !== 'BANK' && deposit.subtype !== 'UNDEPOSITED_FUNDS') {
      throw validation(
        `"${deposit.name}" is not a bank or undeposited funds account, so money cannot be received into it.`,
        { depositAccountId: ['Choose a bank or undeposited funds account'] },
      )
    }

    const amount = new Decimal(input.amount)
    if (amount.greaterThan(0)) {
      await assertDuplicateCustomerPayment(tx, ctx, input, amount)
    }
    let applications = resolveApplications(input.applications)

    if (applications.length === 0) {
      if (!amount.greaterThan(0)) {
        throw validation('Enter cash received, or apply a discount on an invoice.')
      }
      applications = applicationsFromOpen(amount, await loadAllocatableInvoices(tx, ctx, customer.id))
    }

    await assertDiscountAccounts(tx, ctx, applications)

    const cashApplied = applications.reduce((sum, a) => sum.plus(a.cash), ZERO)
    const discountTotal = applications.reduce((sum, a) => sum.plus(a.discountAmount), ZERO)
    if (cashApplied.greaterThan(amount)) {
      throw validation(
        `You are applying ${toMoneyString(cashApplied, 2)} of a ${toMoneyString(amount, 2)} payment. ` +
          `Reduce the applied amounts, or increase the payment.`,
      )
    }
    if (!amount.greaterThan(0) && !discountTotal.greaterThan(0)) {
      throw validation('Enter cash received, or apply a discount on an invoice.')
    }

    const number = await assignDocumentNumber(tx, ctx.orgId, 'CUSTOMER_PAYMENT', input.number)
    const clash = await tx.customerPayment.findFirst({
      where: { orgId: ctx.orgId, number },
      select: { id: true },
    })
    if (clash) throw numberTaken()

    const approvalAmount = amount.plus(discountTotal)
    const gate = await approvalService.needsApproval(ctx, 'CUSTOMER_PAYMENT', approvalAmount, tx)
    const holdForApproval = gate.required

    const payment = await tx.customerPayment.create({
      data: {
        orgId: ctx.orgId,
        number,
        customerId: customer.id,
        date: toDate(input.date),
        amount: amount.toFixed(4),
        method: input.method,
        reference: input.reference ?? null,
        memo: input.memo ?? null,
        depositAccountId: deposit.id,
        currencyCode: (
          input.currencyCode ??
          customer.currencyCode ??
          ctx.organization.baseCurrency
        ).toUpperCase(),
        exchangeRate: new Decimal(input.exchangeRate ?? 1).toFixed(9),
        status: holdForApproval ? 'PENDING_APPROVAL' : 'OPEN',
        createdById: ctx.userId,
      },
      select: { id: true, number: true },
    })

    for (const application of applications) {
      await assertInvoiceBelongsToCustomer(tx, ctx, application.invoiceId, customer.id)
      await tx.salesApplication.create({
        data: {
          orgId: ctx.orgId,
          paymentId: payment.id,
          invoiceId: application.invoiceId,
          amount: application.amount.toFixed(4),
          discountAmount: application.discountAmount.toFixed(4),
          discountAccountId: application.discountAccountId,
        },
      })
    }

    const payCurrency = (
      input.currencyCode ??
      customer.currencyCode ??
      ctx.organization.baseCurrency
    ).toUpperCase()

    if (holdForApproval) {
      await approvalService.submitRequest(tx, ctx, {
        entityType: 'CUSTOMER_PAYMENT',
        entityId: payment.id,
        title: `Payment ${payment.number}`,
        href: `/payments/${payment.id}`,
        amount,
        currencyCode: payCurrency,
        levels: gate.levels,
      })
    } else {
      await postPayment(tx, ctx, payment.id)
    }

    await writeAudit(
      tx,
      ctx,
      {
        entity: 'CustomerPayment',
        entityId: payment.id,
        action: 'CREATE',
        after: {
          number: payment.number,
          amount: amount.toString(),
          applied: cashApplied.plus(discountTotal).toString(),
          discounts: discountTotal.toString(),
          invoices: applications.length,
          pendingApproval: holdForApproval,
        },
      },
      meta,
    )

    return { id: payment.id, number: payment.number }
  })
}

/** Post a customer payment that is still waiting for approval (or finish create). */
export async function postPayment(tx: Tx, ctx: OrgContext, id: string) {
  const payment = await tx.customerPayment.findFirst({
    where: { id, orgId: ctx.orgId },
    select: {
      id: true,
      number: true,
      date: true,
      amount: true,
      memo: true,
      customerId: true,
      depositAccountId: true,
      journalId: true,
      status: true,
      currencyCode: true,
      exchangeRate: true,
      applications: {
        select: {
          invoiceId: true,
          amount: true,
          discountAmount: true,
          discountAccountId: true,
          invoice: { select: { currencyCode: true, exchangeRate: true } },
        },
      },
    },
  })
  if (!payment) throw notFound('Payment')
  if (payment.journalId) throw precondition(`Payment ${payment.number} is already posted.`)

  const payRate = await resolvePaymentDateRate(tx, ctx, {
    currencyCode: payment.currencyCode,
    paymentDate: toCalendarDate(payment.date),
    enteredRate: payment.exchangeRate?.toString() ?? 1,
  })
  const foreignAmount = new Decimal(payment.amount.toString())
  const resolved = payment.applications.map((application) => {
    const total = new Decimal(application.amount.toString())
    const discountAmount = new Decimal(application.discountAmount.toString())
    return {
      invoiceId: application.invoiceId,
      cash: total.minus(discountAmount),
      discountAmount,
      discountAccountId: application.discountAccountId,
      amount: total,
      documentRate: application.invoice.exchangeRate?.toString() ?? 1,
    }
  })
  const fx = realisedFxResidual({
    foreignAmount,
    paymentDateRate: payRate,
    applications: resolved.map((application) => ({
      foreignAmount: application.cash,
      documentRate: application.documentRate,
    })),
  })
  const discounts = discountJournalLines(resolved, payRate)
  const discountBase = discounts.reduce((sum, row) => sum.plus(row.amount), ZERO)
  const bankBase = fx.bankBase
  const arBase = fx.controlBase.plus(discountBase)

  const needsFx = !bankBase.plus(discountBase).equals(arBase)
  const fxAccountId = needsFx
    ? await systemAccountId(tx, ctx.orgId, 'EXCHANGE_GAIN_LOSS')
    : null

  const journal = await postJournal(
    tx,
    ctx,
    buildCustomerPaymentJournal({
      date: toCalendarDate(payment.date),
      number: payment.number,
      paymentId: payment.id,
      customerId: payment.customerId,
      amount: bankBase,
      arAmount: arBase,
      fxAccountId,
      discounts,
      depositAccountId: payment.depositAccountId,
      receivableAccountId: await systemAccountId(tx, ctx.orgId, 'ACCOUNTS_RECEIVABLE'),
      memo: payment.memo,
      currencyCode: payment.currencyCode,
      exchangeRate: payRate,
    }),
  )

  await tx.customerPayment.update({
    where: { id: payment.id },
    data: { journalId: journal.id, status: 'OPEN', exchangeRate: payRate.toFixed(9) },
  })

  for (const application of payment.applications) {
    await refreshStatus(tx, application.invoiceId)
  }

  return { id: payment.id, number: payment.number, journalId: journal.id }
}

/**
 * Edit a recorded payment.
 *
 * Applications are replaced wholesale. If the amount or deposit account changes,
 * the journal is reversed and a new one posted (ADR-0002). A payment already on a
 * bank deposit cannot change those ledger fields until it is taken off the deposit.
 */
export async function update(ctx: OrgContext, id: string, input: PaymentInput) {
  const meta = await requestMeta()

  return db.$transaction(async (tx) => {
    const existing = await tx.customerPayment.findFirst({
      where: { id, orgId: ctx.orgId },
      select: {
        id: true,
        number: true,
        status: true,
        journalId: true,
        amount: true,
        date: true,
        depositAccountId: true,
        customerId: true,
        deletedAt: true,
        applications: {
          select: {
            id: true,
            invoiceId: true,
            discountAmount: true,
            discountAccountId: true,
          },
        },
      },
    })
    if (!existing || existing.deletedAt) throw notFound('Payment')
    if (existing.status === 'VOID') {
      throw precondition('A voided payment cannot be edited. Record a new one.')
    }

    const customer = await tx.customer.findFirst({
      where: { id: input.customerId, orgId: ctx.orgId },
      select: { id: true, displayName: true, isActive: true },
    })
    if (!customer) throw notFound('Customer')

    const deposit = await tx.ledgerAccount.findFirst({
      where: { id: input.depositAccountId, orgId: ctx.orgId, isActive: true },
      select: { id: true, name: true, subtype: true },
    })
    if (!deposit) throw notFound('Deposit account')
    if (deposit.subtype !== 'BANK' && deposit.subtype !== 'UNDEPOSITED_FUNDS') {
      throw validation(
        `"${deposit.name}" is not a bank or undeposited funds account, so money cannot be received into it.`,
        { depositAccountId: ['Choose a bank or undeposited funds account'] },
      )
    }

    const amount = new Decimal(input.amount)
    if (amount.greaterThan(0)) {
      await assertDuplicateCustomerPayment(tx, ctx, input, amount, id)
    }
    let applications = resolveApplications(input.applications)

    let cashApplied = applications.reduce((sum, a) => sum.plus(a.cash), ZERO)
    let discountTotal = applications.reduce((sum, a) => sum.plus(a.discountAmount), ZERO)
    if (cashApplied.greaterThan(amount)) {
      throw validation(
        `You are applying ${toMoneyString(cashApplied, 2)} of a ${toMoneyString(amount, 2)} payment. ` +
          `Reduce the applied amounts, or increase the payment.`,
      )
    }

    const amountChanged = !amount.equals(existing.amount.toString())
    const depositChanged = deposit.id !== existing.depositAccountId
    const customerChanged = customer.id !== existing.customerId
    const dateChanged = toCalendarDate(existing.date) !== input.date
    const existingDiscountSig = existing.applications
      .map((row) => `${row.invoiceId}:${row.discountAmount.toString()}:${row.discountAccountId ?? ''}`)
      .sort()
      .join('|')
    const nextDiscountSig = applications
      .map((row) => `${row.invoiceId}:${row.discountAmount.toString()}:${row.discountAccountId ?? ''}`)
      .sort()
      .join('|')
    const discountChanged = existingDiscountSig !== nextDiscountSig
    const ledgerChanged =
      amountChanged || depositChanged || customerChanged || dateChanged || discountChanged

    if (ledgerChanged) {
      const bankedOn = await tx.depositLine.findFirst({
        where: { customerPaymentId: id },
        select: { depositId: true },
      })
      if (bankedOn) {
        throw precondition(
          `${existing.number} is already on a bank deposit. Remove it from the deposit before changing the amount, customer, date, discount, or deposit account.`,
        )
      }
    }

    const previousInvoiceIds = existing.applications.map((application) => application.invoiceId)
    await tx.salesApplication.deleteMany({ where: { paymentId: id } })
    for (const invoiceId of previousInvoiceIds) {
      await refreshStatus(tx, invoiceId)
    }

    if (applications.length === 0) {
      if (!amount.greaterThan(0)) {
        throw validation('Enter cash received, or apply a discount on an invoice.')
      }
      applications = applicationsFromOpen(amount, await loadAllocatableInvoices(tx, ctx, customer.id))
      cashApplied = applications.reduce((sum, a) => sum.plus(a.cash), ZERO)
      discountTotal = applications.reduce((sum, a) => sum.plus(a.discountAmount), ZERO)
    }

    await assertDiscountAccounts(tx, ctx, applications)

    if (ledgerChanged && existing.journalId) {
      await reverseJournal(tx, ctx, existing.journalId, {
        reason: `${existing.number} edited`,
      })
    }

    const number = await assignDocumentNumber(tx, ctx.orgId, 'CUSTOMER_PAYMENT', input.number)
    const clash = await tx.customerPayment.findFirst({
      where: { orgId: ctx.orgId, number, id: { not: id } },
      select: { id: true },
    })
    if (clash) throw numberTaken()

    let journalId = existing.journalId
    if (ledgerChanged) {
      const discounts = discountJournalLines(applications, new Decimal(1))
      const journal = await postJournal(
        tx,
        ctx,
        buildCustomerPaymentJournal({
          date: input.date,
          number,
          paymentId: id,
          customerId: customer.id,
          amount,
          discounts,
          depositAccountId: deposit.id,
          receivableAccountId: await systemAccountId(tx, ctx.orgId, 'ACCOUNTS_RECEIVABLE'),
          memo: input.memo,
        }),
      )
      journalId = journal.id
    }

    await tx.customerPayment.update({
      where: { id },
      data: {
        number,
        customerId: customer.id,
        date: toDate(input.date),
        amount: amount.toFixed(4),
        method: input.method,
        reference: input.reference ?? null,
        memo: input.memo ?? null,
        depositAccountId: deposit.id,
        journalId,
        status: 'OPEN',
      },
    })

    for (const application of applications) {
      await assertInvoiceBelongsToCustomer(tx, ctx, application.invoiceId, customer.id)
      await tx.salesApplication.create({
        data: {
          orgId: ctx.orgId,
          paymentId: id,
          invoiceId: application.invoiceId,
          amount: application.amount.toFixed(4),
          discountAmount: application.discountAmount.toFixed(4),
          discountAccountId: application.discountAccountId,
        },
      })
      await refreshStatus(tx, application.invoiceId)
    }

    for (const invoiceId of new Set([...previousInvoiceIds, ...applications.map((a) => a.invoiceId)])) {
      await refreshStatus(tx, invoiceId)
    }

    await writeAudit(
      tx,
      ctx,
      {
        entity: 'CustomerPayment',
        entityId: id,
        action: 'UPDATE',
        after: {
          number,
          amount: amount.toString(),
          applied: cashApplied.plus(discountTotal).toString(),
          discounts: discountTotal.toString(),
          invoices: applications.length,
        },
      },
      meta,
    )

    return { id, number }
  })
}

/**
 * Put a credit memo against one or more invoices.
 *
 * A credit is already in the ledger — the memo posted it. Applying it moves
 * nothing; it only records which receivable it settles, which is why there is no
 * journal here.
 */
export async function applyCredit(
  ctx: OrgContext,
  creditDocumentId: string,
  applications: { invoiceId: string; amount: string }[],
) {
  const meta = await requestMeta()

  return db.$transaction(async (tx) => {
    const credit = await tx.salesDocument.findFirst({
      where: { id: creditDocumentId, orgId: ctx.orgId, type: 'CREDIT_MEMO' },
      select: { id: true, number: true, status: true, customerId: true, total: true },
    })
    if (!credit) throw notFound('Credit memo')
    if (credit.status === 'VOID' || credit.status === 'DRAFT') {
      throw precondition(`${credit.number} is ${credit.status.toLowerCase()} and cannot be applied.`)
    }

    for (const application of applications) {
      const amount = new Decimal(application.amount)
      if (!amount.greaterThan(0)) continue

      await assertInvoiceBelongsToCustomer(tx, ctx, application.invoiceId, credit.customerId)

      await tx.salesApplication.create({
        data: {
          orgId: ctx.orgId,
          creditDocumentId: credit.id,
          invoiceId: application.invoiceId,
          amount: amount.toFixed(4),
        },
      })
      await refreshStatus(tx, application.invoiceId)
    }

    // A credit with nothing left in it is spent.
    const applied = await tx.salesApplication.aggregate({
      where: { creditDocumentId: credit.id },
      _sum: { amount: true },
    })
    const remaining = new Decimal(credit.total.toString()).minus(
      applied._sum.amount?.toString() ?? '0',
    )
    if (remaining.lessThanOrEqualTo(0)) {
      await tx.salesDocument.update({ where: { id: credit.id }, data: { status: 'CLOSED' } })
    }

    await writeAudit(
      tx,
      ctx,
      {
        entity: 'SalesDocument',
        entityId: credit.id,
        action: 'UPDATE',
        after: { appliedTo: applications.length, remaining: remaining.toString() },
      },
      meta,
    )

    return { id: credit.id, number: credit.number }
  })
}

/** Undo an application, putting the money back where it came from. */
export async function unapply(ctx: OrgContext, applicationId: string) {
  const meta = await requestMeta()

  return db.$transaction(async (tx) => {
    const application = await tx.salesApplication.findFirst({
      where: { id: applicationId, orgId: ctx.orgId },
      select: { id: true, invoiceId: true, amount: true, creditDocumentId: true },
    })
    if (!application) throw notFound('Application')

    await tx.salesApplication.delete({ where: { id: applicationId } })
    await refreshStatus(tx, application.invoiceId)

    if (application.creditDocumentId) {
      await tx.salesDocument.update({
        where: { id: application.creditDocumentId },
        data: { status: 'OPEN' },
      })
    }

    await writeAudit(
      tx,
      ctx,
      {
        entity: 'SalesApplication',
        entityId: applicationId,
        action: 'DELETE',
        before: { invoiceId: application.invoiceId, amount: application.amount.toString() },
      },
      meta,
    )

    return { id: applicationId }
  })
}

/**
 * Delete a payment: withdraw its journal, release everything it settled.
 *
 * The invoices it was paying go back to outstanding, which is what they are once
 * the payment is gone. Nothing is physically removed — see
 * `server/accounting/deletion.ts`.
 */
export async function remove(ctx: OrgContext, id: string, reason?: string | null) {
  return db.$transaction(async (tx) => {
    const payment = await tx.customerPayment.findFirst({
      where: { id, orgId: ctx.orgId, deletedAt: undefined },
      select: {
        id: true, number: true, status: true, journalId: true, amount: true, deletedAt: true,
        applications: { select: { id: true, invoiceId: true } },
      },
    })
    if (!payment) throw notFound('Payment')
    if (payment.deletedAt) return { id, number: payment.number }

    const invoiceIds = payment.applications.map((application) => application.invoiceId)
    await tx.salesApplication.deleteMany({ where: { paymentId: id } })

    // A payment already banked on a deposit takes the deposit with it.
    //
    // A deposit is one posted movement of one total from Undeposited Funds to the
    // bank. There is no honest way to remove one payment from that total and
    // leave the rest posted, so the whole deposit is withdrawn and the payments
    // it banked go back to the undeposited list — which is exactly where they
    // stand once one of them turns out not to exist. Deleting the deposit is
    // done through banking's own service so the reconciliation guard applies.
    const bankedOn = await tx.depositLine.findMany({
      where: { customerPaymentId: id },
      select: { depositId: true },
    })

    for (const depositId of new Set(bankedOn.map((line) => line.depositId))) {
      await removeDepositWithin(tx, ctx, depositId, `Banked ${payment.number}, which was deleted`)
    }

    await softDeleteDocument(tx, ctx, {
      mark: (stamp) => tx.customerPayment.update({ where: { id }, data: stamp }),
      entity: 'CustomerPayment',
      id,
      number: payment.number,
      journalIds: [payment.journalId],
      reason,
      before: {
        amount: payment.amount.toString(),
        status: payment.status,
        applicationsReleased: payment.applications.length,
      },
    })

    for (const invoiceId of invoiceIds) await refreshStatus(tx, invoiceId)

    return { id, number: payment.number }
  })
}

/**
 * Put a deleted customer payment back. Applications are not rebuilt — the
 * payment returns unapplied for the user to allocate again.
 */
export async function restore(ctx: OrgContext, id: string) {
  return db.$transaction(async (tx) => {
    const payment = await tx.customerPayment.findFirst({
      where: { id, orgId: ctx.orgId, deletedAt: undefined },
      select: { id: true, number: true, journalId: true, deletedAt: true },
    })
    if (!payment) throw notFound('Payment')
    if (!payment.deletedAt) {
      return { id, number: payment.number, href: `/payments/${id}` }
    }

    await restoreSoftDeletedDocument(tx, ctx, {
      clear: () => tx.customerPayment.update({ where: { id }, data: CLEAR_DELETION }),
      entity: 'CustomerPayment',
      id,
      number: payment.number,
      journalIds: [payment.journalId],
    })

    return { id, number: payment.number, href: `/payments/${id}` }
  })
}

async function assertInvoiceBelongsToCustomer(
  tx: Tx,
  ctx: OrgContext,
  invoiceId: string,
  customerId: string,
) {
  const invoice = await tx.salesDocument.findFirst({
    where: { id: invoiceId, orgId: ctx.orgId, type: 'INVOICE' },
    select: { id: true, number: true, customerId: true, status: true },
  })
  if (!invoice) throw notFound('Invoice')

  if (invoice.customerId !== customerId) {
    throw validation(
      `Invoice ${invoice.number} belongs to a different customer. ` +
        `Settling one customer's invoice with another's money puts both subledgers wrong.`,
    )
  }
}

export { toCalendarDate }
