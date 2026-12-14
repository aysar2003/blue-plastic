'use client'

import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from 'react'

import { usePropState } from '@/lib/use-prop-state'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  BanIcon,
  BanknoteIcon,
  ChevronDownIcon,
  CopyIcon,
  HistoryIcon,
  MailIcon,
  MoreHorizontalIcon,
  PaperclipIcon,
  PercentIcon,
  PlusIcon,
  PrinterIcon,
  SaveIcon,
  SearchIcon,
  UserSearchIcon,
  WandSparklesIcon,
  XIcon,
} from 'lucide-react'
import { toast } from 'sonner'

import { findPayments } from '@/app/(app)/payments/actions'
import { savePaymentForm } from '@/app/(app)/sales/actions'
import { DeleteMenuItem } from '@/components/data/delete-record'
import { idleState } from '@/components/forms/action-state'
import { EntityPicker } from '@/components/forms/entity-picker'
import { AccountPicker } from '@/components/forms/account-picker'
import { Field, fieldProps } from '@/components/forms/field'
import { LockedNumber } from '@/components/forms/locked-number'
import { useDuplicatePrompt } from '@/components/forms/duplicate-prompt'
import { FormStatus } from '@/components/forms/form-status'
import { SubmitButton } from '@/components/forms/submit-button'
import { DocumentActions } from '@/components/print/document-actions'
import {
  PaymentDiscountDialog,
  type PaymentDiscountDraft,
} from '@/components/sales/payment-discount-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { DateField } from '@/components/ui/date-field'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import type { AccountPickerOption } from '@/lib/account-options'
import { NativeSelect } from '@/components/ui/native-select'
import { formatDate, toCalendarDate } from '@/lib/date'
import { formatMoney, parseMoneyInput, ZERO } from '@/lib/money'
import { allocatePaymentToInvoices, sortInvoicesForAllocation } from '@/lib/payment-allocate'
import { PAYMENT_METHOD_LABELS } from '@/lib/sales-types'
import { cn } from '@/lib/utils'

type OpenInvoice = {
  id: string
  number: string
  date: string
  dueDate: string | null
  balance: string
  overdue?: boolean
}
type Option = { id: string; label: string }

function orderedInvoices(rows: OpenInvoice[]): OpenInvoice[] {
  return sortInvoicesForAllocation(rows.map((row) => ({ ...row, overdue: Boolean(row.overdue) })))
}

export type PaymentFormValues = {
  /** Absent when this seed is a Copy of another payment. */
  id?: string
  customerId: string
  date: string
  amount: string
  method: string
  depositAccountId: string
  reference: string | null
  memo: string | null
  applications: {
    invoiceId: string
    /** Cash applied (not including discount). */
    amount: string
    discountAmount?: string
    discountAccountId?: string | null
  }[]
  invoices: OpenInvoice[]
}

/**
 * Recording money received — or editing a payment already on the books.
 *
 * Two ways: type the amount and leave Apply empty, and the payment settles
 * overdue invoices first then the oldest remaining ones; or fill Apply yourself
 * for specific papers. Leftover after every open invoice stays as a credit.
 *
 * Amount received may be 0.00 when you only apply a QuickBooks-style discount
 * against an expense / sales-discount account (Discount and Credits).
 */
