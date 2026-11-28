import 'server-only'

import { formatDate, formatLongTransactionDate, isCalendarDate, toCalendarDate } from '@/lib/date'
import {
  DEFAULT_DOCUMENT_TEMPLATE,
  isTradePaper,
  type DocumentTemplate,
} from '@/lib/document-template'
import { formatMoney, ZERO } from '@/lib/money'
import { hasPreviousQuotations } from '@/lib/project-quotations'
import {
  accentWashRgb,
  merchantAccent,
  merchantPdfInk,
  merchantPdfAccentForLook,
  merchantPdfLetterhead,
  merchantPdfMuted,
  merchantPdfTableHead,
  merchantPdfTotalBand,
} from '@/lib/merchant-pdf'
import { buildTextPdf, pdfBarcodeRow, PDF_PAGE, type PdfRow } from '@/lib/pdf-text'
import type { PrintInk } from '@/lib/print-ink'
import {
  isProposal,
  paperDateLabel,
  paperShowsMoneyStatus,
  SALES_TYPES,
  STATUS_LABELS,
} from '@/lib/sales-types'
import { PURCHASE_TYPES } from '@/lib/purchase-types'

export type SalesDocumentPdfInput = {
  orgName: string
  orgAddress: string[]
  orgPhone: string | null
  orgEmail: string | null
  title: string
  /** Sales / purchase type — drives date caption and PAID/UNPAID. */
  documentType?: string
  number: string
  date: Date | string
  ink?: PrintInk
  /** Kept for callers. Every look uses the same white paper and template accent. */
  look?: import('@/lib/print-look').PrintLook
  createdAt?: Date | null
  timeZone?: string
  dueDate?: Date | string | null
  customerName: string
  customerAddress: string[]
  customerEmail: string | null
  customerPhone?: string | null
  reference?: string | null
  /** IN/ — GRN / internal refs. */
  inRef?: string | null
  paymentTerm?: string | null
  /** Nature / section of work on a quotation or estimate. */
  workScope?: string | null
  /** Place the work is done — printed below Sales person on the paper. */
  workSite?: string | null
  /** Sum of earlier project quotations. Grand total then includes this paper. */
  previousQuotationsTotal?: string | null
  /** Project quotation pack: skip customer leftover / paid-balance bands. */
  hideAccountBalance?: boolean
  status?: string | null
  currency: string
  lines: {
    quantity: string
    sku: string | null
    description: string
    unitPrice: string
    amount: string
    unitOfMeasure?: string | null
    taxAmount?: string | null
  }[]
  subtotal: string
  discountAmount: string
  taxTotal: string
  total: string
  amountApplied?: string
  balance?: string
  message?: string | null
  /** Settings → Templates. Defaults to the merchant teal paper. */
  template?: DocumentTemplate | null
  partyLabel?: string
  /** Vendor papers use the vendor colour from Settings → Templates. */
  paper?: 'customer' | 'vendor'
  /** Who entered the document — same line as MerchantInvoice print. */
  createdByName?: string | null
  /** Who approved the paper, and when. Shown under the lines with status. */
  approvedByName?: string | null
  approvedAt?: Date | string | null
  /** Meta field ids hidden via Paper details customize (same as on-screen print). */
  hiddenMeta?: string[] | null
}

/** Column edges matching the merchant print sheet (No / Item / Qty / Rate / Amount). */
const COL = {
  no: PDF_PAGE.left,
  item: 70,
  qty: 360,
  rate: 450,
  amount: PDF_PAGE.right,
} as const

/** Meta grid — label column + value column, same as MerchantInvoice `<dl>`. */
const META = {
  label: PDF_PAGE.left,
  value: 130,
  right: PDF_PAGE.right,
} as const

const WHITE = [1, 1, 1] as const

/**
 * Sales / purchase document PDF — same paper as browser Print (MerchantInvoice).
 * Accent, banks, and terms come from Settings → Templates.
 */
export function renderSalesDocumentPdf(input: SalesDocumentPdfInput): Uint8Array {
  const template = input.template ?? DEFAULT_DOCUMENT_TEMPLATE
  const continueHeader =
    isTradePaper(template.paperStyle) ? tradeContinueHeader(input) : merchantContinueHeader(input)
  return buildTextPdf(salesDocumentPdfRows(input), { ink: input.ink, continueHeader })
}

