import 'server-only'

import { cache } from 'react'
import { unstable_cache } from 'next/cache'

import type { Prisma } from '@prisma/client'

import { toCalendarDate, toDate, today, type CalendarDate } from '@/lib/date'
import { Decimal, ZERO } from '@/lib/money'
import { foldStoreQuantities } from '@/lib/store-stock'
import type {
  InventoryAdjustmentInput,
  StoreTicketInput,
  StoreTransferInput,
} from '@/lib/validation/inventory'
import { onHandByLot } from '@/lib/inventory-lot-serial'
import {
  positionsOf,
  recordMovement,
  restoreMovementsFor,
  reverseMovementsFor,
  stockAgreesWithLedger,
  valuation,
} from '@/server/accounting/inventory'
import { systemAccountId } from '@/server/accounting/chart-of-accounts'
import * as accountService from '@/server/services/account.service'
import * as storeService from '@/server/services/store.service'
import { CLEAR_DELETION, restoreSoftDeletedDocument, softDeleteDocument } from '@/server/accounting/deletion'
import { postJournal } from '@/server/accounting/posting'
import type { DraftLine } from '@/server/accounting/posting'
import { requestMeta, writeAudit } from '@/server/audit'
import type { OrgContext } from '@/server/auth/context'
import { assertStoreAllowed, assertStoreVisible } from '@/server/auth/store-scope'
import { db, type Tx } from '@/server/db'
import type { StockAlertSummary } from '@/lib/stock-alert'
import {
  belowReplenishTrigger,
  capReplenishmentBySource,
  suggestedReplenishmentQty,
} from '@/lib/erp/replenishment'
import { notFound, precondition, validation } from '@/server/errors'
import { assignDocumentNumber, numberTaken } from '@/server/sequences'
import * as approvalService from '@/server/services/approval.service'

/** Stock on hand, valued, with reorder flags. */
export async function stockOnHand(ctx: OrgContext) {
  return valuation(db as unknown as Tx, ctx.orgId)
}

/**
 * Out of stock first, then products that have reached the limit set for ordering.
 *
 * Uses a filtered query (only alert rows, needed columns) instead of full inventory
 * valuation. Results are React-cached per request and Next-cached ~60s per org so
 * the AppShell bell does not re-run the scan on every signed-in navigation.
 */
export function listStockAlerts(ctx: OrgContext): Promise<StockAlertSummary> {
  return cachedStockAlerts(ctx.orgId)
}

/** Bell UI only shows 12; `total` still counts every product. */
const STOCK_ALERT_LIST_LIMIT = 12

// The key carries a version: entries cached under the old key held a bare array.
const cachedStockAlerts = cache((orgId: string) =>
  unstable_cache(() => queryStockAlerts(orgId), ['stock-alerts-v5', orgId], { revalidate: 60 })(),
)

async function queryStockAlerts(orgId: string): Promise<StockAlertSummary> {
  const rows = await db.$queryRaw<
    {
      itemId: string
      name: string
      quantity: string
      unitOfMeasure: string | null
      reorderPoint: string | null
      kind: 'out' | 'limit'
      total: number
    }[]
  >`
    SELECT i.id AS "itemId",
           i.name AS "name",
           COALESCE(t."runningQuantity", 0)::text AS "quantity",
           i."unitOfMeasure" AS "unitOfMeasure",
           i."reorderPoint"::text AS "reorderPoint",
           CASE
             WHEN COALESCE(t."runningQuantity", 0) <= 0 THEN 'out'
             ELSE 'limit'
           END AS "kind",
           -- Window counts run before LIMIT: the full number of matching products.
           (COUNT(*) OVER ())::int AS "total"
      FROM items i
      LEFT JOIN LATERAL (
        SELECT "runningQuantity"
          FROM inventory_transactions
         WHERE "orgId" = ${orgId}
           AND "itemId" = i.id
         ORDER BY sequence DESC
         LIMIT 1
      ) t ON true
     WHERE i."orgId" = ${orgId}
       AND i."deletedAt" IS NULL
       AND i.type IN ('INVENTORY', 'INVENTORY_ASSEMBLY')
       AND (
         COALESCE(t."runningQuantity", 0) <= 0
         OR (
           i."reorderPoint" IS NOT NULL
           AND COALESCE(t."runningQuantity", 0) <= i."reorderPoint"
         )
       )
     ORDER BY CASE WHEN COALESCE(t."runningQuantity", 0) <= 0 THEN 0 ELSE 1 END,
              i.name
     LIMIT ${STOCK_ALERT_LIST_LIMIT}
  `

  return {
    total: rows.length > 0 ? Number(rows[0]!.total) : 0,
    alerts: rows.map((row) => ({
      itemId: row.itemId,
      name: row.name,
      quantity: new Decimal(row.quantity).toFixed(2),
      unitOfMeasure: row.unitOfMeasure,
      reorderPoint: row.reorderPoint ? new Decimal(row.reorderPoint).toFixed(2) : null,
      kind: row.kind,
    })),
  }
}

/** Does the stock ledger agree with the Inventory Asset account? */
export async function agreement(ctx: OrgContext) {
  return stockAgreesWithLedger(db as unknown as Tx, ctx.orgId)
}

/**
 * Phase 24: on-hand quantity split by lot (and serial rows when tracked).
 * Only items with trackLots or trackSerials appear.
 */
export async function stockByLot(ctx: OrgContext) {
  const items = await db.item.findMany({
    where: {
      orgId: ctx.orgId,
      deletedAt: null,
      OR: [{ trackLots: true }, { trackSerials: true }],
    },
    select: {
      id: true,
      name: true,
      sku: true,
      unitOfMeasure: true,
      trackLots: true,
      trackSerials: true,
    },
    orderBy: { name: 'asc' },
  })
  if (items.length === 0) return { items: [] as const }

  const itemIds = items.map((item) => item.id)
  const movements = await db.inventoryTransaction.findMany({
    where: { orgId: ctx.orgId, itemId: { in: itemIds } },
    select: {
      itemId: true,
      lotNumber: true,
      serialNumber: true,
      quantity: true,
    },
  })

  const byItem = new Map<string, typeof movements>()
  for (const row of movements) {
    const list = byItem.get(row.itemId) ?? []
    list.push(row)
    byItem.set(row.itemId, list)
  }

  return {
    items: items.map((item) => {
      const rows = byItem.get(item.id) ?? []
      if (item.trackSerials) {
        const serials = new Map<string, Decimal>()
        for (const row of rows) {
          const serial = row.serialNumber?.trim()
          if (!serial) continue
          serials.set(
            serial,
            (serials.get(serial) ?? new Decimal(0)).plus(row.quantity.toString()),
          )
        }
        return {
          ...item,
          slices: [...serials.entries()]
            .filter(([, qty]) => !qty.isZero())
            .map(([serial, quantity]) => ({
              kind: 'serial' as const,
              lotNumber: null as string | null,
              serialNumber: serial,
              quantity,
            }))
            .sort((a, b) => a.serialNumber.localeCompare(b.serialNumber)),
        }
      }

      const lots = onHandByLot(
        rows.map((row) => ({
          lotNumber: row.lotNumber,
          quantity: row.quantity.toString(),
        })),
      )
      return {
        ...item,
        slices: [...lots.entries()]
          .map(([lot, quantity]) => ({
            kind: 'lot' as const,
            lotNumber: lot || null,
            serialNumber: null as string | null,
            quantity,
          }))
          .sort((a, b) => (a.lotNumber ?? '').localeCompare(b.lotNumber ?? '')),
      }
    }),
  }
}

