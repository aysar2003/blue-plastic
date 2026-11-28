'use client'

/**
 * Odoo 18 Configure Document Layout clone — Light / Boxed / Bold / Striped /
 * Bubble / Wave / Folder. Structure follows web.external_layout_* templates;
 * colours use company primary (accent) + secondary (vendorAccent).
 */

import { type CSSProperties } from 'react'

import { DocumentBarcode } from '@/components/print/document-barcode'
import { longDate, type SheetDocument } from '@/components/sales/invoice-sheet'
import {
  isOdooPaperLayout,
  paperAccent,
  SOFT_SKY_BAND,
  SOFT_SKY_BAND_INK,
  SOFT_SKY_WASH,
  type DocumentTemplate,
  type OdooPaperStyle,
} from '@/lib/document-template'
import { formatDate, toCalendarDate } from '@/lib/date'
import { letterheadOf, type LetterheadSource } from '@/lib/letterhead'
import { Decimal, formatMoney, ZERO } from '@/lib/money'
import { orgLogoUrl, resolveBrandMark } from '@/lib/org-brand'
import {
  paperDateLabel,
  paperShowsMoneyStatus,
  STATUS_LABELS,
} from '@/lib/sales-types'
import { cn } from '@/lib/utils'

const TITLES: Record<string, string> = {
  INVOICE: 'Invoice',
  CREDIT_MEMO: 'Credit Note',
  ESTIMATE: 'Estimate',
  QUOTATION: 'Quotation',
  SALES_ORDER: 'Sales Order',
  SALES_RECEIPT: 'Sales Receipt',
  REFUND_RECEIPT: 'Refund',
  BILL: 'Bill',
  EXPENSE: 'Expense',
  VENDOR_CREDIT: 'Vendor Credit',
  PURCHASE_ORDER: 'Purchase Order',
  PURCHASE_REQUEST: 'Purchase Request',
  RFQ: 'RFQ',
}

function tableClass(layout: OdooPaperStyle) {
  if (layout === 'boxed') return 'o_table_boxed'
  if (layout === 'bubble') return 'o_table_boxed-rounded'
  if (layout === 'bold') return 'o_table_bold'
  if (layout === 'light') return 'o_table_standard'
  return 'o_table_striped'
}