function salesDocumentPdfRows(input: SalesDocumentPdfInput): PdfRow[] {
  const template = input.template ?? DEFAULT_DOCUMENT_TEMPLATE
  if (isTradePaper(template.paperStyle)) return tradeDocumentPdfRows(input)
  const look = input.look ?? 'default'
  const accent = merchantPdfAccentForLook(
    look,
    merchantAccent(template, input.paper ?? 'customer'),
  )
  const wash = accentWashRgb(accent)
  const ink = merchantPdfInk(look)
  const muted = merchantPdfMuted(look)
  const money = (value: string) => formatMoney(value, input.currency)
  const rows: PdfRow[] = []
  const foot: PdfRow[] = []
  let target = rows
  const line = (
    text: string,
    options: { bold?: boolean; size?: number; height?: number; color?: readonly [number, number, number]; x?: number } = {},
  ) => {
    target.push({
      size: options.size ?? 10,
      height: options.height ?? 14,
      runs: [
        {
          text,
          x: options.x ?? PDF_PAGE.left,
          bold: options.bold,
          color: options.color ?? ink,
        },
      ],
    })
  }

  const calendar =
    typeof input.date === 'string' && isCalendarDate(input.date)
      ? input.date
      : input.date instanceof Date
        ? toCalendarDate(input.date)
        : null
  const date = calendar
    ? formatLongTransactionDate(calendar, input.createdAt, input.timeZone || 'UTC')
    : String(input.date)
  const due =
    input.dueDate == null
      ? null
      : typeof input.dueDate === 'string'
        ? input.dueDate
        : toCalendarDate(input.dueDate)

  rows.push(
    ...merchantPdfLetterhead({
      orgName: input.orgName,
      orgAddress: input.orgAddress,
      orgPhone: input.orgPhone,
      orgEmail: input.orgEmail,
      accent,
    }),
  )

  // Draw the same paper as MerchantInvoice print — two columns, badge, long date.
  const party = input.partyLabel ?? 'Bill to'
  const vendorPaper = (input.paper ?? 'customer') === 'vendor' || party.toLowerCase() === 'vendor'
  const docType = input.documentType
  const proposal = isProposal(docType)
  const words = vendorPaper
    ? { reference: 'Vendor ref', date: 'Bill date', person: 'Entered by', order: 'Reference' }
    : {
        reference: 'P.O. NO.',
        date: paperDateLabel(docType),
        person: 'Sales person',
        order: 'Sales order',
      }
  const addressParts = input.customerAddress
    .map(cleanPart)
    .filter(Boolean)
    .filter((part) => part.toLowerCase() !== input.customerName.trim().toLowerCase())
  const addressLine = addressParts.join(', ')
  const status = paperStatusLabel(input.status, input.balance, docType)
  const statusFill =
    status === 'PAID' ? ([0.016, 0.471, 0.341] as const) : status === 'UNPAID' ? ([0.745, 0.071, 0.235] as const) : accent

  rows.push({
    size: 8,
    height: 12,
    runs: [
      { text: party.toUpperCase(), x: META.label, bold: true, color: accent },
      { text: input.title.toUpperCase(), x: META.right, align: 'right', bold: true, color: accent },
    ],
  })
  rows.push({
    size: 11,
    height: 14,
    runs: [
      { text: input.customerName, x: META.label, bold: true, color: ink },
      { text: input.number, x: META.right, align: 'right', bold: true, color: ink },
    ],
  })

  const numberBarcode = pdfBarcodeRow(input.number, { align: 'right', height: 40 })
  if (numberBarcode) rows.push(numberBarcode)

  const hiddenMeta = new Set(input.hiddenMeta ?? [])
  const showMeta = (id: string) => !hiddenMeta.has(id)
  const metaLeft: { label: string; value: string }[] = []
  if (showMeta('inRef') && input.inRef?.trim()) {
    metaLeft.push({ label: 'IN/', value: input.inRef.trim() })
  }
  if (showMeta('reference') && input.reference?.trim()) {
    metaLeft.push({ label: words.reference, value: input.reference.trim() })
  }
  if (showMeta('dueDate') && !proposal && due) {
    metaLeft.push({ label: 'Due date', value: formatDate(due) })
  }
  if (showMeta('payment') && !proposal && input.paymentTerm?.trim()) {
    metaLeft.push({ label: 'Payment', value: input.paymentTerm.trim() })
  }
  if (showMeta('address') && addressLine) metaLeft.push({ label: 'Address', value: addressLine })
  if (showMeta('phone') && input.customerPhone?.trim()) {
    metaLeft.push({ label: 'Phone', value: input.customerPhone.trim() })
  }
  if (showMeta('order') && !proposal && input.reference?.trim()) {
    metaLeft.push({ label: words.order, value: input.reference.trim() })
  }
  if (showMeta('person') && input.createdByName?.trim()) {
    metaLeft.push({ label: words.person, value: input.createdByName.trim() })
  }
  if (showMeta('workSite') && input.workSite?.trim()) {
    metaLeft.push({ label: 'Work site', value: input.workSite.trim() })
  }
  if (showMeta('workScope') && input.workScope?.trim()) {
    metaLeft.push({
      label: 'Work / job',
      value: `${input.workScope.trim()} · Client: ${input.customerName}`,
    })
  }
  if (showMeta('email') && input.customerEmail?.trim()) {
    metaLeft.push({ label: 'Email', value: input.customerEmail.trim() })
  }

  type RightCell = {
    text: string
    bold?: boolean
    color?: readonly [number, number, number]
    badge?: readonly [number, number, number]
  }
  const metaRight: RightCell[] = []
  if (status) metaRight.push({ text: status, bold: true, color: WHITE, badge: statusFill })
  metaRight.push({ text: words.date.toUpperCase(), bold: true, color: accent })
  metaRight.push({ text: date, color: ink })

  const metaRows = Math.max(metaLeft.length, metaRight.length)
  for (let i = 0; i < metaRows; i++) {
    const left = metaLeft[i]
    const right = metaRight[i]
    const runs: {
      text: string
      x: number
      align?: 'left' | 'right'
      bold?: boolean
      color?: readonly [number, number, number]
    }[] = []
    if (left) {
      runs.push({ text: left.label, x: META.label, color: muted })
      runs.push({ text: left.value.slice(0, 42), x: META.value, color: ink })
    }
    if (right?.badge) {
      // Pad the label inside the pill so "OPEN" / "UNPAID" never clip at the edge.
      const padX = 10
      const textW = Math.ceil(right.text.length * 9 * 0.62)
      const badgeWidth = Math.max(58, textW + padX * 2)
      const badgeLeft = META.right - badgeWidth
      runs.push({
        text: right.text,
        x: badgeLeft + padX,
        bold: true,
        color: right.color ?? WHITE,
      })
      rows.push({
        size: 9,
        height: 14,
        fill: right.badge,
        fillFrom: badgeLeft,
        fillTo: META.right,
        runs,
      })
    } else if (right) {
      runs.push({
        text: right.text,
        x: META.right,
        align: 'right',
        bold: right.bold,
        color: right.color ?? ink,
      })
      rows.push({ size: 9, height: 13, runs })
    } else {
      rows.push({ size: 9, height: 13, runs })
    }
  }

  rows.push({ height: 10, runs: [] })
  rows.push(
    merchantPdfTableHead(
      [
        { text: 'No', x: COL.no },
        { text: 'Item name', x: COL.item },
        { text: 'Qty', x: COL.qty, align: 'right' },
        { text: 'Unit', x: COL.qty + 48, align: 'right' },
        { text: 'Rate', x: COL.rate, align: 'right' },
        { text: 'Amount', x: COL.amount, align: 'right' },
      ],
      accent,
      look,
    ),
  )

  input.lines.forEach((row, index) => {
    const item = lineItemLabel(row)
    rows.push({
      size: 9,
      height: 14,
      fill: index % 2 === 1 ? wash : undefined,
      fillInset: 0,
      runs: [
        { text: String(index + 1), x: COL.no, color: ink },
        { text: item.slice(0, 42), x: COL.item, color: ink },
        {
          text: `${trimNumber(row.quantity)}`,
          x: COL.qty,
          align: 'right',
          color: ink,
        },
        { text: (row.unitOfMeasure?.trim() || 'EACH').toUpperCase(), x: COL.qty + 48, align: 'right', color: ink },
        { text: money(row.unitPrice), x: COL.rate, align: 'right', color: ink },
        { text: money(row.amount), x: COL.amount, align: 'right', color: ink },
      ],
    })
  })

  rows.push({ height: 12, runs: [] })
  target = foot

  if (template.banks.length > 0) {
    line('BANK DETAILS', { bold: true, size: 8, height: 12, color: accent })
    for (const bank of template.banks) {
      line(`${bank.name}  ${bank.account}`, { size: 9, height: 12 })
    }
    foot.push({ height: 8, runs: [] })
  }

  const totals: typeof foot = []
  totals.push(merchantPdfTotalBand('Subtotal', money(input.subtotal), accent, look))
  if (Number(input.discountAmount) > 0) {
    totals.push(merchantPdfTotalBand('Discount', money(input.discountAmount), accent, look))
  }
  if (Number(input.taxTotal) > 0) {
    totals.push(merchantPdfTotalBand('Tax', money(input.taxTotal), accent, look))
  }
  if (hasPreviousQuotations(input.previousQuotationsTotal)) {
    const prior = input.previousQuotationsTotal as string
    totals.push(merchantPdfTotalBand('This quotation', money(input.total), accent, look))
    totals.push(merchantPdfTotalBand('Previous quotations', money(prior), accent, look))
    totals.push(
      merchantPdfTotalBand(
        'Grand total',
        money(ZERO.plus(prior).plus(input.total).toFixed(4)),
        accent,
        look,
      ),
    )
  } else {
    totals.push(merchantPdfTotalBand('Grand total', money(input.total), accent, look))
  }
  if (!input.hideAccountBalance) {
    if (input.amountApplied && Number(input.amountApplied) > 0) {
      totals.push(
        merchantPdfTotalBand('Amount paid', `−${money(input.amountApplied)}`, accent, look),
      )
    }
    if (input.balance != null && input.balance !== '') {
      totals.push(merchantPdfTotalBand('Balance due', money(input.balance), accent, look))
    }
  }
  // Keep Subtotal → Grand total / Balance on one page (no orphaned last band).
  for (const row of totals) foot.push({ ...row, keepId: 'paper-totals' })

  if (template.terms.trim()) {
    foot.push({ height: 12, runs: [] })
    line('TERMS & CONDITIONS', { bold: true, size: 8, height: 12, color: accent })
    for (const part of template.terms.split('\n').map((part) => part.trim()).filter(Boolean)) {
      line(part, { size: 8, height: 11, color: muted })
    }
  }

  if (input.message) {
    foot.push({ height: 8, runs: [] })
    line(input.message, { size: 9, height: 14 })
  }

  return [...rows, ...foot]
}