/** Every movement of one item, oldest first, as a register. */
export async function movementsFor(ctx: OrgContext, itemId: string, limit = 200) {
  const rows = await db.inventoryTransaction.findMany({
    where: { orgId: ctx.orgId, itemId },
    orderBy: { sequence: 'asc' },
    take: limit,
    select: {
      id: true, date: true, createdAt: true, type: true, quantity: true, unitCost: true, value: true,
      runningQuantity: true, runningValue: true, sequence: true,
      journal: { select: { id: true, journalNumber: true } },
    },
  })

  return rows.map((row) => ({
    ...row,
    quantity: new Decimal(row.quantity.toString()),
    unitCost: new Decimal(row.unitCost.toString()),
    value: new Decimal(row.value.toString()),
    runningQuantity: new Decimal(row.runningQuantity.toString()),
    runningValue: new Decimal(row.runningValue.toString()),
  }))
}

export async function listAdjustments(ctx: OrgContext) {
  return db.inventoryAdjustment
    .findMany({
      where: { orgId: ctx.orgId },
      orderBy: [{ date: 'desc' }, { number: 'desc' }],
      take: 100,
      select: {
        id: true, number: true, date: true, createdAt: true, memo: true, reason: true, status: true,
        journalId: true, voidedAt: true, voidReason: true,
        account: { select: { code: true, name: true } },
        journal: { select: { id: true, journalNumber: true } },
        lines: { select: { value: true, quantityChange: true } },
      },
    })
    .then((rows) =>
      rows.map((row) => ({
        ...row,
        totalValue: row.lines.reduce((sum, line) => sum.plus(line.value.toString()), ZERO),
        lineCount: row.lines.length,
      })),
    )
}

export async function getAdjustment(ctx: OrgContext, id: string) {
  const adjustment = await db.inventoryAdjustment.findFirst({
    where: { id, orgId: ctx.orgId },
    select: {
      id: true, number: true, date: true, createdAt: true, memo: true, reason: true, status: true,
      account: { select: { id: true, code: true, name: true } },
      journal: { select: { id: true, journalNumber: true } },
      store: { select: { id: true, name: true } },
      lines: {
        orderBy: { lineNumber: 'asc' },
        select: {
          id: true, lineNumber: true, countedQuantity: true, previousQuantity: true,
          quantityChange: true, unitCost: true, value: true, description: true,
          item: { select: { id: true, name: true, sku: true } },
        },
      },
    },
  })
  if (!adjustment) throw notFound('Adjustment')

  return {
    ...adjustment,
    lines: adjustment.lines.map((line) => ({
      ...line,
      countedQuantity: line.countedQuantity.toString(),
      previousQuantity: line.previousQuantity.toString(),
      quantityChange: line.quantityChange.toString(),
      unitCost: line.unitCost.toString(),
      value: line.value.toString(),
    })),
  }
}

/**
 * Adjust stock to what a count found.
 *
 * The document records what the books said, what the count says, and the
 * difference — so it can be read years later without recomputing history. The
 * difference in value goes to Inventory Shrinkage: stock that has gone missing
 * is an expense, and burying it in cost of goods sold would flatter the margin on
 * everything that actually sold.
 */
/** The expense account a damage adjustment uses when no other account is chosen. */
export async function ensureDamageAccount(ctx: OrgContext): Promise<string> {
  const existing = await db.ledgerAccount.findFirst({
    where: { orgId: ctx.orgId, name: 'Inventory Damage and Loss', isActive: true },
    select: { id: true },
  })
  if (existing) return existing.id

  const codes = await db.ledgerAccount.findMany({
    where: { orgId: ctx.orgId },
    select: { code: true },
  })
  const used = new Set(codes.map((row) => row.code))
  let number = 5300
  while (used.has(String(number))) number += 1

  const account = await accountService.create(ctx, {
    code: String(number),
    name: 'Inventory Damage and Loss',
    description: 'Where the cost goes when damaged stock is written off. A partial loss can instead stay on the item, which raises its cost.',
    type: 'COGS',
    subtype: 'COST_OF_GOODS_SOLD',
    detailType: 'Inventory damage',
  })
  return account.id
}