function mixWhite(hex: string, percent: number) {
  const raw = hex.replace('#', '')
  if (raw.length !== 6) return hex
  const n = Number.parseInt(raw, 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  const p = percent / 100
  const mix = (c: number) => Math.round(c + (255 - c) * p)
  return `#${[mix(r), mix(g), mix(b)].map((c) => c.toString(16).padStart(2, '0')).join('')}`
}

function contrastInk(hex: string) {
  const raw = hex.replace('#', '')
  if (raw.length !== 6) return '#ffffff'
  const n = Number.parseInt(raw, 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luma > 0.55 ? '#212529' : '#ffffff'
}

export function OdooInvoicePaper({
  document,
  organization,
  template,
  config,
  baseCurrency,
  previousBalance,
  currentBalance,
  hideAccountBalance = false,
  words,
}: {
  document: SheetDocument
  organization: LetterheadSource & {
    timeZone?: string | null
    taxRegistrationNumber?: string | null
    brandMark?: string | null
    hasLogo?: boolean
    logoStorageKey?: string | null
    updatedAt?: Date | string | null
  }
  template: DocumentTemplate
  config: { type: string; singular: string }
  baseCurrency: string
  /** Customer A/R before this invoice — shown apart from invoice settlement. */
  previousBalance?: string | null
  /** Customer standing A/R after this invoice — shown on the paper. */
  currentBalance?: string | null
  /** Quotations / packs: skip payment settlement. */
  hideAccountBalance?: boolean
  words?: {
    party: string
    account: string
    date: string
    person: string
    reference: string
    order: string
  }
}) {
  if (!isOdooPaperLayout(template.paperStyle)) return null

  const layout = template.paperStyle
  const primary = paperAccent(template, words?.party === 'Vendor' ? 'vendor' : 'customer')
  const secondary = template.vendorAccent || primary
  const company = letterheadOf(organization)
  const logoSrc = orgLogoUrl(
    Boolean(organization.hasLogo || organization.logoStorageKey),
    organization.updatedAt,
  )
  const brandMark = resolveBrandMark(organization.brandMark, company.name)
  const currency = document.currencyCode || baseCurrency
  const money = (value: Parameters<typeof formatMoney>[0]) => formatMoney(value, currency)
  const customer = document.customer
  const address = [customer.billingLine1, customer.billingLine2, customer.billingCity, customer.billingRegion]
    .filter(Boolean)
    .join(', ')
  const title = TITLES[config.type] ?? config.singular
  const label = words ?? {
    party: 'Bill to',
    account: 'Customer account',
    date: paperDateLabel(config.type),
    person: 'Sales person',
    reference: 'P.O. NO.',
    order: 'Sales order',
  }
  const status = paperShowsMoneyStatus(config.type)
    ? document.balance && Number(document.balance) <= 0
      ? 'PAID'
      : STATUS_LABELS[document.status] ?? document.status
    : STATUS_LABELS[document.status] ?? document.status
  /** Warm soft sky — quieter than solid accent for panels / header bands. */
  const softSky = SOFT_SKY_WASH
  const skyBand = SOFT_SKY_BAND
  const infoWash = softSky
  const headInk = contrastInk(primary)
  const skyBandInk = SOFT_SKY_BAND_INK
  const bankLines = template.banks.filter((bank) => bank.name || bank.account)
  const accountHeading = template.footerTitle.trim() || 'Account'
  const accountNote = template.footerNote.trim()
  const termsText = template.terms.trim()
  const showAccounts = bankLines.length > 0 || Boolean(accountNote)
  const showSettlement = paperShowsMoneyStatus(config.type) && !hideAccountBalance
  const prior = previousBalance != null && previousBalance !== '' ? new Decimal(previousBalance) : ZERO
  const discount = new Decimal(document.discountAmount || 0)
  const payment = new Decimal(document.amountApplied || 0)
  const invoiceDue = new Decimal(document.balance || 0)
  const customerStanding =
    currentBalance != null && currentBalance !== ''
      ? new Decimal(currentBalance)
      : prior.plus(document.total || 0).minus(payment)
  const settled = showSettlement && invoiceDue.abs().lessThanOrEqualTo('0.004')
  const showCustomerAccount = showSettlement

  const companyBlock = (
    <ul className="o_company_address_list">
      <li className="o_company_name">{company.name}</li>
      {company.address ? <li>{company.address}</li> : null}
      {company.phone ? <li>Tel: {company.phone}</li> : null}
      {company.email ? <li>{company.email}</li> : null}
      {organization.taxRegistrationNumber ? (
        <li>
          Tax ID: {organization.taxRegistrationNumber}
        </li>
      ) : null}
    </ul>
  )

  const logo = logoSrc ? (
    // eslint-disable-next-line @next/next/no-img-element -- auth-gated org logo
    <img src={logoSrc} alt="" className="o_company_logo" />
  ) : (
    <span className="o_company_mark" style={{ background: primary, color: headInk }}>
      {brandMark}
    </span>
  )

  return (
    <article
      className={cn('odoo-report-paper merchant-invoice', `o_report_layout_${layout}`, tableClass(layout))}
      data-odoo-layout={layout}
      style={
        {
          ['--o-primary' as string]: primary,
          ['--o-secondary' as string]: secondary,
          ['--o-info-wash' as string]: infoWash,
          ['--o-sky-band' as string]: skyBand,
          ['--o-sky-band-ink' as string]: skyBandInk,
          ['--o-head-ink' as string]: headInk,
          printColorAdjust: 'exact',
          WebkitPrintColorAdjust: 'exact',
        } as CSSProperties
      }
    >
      {layout === 'bubble' ? (
        <svg className="o_shape_bubble_1" width="1100" height="1100" aria-hidden>
          <circle cx="550" cy="550" r="550" fill={primary} fillOpacity="0.1" />
        </svg>
      ) : null}
      {layout === 'bubble' ? (
        <svg className="o_shape_bubble_2" width="900" height="900" aria-hidden>
          <circle cx="450" cy="450" r="450" fill={secondary} fillOpacity="0.08" />
        </svg>
      ) : null}
      {layout === 'wave' ? (
        <svg className="o_shape_wave_header" viewBox="0 0 1000 240" preserveAspectRatio="none" aria-hidden>
          <path
            d="M1000 230.734C937.384 240.621 803.83 250.266 562.185 220.602C311.343 189.809 104.626 201.375 0 211.598V0.5H1000V230.734Z"
            fill={primary}
            fillOpacity="0.1"
          />
        </svg>
      ) : null}

      <header className="o_report_header">
        {layout === 'folder' ? (
          <>
            <div className="o_folder_header_container">
              <svg className="o_folder_band" viewBox="0 0 1000 174" preserveAspectRatio="none" aria-hidden>
                <rect width="1000" height="174" fill={mixWhite(primary, 92)} />
              </svg>
              <div className="o_folder_adaptative_shape">
                <svg className="o_folder_fill" viewBox="0 0 100 48" preserveAspectRatio="none" aria-hidden>
                  <rect width="100" height="48" fill={mixWhite(primary, 92)} />
                </svg>
                <svg
                  className="o_folder_angle_shape"
                  width="80"
                  height="48"
                  viewBox="0 0 80 48"
                  fill="none"
                  aria-hidden
                >
                  <path
                    d="M5.70364 48H0V0.00100806H73.5404L80 0C74.2028 0.665869 68.7417 3.06684 64.332 6.88852L25.3513 40.6709C19.8969 45.3979 12.9212 48 5.70364 48Z"
                    fill={mixWhite(primary, 92)}
                  />
                </svg>
                <h2 className="o_folder_title" style={{ color: primary }}>
                  {title}
                </h2>
              </div>
            </div>
            {/* Company sits on the band; title hangs in the tab below — do not push this into the tab. */}
            <div className="o_folder_company_info">
              <div className="o_header_left">{logo}</div>
              <div className="o_header_right text-end">{companyBlock}</div>
            </div>
          </>
        ) : null}

        {layout === 'light' ? (
          <>
            <div className="o_header_row o_header_row_between">{logo}</div>
            <div className="o_header_company">{companyBlock}</div>
          </>
        ) : null}

        {layout === 'striped' || layout === 'boxed' || layout === 'bold' || layout === 'wave' || layout === 'bubble' ? (
          <div className="o_header_row">
            <div className="o_header_left">{logo}</div>
            <div className={cn('o_header_right', layout === 'striped' ? null : 'text-end')}>
              {companyBlock}
            </div>
          </div>
        ) : null}
      </header>

      <div className="o_report_article">
        <div
          className={cn('o_informations', layout === 'bubble' || layout === 'wave' ? 'o_informations_panel' : null)}
          style={
            layout === 'bubble' || layout === 'wave'
              ? { borderColor: skyBand, background: infoWash }
              : undefined
          }
        >
          <div>
            <p className="o_info_label">{label.party}</p>
            <p className="o_info_party">{customer.displayName}</p>
            {address ? <p className="o_info_muted">{address}</p> : null}
            {customer.phone ? <p className="o_info_muted">{customer.phone}</p> : null}
          </div>
          <div className="o_info_meta">
            {/* Folder already titles the tab — one Invoice per page, not two. */}
            {layout !== 'folder' ? (
              <p className="o_doc_title" style={{ color: primary }}>
                {title}
              </p>
            ) : null}
            <p className="o_doc_number">{document.number}</p>
            <div className="o_doc_barcode">
              <DocumentBarcode value={document.number} height={28} moduleWidth={1} />
            </div>
            <p className="o_doc_status">{status}</p>
            <dl className="o_doc_dates">
              <div>
                <dt>{label.date}</dt>
                <dd>{longDate(toCalendarDate(document.date), document.createdAt, organization.timeZone)}</dd>
              </div>
              {document.dueDate ? (
                <div>
                  <dt>Due Date</dt>
                  <dd>{formatDate(toCalendarDate(document.dueDate), 'en-GB')}</dd>
                </div>
              ) : null}
            </dl>
          </div>
        </div>

        <div className="o_invoice_body">
          <table className="o_main_table">
            <thead>
              <tr>
                <th>Description</th>
                <th className="num">Quantity</th>
                <th className="num">Unit</th>
                <th className="num">Unit Price</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {document.lines.map((line) => {
                const unit = line.item?.unitOfMeasure?.trim() || 'EACH'
                return (
                  <tr key={line.id}>
                    <td>{line.description || line.item?.name || line.item?.sku || ''}</td>
                    <td className="num">{trimQty(line.quantity)}</td>
                    <td className="num">{unit.toUpperCase()}</td>
                    <td className="num">{money(line.unitPrice)}</td>
                    <td className="num">{money(line.amount)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          <div className="o_settlement o_settlement_attached">
            <div className="o_settlement_payto">
              {showAccounts ? (
                <div className="o_account_block">
                  <p className="o_account_heading" style={{ color: primary }}>
                    {accountHeading}
                  </p>
                  {bankLines.length > 0 ? (
                    <ul className="o_account_list">
                      {bankLines.map((bank) => (
                        <li key={`${bank.name}-${bank.account}`}>
                          <span>{bank.name}</span>
                          <span className="o_account_number">{bank.account}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {accountNote ? <p className="o_account_note">{accountNote}</p> : null}
                </div>
              ) : null}
              {showCustomerAccount ? (
                <div
                  className="o_customer_account"
                  style={
                    {
                      ['--o-settle-accent' as string]: primary,
                      ['--o-settle-wash' as string]: infoWash,
                    } as CSSProperties
                  }
                >
                  <p className="o_customer_account_kicker">{label.account}</p>
                  <dl className="o_customer_account_rows">
                    <div className="o_customer_standing">
                      <dt>Customer balance</dt>
                      <dd className="num">{money(customerStanding)}</dd>
                    </div>
                  </dl>
                  <p className="o_customer_account_hint">Standing balance on the customer account</p>
                </div>
              ) : null}
              {termsText ? <p className="o_terms_text">{termsText}</p> : null}
            </div>

            {showSettlement ? (
              <div
                className={cn('o_settle_modern', settled ? 'o_settle_modern_paid' : null)}
                style={
                  {
                    ['--o-settle-accent' as string]: primary,
                    ['--o-settle-wash' as string]: infoWash,
                  } as CSSProperties
                }
              >
                <p className="o_settle_kicker">Invoice settlement</p>
                <dl className="o_settle_rows">
                  <div>
                    <dt>Total</dt>
                    <dd className="num">{money(document.total)}</dd>
                  </div>
                  <div>
                    <dt>Discount</dt>
                    <dd className="num">−{money(discount)}</dd>
                  </div>
                  <div>
                    <dt>Payment</dt>
                    <dd className="num">−{money(payment)}</dd>
                  </div>
                  <div>
                    <dt>Balance</dt>
                    <dd className="num">{money(invoiceDue)}</dd>
                  </div>
                </dl>
              </div>
            ) : (
              <div className="o_settlement_figures">
                <table className="o_total_table">
                  <tbody>
                    <tr className="o_total">
                      <td>
                        <strong>Total</strong>
                      </td>
                      <td className="num">
                        <strong>{money(document.total)}</strong>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      <footer className={cn('o_report_footer', layout === 'wave' || layout === 'bubble' ? 'o_report_footer_shaped' : null)}>
        {layout === 'wave' ? (
          <svg className="o_shape_wave_footer" viewBox="0 0 1000 180" preserveAspectRatio="none" aria-hidden>
            <path
              d="M427.731 19.757C686.904 51.3469 898.971 38.039 1000 27.6922V180H0V8.20934C66.363 -0.991089 198.347 -8.20218 427.731 19.757Z"
              fill={secondary}
              fillOpacity="0.1"
            />
          </svg>
        ) : null}
        {layout === 'bubble' ? (
          <svg className="o_shape_bubble_footer" viewBox="0 0 500 228" aria-hidden>
            <path
              d="M500 228H0V6.52743C26.3323 2.23278 53.3561 0 80.9008 0C256.522 0 410.969 90.7656 500 228Z"
              fill={secondary}
              fillOpacity="0.1"
            />
          </svg>
        ) : null}
        <div className="o_footer_content">
          <div className="o_footer_right text-muted">
            {document.number}, Page 1 / 1
          </div>
        </div>
      </footer>
    </article>
  )
}

function trimQty(value: string) {
  const n = Number(value)
  if (!Number.isFinite(n)) return value
  return String(n)
}