export function PaymentForm({
  customers,
  depositAccounts,
  discountAccounts,
  today,
  currency,
  organizationName,
  loadOpenInvoices,
  initialCustomerId,
  documentNumber,
  payment,
  copiedFromNumber,
  customerEmail,
  canDelete = false,
}: {
  customers: Option[]
  depositAccounts: AccountPickerOption[]
  discountAccounts: AccountPickerOption[]
  today: string
  currency: string
  organizationName: string
  loadOpenInvoices: (customerId: string) => Promise<OpenInvoice[]>
  initialCustomerId?: string
  documentNumber: string
  payment?: PaymentFormValues
  /** Source number when this form was opened via Copy. */
  copiedFromNumber?: string
  customerEmail?: string | null
  canDelete?: boolean
}) {
  const router = useRouter()
  const [state, formAction] = useActionState(savePaymentForm, idleState)
  const { acknowledge, formRef, beforeSubmit } = useDuplicatePrompt(state)
  const editing = Boolean(payment?.id)
  const customerFieldRef = useRef<HTMLDivElement>(null)
  const [ribbonTab, setRibbonTab] = useState<'main' | 'reports'>('main')
  const [lookupOpen, setLookupOpen] = useState(false)

  const [number, setNumber] = usePropState(documentNumber)
  const [customerId, setCustomerId] = useState(payment?.customerId ?? initialCustomerId ?? '')
  const [date, setDate] = useState(payment?.date ?? today)
  const [amount, setAmount] = useState(payment?.amount ?? '')
  const [method, setMethod] = useState(payment?.method ?? 'BANK_TRANSFER')
  const [depositAccountId, setDepositAccountId] = useState(
    payment?.depositAccountId ?? depositAccounts[0]?.id ?? '',
  )
  const [reference, setReference] = useState(payment?.reference ?? '')
  const [memo, setMemo] = useState(payment?.memo ?? '')

  const [invoices, setInvoices] = useState<OpenInvoice[]>(() => orderedInvoices(payment?.invoices ?? []))
  const [applied, setApplied] = useState<Record<string, string>>(() => {
    if (!payment) return {}
    return Object.fromEntries(payment.applications.map((row) => [row.invoiceId, row.amount]))
  })
  const [discounts, setDiscounts] = useState<Record<string, PaymentDiscountDraft>>(() => {
    if (!payment) return {}
    return Object.fromEntries(
      payment.applications
        .filter((row) => (parseMoneyInput(row.discountAmount ?? '0') ?? ZERO).greaterThan(0))
        .map((row) => [
          row.invoiceId,
          { amount: row.discountAmount ?? '', accountId: row.discountAccountId ?? '' },
        ]),
    )
  })
  const [discountInvoiceId, setDiscountInvoiceId] = useState<string | null>(null)
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null)
  const [isLoading, startLoading] = useTransition()
  const handled = useRef(false)

  const customerLabel =
    customers.find((row) => row.id === customerId)?.label ?? 'Customer'

  const urlCustomer = payment ? null : (initialCustomerId ?? '')
  const [trackedUrlCustomer, setTrackedUrlCustomer] = useState(urlCustomer)
  if (urlCustomer !== null && urlCustomer !== trackedUrlCustomer) {
    setTrackedUrlCustomer(urlCustomer)
    setCustomerId(urlCustomer)
    setApplied({})
    setDiscounts({})
    if (!urlCustomer) setInvoices([])
  }

  useEffect(() => {
    if (state.status === 'success' && !handled.current) {
      handled.current = true
      toast.success(state.message ?? (editing ? 'Saved.' : 'Recorded.'))
      router.push(payment?.id ? `/payments/${payment.id}` : '/payments')
      router.refresh()
    }
    if (state.status !== 'success') handled.current = false
  }, [state, router, editing, payment])

  /**
   * Choosing a customer fetches what they still owe. Done in the handler rather
   * than an effect: it is a response to an action, not a synchronisation.
   */
  const chooseCustomer = (id: string) => {
    setCustomerId(id)
    setApplied({})
    setDiscounts({})
    setDiscountInvoiceId(null)
    if (!id) {
      setInvoices([])
      return
    }
    startLoading(async () => setInvoices(orderedInvoices(await loadOpenInvoices(id))))
  }

  useEffect(() => {
    if (payment || !initialCustomerId) return
    let cancel = false
    startLoading(async () => {
      const rows = await loadOpenInvoices(initialCustomerId)
      if (!cancel) setInvoices(orderedInvoices(rows))
    })
    return () => {
      cancel = true
    }
  }, [payment, initialCustomerId, loadOpenInvoices])

  const suggested = useMemo(
    () =>
      allocatePaymentToInvoices(parseMoneyInput(amount) ?? ZERO, invoices).reduce<Record<string, string>>(
        (next, row) => {
          next[row.invoiceId] = row.amount
          return next
        },
        {},
      ),
    [amount, invoices],
  )

  const totals = useMemo(() => {
    const received = parseMoneyInput(amount) ?? ZERO
    const cashManual = Object.values(applied).reduce(
      (sum, value) => sum.plus(parseMoneyInput(value) ?? ZERO),
      ZERO,
    )
    const discountTotal = Object.values(discounts).reduce(
      (sum, row) => sum.plus(parseMoneyInput(row.amount) ?? ZERO),
      ZERO,
    )
    const usingAuto = cashManual.isZero() && received.greaterThan(0)
    const cashPreview = usingAuto
      ? Object.values(suggested).reduce((sum, value) => sum.plus(value), ZERO)
      : cashManual
    return {
      received,
      cashApplied: cashPreview,
      discountTotal,
      appliedTotal: cashPreview.plus(discountTotal),
      unapplied: received.minus(cashPreview),
      usingAuto,
    }
  }, [amount, applied, discounts, suggested])

  const autoApply = () => {
    setApplied(suggested)
  }

  const discountInvoice = discountInvoiceId
    ? invoices.find((invoice) => invoice.id === discountInvoiceId)
    : null

  const payloadInput = useRef<HTMLInputElement>(null)
  const payloadFor = () => {
    const invoiceIds = new Set([
      ...Object.keys(applied),
      ...Object.keys(discounts),
    ])
    const applications = [...invoiceIds]
      .map((invoiceId) => {
        const cash = parseMoneyInput(applied[invoiceId] ?? '') ?? ZERO
        const discount = parseMoneyInput(discounts[invoiceId]?.amount ?? '') ?? ZERO
        if (!cash.greaterThan(0) && !discount.greaterThan(0)) return null
        return {
          invoiceId,
          amount: cash.greaterThan(0) ? (applied[invoiceId] ?? '0') : '0',
          discountAmount: discount.greaterThan(0) ? discounts[invoiceId]?.amount ?? '0' : '0',
          discountAccountId: discount.greaterThan(0) ? discounts[invoiceId]?.accountId || null : null,
        }
      })
      .filter((row): row is NonNullable<typeof row> => row !== null)

    return JSON.stringify({
      ...(payment?.id ? { id: payment.id } : {}),
      number,
      customerId,
      date,
      amount: amount === '' ? '0' : amount,
      method,
      depositAccountId,
      reference,
      memo,
      acknowledgeDuplicate: acknowledge.current,
      applications,
    })
  }

  const overApplied = totals.unapplied.isNegative()
  const canSave =
    customerId !== '' &&
    !overApplied &&
    (totals.received.greaterThan(0) || totals.discountTotal.greaterThan(0))

  const openDiscountFor = (invoiceId?: string | null) => {
    const target =
      invoiceId ??
      selectedInvoiceId ??
      invoices.find((row) => (parseMoneyInput(applied[row.id] ?? '') ?? ZERO).greaterThan(0))?.id ??
      invoices[0]?.id
    if (!target) {
      toast.message('Choose a customer with an open invoice first.')
      return
    }
    setSelectedInvoiceId(target)
    setDiscountInvoiceId(target)
  }

  return (
    <form
      ref={formRef}
      action={formAction}
      className="space-y-2"
      onSubmit={() => {
        beforeSubmit()
        if (payloadInput.current) payloadInput.current.value = payloadFor()
      }}
    >
      <input ref={payloadInput} type="hidden" name="payload" defaultValue={payloadFor()} />

      <PaymentRibbon
        tab={ribbonTab}
        onTabChange={setRibbonTab}
        canSave={canSave}
        editing={editing}
        paymentId={payment?.id}
        paymentNumber={number}
        organizationName={organizationName}
        customerName={customerLabel}
        customerEmail={customerEmail}
        currency={currency}
        amount={amount === '' ? '0' : amount}
        date={date}
        canDelete={canDelete}
        canAutoApply={invoices.length > 0 && totals.received.greaterThan(0)}
        canDiscount={invoices.length > 0}
        onPrint={() => {
          if (payment?.id) router.push(`/payments/${payment.id}`)
          else window.print()
        }}
        onNew={() => router.push('/payments/new')}
        onAutoApply={autoApply}
        onDiscount={() => openDiscountFor()}
        onLookupCustomer={() => {
          setLookupOpen(true)
        }}
        onFocusCustomer={() => {
          customerFieldRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          const input = customerFieldRef.current?.querySelector('input')
          input?.focus()
        }}
      />
      <CustomerInvoiceLookup
        open={lookupOpen}
        onOpenChange={setLookupOpen}
        customers={customers}
        invoices={invoices}
        currency={currency}
        onPickCustomer={(id) => {
          chooseCustomer(id)
          setLookupOpen(false)
        }}
        onPickInvoice={(invoiceId) => {
          setSelectedInvoiceId(invoiceId)
          setLookupOpen(false)
          toast.message('Invoice selected — use Apply or Discount and Credits.')
        }}
      />
      {copiedFromNumber && !payment?.id ? (
        <p className="rounded-md border border-primary/20 bg-primary/5 px-3 py-2 text-sm text-muted-foreground print:hidden">
          Copy of <span className="font-medium text-foreground">{copiedFromNumber}</span>. Saving
          creates a new payment with a new number. Open invoices are reloaded for this customer.
        </p>
      ) : null}

      <Card>
        <CardContent className="space-y-3 p-3 sm:p-4">
          <FormStatus state={state} />

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <LockedNumber
              label="Payment number"
              value={number}
              onChange={setNumber}
              error={state.fieldErrors?.number}
            />

            <div ref={customerFieldRef}>
              <Field name="customerId" label="Customer" required error={state.fieldErrors?.customerId}>
                <EntityPicker
                  id="customerId"
                  kind="customer"
                  options={customers}
                  value={customerId || null}
                  onChange={(next) => chooseCustomer(next ?? '')}
                  placeholder="Search or add a customer"
                  required
                  error={state.fieldErrors?.customerId}
                />
              </Field>
            </div>

            <Field name="date" label="Date" required error={state.fieldErrors?.date}>
              <DateField
                id="date"
                value={date}
                onChange={setDate}
                today={today}
                required
                aria-invalid={state.fieldErrors?.date ? true : undefined}
              />
            </Field>

            <Field
              name="amount"
              label={`Amount received (${currency})`}
              hint="May be 0.00 when you only apply a discount."
              error={state.fieldErrors?.amount}
            >
              <Input
                {...fieldProps('amount', state.fieldErrors?.amount)}
                inputMode="decimal"
                className="tabular"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0.00"
              />
            </Field>

            <Field name="method" label="Method" error={state.fieldErrors?.method}>
              <NativeSelect
                {...fieldProps('method', state.fieldErrors?.method)}
                value={method}
                onChange={(event) => setMethod(event.target.value)}
              >
                {Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </NativeSelect>
            </Field>

            <Field
              name="depositAccountId"
              label="Deposit to"
              hint="Undeposited Funds if it is in hand but not yet banked."
              required
              error={state.fieldErrors?.depositAccountId}
            >
              <AccountPicker
                id="depositAccountId"
                name="depositAccountId"
                options={depositAccounts}
                value={depositAccountId || null}
                onChange={(next) => setDepositAccountId(next ?? '')}
                required
                error={state.fieldErrors?.depositAccountId}
              />
            </Field>

            <Field name="reference" label="Reference" error={state.fieldErrors?.reference}>
              <Input
                {...fieldProps('reference', state.fieldErrors?.reference)}
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder="Cheque or transfer number"
              />
            </Field>

            <Field name="memo" label="Note" error={state.fieldErrors?.memo}>
              <Input
                {...fieldProps('memo', state.fieldErrors?.memo)}
                value={memo}
                onChange={(event) => setMemo(event.target.value)}
              />
            </Field>
          </div>
        </CardContent>
      </Card>

      {customerId ? (
        <Card className="overflow-hidden p-0">
          <div className="panel-head">
            <span className="text-sm font-semibold">Outstanding invoices</span>
            <span className="text-xs text-muted-foreground">
              Select a row, then use Auto Apply or Discount and Credits on the toolbar
            </span>
          </div>

          {isLoading ? (
            <p className="p-6 text-sm text-muted-foreground">Loading…</p>
          ) : invoices.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              Nothing outstanding. The payment reduces the customer balance and sits as a credit until an
              invoice is raised.
            </p>
          ) : (
            <>
              <p className="border-b px-3 py-2 text-xs text-muted-foreground">
                Leave Apply empty to settle overdue invoices first, then the oldest remaining ones. Use
                Discount and Credits to write off a balance to an expense account — amount received may
                stay 0.00.
              </p>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">Invoice</th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">Due</th>
                    <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">Outstanding</th>
                    <th className="w-36 px-3 py-2 text-right text-xs font-medium text-muted-foreground">Apply</th>
                    <th className="w-28 px-3 py-2 text-right text-xs font-medium text-muted-foreground">Discount</th>
                    <th className="w-10 px-2 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((invoice) => {
                    const discountAmt = parseMoneyInput(discounts[invoice.id]?.amount ?? '') ?? ZERO
                    return (
                      <tr
                        key={invoice.id}
                        className={cn(
                          'border-b last:border-0 cursor-pointer',
                          selectedInvoiceId === invoice.id || discountInvoiceId === invoice.id
                            ? 'bg-muted/50'
                            : 'hover:bg-muted/30',
                        )}
                        onClick={() => setSelectedInvoiceId(invoice.id)}
                      >
                        <td className="tabular px-3 py-2 font-medium">{invoice.number}</td>
                        <td className="tabular px-3 py-2 text-muted-foreground">
                          {invoice.dueDate ? formatDate(toCalendarDate(new Date(invoice.dueDate))) : '—'}
                          {invoice.overdue ? (
                            <span className="ml-2 text-[0.7rem] font-semibold uppercase tracking-wide text-warning">
                              Overdue
                            </span>
                          ) : null}
                        </td>
                        <td className="tabular px-3 py-2 text-right">
                          {formatMoney(invoice.balance, currency)}
                        </td>
                        <td className="px-2 py-1.5" onClick={(event) => event.stopPropagation()}>
                          <Input
                            aria-label={`Apply to ${invoice.number}`}
                            inputMode="decimal"
                            className="tabular text-right"
                            value={applied[invoice.id] ?? ''}
                            placeholder={totals.usingAuto ? (suggested[invoice.id] ?? '') : ''}
                            onChange={(event) =>
                              setApplied((current) => ({ ...current, [invoice.id]: event.target.value }))
                            }
                          />
                        </td>
                        <td className="tabular px-3 py-2 text-right text-muted-foreground">
                          {discountAmt.greaterThan(0) ? formatMoney(discountAmt, currency) : '—'}
                        </td>
                        <td className="px-1 py-1.5" onClick={(event) => event.stopPropagation()}>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0"
                            title="Discount and Credits"
                            aria-label={`Discount and Credits for ${invoice.number}`}
                            onClick={() => {
                              setSelectedInvoiceId(invoice.id)
                              setDiscountInvoiceId(invoice.id)
                            }}
                          >
                            <PercentIcon className="h-4 w-4" />
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </>
          )}

          <div className="flex flex-wrap justify-end gap-8 border-t p-3 text-sm">
            <span>
              <span className="text-muted-foreground">Applied </span>
              <span className="tabular font-medium">{formatMoney(totals.cashApplied, currency)}</span>
            </span>
            <span>
              <span className="text-muted-foreground">Discount and Credits </span>
              <span className="tabular font-medium">{formatMoney(totals.discountTotal, currency)}</span>
            </span>
            <span className={overApplied ? 'text-destructive' : ''}>
              <span className={overApplied ? '' : 'text-muted-foreground'}>
                {overApplied ? 'Over-applied by ' : 'Unapplied '}
              </span>
              <span className="tabular font-medium">
                {formatMoney(totals.unapplied.abs(), currency)}
              </span>
            </span>
          </div>
        </Card>
      ) : null}

      {discountInvoice ? (
        <PaymentDiscountDialog
          open={Boolean(discountInvoiceId)}
          onOpenChange={(open) => {
            if (!open) setDiscountInvoiceId(null)
          }}
          invoiceNumber={discountInvoice.number}
          amountDue={discountInvoice.balance}
          currency={currency}
          discountAccounts={discountAccounts}
          value={discounts[discountInvoice.id] ?? { amount: '', accountId: '' }}
          onSave={(next) => {
            setDiscounts((current) => {
              const copy = { ...current }
              if (!(parseMoneyInput(next.amount) ?? ZERO).greaterThan(0)) {
                delete copy[discountInvoice.id]
              } else {
                copy[discountInvoice.id] = next
              }
              return copy
            })
          }}
        />
      ) : null}

      <div className="flex items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => router.push(payment?.id ? `/payments/${payment.id}` : '/payments')}
        >
          Cancel
        </Button>
        <SubmitButton disabled={!canSave} pendingLabel={editing ? 'Saving…' : 'Recording…'}>
          {editing ? 'Save payment' : 'Record payment'}
        </SubmitButton>
      </div>
    </form>
  )
}