export async function createAdjustment(ctx: OrgContext, input: InventoryAdjustmentInput) {
  const meta = await requestMeta()
  const mode = input.mode ?? 'count'
  const accountId =
    input.accountId ?? (mode === 'damage' ? await ensureDamageAccount(ctx) : null)
  const office = await storeService.ensureOffice(ctx)

  return db.$transaction(async (tx) => {
    const account = accountId
      ? await tx.ledgerAccount.findFirst({
          where: { id: accountId, orgId: ctx.orgId, isActive: true },
          select: { id: true, name: true, type: true },
        })
      : { id: await systemAccountId(tx, ctx.orgId, 'INVENTORY_SHRINKAGE'), name: '', type: 'COGS' as const }

    if (!account) throw notFound('Account')
    if (account.type !== 'EXPENSE' && account.type !== 'COGS' && account.type !== 'REVENUE') {
      throw validation(
        `"${account.name}" is not a cost of goods sold, expense, or income account, so a stock difference cannot go there.`,
        { accountId: ['Choose a cost of goods sold or expense account, normally Inventory Shrinkage'] },
      )
    }

    const items = await tx.item.findMany({
      where: { id: { in: input.lines.map((line) => line.itemId) }, orgId: ctx.orgId },
      select: { id: true, name: true, type: true, inventoryAccountId: true },
    })
    const byId = new Map(items.map((item) => [item.id, item]))

    for (const line of input.lines) {
      const item = byId.get(line.itemId)
      if (!item) throw notFound('Item')
      if (item.type !== 'INVENTORY') {
        throw validation(`"${item.name}" is not a tracked item, so it has no stock to adjust.`)
      }
      if (!item.inventoryAccountId) {
        throw precondition(`"${item.name}" has no inventory account.`)
      }
    }

    const positions = await positionsOf(tx, ctx.orgId, input.lines.map((line) => line.itemId))
    const stores = await tx.store.findMany({
      where: { orgId: ctx.orgId, isActive: true },
      select: { id: true, isOffice: true },
    })
    const officeId = stores.find((store) => store.isOffice)?.id ?? office?.id ?? null
    const storeId = input.storeId ?? officeId
    if (!storeId || !stores.some((store) => store.id === storeId)) {
      throw validation('Choose a place for this stock. Xafiiska is not the default on this company.')
    }
    const foldOfficeId = officeId ?? storeId

    const shelfGroups = await tx.inventoryTransaction.groupBy({
      by: ['itemId', 'storeId'],
      where: { orgId: ctx.orgId, itemId: { in: input.lines.map((line) => line.itemId) } },
      _sum: { quantity: true },
    })
    const shelf = foldStoreQuantities(
      shelfGroups.map((row) => ({
        itemId: row.itemId,
        storeId: row.storeId,
        quantity: row._sum.quantity?.toString() ?? '0',
      })),
      foldOfficeId,
    )

    const number = await assignDocumentNumber(tx, ctx.orgId, 'INVENTORY_ADJUSTMENT', input.number)
    const clash = await tx.inventoryAdjustment.findFirst({
      where: { orgId: ctx.orgId, number },
      select: { id: true },
    })
    if (clash) throw numberTaken()

    type PlannedLine = {
      itemId: string
      inventoryAccountId: string
      counted: Decimal
      previous: Decimal
      change: Decimal
      unitCost: Decimal
      value: Decimal
      description: string | null
      quantityForMove: Decimal
      valueOverride: Decimal.Value | undefined
      unitCostForMove: Decimal.Value | undefined
    }

    const planned: PlannedLine[] = []
    for (const line of input.lines) {
      const item = byId.get(line.itemId)!
      const position = positions.get(line.itemId)!
      const previous = new Decimal(shelf[line.itemId]?.[storeId] ?? '0')
      const entered = new Decimal(line.countedQuantity)
      const counted = mode === 'damage' ? previous.minus(entered) : mode === 'cost' ? previous : entered
      const change = counted.minus(previous)

      if (mode === 'damage' && !entered.isPositive()) {
        throw validation(`Enter how many of "${item.name}" were damaged or lost.`)
      }
      if (mode === 'cost' && !entered.isPositive()) continue
      if (mode !== 'cost' && change.isZero()) continue

      const unitCostForMove =
        mode === 'count' && change.isPositive()
          ? (line.unitCost ?? (position.averageCost.isZero() ? '0' : position.averageCost))
          : undefined
      const valueOverride = mode === 'damage' ? 0 : mode === 'cost' ? entered : undefined
      const unitCost = new Decimal(
        unitCostForMove ?? (position.averageCost.isZero() ? '0' : position.averageCost.toString()),
      )
      const quantityForMove = mode === 'cost' ? ZERO : change
      const value =
        valueOverride !== undefined
          ? new Decimal(valueOverride)
          : quantityForMove.times(unitCost)

      planned.push({
        itemId: line.itemId,
        inventoryAccountId: item.inventoryAccountId!,
        counted,
        previous,
        change,
        unitCost,
        value,
        description: line.description ?? null,
        quantityForMove,
        valueOverride,
        unitCostForMove,
      })
    }

    if (planned.length === 0) {
      throw validation('Nothing has changed — every count matches what the books already say.')
    }

    const totalValue = planned.reduce((sum, line) => sum.plus(line.value), ZERO)
    const gate = await approvalService.needsApproval(ctx, 'INVENTORY_ADJUSTMENT', totalValue.abs(), tx)
    const holdForApproval = gate.required

    const adjustment = await tx.inventoryAdjustment.create({
      data: {
        orgId: ctx.orgId,
        number,
        date: toDate(input.date),
        accountId: account.id,
        storeId,
        memo: input.memo ?? null,
        reason: input.reason ?? null,
        status: holdForApproval ? 'PENDING_APPROVAL' : 'POSTED',
        createdById: ctx.userId,
        lines: {
          create: planned.map((line, index) => ({
            orgId: ctx.orgId,
            lineNumber: index + 1,
            itemId: line.itemId,
            countedQuantity: line.counted.toFixed(4),
            previousQuantity: line.previous.toFixed(4),
            quantityChange: line.change.toFixed(4),
            unitCost: line.unitCost.toFixed(6),
            value: line.value.toFixed(4),
            description: line.description,
          })),
        },
      },
      select: { id: true, number: true },
    })

    if (holdForApproval) {
      await approvalService.submitRequest(tx, ctx, {
        entityType: 'INVENTORY_ADJUSTMENT',
        entityId: adjustment.id,
        title: `Stock adjustment ${adjustment.number}`,
        href: `/inventory/adjustments/${adjustment.id}`,
        amount: totalValue.abs(),
        currencyCode: ctx.organization.baseCurrency,
        levels: gate.levels,
      })
    } else {
      await postAdjustment(tx, ctx, adjustment.id, {
        mode,
        planned,
        reason: input.reason ?? null,
        date: input.date,
        accountId: account.id,
      })
    }

    await writeAudit(
      tx,
      ctx,
      {
        entity: 'InventoryAdjustment',
        entityId: adjustment.id,
        action: 'CREATE',
        after: {
          number: adjustment.number,
          lines: planned.length,
          value: totalValue.toString(),
          pendingApproval: holdForApproval,
        },
      },
      meta,
    )

    return { id: adjustment.id, number: adjustment.number }
  })
}

type AdjustmentPlannedLine = {
  itemId: string
  inventoryAccountId: string
  change: Decimal
  value: Decimal
  quantityForMove: Decimal
  valueOverride: Decimal.Value | undefined
  unitCostForMove: Decimal.Value | undefined
}

