import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { ApprovalTrailPanel } from '@/app/(app)/approvals/approval-trail-panel'
import { PageHeader } from '@/components/data/page-header'
import { SalesPaperFrame } from '@/components/sales/paper-width'
import { PaymentForm } from '@/components/sales/payment-form'
import { toCalendarDate, today } from '@/lib/date'
import { requireOrgContext } from '@/server/auth/context'
import { loadFormOptions } from '@/server/services/sales-options'
import * as paymentService from '@/server/services/payment.service'
import { openInvoicesForCustomer } from '../../actions'

export const metadata: Metadata = { title: 'Edit payment' }

export default async function EditPaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const ctx = await requireOrgContext('payment:update')
  const [payment, options, invoices] = await Promise.all([
    paymentService.get(ctx, id).catch(() => null),
    loadFormOptions(ctx),
    paymentService.invoicesForEdit(ctx, id).catch(() => []),
  ])
  if (!payment) notFound()
  if (payment.status === 'VOID') notFound()

  return (
    <SalesPaperFrame>
      <PageHeader title={`Edit payment ${payment.number}`} className="mb-2 pb-2" />

      <PaymentForm
        customers={options.customers}
        depositAccounts={options.depositAccounts}
        discountAccounts={options.discountAccounts}
        today={today(ctx.organization.timeZone)}
        currency={ctx.organization.baseCurrency}
        organizationName={ctx.organization.name}
        customerEmail={payment.customer.email}
        canDelete={ctx.features.allowDocumentDelete && ctx.permissions.has('payment:void')}
        loadOpenInvoices={openInvoicesForCustomer}
        documentNumber={payment.number}
        payment={{
          id: payment.id,
          customerId: payment.customer.id,
          date: toCalendarDate(payment.date),
          amount: payment.amount,
          method: payment.method,
          depositAccountId: payment.depositAccount.id,
          reference: payment.reference,
          memo: payment.memo,
          applications: payment.applications.map((application) => ({
            invoiceId: application.invoice.id,
            amount: application.cashAmount,
            discountAmount: application.discountAmount,
            discountAccountId: application.discountAccountId,
          })),
          invoices: invoices.map((invoice) => ({
            id: invoice.id,
            number: invoice.number,
            date: invoice.date.toISOString(),
            dueDate: invoice.dueDate?.toISOString() ?? null,
            balance: invoice.balance,
            overdue: invoice.overdue,
          })),
        }}
      />
      <ApprovalTrailPanel entityType="CUSTOMER_PAYMENT" entityId={payment.id} />
    </SalesPaperFrame>
  )
}