/** A saved sales or purchase paper, ready to draw as PDF. */
export type PackableSheetDocument = {
  type: string
  number: string
  date: Date | string
  createdAt?: Date | null
  dueDate?: Date | string | null
  customer: {
    displayName: string
    billingLine1?: string | null
    billingLine2?: string | null
    billingCity?: string | null
    billingRegion?: string | null
    email?: string | null
    phone?: string | null
  }
  reference?: string | null
  inRef?: string | null
  paymentTerm?: { name: string } | null
  workScope?: string | null
  workSite?: string | null
  project?: { siteLocation?: string | null } | null
  status?: string | null
  currencyCode: string
  createdByName?: string | null
  approvedByName?: string | null
  approvedAt?: Date | string | null
  lines: {
    quantity: string
    description?: string | null
    unitPrice: string
    amount: string
    item?: { sku?: string | null; name?: string | null; unitOfMeasure?: string | null } | null
  }[]
  subtotal: string
  discountAmount: string
  taxTotal: string
  total: string
  amountApplied?: string
  balance?: string
  customerMessage?: string | null
}

export function salesDetailToPdfInput(
  document: PackableSheetDocument,
  shared: Pick<SalesDocumentPdfInput, 'ink' | 'template' | 'orgName' | 'orgAddress' | 'orgPhone' | 'orgEmail'> & {
    timeZone?: string | null
  },
  extras: Partial<
    Pick<
      SalesDocumentPdfInput,
      'hideAccountBalance' | 'previousQuotationsTotal' | 'partyLabel' | 'paper' | 'title' | 'hiddenMeta'
    >
  > = {},
): SalesDocumentPdfInput {
  const title = extras.title ?? paperTitle(document.type)
  return {
    ...shared,
    timeZone: shared.timeZone ?? undefined,
    title,
    documentType: document.type,
    hiddenMeta: extras.hiddenMeta,
    number: document.number,
    date: document.date,
    createdAt: document.createdAt,
    dueDate: document.dueDate,
    customerName: document.customer.displayName,
    customerAddress: [
      document.customer.billingLine1,
      document.customer.billingLine2,
      document.customer.billingCity,
      document.customer.billingRegion,
    ].filter((part): part is string => Boolean(part)),
    customerEmail: document.customer.email ?? null,
    customerPhone: document.customer.phone ?? null,
    reference: document.reference,
    inRef: document.inRef,
    paymentTerm: document.paymentTerm?.name ?? null,
    workScope: document.workScope,
    workSite: document.workSite || document.project?.siteLocation || null,
    status: document.status,
    currency: document.currencyCode,
    createdByName: document.createdByName,
    approvedByName: document.approvedByName,
    approvedAt: document.approvedAt,
    lines: document.lines.map((line) => ({
      quantity: line.quantity,
      sku: line.item?.sku ?? null,
      description: line.description ?? line.item?.name ?? 'Line',
      unitPrice: line.unitPrice,
      amount: line.amount,
      unitOfMeasure: line.item?.unitOfMeasure ?? null,
    })),
    subtotal: document.subtotal,
    discountAmount: document.discountAmount,
    taxTotal: document.taxTotal,
    total: document.total,
    amountApplied: document.amountApplied,
    balance: document.balance,
    message: document.customerMessage,
    hideAccountBalance: extras.hideAccountBalance,
    previousQuotationsTotal: extras.previousQuotationsTotal,
    partyLabel: extras.partyLabel,
    paper: extras.paper,
  }
}