/** Move stock and post the journal for an adjustment waiting on approval. */
export async function postAdjustment(
  tx: Tx,
  ctx: OrgContext,
  id: string,
  precomputed?: {
    mode: 'count' | 'damage' | 'cost'
    planned: AdjustmentPlannedLine[]
    reason: string | null
    date: CalendarDate
    accountId: string
  },
) {
  const adjustment = await tx.inventoryAdjustment.findFirst({
    where: { id, orgId: ctx.orgId },
    select: {
      id: true,
      number: true,
      date: true,
      reason: true,
      accountId: true,
      storeId: true,
      journalId: true,
      status: true,
      lines: {
        orderBy: { lineNumber: 'asc' },
        select: {
          itemId: true,
          quantityChange: true,
          unitCost: true,
          value: true,
          item: { select: { inventoryAccountId: true } },
        },
      },
    },
  })
  if (!adjustment) throw notFound('Adjustment')
  if (adjustment.journalId) throw precondition(`Adjustment ${adjustment.number} is already posted.`)

  const date = precomputed?.date ?? toCalendarDate(adjustment.date)
  const reason = precomputed?.reason ?? adjustment.reason
  const accountId = precomputed?.accountId ?? adjustment.accountId
  const storeId = adjustment.storeId

  const planned: AdjustmentPlannedLine[] =
    precomputed?.planned ??
    adjustment.lines.map((line) => ({
      itemId: line.itemId,
      inventoryAccountId: line.item.inventoryAccountId!,
      change: new Decimal(line.quantityChange.toString()),
      value: new Decimal(line.value.toString()),
      quantityForMove: new Decimal(line.quantityChange.toString()),
      valueOverride: undefined,
      unitCostForMove: line.unitCost.toString(),
    }))

  const stockLines = new Map<string, Decimal>()
  let totalValue = ZERO

  for (const line of planned) {
    const movement = await recordMovement(tx, ctx, {
      itemId: line.itemId,
      date,
      type: 'ADJUSTMENT',
      sourceType: 'INVENTORY_ADJUSTMENT',
      sourceId: adjustment.id,
      storeId,
      quantity: line.quantityForMove,
      unitCost: line.unitCostForMove,
      valueOverride: line.valueOverride,
    })

    stockLines.set(
      line.inventoryAccountId,
      (stockLines.get(line.inventoryAccountId) ?? ZERO).plus(movement.value),
    )
    totalValue = totalValue.plus(movement.value)

    // Keep stored line value in sync with the movement that actually posted.
    await tx.inventoryAdjustmentLine.updateMany({
      where: { adjustmentId: adjustment.id, itemId: line.itemId, orgId: ctx.orgId },
      data: {
        unitCost: movement.unitCost.toFixed(6),
        value: movement.value.toFixed(4),
      },
    })
  }

  const journalLines: DraftLine[] = []
  for (const [inventoryAccountId, value] of stockLines) {
    if (value.isZero()) continue
    journalLines.push(
      value.isPositive()
        ? { accountId: inventoryAccountId, debit: value, description: 'Stock adjustment' }
        : { accountId: inventoryAccountId, credit: value.abs(), description: 'Stock adjustment' },
    )
  }
  if (!totalValue.isZero()) {
    journalLines.push(
      totalValue.isPositive()
        ? { accountId, credit: totalValue, description: reason ?? 'Stock adjustment' }
        : { accountId, debit: totalValue.abs(), description: reason ?? 'Stock adjustment' },
    )
  }

  if (journalLines.length >= 2) {
    const journal = await postJournal(tx, ctx, {
      date,
      memo: `Stock adjustment ${adjustment.number}${reason ? ` — ${reason}` : ''}`,
      sourceType: 'INVENTORY_ADJUSTMENT',
      sourceId: adjustment.id,
      lines: journalLines,
    })

    await tx.inventoryAdjustment.update({
      where: { id: adjustment.id },
      data: { journalId: journal.id, status: 'POSTED' },
    })
    await tx.inventoryTransaction.updateMany({
      where: { orgId: ctx.orgId, sourceId: adjustment.id, journalId: null },
      data: { journalId: journal.id },
    })
  } else {
    await tx.inventoryAdjustment.update({
      where: { id: adjustment.id },
      data: { status: 'POSTED' },
    })
  }

  return { id: adjustment.id, number: adjustment.number }
}

/**
 * Delete a stock adjustment.
 *
 * The count it recorded is undone by appending the opposite movement — the stock
 * ledger's running totals mean a row cannot simply stop counting — and its
 * journal is withdrawn, so the Inventory Asset account and the stock ledger fall
 * by the same amount and still agree.
 *
 * Nothing is physically removed. See `server/accounting/deletion.ts`.
 */
export async function removeAdjustment(ctx: OrgContext, id: string, reason?: string | null) {
  return db.$transaction(async (tx) => {
    const adjustment = await tx.inventoryAdjustment.findFirst({
      where: { id, orgId: ctx.orgId, deletedAt: undefined },
      select: { id: true, number: true, status: true, journalId: true, deletedAt: true },
    })
    if (!adjustment) throw notFound('Adjustment')
    if (adjustment.deletedAt) return { id, number: adjustment.number }

    await reverseMovementsFor(tx, ctx, { sourceId: id })

    return softDeleteDocument(tx, ctx, {
      mark: (stamp) => tx.inventoryAdjustment.update({ where: { id }, data: stamp }),
      entity: 'InventoryAdjustment',
      id,
      number: adjustment.number,
      journalIds: [adjustment.journalId],
      reason,
      before: { status: adjustment.status },
    })
  })
}

/** Put a deleted stock adjustment back into the books and the stock ledger. */
export async function restoreAdjustment(ctx: OrgContext, id: string) {
  return db.$transaction(async (tx) => {
    const adjustment = await tx.inventoryAdjustment.findFirst({
      where: { id, orgId: ctx.orgId, deletedAt: undefined },
      select: { id: true, number: true, journalId: true, deletedAt: true },
    })
    if (!adjustment) throw notFound('Adjustment')
    const href = '/inventory/stock'
    if (!adjustment.deletedAt) return { id, number: adjustment.number, href }

    if (adjustment.journalId) {
      await restoreMovementsFor(tx, ctx, { sourceId: id, journalId: adjustment.journalId })
    }

    await restoreSoftDeletedDocument(tx, ctx, {
      clear: () => tx.inventoryAdjustment.update({ where: { id }, data: CLEAR_DELETION }),
      entity: 'InventoryAdjustment',
      id,
      number: adjustment.number,
      journalIds: [adjustment.journalId],
    })

    return { id, number: adjustment.number, href }
  })
}

/** Items that have fallen to or below their reorder point. */
export async function reorderReport(ctx: OrgContext) {
  const stock = await stockOnHand(ctx)
  return stock.items.filter((item) => item.belowReorder)
}

type TransferTicketOptions = {
  /** AUTO on the transfer form; MANUAL on the ticket form. */
  ticketOrigin?: 'AUTO' | 'MANUAL'
  ticketNumber?: string | null
  takenBy?: string | null
  /** Post an existing DRAFT transfer instead of creating a new row. */
  existingTransferId?: string
}

export async function getStoreTransfer(ctx: OrgContext, id: string) {
  const row = await db.storeTransfer.findFirst({
    where: { id, orgId: ctx.orgId },
    select: {
      id: true,
      number: true,
      date: true,
      quantity: true,
      memo: true,
      status: true,
      fromStore: { select: { id: true, name: true } },
      toStore: { select: { id: true, name: true } },
      item: { select: { id: true, name: true, sku: true } },
    },
  })
  if (!row) throw notFound('Store transfer')
  return { ...row, quantity: row.quantity.toString() }
}

