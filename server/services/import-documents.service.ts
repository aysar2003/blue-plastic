import 'server-only'

import type { PurchaseDocumentType, SalesDocumentType } from '@prisma/client'

import { parseCsv, parseTable, pick, type CsvRow, type ImportIssue } from '@/lib/csv'
import { toMoneyString, ZERO } from '@/lib/money'
import {
  dateOrderFor,
  looseKey,
  matchAccount,
  matchStore,
  normaliseDate,
  normaliseMoney,
  normaliseYes,
} from '@/lib/spreadsheet'
import { manualJournalSchema } from '@/lib/validation/accounting'
import { depositSchema, transferSchema } from '@/lib/validation/banking'
import {
  assemblyBuildSchema,
  inventoryAdjustmentSchema,
  storeTransferSchema,
} from '@/lib/validation/inventory'
import { billPaymentSchema, purchaseDocumentSchema } from '@/lib/validation/purchases'
import { paymentSchema, salesDocumentSchema } from '@/lib/validation/sales'
import type { OrgContext } from '@/server/auth/context'
import { db } from '@/server/db'
import { AppError } from '@/server/errors'
import * as assemblyBuildService from '@/server/services/assembly-build.service'
import * as bankingService from '@/server/services/banking.service'
import * as billPaymentService from '@/server/services/bill-payment.service'
import * as inventoryService from '@/server/services/inventory.service'
import * as journalService from '@/server/services/journal.service'
import * as paymentService from '@/server/services/payment.service'
import * as pricingService from '@/server/services/pricing.service'
import * as projectTimeService from '@/server/services/project-time.service'
import * as purchaseService from '@/server/services/purchase.service'
import * as salesService from '@/server/services/sales.service'
import { workbookRecords } from '@/server/services/workbook'

export type DocImportFile = { csv?: string; workbook?: string }

export type DocImportSample = {
  row: number
  label: string
  party: string
  date: string
  detail: string
}

export type DocImportPreview = {
  total: number
  ready: number
  skipped: number
  issues: ImportIssue[]
  sample: DocImportSample[]
}

export type DocImportResult = DocImportPreview & { imported: number }

async function readRows(file: DocImportFile): Promise<CsvRow[]> {
  if (file.workbook) return parseTable(await workbookRecords(file.workbook)).rows
  return parseCsv(file.csv ?? '').rows
}

type LookupMaps = {
  customers: Map<string, string>
  vendors: Map<string, string>
  itemsByName: Map<string, string>
  itemsBySku: Map<string, string>
  accounts: { id: string; name: string; code: string }[]
  terms: Map<string, string>
  classes: Map<string, string>
  stores: { id: string; name: string; isOffice: boolean }[]
  taxCodes: Map<string, string>
  salesNumbers: Set<string>
  purchaseNumbers: Set<string>
  journalNumbers: Set<string>
  invoicesByNumber: Map<string, { id: string; customerId: string; balance: string }>
  billsByNumber: Map<string, { id: string; vendorId: string; balance: string }>
  undepositedPayments: Map<string, string>
  projectsByName: Map<string, string>
  projectsByNumber: Map<string, string>
  projectTasks: Map<string, string>
}

async function loadMaps(ctx: OrgContext): Promise<LookupMaps> {
  const [
    customers,
    vendors,
    items,
    accounts,
    terms,
    classes,
    stores,
    taxCodes,
    salesDocs,
    purchaseDocs,
    journals,
    openInvoices,
    openBills,
    undepositedPayments,
    projects,
    projectTasks,
  ] = await Promise.all([
    db.customer.findMany({
      where: { orgId: ctx.orgId, isActive: true },
      select: { id: true, displayName: true },
    }),
    db.vendor.findMany({
      where: { orgId: ctx.orgId, isActive: true },
      select: { id: true, displayName: true },
    }),
    db.item.findMany({
      where: { orgId: ctx.orgId, isActive: true },
      select: { id: true, name: true, sku: true },
    }),
    db.ledgerAccount.findMany({
      where: { orgId: ctx.orgId, isActive: true },
      select: { id: true, name: true, code: true },
    }),
    db.paymentTerm.findMany({
      where: { orgId: ctx.orgId },
      select: { id: true, name: true },
    }),
    db.trackingCategory.findMany({
      where: { orgId: ctx.orgId, isActive: true },
      select: { id: true, name: true },
    }),
    db.store.findMany({
      where: { orgId: ctx.orgId, isActive: true },
      select: { id: true, name: true, isOffice: true },
    }),
    db.taxCode.findMany({
      where: { orgId: ctx.orgId, isActive: true },
      select: { id: true, name: true },
    }),
    db.salesDocument.findMany({
      where: { orgId: ctx.orgId, deletedAt: null },
      select: { number: true, type: true },
    }),
    db.purchaseDocument.findMany({
      where: { orgId: ctx.orgId, deletedAt: null },
      select: { number: true, type: true },
    }),
    db.journal.findMany({
      where: { orgId: ctx.orgId },
      select: { journalNumber: true },
    }),
    db.salesDocument.findMany({
      where: {
        orgId: ctx.orgId,
        type: 'INVOICE',
        status: { in: ['OPEN', 'PARTIAL'] },
        deletedAt: null,
      },
      select: { id: true, number: true, customerId: true },
    }),
    db.purchaseDocument.findMany({
      where: {
        orgId: ctx.orgId,
        type: 'BILL',
        status: { in: ['OPEN', 'PARTIAL'] },
        deletedAt: null,
      },
      select: { id: true, number: true, vendorId: true },
    }),
    db.customerPayment.findMany({
      where: { orgId: ctx.orgId, deletedAt: null, status: { not: 'VOID' } },
      select: { id: true, number: true, depositAccount: { select: { subtype: true } } },
    }),
    db.project.findMany({
      where: { orgId: ctx.orgId },
      select: { id: true, name: true, number: true },
    }),
    db.projectTask.findMany({
      where: { orgId: ctx.orgId },
      select: { id: true, name: true, projectId: true },
    }),
  ])

  const [invoiceBalances, billBalances] = await Promise.all([
    salesService.outstandingBalances(
      db,
      openInvoices.map((row) => row.id),
      ctx.orgId,
    ),
    purchaseService.outstandingBalances(
      db,
      openBills.map((row) => row.id),
    ),
  ])

  return {
    customers: new Map(customers.map((row) => [looseKey(row.displayName), row.id])),
    vendors: new Map(vendors.map((row) => [looseKey(row.displayName), row.id])),
    itemsByName: new Map(items.map((row) => [looseKey(row.name), row.id])),
    itemsBySku: new Map(
      items.filter((row) => row.sku).map((row) => [looseKey(row.sku!), row.id]),
    ),
    accounts,
    terms: new Map(terms.map((row) => [looseKey(row.name), row.id])),
    classes: new Map(classes.map((row) => [looseKey(row.name), row.id])),
    stores,
    taxCodes: new Map(taxCodes.map((row) => [looseKey(row.name), row.id])),
    salesNumbers: new Set(salesDocs.map((row) => `${row.type}:${looseKey(row.number)}`)),
    purchaseNumbers: new Set(purchaseDocs.map((row) => `${row.type}:${looseKey(row.number)}`)),
    journalNumbers: new Set(
      journals.filter((row) => row.journalNumber).map((row) => looseKey(row.journalNumber)),
    ),
    invoicesByNumber: new Map(
      openInvoices.map((row) => [
        looseKey(row.number),
        {
          id: row.id,
          customerId: row.customerId,
          balance: toMoneyString(invoiceBalances.get(row.id) ?? ZERO, 2),
        },
      ]),
    ),
    billsByNumber: new Map(
      openBills
        .filter((row) => row.vendorId)
        .map((row) => [
          looseKey(row.number),
          {
            id: row.id,
            vendorId: row.vendorId!,
            balance: toMoneyString(billBalances.get(row.id) ?? ZERO, 2),
          },
        ]),
    ),
    undepositedPayments: new Map(
      undepositedPayments
        .filter((row) => row.depositAccount?.subtype === 'UNDEPOSITED_FUNDS')
        .map((row) => [looseKey(row.number), row.id]),
    ),
    projectsByName: new Map(projects.map((row) => [looseKey(row.name), row.id])),
    projectsByNumber: new Map(projects.map((row) => [looseKey(row.number), row.id])),
    projectTasks: new Map(
      projectTasks.map((row) => [`${row.projectId}:${looseKey(row.name)}`, row.id]),
    ),
  }
}

function moneyCell(raw: string, issues: ImportIssue[], row: number, field: string): string {
  if (!raw.trim()) return ''
  const parsed = normaliseMoney(raw)
  if (!parsed.ok) {
    issues.push({ row, field, message: `Could not read amount "${raw}"` })
    return ''
  }
  return parsed.value
}