function paperTitle(type: string): string {
  return (
    SALES_TYPES.find((config) => config.type === type)?.singular ??
    PURCHASE_TYPES.find((config) => config.type === type)?.singular ??
    type
  )
}

/**
 * Several original papers in one PDF. Oldest first. Running totals match the
 * project quotation pack when asked for.
 */
export function renderDocumentPackPdf(input: {
  ink?: PrintInk
  documents: SalesDocumentPdfInput[]
  runningTotals?: boolean
}): Uint8Array {
  const rows: PdfRow[] = []
  let previous = ZERO
  input.documents.forEach((document, index) => {
    if (index > 0) rows.push({ pageBreak: true, runs: [] })
    const previousQuotationsTotal = previous.toFixed(4)
    previous = previous.plus(document.total)
    rows.push(
      ...salesDocumentPdfRows({
        ...document,
        hideAccountBalance: input.runningTotals ? true : document.hideAccountBalance,
        previousQuotationsTotal:
          input.runningTotals && hasPreviousQuotations(previousQuotationsTotal)
            ? previousQuotationsTotal
            : document.previousQuotationsTotal,
      }),
    )
  })
  const first = input.documents[0]
  const continueHeader = first
    ? isTradePaper((first.template ?? DEFAULT_DOCUMENT_TEMPLATE).paperStyle)
      ? tradeContinueHeader(first)
      : merchantContinueHeader(first)
    : []
  return buildTextPdf(rows, { ink: input.ink, continueHeader })
}