const AMOUNT_OPS = [
  { value: 'eq', label: '=' },
  { value: 'gt', label: '>' },
  { value: 'lt', label: '<' },
  { value: 'gte', label: '≥' },
  { value: 'lte', label: '≤' },
] as const

function ToolbarDivider() {
  return <div className="mx-0.5 hidden h-10 w-px bg-border sm:block" aria-hidden />
}

function RibbonAction({
  label,
  title,
  disabled,
  onClick,
  children,
}: {
  label: string
  title?: string
  disabled?: boolean
  onClick?: () => void
  children: ReactNode
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={disabled}
      title={title ?? label}
      onClick={onClick}
      className="h-auto min-w-[4.25rem] flex-col gap-1 px-2 py-1.5 text-[0.7rem] font-medium text-muted-foreground hover:text-foreground"
    >
      <span className="flex size-8 items-center justify-center rounded-lg border border-transparent bg-slate-50 text-foreground shadow-sm [&_svg]:size-4">
        {children}
      </span>
      {label}
    </Button>
  )
}

/** Modern QuickBooks-style Receive Payment ribbon. */
function PaymentRibbon({
  tab,
  onTabChange,
  canSave,
  editing,
  paymentId,
  paymentNumber,
  organizationName,
  customerName,
  customerEmail,
  currency,
  amount,
  date,
  canDelete,
  canAutoApply,
  canDiscount,
  onPrint,
  onNew,
  onAutoApply,
  onDiscount,
  onLookupCustomer,
  onFocusCustomer,
}: {
  tab: 'main' | 'reports'
  onTabChange: (tab: 'main' | 'reports') => void
  canSave: boolean
  editing: boolean
  paymentId?: string
  paymentNumber: string
  organizationName: string
  customerName: string
  customerEmail?: string | null
  currency: string
  amount: string
  date: string
  canDelete: boolean
  canAutoApply: boolean
  canDiscount: boolean
  onPrint: () => void
  onNew: () => void
  onAutoApply: () => void
  onDiscount: () => void
  onLookupCustomer: () => void
  onFocusCustomer: () => void
}) {
  const router = useRouter()

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-background print:hidden">
      <div className="flex flex-wrap items-end gap-1 border-b bg-slate-50/80 px-2 pt-1.5">
        {(
          [
            { id: 'main' as const, label: 'Main' },
            { id: 'reports' as const, label: 'Reports' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onTabChange(item.id)}
            className={cn(
              'rounded-t-md px-3 py-1.5 text-sm font-medium transition-colors',
              tab === item.id
                ? 'bg-background text-foreground shadow-[0_-1px_0_0_var(--background)]'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
          </button>
        ))}
        <div className="ml-auto px-2 pb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          Customer Payment
        </div>
      </div>

      {tab === 'reports' ? (
        <div className="flex flex-wrap items-center gap-2 p-3">
          <Button asChild type="button" variant="outline" size="sm">
            <Link href="/reports/payments-received?period=all-dates">Payments received</Link>
          </Button>
          <Button asChild type="button" variant="outline" size="sm">
            <Link href="/payments">Payment list</Link>
          </Button>
          <Button asChild type="button" variant="outline" size="sm">
            <Link href="/reports/statements/customer">Customer statement</Link>
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-0.5 p-1.5">
          <PaymentFinder currency={currency} />
          <ToolbarDivider />
          <RibbonAction label="New" onClick={onNew}>
            <PlusIcon />
          </RibbonAction>
          {paymentId && canDelete ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-auto min-w-[4.25rem] flex-col gap-1 px-2 py-1.5 text-[0.7rem] font-medium text-muted-foreground hover:text-foreground"
                >
                  <span className="flex size-8 items-center justify-center rounded-lg border border-transparent bg-slate-50 text-destructive shadow-sm [&_svg]:size-4">
                    <XIcon />
                  </span>
                  Delete
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DeleteMenuItem
                  kind="customer-payment"
                  id={paymentId}
                  number={paymentNumber}
                  redirectTo="/payments"
                />
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <RibbonAction label="Delete" disabled title="Save the payment before deleting">
              <XIcon />
            </RibbonAction>
          )}
          <ToolbarDivider />
          <RibbonAction label="Print" onClick={onPrint}>
            <PrinterIcon />
          </RibbonAction>
          {paymentId ? (
            <div className="[&>div]:flex [&>div]:flex-col [&>div>button]:h-auto [&>div>button]:min-w-[4.25rem] [&>div>button]:flex-col [&>div>button]:gap-1 [&>div>button]:border-0 [&>div>button]:bg-transparent [&>div>button]:px-2 [&>div>button]:py-1.5 [&>div>button]:text-[0.7rem] [&>div>button]:font-medium [&>div>button]:text-muted-foreground [&>div>button]:shadow-none hover:[&>div>button]:bg-accent hover:[&>div>button]:text-foreground [&_svg]:size-4">
              <DocumentActions
                emailOnly
                paper="payment receipt"
                defaultTo={customerEmail ?? ''}
                defaultSubject={`Payment ${paymentNumber} — ${organizationName}`}
                defaultBody={[
                  `Payment ${paymentNumber}`,
                  `Customer: ${customerName}`,
                  `Date: ${date}`,
                  `Amount: ${formatMoney(amount, currency)}`,
                  '',
                  `From ${organizationName}`,
                ].join('\n')}
                canEmail
              />
            </div>
          ) : (
            <RibbonAction label="Email" disabled title="Save the payment before emailing">
              <MailIcon />
            </RibbonAction>
          )}
          <RibbonAction
            label="Attach"
            disabled
            title="File attach is available on invoices and bills"
          >
            <PaperclipIcon />
          </RibbonAction>
          <ToolbarDivider />
          <RibbonAction
            label="Look up"
            title="Look up customer / invoice"
            onClick={onLookupCustomer}
          >
            <UserSearchIcon />
          </RibbonAction>
          <RibbonAction
            label="Auto Apply"
            title="Apply overdue invoices first"
            disabled={!canAutoApply}
            onClick={onAutoApply}
          >
            <WandSparklesIcon />
          </RibbonAction>
          <RibbonAction
            label="Discount"
            title="Discounts and Credits"
            disabled={!canDiscount}
            onClick={onDiscount}
          >
            <PercentIcon />
          </RibbonAction>
          <RibbonAction
            label="Bounced"
            title="Record bounced check — not available yet"
            disabled
          >
            <BanIcon />
          </RibbonAction>
          <ToolbarDivider />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-auto min-w-[4.25rem] flex-col gap-1 px-2 py-1.5 text-[0.7rem] font-medium text-muted-foreground hover:text-foreground"
              >
                <span className="flex size-8 items-center justify-center rounded-lg border border-transparent bg-slate-50 text-foreground shadow-sm [&_svg]:size-4">
                  <MoreHorizontalIcon />
                </span>
                More
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={onFocusCustomer}>
                <UserSearchIcon className="size-4" />
                Focus customer
              </DropdownMenuItem>
              {paymentId ? (
                <DropdownMenuItem onSelect={() => router.push(`/payments/new?copy=${paymentId}`)}>
                  <CopyIcon className="size-4" />
                  Copy
                </DropdownMenuItem>
              ) : null}
              {paymentId ? (
                <DropdownMenuItem onSelect={() => router.push(`/payments/${paymentId}`)}>
                  <HistoryIcon className="size-4" />
                  View payment
                </DropdownMenuItem>
              ) : null}
              {!paymentId ? (
                <DropdownMenuItem disabled>Save to unlock more actions</DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => router.push('/payments')}>
                <BanknoteIcon className="size-4" />
                Payment list
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="ml-auto flex items-center gap-1 pr-1">
            <Button type="submit" size="sm" disabled={!canSave}>
              <SaveIcon />
              {editing ? 'Save' : 'Record'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

function PaymentFinder({ currency }: { currency: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [number, setNumber] = useState('')
  const [date, setDate] = useState('')
  const [amount, setAmount] = useState('')
  const [amountOp, setAmountOp] = useState<(typeof AMOUNT_OPS)[number]['value']>('eq')
  const [rows, setRows] = useState<
    { id: string; number: string; date: string; amount: string; customerName: string }[]
  >([])
  const [searched, setSearched] = useState(false)

  async function search(next?: {
    number?: string
    date?: string
    amount?: string
    amountOp?: (typeof AMOUNT_OPS)[number]['value']
  }) {
    const result = await findPayments({
      number: next?.number ?? number,
      date: next?.date ?? date,
      amount: next?.amount ?? amount,
      amountOp: next?.amountOp ?? amountOp,
    })
    setRows(result.ok ? result.data : [])
    setSearched(true)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          setNumber('')
          setDate('')
          setAmount('')
          setAmountOp('eq')
          void search({ number: '', date: '', amount: '', amountOp: 'eq' })
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-auto min-w-[4.25rem] flex-col gap-1 px-2 py-1.5 text-[0.7rem] font-medium text-muted-foreground hover:text-foreground"
        >
          <span className="flex size-8 items-center justify-center rounded-lg border border-transparent bg-slate-50 text-foreground shadow-sm [&_svg]:size-4">
            <SearchIcon />
          </span>
          Find
        </Button>
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Find payment</DialogTitle>
          <DialogDescription>
            Search by number, date, or amount — use =, &gt;, or &lt; like QuickBooks Desktop.
          </DialogDescription>
        </DialogHeader>
        <div className="mt-4 grid gap-3">
          <Field name="findPaymentNumber" label="Payment no.">
            <Input
              id="findPaymentNumber"
              value={number}
              onChange={(event) => setNumber(event.target.value)}
              placeholder="Number"
              autoComplete="off"
            />
          </Field>
          <Field name="findPaymentDate" label="Date">
            <DateField id="findPaymentDate" value={date} onChange={setDate} />
          </Field>
          <Field name="findPaymentAmount" label="Amount">
            <div className="flex gap-1.5">
              <NativeSelect
                aria-label="Amount match"
                value={amountOp}
                onChange={(event) =>
                  setAmountOp(event.target.value as (typeof AMOUNT_OPS)[number]['value'])
                }
                className="w-16 shrink-0"
              >
                {AMOUNT_OPS.map((op) => (
                  <option key={op.value} value={op.value}>
                    {op.label}
                  </option>
                ))}
              </NativeSelect>
              <Input
                id="findPaymentAmount"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                inputMode="decimal"
                placeholder="100 or >100"
                autoComplete="off"
                className="min-w-0 flex-1"
              />
            </div>
          </Field>
          <Button type="button" onClick={() => void search()}>
            <SearchIcon />
            Find
          </Button>
        </div>
        <ul className="mt-4 max-h-64 space-y-1 overflow-y-auto">
          {rows.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                className="flex w-full items-baseline justify-between gap-3 rounded-md px-2 py-2 text-left text-sm text-foreground hover:bg-accent hover:text-accent-foreground"
                onClick={() => {
                  setOpen(false)
                  router.push(`/payments/${row.id}/edit`)
                }}
              >
                <span>
                  <span className="font-medium">{row.number}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {row.customerName} · {formatDate(row.date)}
                  </span>
                </span>
                <span className="tabular">{formatMoney(row.amount, currency)}</span>
              </button>
            </li>
          ))}
          {searched && rows.length === 0 ? (
            <li className="px-2 py-3 text-sm text-muted-foreground">No payment matches.</li>
          ) : null}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

function CustomerInvoiceLookup({
  open,
  onOpenChange,
  customers,
  invoices,
  currency,
  onPickCustomer,
  onPickInvoice,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  customers: Option[]
  invoices: OpenInvoice[]
  currency: string
  onPickCustomer: (id: string) => void
  onPickInvoice: (invoiceId: string) => void
}) {
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const customerHits = customers
    .filter((row) => !needle || row.label.toLowerCase().includes(needle))
    .slice(0, 12)
  const invoiceHits = invoices
    .filter((row) => !needle || row.number.toLowerCase().includes(needle))
    .slice(0, 12)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (next) setQ('')
      }}
    >
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Look up customer / invoice</DialogTitle>
          <DialogDescription>
            Pick a customer to load open invoices, or select an invoice already on this payment.
          </DialogDescription>
        </DialogHeader>
        <Field name="lookupQuery" label="Search">
          <Input
            id="lookupQuery"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="Customer or invoice number"
            autoComplete="off"
          />
        </Field>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Customers
            </p>
            <ul className="max-h-48 space-y-1 overflow-y-auto">
              {customerHits.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
                    onClick={() => onPickCustomer(row.id)}
                  >
                    {row.label}
                  </button>
                </li>
              ))}
              {customerHits.length === 0 ? (
                <li className="px-2 py-2 text-sm text-muted-foreground">No customers</li>
              ) : null}
            </ul>
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Open invoices
            </p>
            <ul className="max-h-48 space-y-1 overflow-y-auto">
              {invoiceHits.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    className="flex w-full items-baseline justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
                    onClick={() => onPickInvoice(row.id)}
                  >
                    <span className="font-medium">{row.number}</span>
                    <span className="tabular text-muted-foreground">
                      {formatMoney(row.balance, currency)}
                    </span>
                  </button>
                </li>
              ))}
              {invoiceHits.length === 0 ? (
                <li className="px-2 py-2 text-sm text-muted-foreground">
                  {invoices.length === 0 ? 'Choose a customer first' : 'No matches'}
                </li>
              ) : null}
            </ul>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