function dateCell(
  raw: string,
  order: ReturnType<typeof dateOrderFor>,
  issues: ImportIssue[],
  row: number,
): string {
  if (!raw.trim()) return ''
  const value = normaliseDate(raw, order)
  if (!value) {
    issues.push({ row, field: 'Date', message: `Could not read date "${raw}"` })
    return ''
  }
  return value
}

function parsePaymentMethod(raw: string): string | null {
  const key = looseKey(raw)
  if (!key) return null
  const map: Record<string, string> = {
    cash: 'CASH',
    banktransfer: 'BANK_TRANSFER',
    bank: 'BANK_TRANSFER',
    transfer: 'BANK_TRANSFER',
    cheque: 'CHEQUE',
    check: 'CHEQUE',
    card: 'CARD',
    creditcard: 'CARD',
    mobilemoney: 'MOBILE_MONEY',
    mobile: 'MOBILE_MONEY',
    mpesa: 'MOBILE_MONEY',
    other: 'OTHER',
  }
  return map[key] ?? (['CASH', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'MOBILE_MONEY', 'OTHER'].includes(raw.trim().toUpperCase())
    ? raw.trim().toUpperCase()
    : null)
}

function parseSalesType(raw: string): SalesDocumentType | null {
  const key = looseKey(raw).replace(/s$/, '')
  const map: Record<string, SalesDocumentType> = {
    invoice: 'INVOICE',
    estimate: 'ESTIMATE',
    quotation: 'QUOTATION',
    quote: 'QUOTATION',
    salesorder: 'SALES_ORDER',
    order: 'SALES_ORDER',
    salesreceipt: 'SALES_RECEIPT',
    receipt: 'SALES_RECEIPT',
    creditmemo: 'CREDIT_MEMO',
    credit: 'CREDIT_MEMO',
    refundreceipt: 'REFUND_RECEIPT',
    refund: 'REFUND_RECEIPT',
  }
  return map[key] ?? null
}

function parsePurchaseType(raw: string): PurchaseDocumentType | null {
  const key = looseKey(raw).replace(/s$/, '')
  const map: Record<string, PurchaseDocumentType> = {
    bill: 'BILL',
    expense: 'EXPENSE',
    vendorcredit: 'VENDOR_CREDIT',
    credit: 'VENDOR_CREDIT',
    purchaseorder: 'PURCHASE_ORDER',
    po: 'PURCHASE_ORDER',
    purchaserequest: 'PURCHASE_REQUEST',
    pr: 'PURCHASE_REQUEST',
    rfq: 'RFQ',
  }
  return map[key] ?? null
}

function resolveItemId(raw: string, maps: LookupMaps): string | null {
  const key = looseKey(raw)
  if (!key) return null
  return maps.itemsByName.get(key) ?? maps.itemsBySku.get(key) ?? null
}

type GroupedDoc = {
  startRow: number
  number: string
  typeRaw: string
  dateRaw: string
  partyRaw: string
  paymentTermsRaw: string
  classRaw: string
  depositAccountRaw: string
  paymentAccountRaw: string
  paymentMethodRaw: string
  reference: string
  memo: string
  lines: CsvRow[]
  lineRows: number[]
}

/**
 * Group spreadsheet rows into documents.
 * A filled Document number starts a group; blank numbers on following rows inherit it.
 * Rows with no number and a Type/Date/Party start a new auto-numbered document.
 */
export function groupDocumentRows(
  rows: CsvRow[],
  numberAliases: string[],
): GroupedDoc[] {
  const groups: GroupedDoc[] = []
  let current: GroupedDoc | null = null
  let autoSeq = 0

  const headerFrom = (row: CsvRow) => ({
    typeRaw: pick(row, 'type', 'document type', 'txn type'),
    dateRaw: pick(row, 'date', 'txn date', 'transaction date'),
    partyRaw: pick(row, 'customer', 'vendor', 'name', 'supplier'),
    paymentTermsRaw: pick(row, 'payment terms', 'terms', 'paymentterms'),
    classRaw: pick(row, 'class', 'tracking category', 'tracking class'),
    depositAccountRaw: pick(row, 'deposit account', 'depositaccount'),
    paymentAccountRaw: pick(row, 'payment account', 'paymentaccount'),
    paymentMethodRaw: pick(row, 'payment method', 'paymentmethod', 'method'),
    reference: pick(row, 'reference', 'ref'),
    memo: pick(row, 'memo', 'notes', 'private note'),
  })

  const hasLineContent = (row: CsvRow) =>
    pick(
      row,
      'item',
      'product',
      'productservice name',
      'expense account',
      'account',
      'debit',
      'credit',
      'qty',
      'quantity',
      'unit price',
      'amount',
    ) !== ''

  rows.forEach((row, index) => {
    const lineNumber = index + 2
    const numberRaw = pick(row, ...numberAliases)
    const header = headerFrom(row)
    const hasLine = hasLineContent(row)
    if (!numberRaw && !header.typeRaw && !header.dateRaw && !header.partyRaw && !hasLine) return

    const sameAsCurrent =
      current &&
      numberRaw !== '' &&
      !current.number.startsWith('__auto_') &&
      looseKey(numberRaw) === looseKey(current.number)

    const continuation =
      current &&
      numberRaw === '' &&
      !header.typeRaw &&
      !header.dateRaw &&
      !header.partyRaw &&
      hasLine

    if (sameAsCurrent || continuation) {
      if (header.typeRaw) current!.typeRaw = header.typeRaw
      if (header.dateRaw) current!.dateRaw = header.dateRaw
      if (header.partyRaw) current!.partyRaw = header.partyRaw
      if (header.paymentTermsRaw) current!.paymentTermsRaw = header.paymentTermsRaw
      if (header.classRaw) current!.classRaw = header.classRaw
      if (header.depositAccountRaw) current!.depositAccountRaw = header.depositAccountRaw
      if (header.paymentAccountRaw) current!.paymentAccountRaw = header.paymentAccountRaw
      if (header.paymentMethodRaw) current!.paymentMethodRaw = header.paymentMethodRaw
      if (header.reference) current!.reference = header.reference
      if (header.memo) current!.memo = header.memo
      current!.lines.push(row)
      current!.lineRows.push(lineNumber)
      return
    }

    current = {
      startRow: lineNumber,
      number: numberRaw || `__auto_${++autoSeq}`,
      ...header,
      lines: [row],
      lineRows: [lineNumber],
    }
    groups.push(current)
  })

  return groups
}

/** Simpler grouping for journals (Journal number). */
export function groupJournalRows(rows: CsvRow[]): GroupedDoc[] {
  return groupDocumentRows(rows, ['journal number', 'number', 'entry number', 'ref number'])
}

type ValidSales = {
  startRow: number
  type: SalesDocumentType
  input: ReturnType<typeof salesDocumentSchema.parse>
  label: string
  party: string
  date: string
  detail: string
}