/**
 * One PDF for every quotation on a project — the same paper as a single
 * quotation, oldest first. Later papers add the previous quotations' totals.
 */
export function renderProjectQuotationsPdf(input: {
  ink?: PrintInk
  template?: DocumentTemplate | null
  orgName: string
  orgAddress: string[]
  orgPhone: string | null
  orgEmail: string | null
  projectNumber: string
  projectName: string
  siteLocation?: string | null
  customerName: string
  currency: string
  quotations: SalesDocumentPdfInput[]
}): Uint8Array {
  return renderDocumentPackPdf({
    ink: input.ink,
    runningTotals: true,
    documents: input.quotations,
  })
}

/** Page 2+ of a merchant paper: short identity + repeating column headers. */
function merchantContinueHeader(input: SalesDocumentPdfInput): PdfRow[] {
  const template = input.template ?? DEFAULT_DOCUMENT_TEMPLATE
  const accent = merchantAccent(template, input.paper ?? 'customer')
  const ink = merchantPdfInk()
  return [
    {
      size: 9,
      height: 14,
      runs: [
        { text: input.orgName, x: PDF_PAGE.left, bold: true, color: accent },
        {
          text: `${input.title} ${input.number} (continued)`,
          x: PDF_PAGE.right,
          align: 'right',
          bold: true,
          color: ink,
        },
      ],
    },
    { height: 6, runs: [] },
    merchantPdfTableHead(
      [
        { text: 'No', x: COL.no },
        { text: 'Item name', x: COL.item },
        { text: 'Qty', x: COL.qty, align: 'right' },
        { text: 'Unit', x: COL.qty + 48, align: 'right' },
        { text: 'Rate', x: COL.rate, align: 'right' },
        { text: 'Amount', x: COL.amount, align: 'right' },
      ],
      accent,
    ),
  ]
}

/** Trade line table columns — room for Unit and Unit price without overlap. */
const TRADE_COL = {
  tax: 268,
  date: 340,
  qty: 400,
  unit: 445,
  rate: 505,
  amount: PDF_PAGE.right,
} as const