/**
 * Move stock from one store to another.
 *
 * Global quantity and average cost stay the same. Value leaves the source
 * store's inventory account and lands on the destination store's account.
 * A store ticket (TKT-) is always written for the store goods left.
 */
export async function createStoreTransfer(
  ctx: OrgContext,
  input: StoreTransferInput,
  options: TransferTicketOptions = {},
) {
  const meta = await requestMeta()
  return db.$transaction(async (tx) =>
    postStoreTransferInTx(tx, ctx, input, options, meta),
  )
}

type AuditMeta = Awaited<ReturnType<typeof requestMeta>>

async function postStoreTransferInTx(
  tx: Tx,
  ctx: OrgContext,
  input: StoreTransferInput,
  options: TransferTicketOptions,
  meta: AuditMeta,
  /** Quantity already reserved from this store in the same batch (itemId → qty). */
  reserved: Map<string, Decimal> = new Map(),
) {
  const ticketOrigin = options.ticketOrigin ?? 'AUTO'

  if (input.fromStoreId === input.toStoreId) {
    throw validation('Choose a different store to send the stock to.', {
      toStoreId: ['Choose a different store to send the stock to.'],
    })
  }

  assertStoreAllowed(ctx, input.fromStoreId)
  assertStoreAllowed(ctx, input.toStoreId)

  const [fromStore, toStore, item, shelf] = await Promise.all([
    tx.store.findFirst({
      where: { id: input.fromStoreId, orgId: ctx.orgId, isActive: true },
      select: { id: true, name: true, inventoryAccountId: true },
    }),
    tx.store.findFirst({
      where: { id: input.toStoreId, orgId: ctx.orgId, isActive: true },
      select: { id: true, name: true, inventoryAccountId: true },
    }),
    tx.item.findFirst({
      where: { id: input.itemId, orgId: ctx.orgId, deletedAt: null },
      select: { id: true, name: true, type: true },
    }),
    storeService.quantities(ctx),
  ])

  if (!fromStore) throw notFound('From store')
  if (!toStore) throw notFound('To store')
  if (!item) throw notFound('Item')
  if (item.type !== 'INVENTORY') {
    throw precondition(`"${item.name}" is not a tracked item, so it has no stock to move.`)
  }

  const onShelf = new Decimal(shelf.byItem[item.id]?.[fromStore.id] ?? '0')
  const already = reserved.get(item.id) ?? ZERO
  const available = onShelf.minus(already)
  const quantity = new Decimal(input.quantity)
  if (quantity.greaterThan(available)) {
    throw precondition(
      `${fromStore.name} holds ${available.toFixed(2)} of "${item.name}", and this needs ${quantity.toFixed(2)}.`,
    )
  }

  let transfer: { id: string; number: string }
  if (options.existingTransferId) {
    const existing = await tx.storeTransfer.findFirst({
      where: {
        id: options.existingTransferId,
        orgId: ctx.orgId,
        status: 'DRAFT',
        fromStoreId: fromStore.id,
        toStoreId: toStore.id,
        itemId: item.id,
      },
      select: { id: true, number: true },
    })
    if (!existing) throw notFound('Store transfer')
    transfer = existing
  } else {
    const number = await assignDocumentNumber(tx, ctx.orgId, 'STORE_TRANSFER', input.number)
    const clash = await tx.storeTransfer.findFirst({
      where: { orgId: ctx.orgId, number },
      select: { id: true },
    })
    if (clash) throw numberTaken()

    transfer = await tx.storeTransfer.create({
      data: {
        orgId: ctx.orgId,
        number,
        date: toDate(input.date),
        fromStoreId: fromStore.id,
        toStoreId: toStore.id,
        itemId: item.id,
        quantity: quantity.toFixed(4),
        unitCost: '0',
        value: '0',
        memo: input.memo ?? null,
        createdById: ctx.userId,
      },
      select: { id: true, number: true },
    })
  }

  const out = await recordMovement(tx, ctx, {
    itemId: item.id,
    date: input.date,
    type: 'TRANSFER',
    sourceType: 'TRANSFER',
    sourceId: transfer.id,
    quantity: quantity.negated(),
    storeId: fromStore.id,
  })

  await recordMovement(tx, ctx, {
    itemId: item.id,
    date: input.date,
    type: 'TRANSFER',
    sourceType: 'TRANSFER',
    sourceId: transfer.id,
    quantity,
    unitCost: out.unitCost,
    storeId: toStore.id,
  })

  const value = out.value.abs()
  await tx.storeTransfer.update({
    where: { id: transfer.id },
    data: {
      unitCost: out.unitCost.toFixed(6),
      value: value.toFixed(4),
    },
  })

  if (!value.isZero() && fromStore.inventoryAccountId !== toStore.inventoryAccountId) {
    const journal = await postJournal(tx, ctx, {
      date: input.date,
      memo: `Store transfer ${transfer.number}: ${item.name} · ${fromStore.name} → ${toStore.name}`,
      sourceType: 'TRANSFER',
      sourceId: transfer.id,
      lines: [
        {
          accountId: toStore.inventoryAccountId,
          debit: value,
          description: `From ${fromStore.name}`,
        },
        {
          accountId: fromStore.inventoryAccountId,
          credit: value,
          description: `To ${toStore.name}`,
        },
      ],
    })

    await tx.storeTransfer.update({
      where: { id: transfer.id },
      data: { journalId: journal.id },
    })
    await tx.inventoryTransaction.updateMany({
      where: { orgId: ctx.orgId, sourceId: transfer.id, journalId: null },
      data: { journalId: journal.id },
    })
  }

  const ticketNumber = await assignDocumentNumber(
    tx,
    ctx.orgId,
    'STORE_TICKET',
    options.ticketNumber,
  )
  const ticketClash = await tx.storeTicket.findFirst({
    where: { orgId: ctx.orgId, number: ticketNumber },
    select: { id: true },
  })
  if (ticketClash) throw numberTaken()

  const ticket = await tx.storeTicket.create({
    data: {
      orgId: ctx.orgId,
      number: ticketNumber,
      date: toDate(input.date),
      storeId: fromStore.id,
      toStoreId: toStore.id,
      itemId: item.id,
      quantity: quantity.toFixed(4),
      unitCost: out.unitCost.toFixed(6),
      value: value.toFixed(4),
      takenBy: options.takenBy?.trim() || null,
      memo: input.memo ?? null,
      origin: ticketOrigin,
      transferId: transfer.id,
      createdById: ctx.userId,
    },
    select: { id: true, number: true },
  })

  if (options.existingTransferId) {
    await tx.storeTransfer.update({
      where: { id: transfer.id },
      data: { status: 'POSTED' },
    })
  }

  await writeAudit(
    tx,
    ctx,
    {
      entity: 'StoreTransfer',
      entityId: transfer.id,
      action: options.existingTransferId ? 'POST' : 'CREATE',
      after: {
        number: transfer.number,
        ticketNumber: ticket.number,
        itemId: item.id,
        fromStoreId: fromStore.id,
        toStoreId: toStore.id,
        quantity: quantity.toString(),
        value: value.toString(),
      },
    },
    meta,
  )

  reserved.set(item.id, already.plus(quantity))

  return {
    id: transfer.id,
    number: transfer.number,
    ticketId: ticket.id,
    ticketNumber: ticket.number,
  }
}