export async function importSalesDocuments(
  ctx: OrgContext,
  file: DocImportFile,
  options: { dryRun?: boolean } = {},
): Promise<DocImportResult> {
  const rows = await readRows(file)
  const issues: ImportIssue[] = []
  const order = dateOrderFor(ctx.organization.timeZone)
  const maps = await loadMaps(ctx)
  const groups = groupDocumentRows(rows, ['document number', 'number', 'doc number', 'ref number'])
  const valid: ValidSales[] = []
  const seen = new Set<string>()

  for (const group of groups) {
    const type = parseSalesType(group.typeRaw)
    if (!type) {
      issues.push({
        row: group.startRow,
        field: 'Type',
        message: group.typeRaw
          ? `Unknown sales type "${group.typeRaw}"`
          : 'Type is required',
      })
      continue
    }

    const date = dateCell(group.dateRaw, order, issues, group.startRow)
    if (!date) {
      if (!group.dateRaw) issues.push({ row: group.startRow, field: 'Date', message: 'Date is required' })
      continue
    }

    const customerId = maps.customers.get(looseKey(group.partyRaw))
    if (!customerId) {
      issues.push({
        row: group.startRow,
        field: 'Customer',
        message: group.partyRaw
          ? `Customer "${group.partyRaw}" was not found`
          : 'Customer is required',
      })
      continue
    }

    const number = group.number.startsWith('__auto_') ? undefined : group.number
    if (number) {
      const key = `${type}:${looseKey(number)}`
      if (maps.salesNumbers.has(key) || seen.has(key)) {
        issues.push({
          row: group.startRow,
          message: `${type} "${number}" already exists — skipped`,
        })
        continue
      }
      seen.add(key)
    }

    let paymentTermId = ''
    if (group.paymentTermsRaw) {
      paymentTermId = maps.terms.get(looseKey(group.paymentTermsRaw)) ?? ''
      if (!paymentTermId) {
        issues.push({
          row: group.startRow,
          field: 'Payment terms',
          message: `Unknown payment term "${group.paymentTermsRaw}" — imported without one`,
        })
      }
    }

    let trackingCategoryId = ''
    if (group.classRaw) {
      trackingCategoryId = maps.classes.get(looseKey(group.classRaw)) ?? ''
      if (!trackingCategoryId) {
        issues.push({
          row: group.startRow,
          field: 'Class',
          message: `Class "${group.classRaw}" was not found`,
        })
        continue
      }
    }

    let depositAccountId = ''
    if (group.depositAccountRaw) {
      depositAccountId = matchAccount(group.depositAccountRaw, maps.accounts) ?? ''
      if (!depositAccountId) {
        issues.push({
          row: group.startRow,
          field: 'Deposit account',
          message: `Deposit account "${group.depositAccountRaw}" was not found`,
        })
        continue
      }
    }

    const needsDeposit = type === 'SALES_RECEIPT' || type === 'REFUND_RECEIPT'
    if (needsDeposit && !depositAccountId) {
      issues.push({
        row: group.startRow,
        field: 'Deposit account',
        message: 'Deposit account is required for sales receipts and refunds',
      })
      continue
    }

    const paymentMethod = group.paymentMethodRaw
      ? parsePaymentMethod(group.paymentMethodRaw)
      : null
    if (group.paymentMethodRaw && !paymentMethod) {
      issues.push({
        row: group.startRow,
        field: 'Payment method',
        message: `Unknown payment method "${group.paymentMethodRaw}"`,
      })
      continue
    }

    const lines: {
      itemId: string
      description: string
      quantity: string
      unitPrice: string
      taxCodeId: string
      storeId: string
    }[] = []
    let lineFailed = false

    group.lines.forEach((row, index) => {
      const lineRow = group.lineRows[index] ?? group.startRow
      const itemRaw = pick(row, 'item', 'product', 'productservice name', 'product/service name')
      if (!itemRaw) {
        issues.push({ row: lineRow, field: 'Item', message: 'Item is required on each line' })
        lineFailed = true
        return
      }
      const itemId = resolveItemId(itemRaw, maps)
      if (!itemId) {
        issues.push({ row: lineRow, field: 'Item', message: `Item "${itemRaw}" was not found` })
        lineFailed = true
        return
      }
      const qtyRaw = pick(row, 'qty', 'quantity')
      const qty = qtyRaw ? moneyCell(qtyRaw, issues, lineRow, 'Qty') : '1'
      if (qtyRaw && !qty) {
        lineFailed = true
        return
      }
      const priceRaw = pick(row, 'unit price', 'rate', 'price', 'amount')
      const unitPrice = priceRaw ? moneyCell(priceRaw, issues, lineRow, 'Unit price') : ''
      if (priceRaw && unitPrice === '' && issues.some((issue) => issue.row === lineRow && issue.field === 'Unit price')) {
        lineFailed = true
        return
      }

      let taxCodeId = ''
      const taxRaw = pick(row, 'tax code', 'tax')
      if (taxRaw) {
        taxCodeId = maps.taxCodes.get(looseKey(taxRaw)) ?? ''
        if (!taxCodeId) {
          issues.push({
            row: lineRow,
            field: 'Tax code',
            message: `Tax code "${taxRaw}" was not found — line imported without tax`,
          })
        }
      }

      let storeId = ''
      const storeRaw = pick(row, 'store', 'location')
      if (storeRaw) {
        storeId = matchStore(storeRaw, maps.stores) ?? ''
        if (!storeId) {
          issues.push({
            row: lineRow,
            field: 'Store',
            message: `Store "${storeRaw}" was not found`,
          })
        }
      }

      lines.push({
        itemId,
        description: pick(row, 'description', 'sales description', 'memo'),
        quantity: qty || '1',
        unitPrice,
        taxCodeId,
        storeId,
      })
    })

    if (lineFailed || lines.length === 0) continue

    const parsed = salesDocumentSchema.safeParse({
      number,
      customerId,
      date,
      paymentTermId,
      trackingCategoryId,
      reference: group.reference,
      memo: group.memo,
      depositAccountId,
      paymentMethod: paymentMethod ?? '',
      saveAsDraft: false,
      discountKind: 'percent',
      discountValue: '',
      lines,
    })

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({
          row: group.startRow,
          field: issue.path.join('.') || undefined,
          message: issue.message,
        })
      }
      continue
    }

    valid.push({
      startRow: group.startRow,
      type,
      input: parsed.data,
      label: number ?? `(auto) ${type}`,
      party: group.partyRaw,
      date,
      detail: `${lines.length} line${lines.length === 1 ? '' : 's'}`,
    })
  }

  const preview = docPreview(groups.length, valid, issues)
  if (options.dryRun) return { ...preview, imported: 0 }

  let imported = 0
  for (const entry of valid) {
    try {
      await salesService.create(ctx, entry.type, entry.input)
      imported += 1
    } catch (error) {
      if (error instanceof AppError) {
        issues.push({ row: entry.startRow, message: error.message })
        continue
      }
      throw error
    }
  }

  return { ...preview, imported, issues: issues.slice(0, 100) }
}

type ValidPurchase = {
  startRow: number
  type: PurchaseDocumentType
  input: ReturnType<typeof purchaseDocumentSchema.parse>
  label: string
  party: string
  date: string
  detail: string
}

