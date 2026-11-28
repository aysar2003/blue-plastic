import { formatLongTransactionDate, toCalendarDate } from '@/lib/date'
import { formatMoney } from '@/lib/money'
import { orgLogoUrl, resolveBrandMark } from '@/lib/org-brand'
import { isProposal, printSheetLinePad, STATUS_LABELS, type SalesTypeConfig } from '@/lib/sales-types'
import { CUSTOMER_CREDIT, FORM_SHEET } from '@/lib/credit-brand'
import { SheetMarks } from '@/components/sales/sheet-marks'

/** The fields a printed invoice or bill sheet actually reads. */
export type SheetDocument = {
  id: string
  number: string
  date: Date
  dueDate: Date | null
  expiryDate: Date | null
  createdAt: Date
  status: string
  reference: string | null
  inRef?: string | null
  type: string
  currencyCode: string
  subtotal: string
  discountAmount: string
  taxTotal: string
  total: string
  amountApplied: string
  balance: string
  customerMessage: string | null
  workScope?: string | null
  workSite?: string | null
  createdByName?: string | null
  project?: { siteLocation?: string | null } | null
  paymentTerm: { name: string } | null
  customer: {
    displayName: string
    email: string | null
    phone: string | null
    billingLine1: string | null
    billingLine2?: string | null
    billingCity: string | null
    billingRegion?: string | null
  }
  lines: {
    id: string
    lineNumber: number
    description: string | null
    quantity: string
    unitPrice: string
    amount: string
    discountPercent: string | null
    taxAmount?: string | null
    item: { name: string; sku: string | null; unitOfMeasure?: string | null } | null
  }[]
}

/** What the sheet needs from the business: its name and letterhead lines. */
export type InvoiceSheetOrganization = {
  name: string
  legalName: string | null
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  region: string | null
  postalCode: string | null
  country: string | null
  phone: string | null
  email: string | null
  taxRegistrationNumber: string | null
  timeZone?: string | null
  brandMark?: string | null
  hasLogo?: boolean
  logoStorageKey?: string | null
  updatedAt?: Date | string | null
}

/**
 * The customer-facing document, in the sales sheet style: the business name
 * at the top right, a navy line table, and the totals stacked beneath it.
 *
 * One component for every paper that shows an invoice whole — the single
 * invoice print page and the "invoice by invoice" statement — so the two can
 * never drift apart.
 */