/** Page 2+ of a trade paper: short identity + repeating column headers. */
function tradeContinueHeader(input: SalesDocumentPdfInput): PdfRow[] {
  const muted = merchantPdfMuted()
  const ink = merchantPdfInk()
  const docTitle = tradeDocTitle(input)
  return [
    {
      size: 9,
      height: 14,
      runs: [
        { text: input.orgName, x: PDF_PAGE.left, bold: true, color: ink },
        {
          text: `${docTitle} #${input.number} (continued)`,
          x: PDF_PAGE.right,
          align: 'right',
          bold: true,
          color: muted,
        },
      ],
    },
    { height: 6, runs: [] },
    {
      size: 8,
      height: 14,
      rule: true,
      runs: [
        { text: 'Description', x: PDF_PAGE.left, bold: true },
        { text: 'Taxes', x: TRADE_COL.tax, align: 'right', bold: true },
        { text: 'Date req.', x: TRADE_COL.date, align: 'right', bold: true },
        { text: 'Qty', x: TRADE_COL.qty, align: 'right', bold: true },
        { text: 'Unit', x: TRADE_COL.unit, align: 'right', bold: true },
        { text: 'Unit price', x: TRADE_COL.rate, align: 'right', bold: true },
        { text: 'Amount', x: TRADE_COL.amount, align: 'right', bold: true },
      ],
    },
  ]
}