export async function importPurchaseDocuments(
  ctx: OrgContext,
  file: DocImportFile,
  options: { dryRun?: boolean } = {},
): Promise<DocImportResult> {
  const rows = await readRows(file)
  const issues: ImportIssue[] = []
  const order = dateOrderFor(ctx.organization.timeZone)
  const maps = await loadMaps(ctx)
  const groups = groupDocumentRows(rows, ['document number', 'number', 'doc number', 'ref number'])
  const valid: ValidPurchase[] = []
  const seen = new Set<string>()

  for (const group of groups) {
    const type = parsePurchaseType(group.typeRaw)
    if (!type) {
      issues.push({
        row: group.startRow,
        field: 'Type',
        message: group.typeRaw
          ? `Unknown purchase type "${group.typeRaw}"`
          : 'Type is required',
      })
      continue
    }

    const date = dateCell(group.dateRaw, order, issues, group.startRow)
    if (!date) {
      if (!group.dateRaw) issues.push({ row: group.startRow, field: 'Date', message: 'Date is required' })
      continue
    }

    const needsVendor = type !== 'PURCHASE_REQUEST'
    const vendorId = group.partyRaw ? maps.vendors.get(looseKey(group.partyRaw)) : null
    if (needsVendor && type !== 'EXPENSE' && !vendorId) {
      issues.push({
        row: group.startRow,
        field: 'Vendor',
        message: group.partyRaw
          ? `Vendor "${group.partyRaw}" was not found`
          : 'Vendor is required',
      })
      continue
    }
    if (type === 'EXPENSE' && group.partyRaw && !vendorId) {
      issues.push({
        row: group.startRow,
        field: 'Vendor',
        message: `Vendor "${group.partyRaw}" was not found`,
      })
      continue
    }

    const number = group.number.startsWith('__auto_') ? undefined : group.number
    if (number) {
      const key = `${type}:${looseKey(number)}`
      if (maps.purchaseNumbers.has(key) || seen.has(key)) {
        issues.push({
          row: group.startRow,
          message: `${type} "${number}" already exists — skipped`,
        })
        continue
      }
      seen.add(key)
    }

    let paymentAccountId = ''
    if (group.paymentAccountRaw) {
      paymentAccountId = matchAccount(group.paymentAccountRaw, maps.accounts) ?? ''
      if (!paymentAccountId) {
        issues.push({
          row: group.startRow,
          field: 'Payment account',
          message: `Payment account "${group.paymentAccountRaw}" was not found`,
        })
        continue
      }
    }
    if (type === 'EXPENSE' && !paymentAccountId) {
      issues.push({
        row: group.startRow,
        field: 'Payment account',
        message: 'Payment account is required for expenses',
      })
      continue
    }

    const lines: {
      itemId: string
      expenseAccountId: string
      description: string
      quantity: string
      unitPrice: string
      taxCodeId: string
      storeId: string
    }[] = []
    let lineFailed = false

    group.lines.forEach((row, index) => {
      const lineRow = group.lineRows[index] ?? group.startRow
      const itemRaw = pick(row, 'item', 'product', 'productservice name', 'product/service name')
      const expenseRaw = pick(row, 'expense account', 'account', 'category')
      const itemId = itemRaw ? resolveItemId(itemRaw, maps) : null
      if (itemRaw && !itemId) {
        issues.push({ row: lineRow, field: 'Item', message: `Item "${itemRaw}" was not found` })
        lineFailed = true
        return
      }
      let expenseAccountId = ''
      if (expenseRaw) {
        expenseAccountId = matchAccount(expenseRaw, maps.accounts) ?? ''
        if (!expenseAccountId) {
          issues.push({
            row: lineRow,
            field: 'Expense account',
            message: `Expense account "${expenseRaw}" was not found`,
          })
          lineFailed = true
          return
        }
      }
      if (!itemId && !expenseAccountId) {
        issues.push({
          row: lineRow,
          message: 'Each line needs an Item or an Expense account',
        })
        lineFailed = true
        return
      }

      const qtyRaw = pick(row, 'qty', 'quantity')
      const qty = qtyRaw ? moneyCell(qtyRaw, issues, lineRow, 'Qty') : '1'
      if (qtyRaw && !qty) {
        lineFailed = true
        return
      }
      const priceRaw = pick(row, 'unit price', 'rate', 'price', 'amount', 'cost')
      const unitPrice = priceRaw ? moneyCell(priceRaw, issues, lineRow, 'Unit price') : ''

      let taxCodeId = ''
      const taxRaw = pick(row, 'tax code', 'tax')
      if (taxRaw) {
        taxCodeId = maps.taxCodes.get(looseKey(taxRaw)) ?? ''
        if (!taxCodeId) {
          issues.push({
            row: lineRow,
            field: 'Tax code',
            message: `Tax code "${taxRaw}" was not found — line imported without tax`,
          })
        }
      }

      let storeId = ''
      const storeRaw = pick(row, 'store', 'location')
      if (storeRaw) {
        storeId = matchStore(storeRaw, maps.stores) ?? ''
        if (!storeId) {
          issues.push({
            row: lineRow,
            field: 'Store',
            message: `Store "${storeRaw}" was not found`,
          })
        }
      }

      lines.push({
        itemId: itemId ?? '',
        expenseAccountId,
        description: pick(row, 'description', 'memo'),
        quantity: qty || '1',
        unitPrice,
        taxCodeId,
        storeId,
      })
    })

    if (lineFailed || lines.length === 0) continue

    let trackingCategoryId = ''
    if (group.classRaw) {
      trackingCategoryId = maps.classes.get(looseKey(group.classRaw)) ?? ''
      if (!trackingCategoryId) {
        issues.push({
          row: group.startRow,
          field: 'Class',
          message: `Class "${group.classRaw}" was not found`,
        })
        continue
      }
    }

    const parsed = purchaseDocumentSchema.safeParse({
      number,
      vendorId: vendorId ?? '',
      date,
      trackingCategoryId,
      reference: group.reference,
      memo: group.memo,
      paymentAccountId,
      saveAsDraft: false,
      acknowledgeDuplicate: true,
      lines,
    })

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({
          row: group.startRow,
          field: issue.path.join('.') || undefined,
          message: issue.message,
        })
      }
      continue
    }

    valid.push({
      startRow: group.startRow,
      type,
      input: parsed.data,
      label: number ?? `(auto) ${type}`,
      party: group.partyRaw || '—',
      date,
      detail: `${lines.length} line${lines.length === 1 ? '' : 's'}`,
    })
  }

  const preview = docPreview(groups.length, valid, issues)
  if (options.dryRun) return { ...preview, imported: 0 }

  let imported = 0
  for (const entry of valid) {
    try {
      await purchaseService.create(ctx, entry.type, entry.input)
      imported += 1
    } catch (error) {
      if (error instanceof AppError) {
        issues.push({ row: entry.startRow, message: error.message })
        continue
      }
      throw error
    }
  }

  return { ...preview, imported, issues: issues.slice(0, 100) }
}

type ValidPayment = {
  startRow: number
  input: ReturnType<typeof paymentSchema.parse>
  label: string
  party: string
  date: string
  detail: string
}

export async function importCustomerPayments(
  ctx: OrgContext,
  file: DocImportFile,
  options: { dryRun?: boolean } = {},
): Promise<DocImportResult> {
  const rows = await readRows(file)
  const issues: ImportIssue[] = []
  const order = dateOrderFor(ctx.organization.timeZone)
  const maps = await loadMaps(ctx)
  const valid: ValidPayment[] = []

  rows.forEach((row, index) => {
    const lineNumber = index + 2
    const customerRaw = pick(row, 'customer', 'name')
    const date = dateCell(pick(row, 'date'), order, issues, lineNumber)
    const amountRaw = pick(row, 'amount')
    const amount = amountRaw.trim() === '' ? '' : moneyCell(amountRaw, issues, lineNumber, 'Amount')
    const methodRaw = pick(row, 'method', 'payment method')
    const depositRaw = pick(row, 'deposit account', 'account')
    const discountRaw = pick(row, 'discount amount', 'discount')
    const discountAmount =
      discountRaw.trim() === ''
        ? '0'
        : moneyCell(discountRaw, issues, lineNumber, 'Discount amount') || '0'
    const discountAccountRaw = pick(row, 'discount account')
    if (!customerRaw && !date && !amountRaw && !methodRaw && !depositRaw && !discountRaw) return

    const customerId = maps.customers.get(looseKey(customerRaw))
    if (!customerId) {
      issues.push({
        row: lineNumber,
        field: 'Customer',
        message: customerRaw ? `Customer "${customerRaw}" was not found` : 'Customer is required',
      })
      return
    }
    if (!date) {
      if (!pick(row, 'date')) issues.push({ row: lineNumber, field: 'Date', message: 'Date is required' })
      return
    }
    if (amount === '' || Number(amount) < 0) {
      if (!amountRaw.trim()) {
        issues.push({ row: lineNumber, field: 'Amount', message: 'Amount is required (use 0 for discount-only)' })
      }
      return
    }
    const hasDiscount = Number(discountAmount) > 0
    if (Number(amount) === 0 && !hasDiscount) {
      issues.push({
        row: lineNumber,
        field: 'Amount',
        message: 'Enter cash received, or a discount amount on an invoice',
      })
      return
    }
    const method = parsePaymentMethod(methodRaw)
    if (!method) {
      issues.push({
        row: lineNumber,
        field: 'Method',
        message: methodRaw ? `Unknown method "${methodRaw}"` : 'Method is required',
      })
      return
    }
    const depositAccountId = matchAccount(depositRaw, maps.accounts)
    if (!depositAccountId) {
      issues.push({
        row: lineNumber,
        field: 'Deposit account',
        message: depositRaw
          ? `Deposit account "${depositRaw}" was not found`
          : 'Deposit account is required',
      })
      return
    }

    let discountAccountId: string | null = null
    if (hasDiscount) {
      discountAccountId = matchAccount(discountAccountRaw, maps.accounts) ?? null
      if (!discountAccountId) {
        issues.push({
          row: lineNumber,
          field: 'Discount account',
          message: discountAccountRaw
            ? `Discount account "${discountAccountRaw}" was not found`
            : 'Discount account is required when Discount amount is set',
        })
        return
      }
    }

    const applications: {
      invoiceId: string
      amount: string
      discountAmount?: string
      discountAccountId?: string | null
    }[] = []
    const invoiceRaw = pick(row, 'invoice numbers', 'invoices', 'invoice')
    if (invoiceRaw) {
      const parts = invoiceRaw.split(/[,;]/).map((part) => part.trim()).filter(Boolean)
      for (const part of parts) {
        const [num, amt] = part.split(':').map((bit) => bit.trim())
        const invoice = maps.invoicesByNumber.get(looseKey(num))
        if (!invoice) {
          issues.push({
            row: lineNumber,
            field: 'Invoice numbers',
            message: `Open invoice "${num}" was not found`,
          })
          return
        }
        if (invoice.customerId !== customerId) {
          issues.push({
            row: lineNumber,
            field: 'Invoice numbers',
            message: `Invoice "${num}" belongs to another customer`,
          })
          return
        }
        const cash =
          amt !== undefined && amt !== ''
            ? moneyCell(amt, issues, lineNumber, 'Invoice numbers') || '0'
            : Number(amount) === 0 && hasDiscount
              ? '0'
              : invoice.balance
        applications.push({
          invoiceId: invoice.id,
          amount: cash,
        })
      }
    }

    if (hasDiscount) {
      if (applications.length === 0) {
        issues.push({
          row: lineNumber,
          field: 'Invoice numbers',
          message: 'List the invoice the discount applies to',
        })
        return
      }
      applications[0] = {
        ...applications[0]!,
        discountAmount,
        discountAccountId,
      }
    }

    const parsed = paymentSchema.safeParse({
      customerId,
      date,
      amount,
      method,
      depositAccountId,
      reference: pick(row, 'reference', 'ref'),
      memo: pick(row, 'memo', 'notes'),
      acknowledgeDuplicate: true,
      applications,
    })
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({
          row: lineNumber,
          field: issue.path.join('.') || undefined,
          message: issue.message,
        })
      }
      return
    }

    valid.push({
      startRow: lineNumber,
      input: parsed.data,
      label: hasDiscount && Number(amount) === 0 ? `discount ${discountAmount}` : amount,
      party: customerRaw,
      date,
      detail: [
        applications.length
          ? `${applications.length} invoice${applications.length === 1 ? '' : 's'}`
          : 'auto-allocate',
        hasDiscount ? `discount ${discountAmount}` : null,
      ]
        .filter(Boolean)
        .join(' · '),
    })
  })

  const preview = docPreview(rows.length, valid, issues)
  if (options.dryRun) return { ...preview, imported: 0 }

  let imported = 0
  for (const entry of valid) {
    try {
      await paymentService.create(ctx, entry.input)
      imported += 1
    } catch (error) {
      if (error instanceof AppError) {
        issues.push({ row: entry.startRow, message: error.message })
        continue
      }
      throw error
    }
  }

  return { ...preview, imported, issues: issues.slice(0, 100) }
}