export function InvoiceSheet({
  document,
  organization,
  config,
  baseCurrency,
  className,
  ledger = false,
}: {
  document: SheetDocument
  organization: InvoiceSheetOrganization
  config: Pick<SalesTypeConfig, 'type' | 'singular'> | { type: string; singular: string }
  baseCurrency: string
  className?: string
  /** Statement papers name the three figures Debit, Credit and Balance. */
  ledger?: boolean
}) {
  const currency = document.currencyCode || baseCurrency
  const customer = document.customer
  const money = (value: string | number) => formatMoney(value, currency)
  const hasDiscount = Number(document.discountAmount) > 0
  const hasTax = Number(document.taxTotal) > 0
  const showsSettlement = config.type === 'INVOICE' || config.type === 'BILL'
  const isCredit = config.type === 'CREDIT_MEMO'
  const brand = isCredit ? CUSTOMER_CREDIT.band : FORM_SHEET.band
  const brandAccent = isCredit ? CUSTOMER_CREDIT.accent : FORM_SHEET.accent
  const brandSoft = isCredit ? CUSTOMER_CREDIT.wash : FORM_SHEET.wash
  const marks = isCredit
    ? {
        markA: CUSTOMER_CREDIT.markA,
        markB: CUSTOMER_CREDIT.markB,
        markC: CUSTOMER_CREDIT.markC,
        markD: CUSTOMER_CREDIT.markD,
      }
    : undefined

  const seller = [
    [organization.addressLine1, organization.addressLine2].filter(Boolean).join(', '),
    [organization.city, organization.region, organization.postalCode].filter(Boolean).join(' '),
    organization.country,
  ].filter(Boolean)
  const companyName = organization.legalName ?? organization.name
  const logoSrc = orgLogoUrl(
    Boolean(organization.hasLogo || organization.logoStorageKey),
    organization.updatedAt,
  )
  const brandMark = resolveBrandMark(organization.brandMark, companyName)

  // The heading block is a <div>, not a <header>: the print stylesheet hides
  // every <header> (the app's top bar), which took the invoice number, the
  // business address and the INVOICE title off the printed sheet with it.
  return (
    <article className={`invoice-sheet relative min-h-[920px] overflow-hidden bg-white text-[#1f1f23] shadow-[0_12px_40px_rgb(15_23_42/0.08)] print:min-h-0 print:shadow-none ${className ?? ''}`}>
      <div className="flex items-center gap-3 px-8 py-4 text-white sm:px-12" style={{ background: brand }}>
        {logoSrc ? (
          // eslint-disable-next-line @next/next/no-img-element -- auth-gated org logo API
          <img
            src={logoSrc}
            alt=""
            className="h-12 w-14 shrink-0 rounded bg-white/95 object-contain p-1"
          />
        ) : (
          <span
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-white/15 text-sm font-black tracking-wide"
            aria-hidden
          >
            {brandMark}
          </span>
        )}
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-white/80">
            {isCredit ? 'Customer credit' : config.singular}
          </p>
          <h1 className="text-xl font-semibold tracking-wide sm:text-2xl">{companyName}</h1>
        </div>
      </div>
      <SheetMarks colors={marks} />

      <div className="relative px-8 pb-24 pt-10 sm:px-12">
        <div className="flex justify-end">
          <div className="max-w-md text-right">
            <p className="text-sm font-semibold" style={{ color: brandAccent }}>
              {document.number}
            </p>
            {seller.map((line) => (
              <p key={line} className="text-sm text-[#5C6B7A]">
                {line}
              </p>
            ))}
            {organization.phone ? <p className="text-sm text-[#5C6B7A]">Phone {organization.phone}</p> : null}
            {organization.email ? <p className="text-sm text-[#5C6B7A]">Email {organization.email}</p> : null}
            {organization.taxRegistrationNumber ? (
              <p className="text-sm text-[#5C6B7A]">Tax reg. {organization.taxRegistrationNumber}</p>
            ) : null}
            <p
              className="mt-8 text-xl font-bold uppercase tracking-[0.18em]"
              style={{ color: brandAccent }}
            >
              {config.singular}
            </p>
            <p className="mt-1 text-lg font-semibold tracking-wide">{document.number}</p>
            {document.status === 'DRAFT' || showsSettlement ? (
              <p
                className="mt-1 text-xs font-semibold uppercase tracking-[0.16em]"
                style={{ color: document.status === 'PAID' ? '#017e84' : isCredit ? CUSTOMER_CREDIT.ink : '#9f1239' }}
              >
                {STATUS_LABELS[document.status] ?? document.status}
              </p>
            ) : null}
          </div>
        </div>

        <dl className="mt-10 grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
          <dt className="font-bold uppercase tracking-[0.12em]" style={{ color: brandAccent }}>
            {isCredit ? 'Credit to' : 'Billed to'}
          </dt>
          <dd className="text-[#5C6B7A]">
            <span className="text-[#3d4c5c]">{customer.displayName}</span>
            {customer.billingLine1 ? <span className="mt-0.5 block">{customer.billingLine1}</span> : null}
            {customer.billingCity ? <span className="block">{customer.billingCity}</span> : null}
            {customer.phone ? <span className="block">{customer.phone}</span> : null}
            {customer.email ? <span className="block">{customer.email}</span> : null}
          </dd>
          <dt className="font-bold uppercase tracking-[0.12em]" style={{ color: brandAccent }}>
            Date
          </dt>
          <dd className="text-[#5C6B7A]">
            {longDate(toCalendarDate(document.date), document.createdAt, organization.timeZone)}
          </dd>
          {document.dueDate ? (
            <>
              <dt className="font-bold uppercase tracking-[0.12em]" style={{ color: brandAccent }}>
                Due
              </dt>
              <dd className="text-[#5C6B7A]">{longDate(toCalendarDate(document.dueDate))}</dd>
            </>
          ) : null}
          {document.expiryDate && isProposal(config.type) ? (
            <>
              <dt className="font-bold uppercase tracking-[0.12em]" style={{ color: brandAccent }}>
                Valid until
              </dt>
              <dd className="text-[#5C6B7A]">{longDate(toCalendarDate(document.expiryDate))}</dd>
            </>
          ) : null}
          {document.workSite || document.project?.siteLocation ? (
            <>
              <dt className="font-bold uppercase tracking-[0.12em]" style={{ color: brandAccent }}>
                Work site
              </dt>
              <dd className="text-[#5C6B7A]">{document.workSite || document.project?.siteLocation}</dd>
            </>
          ) : null}
          {document.workScope ? (
            <>
              <dt className="font-bold uppercase tracking-[0.12em]" style={{ color: brandAccent }}>
                Work / job
              </dt>
              <dd className="text-[#5C6B7A]">
                {document.workScope}
                <span className="mt-0.5 block text-[12px]">
                  Client: {document.customer.displayName}
                </span>
              </dd>
            </>
          ) : null}
          {document.reference ? (
            <>
              <dt className="font-bold uppercase tracking-[0.12em]" style={{ color: brandAccent }}>
                Reference
              </dt>
              <dd className="text-[#5C6B7A]">{document.reference}</dd>
            </>
          ) : null}
          {document.paymentTerm?.name ? (
            <>
              <dt className="font-bold uppercase tracking-[0.12em]" style={{ color: brandAccent }}>
                Terms
              </dt>
              <dd className="text-[#5C6B7A]">{document.paymentTerm.name}</dd>
            </>
          ) : null}
        </dl>

        <div className="mt-8">
          <div
            className="grid grid-cols-[2.25rem_minmax(0,1fr)_4.25rem_6rem_6.5rem] px-2 py-2 text-[13px] font-medium text-white"
            style={{ background: brand }}
          >
            <span className="text-center">#</span>
            <span>Item</span>
            <span className="text-right">Qty</span>
            <span className="text-right">Rate</span>
            <span className="text-right">Amount</span>
          </div>
          <div>
            {paddedLines(document.lines, printSheetLinePad(config.type === 'INVOICE' ? 'INVOICE' : undefined)).map((line, index) => (
              <div
                key={line.id}
                className="grid h-8 grid-cols-[2.25rem_minmax(0,1fr)_4.25rem_6rem_6.5rem] items-center px-2 text-[13px] text-[#3d4c5c]"
                style={{ background: index % 2 === 0 ? '#ffffff' : brandSoft }}
              >
                <span className="tabular text-center">{line.blank ? '' : line.lineNumber}</span>
                <span className="truncate pr-3">
                  {line.blank ? '' : lineLabel(line)}
                </span>
                <span className="tabular text-right">
                  {line.blank
                    ? ''
                    : `${trimNumber(line.quantity)}${line.item?.unitOfMeasure?.trim() ? ` ${line.item.unitOfMeasure.trim()}` : ' Pcs'}`}
                </span>
                <span className="tabular text-right">{line.blank ? '' : money(line.unitPrice)}</span>
                <span className="tabular text-right font-medium" style={{ color: brandAccent }}>
                  {line.blank ? '' : money(line.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <dl className="ml-auto mt-5 w-64 break-inside-avoid space-y-1.5 text-sm text-[#5C6B7A]">
          <div className="flex justify-between gap-6">
            <dt>Subtotal</dt>
            <dd className="tabular">{money(document.subtotal)}</dd>
          </div>
          {hasDiscount ? (
            <div className="flex justify-between gap-6">
              <dt>Discount</dt>
              <dd className="tabular">{money(document.discountAmount)}</dd>
            </div>
          ) : null}
          {hasTax ? (
            <div className="flex justify-between gap-6">
              <dt>Tax</dt>
              <dd className="tabular">{money(document.taxTotal)}</dd>
            </div>
          ) : null}
          <div
            className="flex items-baseline justify-between gap-6 pt-2 text-base font-bold"
            style={{ color: brandAccent }}
          >
            <dt className="uppercase tracking-[0.08em]">{ledger ? 'Debit' : 'Total'}</dt>
            <dd className="tabular text-lg">{money(document.total)}</dd>
          </div>
          {showsSettlement ? (
            <>
              <div className="flex justify-between gap-6 pt-1 font-normal text-[#5C6B7A]">
                <dt>{ledger ? 'Credit' : 'Paid'}</dt>
                <dd className="tabular">{money(document.amountApplied)}</dd>
              </div>
              <div
                className="flex items-baseline justify-between gap-6 border-t border-border pt-2 font-bold"
                style={{ color: brandAccent }}
              >
                <dt>{ledger ? 'Balance' : 'Amount due'}</dt>
                <dd className="tabular">{money(document.balance)}</dd>
              </div>
            </>
          ) : null}
        </dl>

        {document.customerMessage ? (
          <p className="mt-8 max-w-md text-sm leading-relaxed text-[#5C6B7A]">{document.customerMessage}</p>
        ) : null}

        {document.status === 'VOID' ? (
          <p className="mt-8 text-center text-lg font-semibold uppercase tracking-[0.28em] text-[#9f1239]">
            Void
          </p>
        ) : null}
      </div>
    </article>
  )
}

export function longDate(iso: string, instant?: Date | null, timeZone?: string | null): string {
  return formatLongTransactionDate(iso, instant, timeZone || 'UTC')
}

function lineLabel(line: {
  description: string | null
  discountPercent: string | null
  item: { name: string; sku: string | null } | null
}): string {
  const name = line.description || line.item?.name || line.item?.sku || ''
  if (!line.discountPercent || Number(line.discountPercent) === 0) return name
  return `${name} (−${trimNumber(line.discountPercent)}%)`
}

function trimNumber(value: string): string {
  const n = Number(value)
  return Number.isFinite(n) ? String(n) : value
}

function paddedLines<T extends { id: string }>(lines: T[], minimum: number) {
  const blanks = Array.from({ length: Math.max(0, minimum - lines.length) }, (_, index) => ({
    id: `blank-${index}`,
    blank: true as const,
  }))
  return [...lines.map((line) => ({ ...line, blank: false as const })), ...blanks]
}