/**
 * Manual store ticket — one or more items leaving a store for another.
 * Every line gets its own TKT- number; all post in one transaction.
 */
export async function createStoreTicket(ctx: OrgContext, input: StoreTicketInput) {
  const meta = await requestMeta()
  const reserved = new Map<string, Decimal>()

  return db.$transaction(async (tx) => {
    const tickets: { id: string; number: string }[] = []

    for (const [index, line] of input.lines.entries()) {
      const result = await postStoreTransferInTx(
        tx,
        ctx,
        {
          number: '',
          date: input.date,
          fromStoreId: input.storeId,
          toStoreId: input.toStoreId,
          itemId: line.itemId,
          quantity: line.quantity,
          memo: input.memo,
        },
        {
          ticketOrigin: 'MANUAL',
          // First line keeps the number shown on the form; the rest take the next.
          ticketNumber: index === 0 ? input.number : '',
          takenBy: input.takenBy,
        },
        meta,
        reserved,
      )
      tickets.push({ id: result.ticketId, number: result.ticketNumber })
    }

    return {
      id: tickets[0]!.id,
      number: tickets[0]!.number,
      count: tickets.length,
      tickets,
    }
  })
}

/** Recent tickets that left this store — for the store dashboard. */
export async function ticketsForStore(ctx: OrgContext, storeId: string, limit = 20) {
  assertStoreVisible(ctx, storeId)
  const rows = await db.storeTicket.findMany({
    where: { orgId: ctx.orgId, storeId, status: 'POSTED' },
    select: {
      id: true,
      number: true,
      date: true,
      createdAt: true,
      quantity: true,
      unitCost: true,
      value: true,
      takenBy: true,
      origin: true,
      memo: true,
      preparedAt: true,
      createdById: true,
      item: { select: { id: true, name: true, sku: true, unitOfMeasure: true } },
      toStore: { select: { id: true, name: true } },
      salesDocument: { select: { id: true, number: true, type: true } },
      deliveryNote: { select: { id: true, number: true } },
    },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    take: limit,
  })

  const sellerIds = [...new Set(rows.map((row) => row.createdById).filter(Boolean))] as string[]
  const sellers =
    sellerIds.length > 0
      ? await db.user.findMany({
          where: { id: { in: sellerIds } },
          select: { id: true, name: true },
        })
      : []
  const sellerName = new Map(sellers.map((user) => [user.id, user.name]))

  return rows.map((row) => ({
    ...row,
    sellerName: row.createdById ? sellerName.get(row.createdById) ?? null : null,
  }))
}

export type KeeperPickJob = {
  key: string
  deliveryNoteId: string | null
  deliveryNoteNumber: string | null
  salesDocumentId: string
  salesNumber: string
  salesType: string
  salesHref: string
  customerName: string
  sellerName: string | null
  date: CalendarDate
  issuedAt: string
  memo: string | null
  notes: string | null
  itemCount: number
  totalQty: string
  ticketIds: string[]
  lines: {
    ticketId: string
    ticketNumber: string
    itemName: string
    sku: string | null
    unitOfMeasure: string | null
    quantity: string
    printHref: string
  }[]
}

/**
 * Open sale picks for a store keeper — goods sold (often from the office) that
 * still need preparing / handing to the customer from this shelf.
 */
export async function pendingSalePicks(ctx: OrgContext, storeId: string): Promise<KeeperPickJob[]> {
  assertStoreVisible(ctx, storeId)
  const rows = await db.storeTicket.findMany({
    where: {
      orgId: ctx.orgId,
      storeId,
      status: 'POSTED',
      origin: 'SALE',
      preparedAt: null,
      salesDocumentId: { not: null },
    },
    select: {
      id: true,
      number: true,
      date: true,
      createdAt: true,
      quantity: true,
      takenBy: true,
      memo: true,
      createdById: true,
      salesDocumentId: true,
      deliveryNoteId: true,
      item: { select: { name: true, sku: true, unitOfMeasure: true } },
      salesDocument: {
        select: {
          id: true,
          number: true,
          type: true,
          customer: { select: { displayName: true } },
        },
      },
      deliveryNote: {
        select: { id: true, number: true, notes: true, carrier: true },
      },
    },
    orderBy: [{ createdAt: 'desc' }],
    take: 100,
  })

  const sellerIds = [...new Set(rows.map((row) => row.createdById).filter(Boolean))] as string[]
  const sellers =
    sellerIds.length > 0
      ? await db.user.findMany({
          where: { id: { in: sellerIds } },
          select: { id: true, name: true },
        })
      : []
  const sellerName = new Map(sellers.map((user) => [user.id, user.name]))

  const groups = new Map<string, typeof rows>()
  for (const row of rows) {
    const key = row.deliveryNoteId ?? row.salesDocumentId ?? row.id
    const list = groups.get(key) ?? []
    list.push(row)
    groups.set(key, list)
  }

  const jobs: KeeperPickJob[] = []
  for (const [key, list] of groups) {
    const head = list[0]!
    const sale = head.salesDocument
    if (!sale) continue
    const salesHref =
      sale.type === 'SALES_RECEIPT' ? `/sales/sales-receipts/${sale.id}` : `/sales/invoices/${sale.id}`
    const totalQty = list.reduce((sum, row) => sum.plus(row.quantity.toString()), ZERO)

    jobs.push({
      key,
      deliveryNoteId: head.deliveryNote?.id ?? null,
      deliveryNoteNumber: head.deliveryNote?.number ?? null,
      salesDocumentId: sale.id,
      salesNumber: sale.number,
      salesType: sale.type,
      salesHref,
      customerName: head.takenBy ?? sale.customer.displayName,
      sellerName: head.createdById ? sellerName.get(head.createdById) ?? null : null,
      date: toCalendarDate(head.date),
      issuedAt: head.createdAt.toISOString(),
      memo: head.memo,
      notes: head.deliveryNote?.notes ?? head.deliveryNote?.carrier ?? null,
      itemCount: list.length,
      totalQty: totalQty.toFixed(2),
      ticketIds: list.map((row) => row.id),
      lines: list.map((row) => ({
        ticketId: row.id,
        ticketNumber: row.number,
        itemName: row.item.name,
        sku: row.item.sku,
        unitOfMeasure: row.item.unitOfMeasure,
        quantity: new Decimal(row.quantity.toString()).toFixed(2),
        printHref: `/stores/tickets/${row.id}/print`,
      })),
    })
  }

  return jobs
}