type ValidBillPayment = {
  startRow: number
  input: ReturnType<typeof billPaymentSchema.parse>
  label: string
  party: string
  date: string
  detail: string
}

export async function importBillPayments(
  ctx: OrgContext,
  file: DocImportFile,
  options: { dryRun?: boolean } = {},
): Promise<DocImportResult> {
  const rows = await readRows(file)
  const issues: ImportIssue[] = []
  const order = dateOrderFor(ctx.organization.timeZone)
  const maps = await loadMaps(ctx)
  const valid: ValidBillPayment[] = []

  rows.forEach((row, index) => {
    const lineNumber = index + 2
    const vendorRaw = pick(row, 'vendor', 'supplier', 'name')
    const date = dateCell(pick(row, 'date'), order, issues, lineNumber)
    const amount = moneyCell(pick(row, 'amount'), issues, lineNumber, 'Amount')
    const methodRaw = pick(row, 'method', 'payment method')
    const accountRaw = pick(row, 'payment account', 'account')
    const billsRaw = pick(row, 'bill numbers', 'bills', 'bill')
    if (!vendorRaw && !date && !amount && !methodRaw && !accountRaw && !billsRaw) return

    const vendorId = maps.vendors.get(looseKey(vendorRaw))
    if (!vendorId) {
      issues.push({
        row: lineNumber,
        field: 'Vendor',
        message: vendorRaw ? `Vendor "${vendorRaw}" was not found` : 'Vendor is required',
      })
      return
    }
    if (!date) {
      if (!pick(row, 'date')) issues.push({ row: lineNumber, field: 'Date', message: 'Date is required' })
      return
    }
    if (!amount || Number(amount) <= 0) {
      if (!pick(row, 'amount')) issues.push({ row: lineNumber, field: 'Amount', message: 'Amount is required' })
      return
    }
    const method = parsePaymentMethod(methodRaw)
    if (!method) {
      issues.push({
        row: lineNumber,
        field: 'Method',
        message: methodRaw ? `Unknown method "${methodRaw}"` : 'Method is required',
      })
      return
    }
    const paymentAccountId = matchAccount(accountRaw, maps.accounts)
    if (!paymentAccountId) {
      issues.push({
        row: lineNumber,
        field: 'Payment account',
        message: accountRaw
          ? `Payment account "${accountRaw}" was not found`
          : 'Payment account is required',
      })
      return
    }
    if (!billsRaw) {
      issues.push({
        row: lineNumber,
        field: 'Bill numbers',
        message: 'Bill numbers are required for bill payments',
      })
      return
    }

    const parts = billsRaw.split(/[,;]/).map((part) => part.trim()).filter(Boolean)
    const applications: { billId: string; amount: string }[] = []
    let remaining = Number(amount)
    let failed = false

    parts.forEach((part, partIndex) => {
      const [num, amt] = part.split(':').map((bit) => bit.trim())
      const bill = maps.billsByNumber.get(looseKey(num))
      if (!bill) {
        issues.push({
          row: lineNumber,
          field: 'Bill numbers',
          message: `Open bill "${num}" was not found`,
        })
        failed = true
        return
      }
      if (bill.vendorId !== vendorId) {
        issues.push({
          row: lineNumber,
          field: 'Bill numbers',
          message: `Bill "${num}" belongs to another vendor`,
        })
        failed = true
        return
      }
      let applyAmount = ''
      if (amt) {
        applyAmount = moneyCell(amt, issues, lineNumber, 'Bill numbers')
      } else if (partIndex === parts.length - 1) {
        applyAmount = String(remaining)
      } else {
        const balance = Number(bill.balance)
        applyAmount = String(Math.min(remaining, balance))
        remaining -= Number(applyAmount)
      }
      if (!applyAmount || Number(applyAmount) <= 0) {
        issues.push({
          row: lineNumber,
          field: 'Bill numbers',
          message: `Could not allocate an amount for bill "${num}"`,
        })
        failed = true
        return
      }
      applications.push({ billId: bill.id, amount: applyAmount })
    })

    if (failed || applications.length === 0) return

    const parsed = billPaymentSchema.safeParse({
      vendorId,
      date,
      amount,
      method,
      paymentAccountId,
      reference: pick(row, 'reference', 'ref'),
      memo: pick(row, 'memo', 'notes'),
      acknowledgeDuplicate: true,
      applications,
    })
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({
          row: lineNumber,
          field: issue.path.join('.') || undefined,
          message: issue.message,
        })
      }
      return
    }

    valid.push({
      startRow: lineNumber,
      input: parsed.data,
      label: amount,
      party: vendorRaw,
      date,
      detail: `${applications.length} bill${applications.length === 1 ? '' : 's'}`,
    })
  })

  const preview = docPreview(rows.length, valid, issues)
  if (options.dryRun) return { ...preview, imported: 0 }

  let imported = 0
  for (const entry of valid) {
    try {
      await billPaymentService.create(ctx, entry.input)
      imported += 1
    } catch (error) {
      if (error instanceof AppError) {
        issues.push({ row: entry.startRow, message: error.message })
        continue
      }
      throw error
    }
  }

  return { ...preview, imported, issues: issues.slice(0, 100) }
}

type ValidJournal = {
  startRow: number
  input: ReturnType<typeof manualJournalSchema.parse>
  label: string
  party: string
  date: string
  detail: string
}

