'use server'

import { z } from 'zod'

import { action } from '@/server/action'
import { calendarDate, cuid, optionalText } from '@/lib/validation/common'
import { requireOrgContext } from '@/server/auth/context'
import * as paymentService from '@/server/services/payment.service'

/**
 * The payment form asks which invoices are outstanding once a customer is
 * chosen. A server action rather than a route handler: it is a one-shot lookup
 * for a form, not a cacheable resource.
 */
export async function openInvoicesForCustomer(customerId: string) {
  // Create and edit both call this when the customer changes.
  const ctx = await requireOrgContext('payment:read')
  if (!ctx.permissions.has('payment:create') && !ctx.permissions.has('payment:update')) {
    return []
  }
  const parsed = z.object({ customerId: cuid }).safeParse({ customerId })
  if (!parsed.success) return []

  const invoices = await paymentService.openInvoicesFor(ctx, parsed.data.customerId)
  return invoices.map((invoice) => ({
    id: invoice.id,
    number: invoice.number,
    date: invoice.date.toISOString(),
    dueDate: invoice.dueDate?.toISOString() ?? null,
    balance: invoice.balance,
    overdue: invoice.overdue,
  }))
}

const paymentSearch = z.object({
  number: optionalText(60),
  date: z.union([calendarDate, z.literal('')]).optional(),
  amount: optionalText(40),
  amountOp: z.enum(['eq', 'gt', 'lt', 'gte', 'lte']).optional(),
})

/** QuickBooks-style Find from the Receive Payment toolbar. */
export const findPayments = action
  .requires('payment:read')
  .input(paymentSearch)
  .handler((ctx, input) =>
    paymentService.find(ctx, {
      number: input.number ?? undefined,
      date: input.date || undefined,
      amount: input.amount ?? undefined,
      amountOp: input.amountOp,
    }),
  )