/** Store keeper marks sale tickets prepared for the customer. */
export async function markTicketsPrepared(ctx: OrgContext, ticketIds: string[]) {
  const ids = [...new Set(ticketIds)].filter(Boolean)
  if (ids.length === 0) return { count: 0, storeIds: [] as string[] }

  const existing = await db.storeTicket.findMany({
    where: {
      orgId: ctx.orgId,
      id: { in: ids },
      status: 'POSTED',
      origin: 'SALE',
      preparedAt: null,
    },
    select: { id: true, storeId: true },
  })
  if (existing.length === 0) return { count: 0, storeIds: [] as string[] }

  const result = await db.storeTicket.updateMany({
    where: { id: { in: existing.map((row) => row.id) } },
    data: {
      preparedAt: new Date(),
      preparedById: ctx.userId,
    },
  })

  return {
    count: result.count,
    storeIds: [...new Set(existing.map((row) => row.storeId))],
  }
}

export type StoreTicketFilter = 'all' | 'pending' | 'prepared' | 'void'

export async function storeTicketSummary(ctx: OrgContext, storeId?: string) {
  const base = { orgId: ctx.orgId, ...(storeId ? { storeId } : {}) }
  const [active, pending, prepared, voided] = await Promise.all([
    db.storeTicket.count({ where: { ...base, status: 'POSTED' } }),
    db.storeTicket.count({
      where: { ...base, status: 'POSTED', origin: 'SALE', preparedAt: null },
    }),
    db.storeTicket.count({
      where: { ...base, status: 'POSTED', preparedAt: { not: null } },
    }),
    db.storeTicket.count({ where: { ...base, status: 'VOID' } }),
  ])
  return { active, pending, prepared, voided }
}

/** Organisation-wide store ticket register — issue, prepare, void. */
export async function storeTicketList(
  ctx: OrgContext,
  options: {
    storeId?: string
    filter?: StoreTicketFilter
    limit?: number
  } = {},
) {
  const filter = options.filter ?? 'all'
  const where: Prisma.StoreTicketWhereInput = {
    orgId: ctx.orgId,
    ...(options.storeId ? { storeId: options.storeId } : {}),
  }

  if (filter === 'void') {
    where.status = 'VOID'
  } else if (filter === 'pending') {
    where.status = 'POSTED'
    where.origin = 'SALE'
    where.preparedAt = null
  } else if (filter === 'prepared') {
    where.status = 'POSTED'
    where.preparedAt = { not: null }
  } else {
    where.status = 'POSTED'
  }

  return db.storeTicket.findMany({
    where,
    select: {
      id: true,
      number: true,
      date: true,
      createdAt: true,
      quantity: true,
      origin: true,
      status: true,
      preparedAt: true,
      takenBy: true,
      item: { select: { id: true, name: true, sku: true, unitOfMeasure: true } },
      store: { select: { id: true, name: true } },
      salesDocument: { select: { id: true, number: true, type: true } },
      deliveryNote: { select: { id: true, number: true } },
    },
    orderBy: [{ createdAt: 'desc' }],
    take: options.limit ?? 100,
  })
}