export async function importJournals(
  ctx: OrgContext,
  file: DocImportFile,
  options: { dryRun?: boolean } = {},
): Promise<DocImportResult> {
  const rows = await readRows(file)
  const issues: ImportIssue[] = []
  const order = dateOrderFor(ctx.organization.timeZone)
  const maps = await loadMaps(ctx)
  const groups = groupJournalRows(rows)
  const valid: ValidJournal[] = []
  const seen = new Set<string>()

  for (const group of groups) {
    const date = dateCell(group.dateRaw || pick(group.lines[0] ?? {}, 'date'), order, issues, group.startRow)
    if (!date) {
      if (!group.dateRaw) issues.push({ row: group.startRow, field: 'Date', message: 'Date is required' })
      continue
    }

    const number = group.number.startsWith('__auto_') ? undefined : group.number
    if (number) {
      const key = looseKey(number)
      if (maps.journalNumbers.has(key) || seen.has(key)) {
        issues.push({
          row: group.startRow,
          message: `Journal "${number}" already exists — skipped`,
        })
        continue
      }
      seen.add(key)
    }

    const lines: {
      accountId: string
      debit: string
      credit: string
      description: string
      customerId: string
      vendorId: string
      trackingCategoryId: string
    }[] = []
    let lineFailed = false
    let debitTotal = 0
    let creditTotal = 0

    group.lines.forEach((row, index) => {
      const lineRow = group.lineRows[index] ?? group.startRow
      const accountRaw = pick(row, 'account', 'ledger account')
      const accountId = matchAccount(accountRaw, maps.accounts)
      if (!accountId) {
        issues.push({
          row: lineRow,
          field: 'Account',
          message: accountRaw ? `Account "${accountRaw}" was not found` : 'Account is required',
        })
        lineFailed = true
        return
      }
      const debit = moneyCell(pick(row, 'debit'), issues, lineRow, 'Debit')
      const credit = moneyCell(pick(row, 'credit'), issues, lineRow, 'Credit')
      if (!debit && !credit) {
        issues.push({
          row: lineRow,
          message: 'Each journal line needs a debit or a credit',
        })
        lineFailed = true
        return
      }
      if (debit && credit) {
        issues.push({
          row: lineRow,
          message: 'Enter a debit or a credit, not both',
        })
        lineFailed = true
        return
      }

      const customerRaw = pick(row, 'customer')
      const vendorRaw = pick(row, 'vendor', 'supplier')
      let customerId = ''
      let vendorId = ''
      if (customerRaw) {
        customerId = maps.customers.get(looseKey(customerRaw)) ?? ''
        if (!customerId) {
          issues.push({
            row: lineRow,
            field: 'Customer',
            message: `Customer "${customerRaw}" was not found`,
          })
          lineFailed = true
          return
        }
      }
      if (vendorRaw) {
        vendorId = maps.vendors.get(looseKey(vendorRaw)) ?? ''
        if (!vendorId) {
          issues.push({
            row: lineRow,
            field: 'Vendor',
            message: `Vendor "${vendorRaw}" was not found`,
          })
          lineFailed = true
          return
        }
      }

      const classRaw = pick(row, 'class', 'tracking category') || group.classRaw
      let trackingCategoryId = ''
      if (classRaw) {
        trackingCategoryId = maps.classes.get(looseKey(classRaw)) ?? ''
        if (!trackingCategoryId) {
          issues.push({
            row: lineRow,
            field: 'Class',
            message: `Class "${classRaw}" was not found`,
          })
          lineFailed = true
          return
        }
      }

      if (debit) debitTotal += Number(debit)
      if (credit) creditTotal += Number(credit)

      lines.push({
        accountId,
        debit,
        credit,
        description: pick(row, 'description', 'memo', 'line description'),
        customerId,
        vendorId,
        trackingCategoryId,
      })
    })

    if (lineFailed || lines.length < 2) {
      if (!lineFailed && lines.length < 2) {
        issues.push({
          row: group.startRow,
          message: 'A journal needs at least two lines',
        })
      }
      continue
    }

    if (Math.abs(debitTotal - creditTotal) > 0.0001) {
      issues.push({
        row: group.startRow,
        message: `Journal is not balanced (debits ${debitTotal}, credits ${creditTotal})`,
      })
      continue
    }

    const parsed = manualJournalSchema.safeParse({
      number,
      date,
      memo: group.memo || pick(group.lines[0] ?? {}, 'memo'),
      isAdjusting: false,
      autoReverse: false,
      lines,
    })
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({
          row: group.startRow,
          field: issue.path.join('.') || undefined,
          message: issue.message,
        })
      }
      continue
    }

    valid.push({
      startRow: group.startRow,
      input: parsed.data,
      label: number ?? '(auto)',
      party: group.memo || '—',
      date,
      detail: `${lines.length} lines · ${debitTotal}`,
    })
  }

  const preview = docPreview(groups.length, valid, issues)
  if (options.dryRun) return { ...preview, imported: 0 }

  let imported = 0
  for (const entry of valid) {
    try {
      await journalService.createManual(ctx, entry.input)
      imported += 1
    } catch (error) {
      if (error instanceof AppError) {
        issues.push({ row: entry.startRow, message: error.message })
        continue
      }
      throw error
    }
  }

  return { ...preview, imported, issues: issues.slice(0, 100) }
}

function docPreview(
  total: number,
  valid: { startRow: number; label: string; party: string; date: string; detail: string }[],
  issues: ImportIssue[],
): DocImportPreview {
  return {
    total,
    ready: valid.length,
    skipped: Math.max(0, total - valid.length),
    issues: issues.slice(0, 100),
    sample: valid.slice(0, 10).map((entry) => ({
      row: entry.startRow,
      label: entry.label,
      party: entry.party,
      date: entry.date,
      detail: entry.detail,
    })),
  }
}

export async function importInventoryAdjustments(
  ctx: OrgContext,
  file: DocImportFile,
  options: { dryRun?: boolean } = {},
): Promise<DocImportResult> {
  const rows = await readRows(file)
  const issues: ImportIssue[] = []
  const order = dateOrderFor(ctx.organization.timeZone)
  const maps = await loadMaps(ctx)
  const groups = groupDocumentRows(rows, ['adjustment number', 'number', 'document number'])
  const valid: {
    startRow: number
    input: ReturnType<typeof inventoryAdjustmentSchema.parse>
    label: string
    party: string
    date: string
    detail: string
  }[] = []

  for (const group of groups) {
    const date = dateCell(group.dateRaw, order, issues, group.startRow)
    if (!date) {
      if (!group.dateRaw) issues.push({ row: group.startRow, field: 'Date', message: 'Date is required' })
      continue
    }
    const modeRaw = looseKey(pick(group.lines[0] ?? {}, 'mode') || 'count')
    const mode =
      modeRaw === 'damage' || modeRaw === 'cost' || modeRaw === 'count' ? modeRaw : null
    if (!mode) {
      issues.push({ row: group.startRow, field: 'Mode', message: 'Mode must be count, damage, or cost' })
      continue
    }
    const storeRaw = pick(group.lines[0] ?? {}, 'store') || group.partyRaw
    let storeId = ''
    if (storeRaw) {
      storeId = matchStore(storeRaw, maps.stores) ?? ''
      if (!storeId) {
        issues.push({ row: group.startRow, field: 'Store', message: `Store "${storeRaw}" was not found` })
        continue
      }
    }
    const accountRaw = pick(group.lines[0] ?? {}, 'account')
    let accountId = ''
    if (accountRaw) {
      accountId = matchAccount(accountRaw, maps.accounts) ?? ''
      if (!accountId) {
        issues.push({
          row: group.startRow,
          field: 'Account',
          message: `Account "${accountRaw}" was not found`,
        })
        continue
      }
    }
    const number = group.number.startsWith('__auto_') ? undefined : group.number
    const lines: { itemId: string; countedQuantity: string; unitCost: string | null; description: string }[] = []
    let failed = false
    group.lines.forEach((row, index) => {
      const lineRow = group.lineRows[index] ?? group.startRow
      const itemRaw = pick(row, 'item', 'product')
      const itemId = resolveItemId(itemRaw, maps)
      if (!itemId) {
        issues.push({
          row: lineRow,
          field: 'Item',
          message: itemRaw ? `Item "${itemRaw}" was not found` : 'Item is required',
        })
        failed = true
        return
      }
      const qty = moneyCell(pick(row, 'quantity', 'qty', 'counted'), issues, lineRow, 'Quantity')
      if (!qty && qty !== '0') {
        if (!pick(row, 'quantity', 'qty', 'counted')) {
          issues.push({ row: lineRow, field: 'Quantity', message: 'Quantity is required' })
        }
        failed = true
        return
      }
      const costRaw = pick(row, 'unit cost', 'cost')
      lines.push({
        itemId,
        countedQuantity: qty || '0',
        unitCost: costRaw ? moneyCell(costRaw, issues, lineRow, 'Unit cost') || null : null,
        description: pick(row, 'description'),
      })
    })
    if (failed || lines.length === 0) continue
    const parsed = inventoryAdjustmentSchema.safeParse({
      number,
      date,
      mode,
      storeId,
      accountId,
      reason: pick(group.lines[0] ?? {}, 'reason') || group.reference,
      memo: group.memo,
      lines,
    })
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({ row: group.startRow, field: issue.path.join('.') || undefined, message: issue.message })
      }
      continue
    }
    valid.push({
      startRow: group.startRow,
      input: parsed.data,
      label: number ?? `(auto) ${mode}`,
      party: storeRaw || '—',
      date,
      detail: `${lines.length} line${lines.length === 1 ? '' : 's'}`,
    })
  }

  const preview = docPreview(groups.length, valid, issues)
  if (options.dryRun) return { ...preview, imported: 0 }
  let imported = 0
  for (const entry of valid) {
    try {
      await inventoryService.createAdjustment(ctx, entry.input)
      imported += 1
    } catch (error) {
      if (error instanceof AppError) {
        issues.push({ row: entry.startRow, message: error.message })
        continue
      }
      throw error
    }
  }
  return { ...preview, imported, issues: issues.slice(0, 100) }
}