/** Same Trade sheet as on-screen TradePaper print. */
function tradeDocumentPdfRows(input: SalesDocumentPdfInput): PdfRow[] {
  const muted = merchantPdfMuted()
  const ink = merchantPdfInk()
  const money = (value: string) => formatMoney(value, input.currency)
  const rows: PdfRow[] = []
  const purchase = (input.partyLabel ?? '').toLowerCase() === 'vendor' || input.paper === 'vendor'
  const docTitle = tradeDocTitle(input)
  const headline = `${docTitle} #${input.number}`
  const calendar =
    typeof input.date === 'string' && isCalendarDate(input.date)
      ? input.date
      : input.date instanceof Date
        ? toCalendarDate(input.date)
        : null
  const date = calendar
    ? formatLongTransactionDate(calendar, input.createdAt, input.timeZone || 'UTC')
    : String(input.date)
  /** Narrow Date req. cell — same short form the Trade paper table shows. */
  const dateReq = calendar ? formatDate(calendar, 'en-GB') : date
  const accent = merchantAccent(input.template, purchase ? 'vendor' : 'customer')
  const party = (input.partyLabel ?? (purchase ? 'Vendor' : 'Bill to')).toUpperCase()
  const status = (STATUS_LABELS[input.status ?? ''] ?? input.status ?? '').replaceAll('_', ' ').toUpperCase()
  const statusFill =
    status === 'PAID' ? ([0.016, 0.471, 0.341] as const) : status === 'UNPAID' ? ([0.745, 0.071, 0.235] as const) : accent
  const addressLine = input.customerAddress
    .map(cleanPart)
    .filter(Boolean)
    .filter((part) => part.toLowerCase() !== input.customerName.trim().toLowerCase())
    .join(', ')
  const dateCaption = purchase ? 'Bill date' : paperDateLabel(input.documentType)

  rows.push(
    ...merchantPdfLetterhead({
      orgName: input.orgName,
      orgAddress: input.orgAddress,
      orgPhone: input.orgPhone,
      orgEmail: input.orgEmail,
      accent,
    }),
  )
  rows.push({
    size: 8,
    height: 12,
    runs: [
      { text: party, bold: true, color: accent },
      { text: docTitle, x: PDF_PAGE.right, align: 'right', bold: true, color: accent },
    ],
  })
  rows.push({
    size: 11,
    height: 14,
    runs: [
      { text: input.customerName, bold: true, color: ink },
      { text: input.number, x: PDF_PAGE.right, align: 'right', bold: true, color: ink },
    ],
  })
  if (addressLine) {
    rows.push({
      size: 9,
      height: 12,
      runs: [
        { text: 'Address', color: muted },
        { text: addressLine.slice(0, 56), x: 90, color: ink },
      ],
    })
  }
  if (input.customerPhone?.trim()) {
    rows.push({
      size: 9,
      height: 12,
      runs: [
        { text: 'Phone', color: muted },
        { text: input.customerPhone.trim(), x: 90, color: ink },
      ],
    })
  }
  const numberBarcode = pdfBarcodeRow(input.number, { align: 'right', height: 36 })
  if (numberBarcode) rows.push(numberBarcode)
  if (status) {
    rows.push({
      size: 8,
      height: 14,
      fill: statusFill,
      fillFrom: PDF_PAGE.right - 72,
      fillTo: PDF_PAGE.right,
      runs: [{ text: status, x: PDF_PAGE.right - 8, align: 'right', bold: true, color: WHITE }],
    })
  }
  rows.push({
    size: 8,
    height: 12,
    runs: [
      { text: dateCaption.toUpperCase(), x: PDF_PAGE.right, align: 'right', bold: true, color: accent },
    ],
  })
  rows.push({
    size: 9,
    height: 13,
    runs: [{ text: date, x: PDF_PAGE.right, align: 'right', color: ink }],
  })

  // Black headline — same as TradePaper <h2>, not accent teal.
  rows.push({ size: 18, height: 28, runs: [{ text: headline, color: ink }] })
  rows.push({
    size: 8,
    height: 12,
    runs: [
      { text: purchase ? 'Purchase Representative:' : 'Sales person:', bold: true, color: ink },
      { text: purchase ? 'Your Order Reference:' : 'Reference:', x: 220, bold: true, color: ink },
      { text: 'Order Date:', x: 400, bold: true, color: ink },
    ],
  })
  rows.push({
    size: 9,
    height: 16,
    runs: [
      { text: (input.createdByName?.trim() || '—').slice(0, 28), color: ink },
      { text: input.reference?.trim() || '—', x: 220, color: ink },
      { text: date, x: 400, color: ink },
    ],
  })
  if (input.workSite?.trim() || input.workScope?.trim()) {
    rows.push({
      size: 8,
      height: 12,
      runs: [
        { text: 'Work site:', bold: true, color: ink },
        { text: 'Work / job:', x: 300, bold: true, color: ink },
      ],
    })
    rows.push({
      size: 9,
      height: 14,
      runs: [
        { text: input.workSite?.trim() || '—', color: ink },
        {
          text: input.workScope?.trim()
            ? `${input.workScope.trim()} · Client: ${input.customerName}`
            : '—',
          x: 300,
          color: ink,
        },
      ],
    })
  }
  const remarks = input.message?.trim() || (input.template ?? DEFAULT_DOCUMENT_TEMPLATE).terms.trim() || '—'
  rows.push({ height: 6, runs: [] })
  rows.push({
    size: 9,
    height: 16,
    runs: [
      { text: 'Remarks:', x: PDF_PAGE.left, bold: true, color: ink },
      { text: remarks.slice(0, 88), x: 100, color: ink },
    ],
  })

  rows.push({
    size: 8,
    height: 14,
    runs: [
      { text: 'Description', bold: true, color: ink },
      { text: 'Taxes', x: TRADE_COL.tax, align: 'right', bold: true, color: ink },
      { text: 'Date req.', x: TRADE_COL.date, align: 'right', bold: true, color: ink },
      { text: 'Qty', x: TRADE_COL.qty, align: 'right', bold: true, color: ink },
      { text: 'Unit', x: TRADE_COL.unit, align: 'right', bold: true, color: ink },
      { text: 'Unit price', x: TRADE_COL.rate, align: 'right', bold: true, color: ink },
      { text: 'Amount', x: TRADE_COL.amount, align: 'right', bold: true, color: ink },
    ],
    rule: true,
  })
  input.lines.forEach((line, index) => {
    const qty = Number.isFinite(Number(line.quantity)) ? Number(line.quantity).toFixed(3) : line.quantity
    const unit = line.unitOfMeasure?.trim() || 'EACH'
    const taxText =
      line.taxAmount != null && Number(line.taxAmount) > 0 ? money(String(line.taxAmount)) : ''
    rows.push({
      size: 8,
      height: 14,
      fill: index % 2 === 1 ? [0.953, 0.957, 0.965] : undefined,
      fillInset: PDF_PAGE.left,
      runs: [
        { text: (line.description || line.sku || '').slice(0, 34), color: ink },
        { text: taxText, x: TRADE_COL.tax, align: 'right', color: ink },
        { text: dateReq, x: TRADE_COL.date, align: 'right', color: ink },
        { text: qty, x: TRADE_COL.qty, align: 'right', color: ink },
        { text: unit.toUpperCase(), x: TRADE_COL.unit, align: 'right', color: ink },
        {
          text: Number.isFinite(Number(line.unitPrice)) ? Number(line.unitPrice).toFixed(3) : line.unitPrice,
          x: TRADE_COL.rate,
          align: 'right',
          color: ink,
        },
        { text: money(line.amount), x: TRADE_COL.amount, align: 'right', color: ink },
      ],
    })
  })

  rows.push({ size: 6, height: 10, runs: [] })
  // Standard stack: Subtotal → (tax) → Total → Amount paid → Balance due.
  rows.push({
    size: 9,
    height: 13,
    keepId: 'trade-totals',
    runs: [
      { text: 'Subtotal', x: 430, color: ink },
      { text: money(input.subtotal), x: TRADE_COL.amount, align: 'right', color: ink },
    ],
  })
  if (purchase && input.documentType !== 'PURCHASE_ORDER') {
    rows.push({
      size: 9,
      height: 13,
      keepId: 'trade-totals',
      runs: [
        { text: 'Taxes', x: 430, color: ink },
        { text: money(input.taxTotal), x: TRADE_COL.amount, align: 'right', color: ink },
      ],
    })
  }
  rows.push({
    size: 10,
    height: 16,
    keepId: 'trade-totals',
    rule: true,
    runs: [
      { text: 'Total', x: 430, bold: true, color: ink },
      { text: money(input.total), x: TRADE_COL.amount, align: 'right', bold: true, color: ink },
    ],
  })
  if (!purchase || input.documentType === 'PURCHASE_ORDER') {
    const paid = Number(input.amountApplied || 0)
    if (paid > 0.004) {
      const paidLabel = input.documentType === 'PURCHASE_ORDER' ? 'Bill payment' : 'Amount paid'
      rows.push({
        size: 9,
        height: 13,
        keepId: 'trade-totals',
        runs: [
          { text: paidLabel, x: 430, color: ink },
          {
            text: `−${money(input.amountApplied || '0')}`,
            x: TRADE_COL.amount,
            align: 'right',
            color: ink,
          },
        ],
      })
    }
    rows.push({
      size: 10,
      height: 14,
      keepId: 'trade-totals',
      runs: [
        { text: 'Balance due', x: 430, bold: true, color: ink },
        {
          text: money(input.balance ?? input.total),
          x: TRADE_COL.amount,
          align: 'right',
          bold: true,
          color: ink,
        },
      ],
    })
  }
  return rows
}