/** Phase 41: items at/below reorder for a store with suggested transfer qty. */
export async function replenishmentSuggestions(ctx: OrgContext, toStoreId: string) {
  const [toStore, shelf, stores] = await Promise.all([
    db.store.findFirst({
      where: { id: toStoreId, orgId: ctx.orgId, isActive: true },
      select: { id: true, name: true },
    }),
    storeService.quantities(ctx),
    db.store.findMany({
      where: { orgId: ctx.orgId, isActive: true },
      select: { id: true, name: true, isOffice: true },
      orderBy: [{ isOffice: 'desc' }, { name: 'asc' }],
    }),
  ])
  if (!toStore) throw notFound('Store')

  const fromStore =
    stores.find((row) => row.isOffice && row.id !== toStore.id) ??
    stores.find((row) => row.id !== toStore.id) ??
    null

  const [items, storeLevels] = await Promise.all([
    db.item.findMany({
      where: {
        orgId: ctx.orgId,
        deletedAt: null,
        isActive: true,
        type: { in: ['INVENTORY', 'INVENTORY_ASSEMBLY'] },
        OR: [{ reorderPoint: { not: null } }, { maxQty: { not: null } }],
      },
      select: {
        id: true,
        name: true,
        sku: true,
        unitOfMeasure: true,
        reorderPoint: true,
        maxQty: true,
      },
      orderBy: { name: 'asc' },
      take: 500,
    }),
    db.storeItemLevel.findMany({
      where: { orgId: ctx.orgId, storeId: toStore.id },
      select: { itemId: true, minQty: true, maxQty: true },
    }),
  ])

  const extraLevelItemIds = storeLevels
    .map((row) => row.itemId)
    .filter((id) => !items.some((item) => item.id === id))
  const extraItems =
    extraLevelItemIds.length === 0
      ? []
      : await db.item.findMany({
          where: {
            orgId: ctx.orgId,
            id: { in: extraLevelItemIds },
            deletedAt: null,
            isActive: true,
            type: { in: ['INVENTORY', 'INVENTORY_ASSEMBLY'] },
          },
          select: {
            id: true,
            name: true,
            sku: true,
            unitOfMeasure: true,
            reorderPoint: true,
            maxQty: true,
          },
        })

  const levelsByItem = new Map(storeLevels.map((row) => [row.itemId, row]))
  const catalog = [...items, ...extraItems]
  const fromStoreId = fromStore?.id ?? ''
  const suggestions = catalog
    .map((item) => {
      const level = levelsByItem.get(item.id)
      const onHand = shelf.byItem[item.id]?.[toStore.id] ?? shelf.byItem[item.id]?.[''] ?? '0'
      if (
        !belowReplenishTrigger(onHand, {
          storeMin: level?.minQty?.toString() ?? null,
          itemReorder: item.reorderPoint?.toString() ?? null,
        })
      ) {
        return null
      }
      const sourceOnHand = fromStoreId
        ? (shelf.byItem[item.id]?.[fromStoreId] ?? '0')
        : '0'
      const rawSuggest = suggestedReplenishmentQty(item.reorderPoint, onHand, {
        storeMin: level?.minQty?.toString() ?? null,
        storeMax: level?.maxQty?.toString() ?? null,
        itemMax: item.maxQty?.toString() ?? null,
      })
      const suggestedQty = capReplenishmentBySource(rawSuggest, sourceOnHand)
      if (new Decimal(suggestedQty).lessThanOrEqualTo(0)) return null
      return {
        itemId: item.id,
        name: item.name,
        sku: item.sku,
        unitOfMeasure: item.unitOfMeasure,
        reorderPoint: (level?.minQty ?? item.reorderPoint)?.toString() ?? '0',
        maxQty: (level?.maxQty ?? item.maxQty)?.toString() ?? null,
        onHand,
        sourceOnHand,
        suggestedQty,
      }
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)

  return {
    toStore,
    fromStore,
    suggestions,
  }
}

/** Draft store transfers (no stock movement) from a named source to a destination. */
export async function createDraftTransfersToStore(
  ctx: OrgContext,
  input: {
    fromStoreId: string
    toStoreId: string
    memo: string
    lines: { itemId: string; quantity: string }[]
  },
) {
  if (input.fromStoreId === input.toStoreId) {
    throw validation('Choose a different store to send the stock to.')
  }
  if (input.lines.length === 0) throw validation('Choose at least one line to transfer.')

  const [fromStore, toStore] = await Promise.all([
    db.store.findFirst({
      where: { id: input.fromStoreId, orgId: ctx.orgId, isActive: true },
      select: { id: true, name: true },
    }),
    db.store.findFirst({
      where: { id: input.toStoreId, orgId: ctx.orgId, isActive: true },
      select: { id: true, name: true },
    }),
  ])
  if (!fromStore) throw notFound('From store')
  if (!toStore) throw notFound('To store')

  const date = today(ctx.organization.timeZone)
  const created: { id: string; number: string; itemId: string }[] = []

  await db.$transaction(async (tx) => {
    for (const line of input.lines) {
      const qty = new Decimal(line.quantity || '0')
      if (qty.lessThanOrEqualTo(0)) continue
      const item = await tx.item.findFirst({
        where: { id: line.itemId, orgId: ctx.orgId, deletedAt: null },
        select: { id: true, name: true },
      })
      if (!item) throw notFound('Item')
      const number = await assignDocumentNumber(tx, ctx.orgId, 'STORE_TRANSFER', undefined)
      const transfer = await tx.storeTransfer.create({
        data: {
          orgId: ctx.orgId,
          number,
          date: toDate(date),
          fromStoreId: fromStore.id,
          toStoreId: toStore.id,
          itemId: item.id,
          quantity: qty.toFixed(4),
          unitCost: '0',
          value: '0',
          status: 'DRAFT',
          memo: input.memo,
          createdById: ctx.userId,
        },
        select: { id: true, number: true },
      })
      created.push({ id: transfer.id, number: transfer.number, itemId: item.id })
    }
  })

  return { count: created.length, transfers: created }
}

/** Phase 41: plan draft transfers (status DRAFT, no stock movement). */
export async function createDraftReplenishmentTransfers(
  ctx: OrgContext,
  input: { toStoreId: string; lines: { itemId: string; quantity: string }[] },
) {
  const plan = await replenishmentSuggestions(ctx, input.toStoreId)
  if (!plan.fromStore) throw precondition('Add another store (office/DC) to replenish from.')
  return createDraftTransfersToStore(ctx, {
    fromStoreId: plan.fromStore.id,
    toStoreId: plan.toStore.id,
    memo: `Replenishment draft → ${plan.toStore.name}`,
    lines: input.lines,
  })
}

export async function upsertStoreItemLevel(
  ctx: OrgContext,
  input: { storeId: string; itemId: string; minQty?: string | null; maxQty?: string | null },
) {
  const [store, item] = await Promise.all([
    db.store.findFirst({
      where: { id: input.storeId, orgId: ctx.orgId, isActive: true },
      select: { id: true },
    }),
    db.item.findFirst({
      where: { id: input.itemId, orgId: ctx.orgId, deletedAt: null },
      select: { id: true },
    }),
  ])
  if (!store) throw notFound('Store')
  if (!item) throw notFound('Item')

  const minQty = input.minQty && input.minQty !== '' ? new Decimal(input.minQty) : null
  const maxQty = input.maxQty && input.maxQty !== '' ? new Decimal(input.maxQty) : null
  if (minQty && minQty.lessThan(0)) throw validation('Min qty cannot be negative.')
  if (maxQty && maxQty.lessThan(0)) throw validation('Max qty cannot be negative.')
  if (minQty && maxQty && maxQty.lessThan(minQty)) {
    throw validation('Max qty must be at least the min qty.')
  }

  return db.storeItemLevel.upsert({
    where: { storeId_itemId: { storeId: store.id, itemId: item.id } },
    create: {
      orgId: ctx.orgId,
      storeId: store.id,
      itemId: item.id,
      minQty,
      maxQty,
    },
    update: { minQty, maxQty },
    select: { id: true, storeId: true, itemId: true },
  })
}

/** Draft replenishment transfers waiting to post for a destination store. */
export async function listDraftReplenishmentTransfers(ctx: OrgContext, toStoreId: string) {
  return db.storeTransfer.findMany({
    where: {
      orgId: ctx.orgId,
      toStoreId,
      status: 'DRAFT',
      memo: { startsWith: 'Replenishment draft' },
    },
    select: {
      id: true,
      number: true,
      quantity: true,
      item: { select: { id: true, name: true, sku: true } },
    },
    orderBy: { number: 'asc' },
    take: 200,
  })
}

/** Post DRAFT replenishment transfers for a store (stock movement + store ticket). */
export async function postDraftReplenishmentTransfers(
  ctx: OrgContext,
  input: { toStoreId: string; transferIds?: string[] },
) {
  const where = {
    orgId: ctx.orgId,
    toStoreId: input.toStoreId,
    status: 'DRAFT' as const,
    memo: { startsWith: 'Replenishment draft' },
    ...(input.transferIds?.length ? { id: { in: input.transferIds } } : {}),
  }
  const drafts = await db.storeTransfer.findMany({
    where,
    select: {
      id: true,
      number: true,
      date: true,
      quantity: true,
      memo: true,
      fromStoreId: true,
      toStoreId: true,
      itemId: true,
    },
    orderBy: { number: 'asc' },
  })
  if (drafts.length === 0) throw validation('No draft replenishment transfers to post.')

  const meta = await requestMeta()
  const posted: { id: string; number: string }[] = []

  await db.$transaction(async (tx) => {
    const reserved = new Map<string, Decimal>()
    for (const draft of drafts) {
      const date = toCalendarDate(draft.date)
      const result = await postStoreTransferInTx(
        tx,
        ctx,
        {
          number: draft.number,
          date,
          fromStoreId: draft.fromStoreId,
          toStoreId: draft.toStoreId,
          itemId: draft.itemId,
          quantity: draft.quantity.toString(),
          memo: draft.memo,
        },
        { existingTransferId: draft.id },
        meta,
        reserved,
      )
      posted.push({ id: result.id, number: result.number })
    }
  })

  return { count: posted.length, transfers: posted }
}

export { toCalendarDate, type CalendarDate }