export async function importStoreTransfers(
  ctx: OrgContext,
  file: DocImportFile,
  options: { dryRun?: boolean } = {},
): Promise<DocImportResult> {
  const rows = await readRows(file)
  const issues: ImportIssue[] = []
  const order = dateOrderFor(ctx.organization.timeZone)
  const maps = await loadMaps(ctx)
  const valid: {
    startRow: number
    input: ReturnType<typeof storeTransferSchema.parse>
    label: string
    party: string
    date: string
    detail: string
  }[] = []

  rows.forEach((row, index) => {
    const lineNumber = index + 2
    const date = dateCell(pick(row, 'date'), order, issues, lineNumber)
    const fromRaw = pick(row, 'from store', 'from')
    const toRaw = pick(row, 'to store', 'to')
    const itemRaw = pick(row, 'item', 'product')
    if (!date && !fromRaw && !toRaw && !itemRaw) return
    if (!date) {
      if (!pick(row, 'date')) issues.push({ row: lineNumber, field: 'Date', message: 'Date is required' })
      return
    }
    const fromStoreId = matchStore(fromRaw, maps.stores)
    const toStoreId = matchStore(toRaw, maps.stores)
    if (!fromStoreId) {
      issues.push({
        row: lineNumber,
        field: 'From store',
        message: fromRaw ? `Store "${fromRaw}" was not found` : 'From store is required',
      })
      return
    }
    if (!toStoreId) {
      issues.push({
        row: lineNumber,
        field: 'To store',
        message: toRaw ? `Store "${toRaw}" was not found` : 'To store is required',
      })
      return
    }
    const itemId = resolveItemId(itemRaw, maps)
    if (!itemId) {
      issues.push({
        row: lineNumber,
        field: 'Item',
        message: itemRaw ? `Item "${itemRaw}" was not found` : 'Item is required',
      })
      return
    }
    const quantity = moneyCell(pick(row, 'quantity', 'qty'), issues, lineNumber, 'Quantity')
    if (!quantity) {
      if (!pick(row, 'quantity', 'qty')) {
        issues.push({ row: lineNumber, field: 'Quantity', message: 'Quantity is required' })
      }
      return
    }
    const parsed = storeTransferSchema.safeParse({
      date,
      fromStoreId,
      toStoreId,
      itemId,
      quantity,
      memo: pick(row, 'memo'),
    })
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({ row: lineNumber, field: issue.path.join('.') || undefined, message: issue.message })
      }
      return
    }
    valid.push({
      startRow: lineNumber,
      input: parsed.data,
      label: itemRaw,
      party: `${fromRaw} → ${toRaw}`,
      date,
      detail: quantity,
    })
  })

  const preview = docPreview(rows.length, valid, issues)
  if (options.dryRun) return { ...preview, imported: 0 }
  let imported = 0
  for (const entry of valid) {
    try {
      await inventoryService.createStoreTransfer(ctx, entry.input)
      imported += 1
    } catch (error) {
      if (error instanceof AppError) {
        issues.push({ row: entry.startRow, message: error.message })
        continue
      }
      throw error
    }
  }
  return { ...preview, imported, issues: issues.slice(0, 100) }
}

export async function importBankTransfers(
  ctx: OrgContext,
  file: DocImportFile,
  options: { dryRun?: boolean } = {},
): Promise<DocImportResult> {
  const rows = await readRows(file)
  const issues: ImportIssue[] = []
  const order = dateOrderFor(ctx.organization.timeZone)
  const maps = await loadMaps(ctx)
  const valid: {
    startRow: number
    input: ReturnType<typeof transferSchema.parse>
    label: string
    party: string
    date: string
    detail: string
  }[] = []

  rows.forEach((row, index) => {
    const lineNumber = index + 2
    const date = dateCell(pick(row, 'date'), order, issues, lineNumber)
    const fromRaw = pick(row, 'from account', 'from')
    const toRaw = pick(row, 'to account', 'to')
    const amount = moneyCell(pick(row, 'amount'), issues, lineNumber, 'Amount')
    if (!date && !fromRaw && !toRaw && !amount) return
    if (!date) {
      if (!pick(row, 'date')) issues.push({ row: lineNumber, field: 'Date', message: 'Date is required' })
      return
    }
    const fromAccountId = matchAccount(fromRaw, maps.accounts)
    const toAccountId = matchAccount(toRaw, maps.accounts)
    if (!fromAccountId) {
      issues.push({
        row: lineNumber,
        field: 'From account',
        message: fromRaw ? `Account "${fromRaw}" was not found` : 'From account is required',
      })
      return
    }
    if (!toAccountId) {
      issues.push({
        row: lineNumber,
        field: 'To account',
        message: toRaw ? `Account "${toRaw}" was not found` : 'To account is required',
      })
      return
    }
    if (!amount) {
      if (!pick(row, 'amount')) issues.push({ row: lineNumber, field: 'Amount', message: 'Amount is required' })
      return
    }
    const parsed = transferSchema.safeParse({
      date,
      fromAccountId,
      toAccountId,
      amount,
      reference: pick(row, 'reference'),
      memo: pick(row, 'memo'),
    })
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({ row: lineNumber, field: issue.path.join('.') || undefined, message: issue.message })
      }
      return
    }
    valid.push({
      startRow: lineNumber,
      input: parsed.data,
      label: amount,
      party: `${fromRaw} → ${toRaw}`,
      date,
      detail: pick(row, 'reference') || '—',
    })
  })

  const preview = docPreview(rows.length, valid, issues)
  if (options.dryRun) return { ...preview, imported: 0 }
  let imported = 0
  for (const entry of valid) {
    try {
      await bankingService.createTransfer(ctx, entry.input)
      imported += 1
    } catch (error) {
      if (error instanceof AppError) {
        issues.push({ row: entry.startRow, message: error.message })
        continue
      }
      throw error
    }
  }
  return { ...preview, imported, issues: issues.slice(0, 100) }
}

export async function importAssemblyBuilds(
  ctx: OrgContext,
  file: DocImportFile,
  options: { dryRun?: boolean } = {},
): Promise<DocImportResult> {
  const rows = await readRows(file)
  const issues: ImportIssue[] = []
  const order = dateOrderFor(ctx.organization.timeZone)
  const maps = await loadMaps(ctx)
  const valid: {
    startRow: number
    input: ReturnType<typeof assemblyBuildSchema.parse>
    label: string
    party: string
    date: string
    detail: string
  }[] = []

  rows.forEach((row, index) => {
    const lineNumber = index + 2
    const date = dateCell(pick(row, 'date'), order, issues, lineNumber)
    const itemRaw = pick(row, 'assembly item', 'item', 'product')
    if (!date && !itemRaw) return
    if (!date) {
      if (!pick(row, 'date')) issues.push({ row: lineNumber, field: 'Date', message: 'Date is required' })
      return
    }
    const itemId = resolveItemId(itemRaw, maps)
    if (!itemId) {
      issues.push({
        row: lineNumber,
        field: 'Assembly item',
        message: itemRaw ? `Item "${itemRaw}" was not found` : 'Assembly item is required',
      })
      return
    }
    const quantity = moneyCell(pick(row, 'quantity', 'qty'), issues, lineNumber, 'Quantity')
    if (!quantity) {
      if (!pick(row, 'quantity', 'qty')) {
        issues.push({ row: lineNumber, field: 'Quantity', message: 'Quantity is required' })
      }
      return
    }
    const storeRaw = pick(row, 'store')
    let storeId = ''
    if (storeRaw) {
      storeId = matchStore(storeRaw, maps.stores) ?? ''
      if (!storeId) {
        issues.push({ row: lineNumber, field: 'Store', message: `Store "${storeRaw}" was not found` })
        return
      }
    }
    const parsed = assemblyBuildSchema.safeParse({
      date,
      itemId,
      quantity,
      storeId,
      memo: pick(row, 'memo'),
    })
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({ row: lineNumber, field: issue.path.join('.') || undefined, message: issue.message })
      }
      return
    }
    valid.push({
      startRow: lineNumber,
      input: parsed.data,
      label: itemRaw,
      party: storeRaw || '—',
      date,
      detail: quantity,
    })
  })

  const preview = docPreview(rows.length, valid, issues)
  if (options.dryRun) return { ...preview, imported: 0 }
  let imported = 0
  for (const entry of valid) {
    try {
      await assemblyBuildService.create(ctx, entry.input)
      imported += 1
    } catch (error) {
      if (error instanceof AppError) {
        issues.push({ row: entry.startRow, message: error.message })
        continue
      }
      throw error
    }
  }
  return { ...preview, imported, issues: issues.slice(0, 100) }
}