/** Same labels as TradePaper / MerchantInvoice TITLES on screen. */
const PAPER_TITLES: Record<string, string> = {
  INVOICE: 'INVOICE',
  CREDIT_MEMO: 'CREDIT NOTE',
  ESTIMATE: 'ESTIMATE',
  QUOTATION: 'QUOTATION',
  SALES_ORDER: 'SALES ORDER',
  SALES_RECEIPT: 'SALES RECEIPT',
  REFUND_RECEIPT: 'REFUND',
  BILL: 'BILL',
  EXPENSE: 'EXPENSE',
  VENDOR_CREDIT: 'VENDOR CREDIT',
  PURCHASE_ORDER: 'PURCHASE ORDER',
  PURCHASE_REQUEST: 'PURCHASE REQUEST',
  RFQ: 'RFQ',
}

function tradeDocTitle(input: SalesDocumentPdfInput): string {
  if (input.documentType && PAPER_TITLES[input.documentType]) {
    return PAPER_TITLES[input.documentType]
  }
  const fromType = input.documentType
    ? (SALES_TYPES.find((row) => row.type === input.documentType)?.singular ??
        PURCHASE_TYPES.find((row) => row.type === input.documentType)?.singular)
    : null
  return (fromType ?? input.title).toUpperCase()
}

function lineItemLabel(row: { sku: string | null; description: string }): string {
  const name = row.description.trim() || 'Line'
  const sku = row.sku?.trim()
  if (!sku) return name
  if (name.toLowerCase().includes(sku.toLowerCase())) return name
  return `${name} (${sku})`
}

function cleanPart(value: string): string {
  return value
    .trim()
    .replace(/,+/g, ',')
    .replace(/\s*,\s*/g, ', ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim()
}

function trimNumber(value: string): string {
  const n = Number(value)
  if (!Number.isFinite(n)) return value
  return n.toFixed(2)
}

/**
 * Match MerchantInvoice: invoices/receipts show PAID/UNPAID; quotations and
 * estimates keep Open / Accepted / Declined — they are not collectible yet.
 */
function paperStatusLabel(
  status: string | null | undefined,
  balance: string | null | undefined,
  documentType?: string | null,
): string {
  if (!status) return ''
  if (!paperShowsMoneyStatus(documentType)) {
    return (STATUS_LABELS[status] ?? status).replaceAll('_', ' ').toUpperCase()
  }
  if (status === 'PAID') return 'PAID'
  const owed = balance != null && Number(balance) > 0.004
  if (owed || status === 'OPEN' || status === 'PARTIAL') return 'UNPAID'
  return (STATUS_LABELS[status] ?? status).replaceAll('_', ' ').toUpperCase()
}
