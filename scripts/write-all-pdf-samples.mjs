/**
 * One sample PDF of every paper the system can download.
 * Run: node --import tsx scripts/write-all-pdf-samples.mjs
 */
import Module from 'node:module'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { homedir } from 'node:os'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const stub = path.join(root, 'tests/stubs/server-only.ts')
const orig = Module._resolveFilename
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === 'server-only') return stub
  return orig.call(this, request, parent, isMain, options)
}

const { Decimal } = await import(pathToFileURL(path.join(root, 'node_modules/decimal.js/decimal.mjs')).href)
const { DEFAULT_DOCUMENT_TEMPLATE } = await import(pathToFileURL(path.join(root, 'lib/document-template.ts')).href)
const { buildTextPdf } = await import(pathToFileURL(path.join(root, 'lib/pdf-text.ts')).href)
const { SALES_TYPES } = await import(pathToFileURL(path.join(root, 'lib/sales-types.ts')).href)
const { PURCHASE_TYPES } = await import(pathToFileURL(path.join(root, 'lib/purchase-types.ts')).href)
const salesPdf = await import(pathToFileURL(path.join(root, 'server/reports/sales-document-pdf.ts')).href)
const { renderDeliveryNotePdf } = await import(pathToFileURL(path.join(root, 'server/reports/delivery-note-pdf.ts')).href)
const { renderDeliveryReportPdf } = await import(pathToFileURL(path.join(root, 'server/reports/delivery-report-pdf.ts')).href)
const { renderCustomerStatementPdf } = await import(
  pathToFileURL(path.join(root, 'server/reports/customer-statement-pdf.ts')).href
)
const { renderStoreTicketPdf } = await import(pathToFileURL(path.join(root, 'server/reports/store-ticket-pdf.ts')).href)
const { renderPayslipPdf } = await import(pathToFileURL(path.join(root, 'server/reports/payslip-pdf.ts')).href)
const { renderReportCardPdf } = await import(pathToFileURL(path.join(root, 'server/reports/report-card-pdf.ts')).href)
const { renderMonthPdf } = await import(pathToFileURL(path.join(root, 'server/reports/period-export.ts')).href)

const ORG = {
  orgName: 'AL FURAAT GROUP OF COMPANY',
  orgAddress: ['Furaat Store, Balcad Street, Kismaayo, Lower Juba, SO'],
  orgPhone: '252-617305588',
  orgEmail: 'alfuraat.plastic@gmail.com',
}

const trade = { ...DEFAULT_DOCUMENT_TEMPLATE, paperStyle: 'trade', terms: 'Sample terms.' }
const merchant = { ...DEFAULT_DOCUMENT_TEMPLATE, paperStyle: 'merchant', terms: 'Sample terms.' }

function salesPaper(type, number, extra = {}) {
  return {
    ...ORG,
    template: trade,
    title: extra.title ?? type,
    documentType: type,
    number,
    date: '2026-10-19',
    createdAt: new Date('2026-10-18T21:31:00Z'),
    timeZone: 'Africa/Mogadishu',
    dueDate: '2026-11-19',
    customerName: '22',
    customerAddress: ['Kismaayo'],
    customerEmail: null,
    customerPhone: '252-610000000',
    reference: 'PO-18',
    status: extra.status ?? 'OPEN',
    currency: 'USD',
    createdByName: 'Abdisalam Abdullahi Mohamed',
    lines: [
      {
        quantity: '10',
        sku: 'PVC-11',
        description: 'MEESO KUURBO 11 PVC',
        unitPrice: '5',
        amount: '50',
        unitOfMeasure: 'EACH',
      },
    ],
    subtotal: '50',
    discountAmount: '0',
    taxTotal: '0',
    total: '50',
    amountApplied: '13',
    balance: '37',
    message: 'Sample paper.',
    ...extra,
  }
}

function pagesOf(pdf) {
  const text = Buffer.from(pdf).toString('latin1')
  return (text.match(/\/Type \/Page(?!s)/g) ?? []).length
}