export async function importPriceLists(
  ctx: OrgContext,
  file: DocImportFile,
  options: { dryRun?: boolean } = {},
): Promise<DocImportResult> {
  const rows = await readRows(file)
  const issues: ImportIssue[] = []
  const order = dateOrderFor(ctx.organization.timeZone)
  const maps = await loadMaps(ctx)
  const groups = new Map<
    string,
    {
      startRow: number
      name: string
      startsOn: string
      endsOn: string
      lines: { itemId: string; unitPrice: string }[]
    }
  >()

  rows.forEach((row, index) => {
    const lineNumber = index + 2
    const name = pick(row, 'list name', 'name', 'price list')
    const itemRaw = pick(row, 'item', 'product')
    if (!name && !itemRaw) return
    if (!name) {
      issues.push({ row: lineNumber, field: 'List name', message: 'List name is required' })
      return
    }
    const itemId = resolveItemId(itemRaw, maps)
    if (!itemId) {
      issues.push({
        row: lineNumber,
        field: 'Item',
        message: itemRaw ? `Item "${itemRaw}" was not found` : 'Item is required',
      })
      return
    }
    const unitPrice = moneyCell(pick(row, 'unit price', 'price'), issues, lineNumber, 'Unit price')
    if (!unitPrice) {
      if (!pick(row, 'unit price', 'price')) {
        issues.push({ row: lineNumber, field: 'Unit price', message: 'Unit price is required' })
      }
      return
    }
    const key = looseKey(name)
    const existing = groups.get(key)
    const startsOn = dateCell(pick(row, 'starts on', 'start'), order, issues, lineNumber)
    const endsOn = dateCell(pick(row, 'ends on', 'end'), order, issues, lineNumber)
    if (!existing) {
      groups.set(key, {
        startRow: lineNumber,
        name,
        startsOn,
        endsOn,
        lines: [{ itemId, unitPrice }],
      })
    } else {
      existing.lines.push({ itemId, unitPrice })
      if (startsOn) existing.startsOn = startsOn
      if (endsOn) existing.endsOn = endsOn
    }
  })

  const valid = [...groups.values()].map((group) => ({
    startRow: group.startRow,
    input: {
      name: group.name,
      startsOn: group.startsOn || null,
      endsOn: group.endsOn || null,
      lines: group.lines,
    },
    label: group.name,
    party: '—',
    date: group.startsOn || '—',
    detail: `${group.lines.length} item${group.lines.length === 1 ? '' : 's'}`,
  }))

  const preview = docPreview(groups.size, valid, issues)
  if (options.dryRun) return { ...preview, imported: 0 }
  let imported = 0
  for (const entry of valid) {
    try {
      await pricingService.upsertPriceList(ctx, entry.input)
      imported += 1
    } catch (error) {
      if (error instanceof AppError) {
        issues.push({ row: entry.startRow, message: error.message })
        continue
      }
      throw error
    }
  }
  return { ...preview, imported, issues: issues.slice(0, 100) }
}

export async function importDeposits(
  ctx: OrgContext,
  file: DocImportFile,
  options: { dryRun?: boolean } = {},
): Promise<DocImportResult> {
  const rows = await readRows(file)
  const issues: ImportIssue[] = []
  const order = dateOrderFor(ctx.organization.timeZone)
  const maps = await loadMaps(ctx)
  const groups = groupDocumentRows(rows, ['deposit number', 'number', 'document number'])
  const valid: {
    startRow: number
    input: ReturnType<typeof depositSchema.parse>
    label: string
    party: string
    date: string
    detail: string
  }[] = []

  for (const group of groups) {
    const date = dateCell(group.dateRaw, order, issues, group.startRow)
    if (!date) {
      if (!group.dateRaw) issues.push({ row: group.startRow, field: 'Date', message: 'Date is required' })
      continue
    }
    const bankRaw =
      pick(group.lines[0] ?? {}, 'bank account', 'bank') || group.depositAccountRaw || group.partyRaw
    const bankAccountId = matchAccount(bankRaw, maps.accounts)
    if (!bankAccountId) {
      issues.push({
        row: group.startRow,
        field: 'Bank account',
        message: bankRaw ? `Account "${bankRaw}" was not found` : 'Bank account is required',
      })
      continue
    }
    const paymentIds: string[] = []
    const otherLines: { accountId: string; description: string; amount: string }[] = []
    let failed = false
    group.lines.forEach((row, index) => {
      const lineRow = group.lineRows[index] ?? group.startRow
      const paymentsRaw = pick(row, 'payment numbers', 'payments', 'payment')
      if (paymentsRaw) {
        for (const part of paymentsRaw.split(/[,;]/).map((bit) => bit.trim()).filter(Boolean)) {
          const id = maps.undepositedPayments.get(looseKey(part))
          if (!id) {
            issues.push({
              row: lineRow,
              field: 'Payment numbers',
              message: `Undeposited payment "${part}" was not found`,
            })
            failed = true
            continue
          }
          paymentIds.push(id)
        }
      }
      const otherAccountRaw = pick(row, 'other account', 'account')
      const otherAmount = pick(row, 'other amount', 'amount')
      if (otherAccountRaw || otherAmount) {
        const accountId = matchAccount(otherAccountRaw, maps.accounts)
        if (!accountId) {
          issues.push({
            row: lineRow,
            field: 'Other account',
            message: otherAccountRaw
              ? `Account "${otherAccountRaw}" was not found`
              : 'Other account is required',
          })
          failed = true
          return
        }
        const amount = moneyCell(otherAmount, issues, lineRow, 'Other amount')
        if (!amount) {
          failed = true
          return
        }
        otherLines.push({
          accountId,
          description: pick(row, 'other description', 'description'),
          amount,
        })
      }
    })
    if (failed) continue
    if (paymentIds.length === 0 && otherLines.length === 0) {
      issues.push({
        row: group.startRow,
        message: 'A deposit needs payment numbers and/or other account lines',
      })
      continue
    }
    const number = group.number.startsWith('__auto_') ? undefined : group.number
    const parsed = depositSchema.safeParse({
      number,
      date,
      bankAccountId,
      reference: group.reference,
      memo: group.memo,
      paymentIds,
      otherLines,
    })
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({ row: group.startRow, field: issue.path.join('.') || undefined, message: issue.message })
      }
      continue
    }
    valid.push({
      startRow: group.startRow,
      input: parsed.data,
      label: number ?? '(auto)',
      party: bankRaw,
      date,
      detail: `${paymentIds.length} payment(s) · ${otherLines.length} other`,
    })
  }

  const preview = docPreview(groups.length, valid, issues)
  if (options.dryRun) return { ...preview, imported: 0 }
  let imported = 0
  for (const entry of valid) {
    try {
      await bankingService.createDeposit(ctx, entry.input)
      imported += 1
    } catch (error) {
      if (error instanceof AppError) {
        issues.push({ row: entry.startRow, message: error.message })
        continue
      }
      throw error
    }
  }
  return { ...preview, imported, issues: issues.slice(0, 100) }
}

export async function importTimesheets(
  ctx: OrgContext,
  file: DocImportFile,
  options: { dryRun?: boolean } = {},
): Promise<DocImportResult> {
  const rows = await readRows(file)
  const issues: ImportIssue[] = []
  const order = dateOrderFor(ctx.organization.timeZone)
  const maps = await loadMaps(ctx)
  const valid: {
    startRow: number
    input: Parameters<typeof projectTimeService.create>[1]
    label: string
    party: string
    date: string
    detail: string
  }[] = []

  rows.forEach((row, index) => {
    const lineNumber = index + 2
    const date = dateCell(pick(row, 'date', 'work date'), order, issues, lineNumber)
    const projectRaw = pick(row, 'project')
    const hours = moneyCell(pick(row, 'hours'), issues, lineNumber, 'Hours')
    if (!date && !projectRaw && !hours) return
    if (!date) {
      if (!pick(row, 'date', 'work date')) {
        issues.push({ row: lineNumber, field: 'Date', message: 'Date is required' })
      }
      return
    }
    const projectId =
      maps.projectsByNumber.get(looseKey(projectRaw)) ?? maps.projectsByName.get(looseKey(projectRaw))
    if (!projectId) {
      issues.push({
        row: lineNumber,
        field: 'Project',
        message: projectRaw ? `Project "${projectRaw}" was not found` : 'Project is required',
      })
      return
    }
    if (!hours) {
      if (!pick(row, 'hours')) issues.push({ row: lineNumber, field: 'Hours', message: 'Hours are required' })
      return
    }
    const taskRaw = pick(row, 'task')
    let taskId: string | null = null
    if (taskRaw) {
      taskId = maps.projectTasks.get(`${projectId}:${looseKey(taskRaw)}`) ?? null
      if (!taskId) {
        issues.push({ row: lineNumber, field: 'Task', message: `Task "${taskRaw}" was not found` })
        return
      }
    }
    const billableRateRaw = pick(row, 'billable rate', 'rate')
    valid.push({
      startRow: lineNumber,
      input: {
        projectId,
        taskId,
        workDate: date,
        hours,
        description: pick(row, 'description') || null,
        billable: normaliseYes(pick(row, 'billable'), true),
        billableRate: billableRateRaw
          ? moneyCell(billableRateRaw, issues, lineNumber, 'Billable rate') || null
          : null,
      },
      label: hours,
      party: projectRaw,
      date,
      detail: taskRaw || '—',
    })
  })

  const preview = docPreview(rows.length, valid, issues)
  if (options.dryRun) return { ...preview, imported: 0 }
  let imported = 0
  for (const entry of valid) {
    try {
      await projectTimeService.create(ctx, entry.input)
      imported += 1
    } catch (error) {
      if (error instanceof AppError) {
        issues.push({ row: entry.startRow, message: error.message })
        continue
      }
      throw error
    }
  }
  return { ...preview, imported, issues: issues.slice(0, 100) }
}

/** Exported for unit tests — yes/no helper used by employee import. */
export function parseActiveFlag(raw: string): boolean {
  return normaliseYes(raw, true)
}