function extractObjects(pdf) {
  const objects = []
  const re = /^(\d+) 0 obj\n/gm
  const starts = []
  let match
  while ((match = re.exec(pdf))) {
    starts.push({ id: Number(match[1]), at: match.index + match[0].length })
  }
  for (const start of starts) {
    const end = pdf.indexOf('\nendobj\n', start.at)
    if (end < 0) throw new Error(`Broken PDF object ${start.id}`)
    objects.push({ id: start.id, body: pdf.slice(start.at, end) })
  }
  return objects
}

function isPages(body) {
  return /\/Type \/Pages\b/.test(body)
}
function isCatalog(body) {
  return /\/Type \/Catalog\b/.test(body)
}
function isPage(body) {
  return /\/Type \/Page(?!s)/.test(body)
}

function remapRefs(body, map) {
  return body.replace(/(\d+) 0 R/g, (all, raw) => {
    const next = map.get(Number(raw))
    return next ? `${next} 0 R` : all
  })
}

function mergePdfs(parts) {
  const pieces = []
  for (const bytes of parts) {
    const text = Buffer.from(bytes).toString('latin1')
    const map = new Map()
    const start = pieces.length
    for (const object of extractObjects(text)) {
      if (isPages(object.body) || isCatalog(object.body)) continue
      map.set(object.id, pieces.length + 1)
      pieces.push({ body: object.body, isPage: isPage(object.body) })
    }
    for (let index = start; index < pieces.length; index++) {
      pieces[index].body = remapRefs(pieces[index].body, map)
    }
  }

  const pageIds = []
  pieces.forEach((piece, index) => {
    if (piece.isPage) pageIds.push(index + 1)
  })
  const pagesId = pieces.length + 1
  for (const piece of pieces) {
    if (!piece.isPage) continue
    piece.body = piece.body.replace(/\/Parent \d+ 0 R/, `/Parent ${pagesId} 0 R`)
  }
  pieces.push({
    isPage: false,
    body: `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
  })
  const catalogId = pieces.length + 1
  pieces.push({
    isPage: false,
    body: `<< /Type /Catalog /Pages ${pagesId} 0 R >>`,
  })

  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  pieces.forEach((piece, index) => {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${piece.body}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${pieces.length + 1}\n`
  pdf += '0000000000 65535 f \n'
  for (let index = 1; index < offsets.length; index++) {
    pdf += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer << /Size ${pieces.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(pdf, 'latin1')
}

const sections = []

function add(title, bytes) {
  const count = pagesOf(bytes)
  sections.push({ title, bytes, count })
}

add('Invoice — Trade paper', salesPdf.renderSalesDocumentPdf(salesPaper('INVOICE', 'INV-22419', { status: 'PARTIAL' })))
add(
  'Invoice — Merchant paper',
  salesPdf.renderSalesDocumentPdf(salesPaper('INVOICE', 'INV-22419', { template: merchant, status: 'PARTIAL' })),
)
for (const config of SALES_TYPES) {
  if (config.type === 'INVOICE') continue
  add(config.singular, salesPdf.renderSalesDocumentPdf(salesPaper(config.type, `${config.slug.slice(0, 3).toUpperCase()}-1001`)))
}
for (const config of PURCHASE_TYPES) {
  add(
    config.singular,
    salesPdf.renderSalesDocumentPdf(
      salesPaper(config.type, `${config.slug.slice(0, 3).toUpperCase()}-2001`, {
        title: config.singular,
        partyLabel: 'Vendor',
        paper: 'vendor',
        customerName: 'Furaat Supplier',
      }),
    ),
  )
}

add(
  'Sales pack (many invoices, one PDF)',
  salesPdf.renderDocumentPackPdf({
    documents: [
      salesPaper('INVOICE', 'INV-1001'),
      salesPaper('INVOICE', 'INV-1002', { total: '20', subtotal: '20', balance: '20', amountApplied: '0' }),
    ],
  }),
)
add(
  'Purchase pack (many bills, one PDF)',
  salesPdf.renderDocumentPackPdf({
    documents: [
      salesPaper('BILL', 'BILL-1001', { partyLabel: 'Vendor', paper: 'vendor', customerName: 'Furaat Supplier' }),
      salesPaper('BILL', 'BILL-1002', { partyLabel: 'Vendor', paper: 'vendor', customerName: 'Furaat Supplier' }),
    ],
  }),
)
add(
  'Project quotations',
  salesPdf.renderProjectQuotationsPdf({
    ...ORG,
    template: trade,
    projectNumber: 'PRJ-1',
    projectName: 'Alanley villa',
    siteLocation: 'Kismaayo',
    customerName: '22',
    currency: 'USD',
    quotations: [
      salesPaper('QUOTATION', 'QT-1', { total: '100', subtotal: '100', balance: '100', amountApplied: '0' }),
      salesPaper('QUOTATION', 'QT-2', { total: '250', subtotal: '250', balance: '250', amountApplied: '0' }),
    ],
  }),
)

add(
  'Delivery note',
  renderDeliveryNotePdf({
    ...ORG,
    template: trade,
    number: 'DN-1001',
    date: '2026-10-19',
    issuedAt: new Date('2026-10-19T09:00:00Z'),
    timeZone: 'Africa/Mogadishu',
    customerName: '22',
    shipping: ['Kismaayo'],
    customerPhone: '252-610000000',
    salesNumber: 'INV-22419',
    storeName: 'Furaat Store',
    carrier: null,
    notes: 'Sample delivery.',
    lines: [
      {
        lineNumber: 1,
        itemName: 'MEESO KUURBO 11 PVC',
        description: null,
        storeName: 'Furaat Store',
        quantity: '10',
        ticketNumber: 'TK-1001',
      },
    ],
  }),
)

add(
  'Purchase delivery report',
  renderDeliveryReportPdf({
    ...ORG,
    template: trade,
    currency: 'USD',
    filterLabel: 'Open purchase orders',
    orders: [
      {
        number: 'PO-2001',
        vendorName: 'Furaat Supplier',
        date: '2026-10-01',
        orderedQty: '10',
        receivedQty: '4',
        outstandingQty: '6',
        orderedValue: '50',
        receivedValue: '20',
        outstandingValue: '30',
        lines: [
          {
            itemName: 'MEESO KUURBO 11 PVC',
            description: null,
            ordered: '10',
            received: '4',
            outstanding: '6',
            outstandingValue: '30',
          },
        ],
      },
    ],
  }),
)

const statementEntry = {
  id: '1',
  kind: 'INVOICE',
  number: 'INV-22419',
  date: new Date('2026-10-19'),
  dueDate: new Date('2026-11-19'),
  description: 'MEESO KUURBO 11 PVC',
  charge: new Decimal(50),
  credit: new Decimal(13),
  openAmount: new Decimal(37),
  original: new Decimal(50),
  balance: new Decimal(37),
  status: 'PARTIAL',
  lines: [],
  href: '/sales/invoices/1',
}

add(
  'Customer statement',
  renderCustomerStatementPdf({
    ...ORG,
    template: trade,
    customerName: '22',
    address: ['Kismaayo'],
    email: null,
    currency: 'USD',
    from: '2026-10-01',
    to: '2026-10-31',
    opening: '$0.00',
    charges: '$50.00',
    credits: '$13.00',
    closing: '$37.00',
    filter: { view: 'detail', type: 'all', status: 'all', totals: 'band' },
    ledger: true,
    entries: [statementEntry],
  }),
)
add(
  'Vendor statement',
  renderCustomerStatementPdf({
    ...ORG,
    template: trade,
    heading: 'VENDOR STATEMENT',
    customerName: 'Furaat Supplier',
    address: ['Kismaayo'],
    email: null,
    currency: 'USD',
    from: '2026-10-01',
    to: '2026-10-31',
    opening: '$0.00',
    charges: '$50.00',
    credits: '$0.00',
    closing: '$50.00',
    filter: { view: 'detail', type: 'all', status: 'all', totals: 'band' },
    ledger: true,
    entries: [{ ...statementEntry, kind: 'BILL', number: 'BILL-2001', credit: new Decimal(0), balance: new Decimal(50) }],
  }),
)

add(
  'Store ticket',
  renderStoreTicketPdf({
    ...ORG,
    template: trade,
    number: 'TK-1001',
    date: '2026-10-19',
    createdAt: new Date('2026-10-19T09:00:00Z'),
    timeZone: 'Africa/Mogadishu',
    originLabel: 'Sale',
    itemName: 'MEESO KUURBO 11 PVC',
    quantity: '10',
    storeName: 'Furaat Store',
    toStoreName: null,
    customerName: '22',
    salesNumber: 'INV-22419',
    deliveryNumber: 'DN-1001',
    sellerName: 'Abdisalam Abdullahi Mohamed',
  }),
)

add(
  'Payslip',
  renderPayslipPdf({
    ...ORG,
    template: trade,
    number: 'PS-1001',
    employeeName: 'Abdisalam Abdullahi Mohamed',
    department: 'Sales',
    periodStart: '2026-10-01',
    periodEnd: '2026-10-31',
    gross: '400.00',
    deductions: '20.00',
    employer: '0.00',
    net: '380.00',
    ytdGross: '4000.00',
    ytdNet: '3800.00',
    lines: [
      { label: 'Basic', amount: '400.00', kind: 'EARNING', affectsNet: true },
      { label: 'Income tax', amount: '20.00', kind: 'DEDUCTION', affectsNet: true },
    ],
  }),
)

add(
  'Student report card',
  renderReportCardPdf({
    ...ORG,
    template: trade,
    studentName: 'Hodan Ali',
    admissionNumber: 'ADM-12',
    programName: 'Form 2',
    termName: 'Term 1',
    overallAverage: '82.00%',
    overallHorn: 'A',
    classRank: '3',
    attendanceRate: '96%',
    classes: [
      {
        className: 'Form 2A',
        teacherName: 'Amina',
        average: '82.00%',
        horn: 'A',
        rank: '3/30',
        subjects: [
          {
            subjectName: 'Mathematics',
            average: '80%',
            horn: 'A',
            rows: [{ name: 'Midterm', score: '40', max: '50' }],
          },
        ],
      },
    ],
  }),
)

add(
  'Month journal',
  renderMonthPdf({
    org: { name: ORG.orgName, phone: ORG.orgPhone, email: ORG.orgEmail, address: ORG.orgAddress[0] },
    label: 'October 2026',
    from: '2026-10-01',
    to: '2026-10-31',
    currency: 'USD',
    income: '$50.00',
    expenses: '$0.00',
    net: '$50.00',
    accent: trade.accent,
    paperStyle: 'trade',
    rows: [
      {
        journalNumber: 'JE-1001',
        date: new Date('2026-10-19'),
        postedAt: new Date('2026-10-19T00:31:00Z'),
        memo: 'INV-22419 MEESO KUURBO',
        sourceType: 'INVOICE',
        source: { number: 'INV-22419', partyName: '22' },
        total: '50',
      },
    ],
  }),
)

add(
  'Deleted invoice (trash)',
  salesPdf.renderSalesDocumentPdf(
    salesPaper('INVOICE', 'INV-9', {
      title: 'Invoice',
      status: 'DELETED',
      message: null,
    }),
  ),
)

let page = 2
const contents = sections.map((section) => {
  const line = `${section.title}  ·  page ${page}`
  page += section.count
  return line
})

const cover = buildTextPdf([
  { size: 18, height: 28, runs: [{ text: 'AL FURAAT GROUP OF COMPANY', bold: true }] },
  { size: 14, height: 22, runs: [{ text: 'Sample of every PDF in the system', bold: true }] },
  {
    size: 9,
    height: 16,
    runs: [{ text: 'One page (or pack) for each place that downloads a PDF. Sample figures only.' }],
  },
  { height: 8, runs: [] },
  ...contents.map((text) => ({ size: 10, height: 14, runs: [{ text }] })),
])

const merged = mergePdfs([cover, ...sections.map((section) => section.bytes)])
const out = path.join(homedir(), 'Downloads', 'SOM-all-pdf-samples.pdf')
writeFileSync(out, merged)
console.log(`${out}`)
console.log(`${1 + sections.reduce((sum, section) => sum + section.count, 0)} pages`)
for (const section of sections) console.log(`- ${section.title} (${section.count})`)
