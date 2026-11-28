/**
 * Writes Desktop PDF samples that match the in-app MerchantInvoice print paper
 * (logo/brand mark + company + TEL/EMAIL/ADDR + Code 128 barcode + coloured bands).
 *
 * Run: node --import tsx scripts/write-screen-pdf-samples.mjs
 *  or: node scripts/write-screen-pdf-samples.mjs
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)

/** Prefer the same Code 128 helper the app uses; fall back to a tiny inline encoder. */
function loadCode128Svg() {
  try {
    // Compiled / TS path via tsx when launched with --import tsx
    return require('../lib/barcode-code128-svg.ts').code128Svg
  } catch {
    try {
      return require('../lib/barcode-code128-svg.js').code128Svg
    } catch {
      return inlineCode128Svg
    }
  }
}

const CODE128 = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212',
  '221213', '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221',
  '223211', '221132', '221231', '213212', '223112', '312131', '311222', '321122', '321221',
  '312212', '322112', '322211', '212123', '212321', '232121', '111323', '131123', '131321',
  '112313', '132113', '132311', '211313', '231113', '231311', '112133', '112331', '132131',
  '113123', '113321', '133121', '313121', '211331', '231131', '213113', '213311', '213131',
  '311123', '311321', '331121', '312113', '312311', '332111', '314111', '221411', '431111',
  '111224', '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114',
  '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', '111242',
  '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311',
  '113141', '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
]

function inlineCode128Svg(text, options = {}) {
  const raw = String(text).trim()
  const height = options.height ?? 40
  const moduleWidth = options.moduleWidth ?? 1.15
  const showText = options.showText ?? true
  const values = [...raw].map((ch) => ch.charCodeAt(0) - 32)
  let checksum = 104
  values.forEach((value, i) => {
    checksum += value * (i + 1)
  })
  checksum %= 103
  const sequence = [104, ...values, checksum, 106]
  const bars = []
  let x = 0
  for (const index of sequence) {
    const pattern = CODE128[index]
    let bar = true
    for (const digit of pattern) {
      const w = Number(digit) * moduleWidth
      if (bar) bars.push({ x, w })
      x += w
      bar = !bar
    }
  }
  const quiet = moduleWidth * 10
  const width = x + quiet * 2
  const barHeight = showText ? height - 14 : height
  const rects = bars
    .map(
      (bar) =>
        `<rect x="${(quiet + bar.x).toFixed(2)}" y="0" width="${bar.w.toFixed(2)}" height="${barHeight}" fill="#000"/>`,
    )
    .join('')
  const label = showText
    ? `<text x="${(width / 2).toFixed(2)}" y="${height - 2}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11" fill="#000">${esc(raw)}</text>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width.toFixed(2)}" height="${height}" viewBox="0 0 ${width.toFixed(2)} ${height}" role="img" aria-label="${esc(raw)}">${rects}${label}</svg>`
}

const code128Svg = loadCode128Svg()

function barcodeBlock(value) {
  const svg = code128Svg(value, { height: 40, moduleWidth: 1.15, showText: true })
  return `<div class="barcode">${svg}</div>`
}

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const outRoot = join(homedir(), 'Desktop', 'blue-plastic-pdf-samples')
const htmlDir = join(outRoot, 'html')
const pdfDir = join(outRoot, 'pdfs')
const pageDir = join(outRoot, 'pages')

const ACCENT = '#1eb8ae'
const VENDOR = '#0e7490'
const WASH = 'color-mix(in srgb, #1eb8ae 16%, white)'
const WASH_V = 'color-mix(in srgb, #0e7490 16%, white)'

const COMPANY = {
  name: 'Blue Plastic Trading',
  mark: 'BP',
  phone: '+252 61 000 0000',
  email: 'info@blueplastic.example',
  address: 'Balcad Street, Kismaayo, Somalia',
  tax: 'TIN-123456',
}

const LINES = [
  { no: 1, item: 'PVC pipe 110mm', qty: '10', unit: 'PCS', rate: '12.50', amount: '125.00' },
  { no: 2, item: 'Elbow 90°', qty: '5', unit: 'PCS', rate: '3.00', amount: '15.00' },
]

function esc(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function paperCss() {
  return `
@page { size: A4; margin: 12mm; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; color: #1f2933;
  font-family: "Segoe UI", system-ui, -apple-system, sans-serif; }
.merchant-invoice {
  background: #fff; color: #1f2933; font-size: 13px;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
.hdr { display: flex; justify-content: space-between; gap: 1.5rem; align-items: flex-start;
  padding: 1.5rem 2rem 1rem; }
.brand { display: flex; gap: 0.75rem; align-items: flex-start; min-width: 0; }
.mark { width: 3.5rem; height: 3.5rem; border-radius: 0.375rem; display: flex; align-items: center;
  justify-content: center; color: #fff; font-weight: 900; font-size: 0.875rem; letter-spacing: 0.04em;
  flex-shrink: 0; }
.company { font-size: 1.875rem; font-weight: 900; letter-spacing: -0.02em; margin: 0; line-height: 1.1; }
.tax { margin: 0.25rem 0 0; font-size: 11px; color: #5C6B7A; }
.contact { text-align: right; font-size: 11px; line-height: 1.45; color: #3d4c5c; flex-shrink: 0; }
.contact p { margin: 0; }
.grid2 { display: grid; grid-template-columns: 1fr 16rem; gap: 1.5rem; padding: 0 2rem; }
.eyebrow { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.14em; margin: 0; }
.party { margin: 0.25rem 0 0; font-size: 14px; font-weight: 600; }
.meta { margin: 0.75rem 0 0; display: grid; grid-template-columns: 7.5rem 1fr; gap: 0.25rem 0; font-size: 12px; }
.meta dt { color: #5C6B7A; margin: 0; }
.meta dd { margin: 0; }
.doc-side { text-align: right; }
.doc-title { font-size: 1.125rem; font-weight: 900; letter-spacing: 0.04em; margin: 0; }
.doc-no { margin: 0.25rem 0 0; font-weight: 600; }
.barcode { margin-top: 0.5rem; display: flex; justify-content: flex-end; }
.barcode svg { max-width: 100%; height: auto; }
.badge { display: inline-block; margin-top: 0.5rem; border-radius: 0.25rem; padding: 0.15rem 0.5rem;
  font-size: 11px; font-weight: 700; color: #fff; }
.date-label { margin: 0.75rem 0 0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; }
.date-val { margin: 0.15rem 0 0; }
table.lines { width: calc(100% - 4rem); margin: 1.5rem 2rem 0; border-collapse: collapse; font-size: 12px; }
table.lines th { color: #fff; font-size: 11px; font-weight: 700; text-transform: uppercase;
  letter-spacing: 0.04em; padding: 0.35rem 0.5rem; text-align: left; }
table.lines th.num, table.lines td.num { text-align: right; }
table.lines td { padding: 0.35rem 0.5rem; }
.foot { display: grid; grid-template-columns: 1fr 16rem; gap: 1.5rem; padding: 1.5rem 2rem; }
.totals { display: flex; flex-direction: column; gap: 0.2rem; }
.band { display: flex; justify-content: space-between; gap: 0.75rem; padding: 0.25rem 0.5rem;
  color: #fff; font-size: 12px; text-transform: uppercase; }
.band.strong { font-weight: 700; }
.terms { font-size: 11px; color: #5C6B7A; margin: 0; max-width: 28rem; line-height: 1.4; }
.note { font-size: 12px; margin: 0 0 0.75rem; }
`
}

function header(accent) {
  return `<div class="hdr">
  <div class="brand">
    <div class="mark" style="background:${accent}">${esc(COMPANY.mark)}</div>
    <div>
      <h1 class="company" style="color:${accent}">${esc(COMPANY.name)}</h1>
      <p class="tax">Tax reg. ${esc(COMPANY.tax)}</p>
    </div>
  </div>
  <div class="contact">
    <p>TEL: ${esc(COMPANY.phone)}</p>
    <p>EMAIL: ${esc(COMPANY.email)}</p>
    <p>ADDR: ${esc(COMPANY.address)}</p>
  </div>
</div>`
}

function linesTable(accent, wash) {
  const rows = LINES.map(
    (l, i) => `<tr style="background:${i % 2 === 0 ? '#fff' : wash}">
      <td class="num">${l.no}</td>
      <td>${esc(l.item)}</td>
      <td class="num">${l.qty}</td>
      <td class="num">${l.unit}</td>
      <td class="num">${l.rate}</td>
      <td class="num" style="font-weight:500">${l.amount}</td>
    </tr>`,
  ).join('')
  return `<table class="lines">
  <thead>
    <tr style="background:${accent}">
      <th style="width:2rem">No</th>
      <th>Item name</th>
      <th class="num" style="width:4.2rem">Qty</th>
      <th class="num" style="width:3.4rem">Unit</th>
      <th class="num" style="width:5rem">Rate</th>
      <th class="num" style="width:5.4rem">Amount</th>
    </tr>
  </thead>
  <tbody>${rows}</tbody>
</table>`
}

function merchantDoc(opts) {
  const accent = opts.vendor ? VENDOR : ACCENT
  const wash = opts.vendor ? WASH_V : WASH
  const statusBg = opts.paid ? '#047857' : '#be123c'
  const status = opts.paid ? 'PAID' : 'UNPAID'
  const partyLabel = opts.vendor ? 'Vendor' : 'Bill to'
  const dateLabel = opts.dateLabel || (opts.vendor ? 'Bill date' : 'Invoice date')
  const accountLabel = opts.vendor ? 'Vendor account' : 'Customer account'
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(opts.title)}</title>
<style>${paperCss()}</style></head><body>
<article class="merchant-invoice">
${header(accent)}
<div class="grid2">
  <div>
    <p class="eyebrow" style="color:${accent}">${esc(partyLabel)}</p>
    <p class="party">${esc(opts.party)}</p>
    <dl class="meta">
      <dt>Address</dt><dd>${esc(opts.partyAddress)}</dd>
      <dt>Phone</dt><dd>${esc(opts.partyPhone)}</dd>
      <dt>P.O. NO.</dt><dd>PO-1001</dd>
      <dt>${opts.vendor ? 'Entered by' : 'Sales person'}</dt><dd>Sample User</dd>
    </dl>
  </div>
  <div class="doc-side">
    <p class="doc-title" style="color:${accent}">${esc(opts.docTitle)}</p>
    <p class="doc-no">${esc(opts.number)}</p>
    ${barcodeBlock(opts.number)}
    <span class="badge" style="background:${statusBg}">${status}</span>
    <p class="date-label" style="color:${accent}">${esc(dateLabel)}</p>
    <p class="date-val">28 November 2026</p>
  </div>
</div>
${linesTable(accent, wash)}
<div class="foot">
  <div>
    <p class="note">${esc(opts.message || 'Sample paper — same look as Print inside the system.')}</p>
    <p class="eyebrow" style="color:${accent}">${esc(accountLabel)}</p>
    <dl class="meta" style="max-width:16rem">
      <dt>Previous</dt><dd>0.00</dd>
      <dt>${opts.paid ? 'Paid' : 'Still owing'}</dt><dd>${opts.paid ? '140.00' : '140.00'}</dd>
    </dl>
    <p class="terms" style="margin-top:1rem">Payment due within 30 days. Thank you for your business.</p>
  </div>
  <div class="totals">
    <div class="band" style="background:${accent}"><span>Subtotal</span><span>140.00</span></div>
    <div class="band" style="background:${accent}"><span>Tax</span><span>0.00</span></div>
    <div class="band strong" style="background:${accent}"><span>Total</span><span>140.00</span></div>
  </div>
</div>
</article>
</body></html>`
}

function statementHtml() {
  const accent = ACCENT
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Customer statement</title>
<style>${paperCss()}
.stmt-table { width: calc(100% - 4rem); margin: 1rem 2rem 0; border-collapse: collapse; font-size: 12px; }
.stmt-table th { background: ${accent}; color:#fff; text-align:left; padding:0.35rem 0.5rem; font-size:11px; text-transform:uppercase; }
.stmt-table td { padding:0.35rem 0.5rem; border-bottom:1px solid #e5e7eb; }
.stmt-table td.num { text-align:right; font-variant-numeric: tabular-nums; }
</style></head><body>
<article class="merchant-invoice">
${header(accent)}
<div class="grid2" style="padding-bottom:0.75rem">
  <div>
    <p class="eyebrow" style="color:${accent}">Customer statement</p>
    <p class="party">Amina Retail</p>
    <p style="margin:0.35rem 0 0;font-size:12px;color:#5C6B7A">Wadajir, Mogadishu · 1–28 November 2026</p>
  </div>
  <div class="doc-side">
    <p class="doc-title" style="color:${accent}">STATEMENT</p>
    <p class="doc-no">STMT-1001</p>
    ${barcodeBlock('STMT-1001')}
  </div>
</div>
<table class="stmt-table">
  <thead><tr><th>Date</th><th>Document</th><th>Description</th><th class="num">Debit</th><th class="num">Credit</th><th class="num">Balance</th></tr></thead>
  <tbody>
    <tr><td>5 Nov 2026</td><td>INV-1000</td><td>Opening invoice</td><td class="num">50.00</td><td class="num"></td><td class="num">50.00</td></tr>
    <tr style="background:${WASH}"><td>12 Nov 2026</td><td>INV-1001</td><td>November supply</td><td class="num">140.00</td><td class="num"></td><td class="num">190.00</td></tr>
    <tr><td>20 Nov 2026</td><td>PMT-88</td><td>Payment received</td><td class="num"></td><td class="num">40.00</td><td class="num">150.00</td></tr>
  </tbody>
</table>
<div class="foot">
  <div></div>
  <div class="totals">
    <div class="band strong" style="background:${accent}"><span>Amount due</span><span>150.00</span></div>
  </div>
</div>
</article></body></html>`
}

function deliveryHtml() {
  const accent = ACCENT
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Delivery note</title>
<style>${paperCss()}</style></head><body>
<article class="merchant-invoice">
${header(accent)}
<div class="grid2">
  <div>
    <p class="eyebrow" style="color:${accent}">Deliver to</p>
    <p class="party">Amina Retail</p>
    <dl class="meta">
      <dt>Address</dt><dd>Wadajir warehouse, Mogadishu</dd>
      <dt>Phone</dt><dd>+252 61 111 2222</dd>
      <dt>Carrier</dt><dd>Local truck</dd>
    </dl>
  </div>
  <div class="doc-side">
    <p class="doc-title" style="color:${accent}">DELIVERY NOTE</p>
    <p class="doc-no">DN-1001</p>
    ${barcodeBlock('DN-1001')}
    <span class="badge" style="background:${accent}">ISSUED</span>
    <p class="date-label" style="color:${accent}">Date</p>
    <p class="date-val">28 November 2026</p>
  </div>
</div>
${linesTable(accent, WASH)}
</article></body></html>`
}

function ticketHtml() {
  const accent = ACCENT
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Store ticket</title>
<style>${paperCss()}</style></head><body>
<article class="merchant-invoice">
${header(accent)}
<div class="grid2">
  <div>
    <p class="eyebrow" style="color:${accent}">Issue to</p>
    <p class="party">Amina Retail</p>
    <dl class="meta">
      <dt>From store</dt><dd>Main store</dd>
      <dt>Customer</dt><dd>Amina Retail</dd>
      <dt>Sale</dt><dd>INV-1001</dd>
    </dl>
  </div>
  <div class="doc-side">
    <p class="doc-title" style="color:${accent}">STORE TICKET</p>
    <p class="doc-no">TK-1001</p>
    ${barcodeBlock('TK-1001')}
    <span class="badge" style="background:${accent}">SALE ISSUE</span>
    <p class="date-label" style="color:${accent}">Date</p>
    <p class="date-val">28 November 2026</p>
  </div>
</div>
<div style="padding:1.5rem 2rem">
  <p class="eyebrow" style="color:${accent}">Item</p>
  <p class="party">PVC pipe 110mm</p>
  <p style="margin:0.5rem 0 0;font-size:14px"><strong>Qty</strong> 10 pcs</p>
</div>
</article></body></html>`
}

function payslipHtml() {
  const accent = ACCENT
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Payslip</title>
<style>${paperCss()}
.pay { width: calc(100% - 4rem); margin: 1rem 2rem; border-collapse: collapse; font-size: 12px; }
.pay th { background:${accent}; color:#fff; text-align:left; padding:0.35rem 0.5rem; }
.pay td { padding:0.35rem 0.5rem; border-bottom:1px solid #e5e7eb; }
.pay td.num { text-align:right; }
</style></head><body>
<article class="merchant-invoice">
${header(accent)}
<div class="grid2" style="padding-bottom:0.75rem">
  <div>
    <p class="eyebrow" style="color:${accent}">Payslip</p>
    <p class="party">Hodan Ali · Warehouse</p>
    <p style="margin:0.35rem 0 0;font-size:12px;color:#5C6B7A">1–30 November 2026</p>
  </div>
  <div class="doc-side">
    <p class="doc-title" style="color:${accent}">PAYSLIP</p>
    <p class="doc-no">PS-1001</p>
    ${barcodeBlock('PS-1001')}
  </div>
</div>
<table class="pay">
  <thead><tr><th>Line</th><th class="num">Amount</th></tr></thead>
  <tbody>
    <tr><td>Basic</td><td class="num">600.00</td></tr>
    <tr style="background:${WASH}"><td>Housing</td><td class="num">200.00</td></tr>
    <tr><td>PAYE</td><td class="num">−50.00</td></tr>
  </tbody>
</table>
<div class="foot"><div></div>
  <div class="totals">
    <div class="band" style="background:${accent}"><span>Gross</span><span>800.00</span></div>
    <div class="band strong" style="background:${accent}"><span>Net pay</span><span>750.00</span></div>
  </div>
</div>
</article></body></html>`
}

function reportCardHtml() {
  const accent = ACCENT
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Report card</title>
<style>${paperCss()}</style></head><body>
<article class="merchant-invoice">
${header(accent)}
<div class="grid2" style="padding-bottom:0.75rem">
  <div>
    <p class="eyebrow" style="color:${accent}">Student report card</p>
    <p class="party">Yusuf Mohamed · Adm ADM-22</p>
    <p style="margin:0.35rem 0 0;font-size:12px;color:#5C6B7A">Form 2 · Term 1 2026 · Overall 78.50% (B+) · Rank 4 · Attendance 96%</p>
  </div>
  <div class="doc-side">
    <p class="doc-title" style="color:${accent}">REPORT CARD</p>
    <p class="doc-no">RC-ADM-22</p>
    ${barcodeBlock('RC-ADM-22')}
  </div>
</div>
${linesTable(accent, WASH).replace('PVC pipe 110mm', 'Mathematics quiz / exam').replace('Elbow 90°', 'English continuous assessment')}
</article></body></html>`
}

function monthHtml() {
  const accent = ACCENT
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Month export</title>
<style>${paperCss()}</style></head><body>
<article class="merchant-invoice">
${header(accent)}
<div class="grid2" style="padding-bottom:0.75rem">
  <div>
    <p class="eyebrow" style="color:${accent}">Period export</p>
    <p class="party">November 2026</p>
    <p style="margin:0.35rem 0 0;font-size:12px;color:#5C6B7A">1–30 November 2026 · USD</p>
  </div>
  <div class="doc-side">
    <p class="doc-title" style="color:${accent}">MONTH EXPORT</p>
    <p class="doc-no">ME-2026-11</p>
    ${barcodeBlock('ME-2026-11')}
  </div>
</div>
<div class="foot">
  <div></div>
  <div class="totals">
    <div class="band" style="background:${accent}"><span>Income</span><span>140.00</span></div>
    <div class="band" style="background:${accent}"><span>Expenses</span><span>40.00</span></div>
    <div class="band strong" style="background:${accent}"><span>Net</span><span>100.00</span></div>
  </div>
</div>
</article></body></html>`
}

/** Trade paper — same as TradePaper in merchant-invoice.tsx (plain sheet, barcode, company header). */
function tradeCss() {
  return `
@page { size: A4; margin: 12mm; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; color: #374151;
  font-family: "Segoe UI", system-ui, -apple-system, sans-serif; font-size: 12px; line-height: 1.35;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.merchant-invoice { background: #fff; padding: 2rem 2.5rem 1.5rem; }
.hdr { display: flex; justify-content: space-between; gap: 1.5rem; align-items: flex-start; }
.brand { display: flex; gap: 0.75rem; align-items: flex-start; min-width: 0; }
.mark { width: 3.5rem; height: 3.5rem; border-radius: 0.375rem; display: flex; align-items: center;
  justify-content: center; color: #fff; font-weight: 900; font-size: 0.875rem; flex-shrink: 0; }
.company { font-size: 1.875rem; font-weight: 900; letter-spacing: -0.02em; margin: 0; line-height: 1.1; }
.tax { margin: 0.25rem 0 0; font-size: 11px; color: #5C6B7A; }
.contact { text-align: right; font-size: 11px; line-height: 1.45; color: #3d4c5c; }
.contact p { margin: 0; }
.grid2 { display: grid; grid-template-columns: 1fr 16rem; gap: 1.5rem; margin-top: 1.5rem; }
.eyebrow { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.14em; margin: 0; }
.party { margin: 0.25rem 0 0; font-size: 14px; font-weight: 600; }
.meta { margin: 0.75rem 0 0; display: grid; grid-template-columns: 7.5rem 1fr; gap: 0.25rem 0; font-size: 12px; }
.meta dt { color: #5C6B7A; margin: 0; } .meta dd { margin: 0; }
.doc-side { text-align: right; }
.doc-title { font-size: 1.125rem; font-weight: 900; letter-spacing: 0.04em; margin: 0; }
.doc-no { margin: 0.25rem 0 0; font-weight: 600; }
.barcode { margin-top: 0.5rem; display: flex; justify-content: flex-end; }
.barcode svg { max-width: 100%; height: auto; }
.badge { display: inline-block; margin-top: 0.5rem; border-radius: 0.25rem; padding: 0.15rem 0.5rem;
  font-size: 11px; font-weight: 700; color: #fff; }
.date-label { margin: 0.75rem 0 0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; }
.sheet-title { margin: 1.5rem 0 0; font-size: 22px; font-weight: 400; letter-spacing: -0.02em; color: #111827; }
.trio { margin-top: 1.25rem; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 1rem; }
.trio .lab { font-weight: 600; color: #111827; margin: 0; }
.trio .val { margin: 0.25rem 0 0; }
.remarks { margin-top: 1rem; }
.remarks strong { font-weight: 600; }
table.trade { width: 100%; margin-top: 1rem; border-collapse: collapse; font-size: 12px; }
table.trade th { border-bottom: 1px solid #9ca3af; padding: 0.25rem 0; text-align: left; font-weight: 600; color: #111827; }
table.trade th.num, table.trade td.num { text-align: right; }
table.trade td { padding: 0.35rem 0.25rem 0.35rem 0; }
.totals-wrap { display: flex; justify-content: flex-end; padding: 1.5rem 0; }
.totals-wrap dl { width: 12rem; margin: 0; }
.totals-wrap div { display: flex; justify-content: space-between; gap: 0.75rem; margin: 0.2rem 0; }
.totals-wrap .grand { border-top: 1px solid #1f2933; padding-top: 0.25rem; font-weight: 600; }
`
}

function tradeDoc(opts) {
  const accent = opts.vendor ? VENDOR : ACCENT
  const statusBg = opts.paid ? '#047857' : '#be123c'
  const status = opts.paid ? 'PAID' : 'UNPAID'
  const partyLabel = opts.vendor ? 'Vendor' : 'Bill to'
  const dateLabel = opts.dateLabel || (opts.vendor ? 'Bill date' : 'Invoice date')
  const personLabel = opts.vendor ? 'Purchase Representative:' : 'Sales person:'
  const refLabel = opts.vendor ? 'Your Order Reference:' : 'Reference:'
  const rows = LINES.map(
    (l, i) => `<tr style="background:${i % 2 === 0 ? '#fff' : '#f3f4f6'}">
      <td>${esc(l.item)}</td>
      <td class="num"></td>
      <td class="num" style="font-size:11px">28 Nov 2026</td>
      <td class="num">${Number(l.qty).toFixed(3)}</td>
      <td class="num">${l.unit}</td>
      <td class="num">${Number(l.rate).toFixed(3)}</td>
      <td class="num">${l.amount}</td>
    </tr>`,
  ).join('')
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(opts.title)} (Trade)</title>
<style>${tradeCss()}</style></head><body>
<article class="merchant-invoice">
${header(accent)}
<div class="grid2">
  <div>
    <p class="eyebrow" style="color:${accent}">${esc(partyLabel)}</p>
    <p class="party">${esc(opts.party)}</p>
    <dl class="meta">
      <dt>Address</dt><dd>${esc(opts.partyAddress)}</dd>
      <dt>Phone</dt><dd>${esc(opts.partyPhone)}</dd>
    </dl>
  </div>
  <div class="doc-side">
    <p class="doc-title" style="color:${accent}">${esc(opts.docTitle)}</p>
    <p class="doc-no">${esc(opts.number)}</p>
    ${barcodeBlock(opts.number)}
    <span class="badge" style="background:${statusBg}">${status}</span>
    <p class="date-label" style="color:${accent}">${esc(dateLabel)}</p>
    <p style="margin:0.15rem 0 0">28 November 2026</p>
  </div>
</div>
<h2 class="sheet-title">${esc(opts.docTitle)} #${esc(opts.number)}</h2>
<div class="trio">
  <div><p class="lab">${esc(personLabel)}</p><p class="val">Sample User</p></div>
  <div><p class="lab">${esc(refLabel)}</p><p class="val">PO-1001</p></div>
  <div><p class="lab">Order Date:</p><p class="val">28 November 2026</p></div>
</div>
<p class="remarks"><strong>Remarks:</strong> ${esc(opts.message || 'Sample trade paper — same look as Print (Trade) in the system.')}</p>
<table class="trade">
  <thead>
    <tr>
      <th>Description</th>
      <th class="num" style="width:3rem">Taxes</th>
      <th class="num" style="width:5.4rem">Date req.</th>
      <th class="num" style="width:4.4rem">Qty</th>
      <th class="num" style="width:3.2rem">Unit</th>
      <th class="num" style="width:4.4rem">Unit price</th>
      <th class="num" style="width:5.4rem">Amount</th>
    </tr>
  </thead>
  <tbody>${rows}</tbody>
</table>
<div class="totals-wrap">
  <dl>
    <div><dt>Subtotal</dt><dd>140.00</dd></div>
    ${opts.vendor && opts.docTitle !== 'PURCHASE ORDER' ? '<div><dt>Taxes</dt><dd>0.00</dd></div>' : ''}
    <div class="grand"><dt>Total</dt><dd>140.00</dd></div>
    ${
      !opts.vendor || opts.docTitle === 'PURCHASE ORDER'
        ? `<div><dt>${opts.docTitle === 'PURCHASE ORDER' ? 'Bill payment' : 'Amount paid'}</dt><dd>${opts.paid ? '−140.00' : '0.00'}</dd></div>
    <div class="grand"><dt>Balance due</dt><dd>${opts.paid ? '0.00' : '140.00'}</dd></div>`
        : ''
    }
  </dl>
</div>
</article></body></html>`
}

const SAMPLES = [
  {
    slug: '01-invoice',
    title: 'Invoice (Merchant)',
    group: 'merchant',
    html: () =>
      merchantDoc({
        title: 'Invoice',
        docTitle: 'INVOICE',
        number: 'INV-1001',
        party: 'Amina Retail',
        partyAddress: 'Wadajir, Mogadishu',
        partyPhone: '+252 61 111 2222',
      }),
  },
  {
    slug: '02-quotation',
    title: 'Quotation (Merchant)',
    group: 'merchant',
    html: () =>
      merchantDoc({
        title: 'Quotation',
        docTitle: 'QUOTATION',
        number: 'QT-1001',
        party: 'Amina Retail',
        partyAddress: 'Wadajir, Mogadishu',
        partyPhone: '+252 61 111 2222',
        dateLabel: 'Quotation date',
        paid: true,
        message: 'Valid for 14 days.',
      }),
  },
  {
    slug: '03-credit-memo',
    title: 'Credit memo (Merchant)',
    group: 'merchant',
    html: () =>
      merchantDoc({
        title: 'Credit memo',
        docTitle: 'CREDIT NOTE',
        number: 'CM-1001',
        party: 'Amina Retail',
        partyAddress: 'Wadajir, Mogadishu',
        partyPhone: '+252 61 111 2222',
        dateLabel: 'Credit date',
      }),
  },
  {
    slug: '04-sales-receipt',
    title: 'Sales receipt (Merchant)',
    group: 'merchant',
    html: () =>
      merchantDoc({
        title: 'Sales receipt',
        docTitle: 'SALES RECEIPT',
        number: 'SR-1001',
        party: 'Amina Retail',
        partyAddress: 'Wadajir, Mogadishu',
        partyPhone: '+252 61 111 2222',
        dateLabel: 'Receipt date',
        paid: true,
      }),
  },
  {
    slug: '05-bill',
    title: 'Bill (Merchant)',
    group: 'merchant',
    html: () =>
      merchantDoc({
        title: 'Bill',
        docTitle: 'BILL',
        number: 'BILL-1001',
        vendor: true,
        party: 'Horn Vendor Co',
        partyAddress: 'Bakara, Mogadishu',
        partyPhone: '+252 61 333 4444',
      }),
  },
  {
    slug: '06-purchase-order',
    title: 'Purchase order (Merchant)',
    group: 'merchant',
    html: () =>
      merchantDoc({
        title: 'Purchase order',
        docTitle: 'PURCHASE ORDER',
        number: 'PO-1001',
        vendor: true,
        party: 'Horn Vendor Co',
        partyAddress: 'Bakara, Mogadishu',
        partyPhone: '+252 61 333 4444',
        dateLabel: 'Order date',
        paid: true,
      }),
  },
  {
    slug: '07-vendor-credit',
    title: 'Vendor credit (Merchant)',
    group: 'merchant',
    html: () =>
      merchantDoc({
        title: 'Vendor credit',
        docTitle: 'VENDOR CREDIT',
        number: 'VC-1001',
        vendor: true,
        party: 'Horn Vendor Co',
        partyAddress: 'Bakara, Mogadishu',
        partyPhone: '+252 61 333 4444',
        dateLabel: 'Credit date',
      }),
  },
  { slug: '08-customer-statement', title: 'Customer statement', group: 'other', html: statementHtml },
  { slug: '09-delivery-note', title: 'Delivery note', group: 'other', html: deliveryHtml },
  { slug: '10-store-ticket', title: 'Store ticket', group: 'other', html: ticketHtml },
  { slug: '11-payslip', title: 'Payslip', group: 'other', html: payslipHtml },
  { slug: '12-report-card', title: 'School report card', group: 'other', html: reportCardHtml },
  { slug: '13-month-export', title: 'Period month export', group: 'other', html: monthHtml },
  {
    slug: '14-trash-record',
    title: 'Trash record',
    group: 'other',
    html: () =>
      merchantDoc({
        title: 'Trash record',
        docTitle: 'TRASH RECORD',
        number: 'INV-0999',
        party: 'Amina Retail',
        partyAddress: 'Wadajir, Mogadishu',
        partyPhone: '+252 61 111 2222',
        dateLabel: 'Deleted on',
        message: 'Reason: Duplicate entry · Same company header as Print.',
      }),
  },
  {
    slug: '15-trade-invoice',
    title: 'Invoice (Trade)',
    group: 'trade',
    html: () =>
      tradeDoc({
        title: 'Invoice',
        docTitle: 'INVOICE',
        number: 'INV-T-1001',
        party: 'Amina Retail',
        partyAddress: 'Wadajir, Mogadishu',
        partyPhone: '+252 61 111 2222',
      }),
  },
  {
    slug: '16-trade-quotation',
    title: 'Quotation (Trade)',
    group: 'trade',
    html: () =>
      tradeDoc({
        title: 'Quotation',
        docTitle: 'QUOTATION',
        number: 'QT-T-1001',
        party: 'Amina Retail',
        partyAddress: 'Wadajir, Mogadishu',
        partyPhone: '+252 61 111 2222',
        dateLabel: 'Quotation date',
        paid: true,
        message: 'Valid for 14 days.',
      }),
  },
  {
    slug: '17-trade-bill',
    title: 'Bill (Trade)',
    group: 'trade',
    html: () =>
      tradeDoc({
        title: 'Bill',
        docTitle: 'BILL',
        number: 'BILL-T-1001',
        vendor: true,
        party: 'Horn Vendor Co',
        partyAddress: 'Bakara, Mogadishu',
        partyPhone: '+252 61 333 4444',
      }),
  },
  {
    slug: '18-trade-purchase-order',
    title: 'Purchase order (Trade)',
    group: 'trade',
    html: () =>
      tradeDoc({
        title: 'Purchase order',
        docTitle: 'PURCHASE ORDER',
        number: 'PO-T-1001',
        vendor: true,
        party: 'Horn Vendor Co',
        partyAddress: 'Bakara, Mogadishu',
        partyPhone: '+252 61 333 4444',
        dateLabel: 'Order date',
        paid: true,
      }),
  },
  {
    slug: '19-trade-credit-memo',
    title: 'Credit memo (Trade)',
    group: 'trade',
    html: () =>
      tradeDoc({
        title: 'Credit memo',
        docTitle: 'CREDIT NOTE',
        number: 'CM-T-1001',
        party: 'Amina Retail',
        partyAddress: 'Wadajir, Mogadishu',
        partyPhone: '+252 61 111 2222',
        dateLabel: 'Credit date',
      }),
  },
  {
    slug: '20-trade-vendor-credit',
    title: 'Vendor credit (Trade)',
    group: 'trade',
    html: () =>
      tradeDoc({
        title: 'Vendor credit',
        docTitle: 'VENDOR CREDIT',
        number: 'VC-T-1001',
        vendor: true,
        party: 'Horn Vendor Co',
        partyAddress: 'Bakara, Mogadishu',
        partyPhone: '+252 61 333 4444',
        dateLabel: 'Credit date',
      }),
  },
]

if (!existsSync(CHROME)) {
  console.error('Chrome not found at', CHROME)
  process.exit(1)
}

for (const dir of [outRoot, htmlDir, pdfDir, pageDir]) mkdirSync(dir, { recursive: true })

const byGroup = { merchant: [], trade: [], other: [] }
for (const sample of SAMPLES) {
  const htmlPath = join(htmlDir, `${sample.slug}.html`)
  const pdfPath = join(pdfDir, `${sample.slug}.pdf`)
  writeFileSync(htmlPath, sample.html(), 'utf8')

  // Fresh user-data-dir avoids locked profile issues on Windows.
  const profile = join(outRoot, '.chrome-profile', sample.slug)
  mkdirSync(profile, { recursive: true })
  execFileSync(
    CHROME,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-pdf-header-footer',
      `--user-data-dir=${profile}`,
      `--print-to-pdf=${pdfPath}`,
      pathToFileURL(htmlPath).href,
    ],
    { stdio: 'inherit', timeout: 90_000 },
  )

  writeFileSync(
    join(pageDir, `${sample.slug}.html`),
    `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(sample.title)} — screen-style PDF</title>
<style>
body{margin:0;background:#0f172a;color:#e2e8f0;font-family:Segoe UI,system-ui,sans-serif;display:flex;flex-direction:column;min-height:100vh}
header{display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap;align-items:center;padding:.85rem 1.25rem;background:#111827;border-bottom:1px solid #1e293b}
h1{margin:0;font-size:1.05rem}a{color:#7dd3fc;text-decoration:none}.actions{display:flex;gap:.75rem}
iframe{flex:1;width:100%;border:0;background:#fff;min-height:calc(100vh - 58px)}
</style></head><body>
<header>
  <h1>${esc(sample.title)} <span style="color:#94a3b8;font-weight:500;font-size:.85rem">(same look as system Print)</span></h1>
  <div class="actions">
    <a href="../pdfs/${sample.slug}.pdf" download>Download PDF</a>
    <a href="../index.html">All samples</a>
  </div>
</header>
<iframe title="${esc(sample.title)}" src="../pdfs/${sample.slug}.pdf"></iframe>
</body></html>`,
    'utf8',
  )

  const card = `    <a class="card" href="pages/${sample.slug}.html">
      <strong>${esc(sample.title)}</strong>
      <span>${sample.slug}.pdf</span>
    </a>`
  ;(byGroup[sample.group] || byGroup.other).push(card)
  console.log('OK', sample.slug)
}

function section(title, blurb, cards) {
  if (!cards.length) return ''
  return `  <h2>${esc(title)}</h2>
  <p class="blurb">${esc(blurb)}</p>
  <div class="grid">
${cards.join('\n')}
  </div>`
}

writeFileSync(
  join(outRoot, 'index.html'),
  `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Blue Plastic — screen-style PDF samples</title>
<style>
body{margin:0;background:linear-gradient(160deg,#0f172a,#1e293b 55%,#0f766e);color:#f8fafc;
font-family:Segoe UI,system-ui,sans-serif;min-height:100vh;padding:2rem 1.25rem 3rem}
main{max-width:920px;margin:0 auto}h1{margin:0 0 .4rem;font-size:1.75rem}
h2{margin:2rem 0 .35rem;font-size:1.2rem;color:#5eead4}
p,.blurb{margin:0 0 1rem;color:#cbd5e1;max-width:42rem;line-height:1.5}
.grid{display:grid;gap:.85rem;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));margin-bottom:0.5rem}
.card{display:flex;flex-direction:column;gap:.35rem;padding:1rem 1.05rem;border-radius:14px;
background:rgb(15 23 42/.55);border:1px solid rgb(148 163 184/.25);color:inherit;text-decoration:none}
.card:hover{border-color:#5eead4}.card span{color:#94a3b8;font-size:.82rem}
</style></head><body>
<main>
  <h1>PDF samples — Merchant + Trade</h1>
  <p>Company header + barcode sidii Print gudaha systemka. Merchant = bands midab leh. Trade = sheet cad (Description / Qty / Unit price).</p>
${section('Merchant paper', 'Coloured header bands — Settings → Templates → Merchant.', byGroup.merchant)}
${section('Trade paper', 'Plain order sheet — Settings → Templates → Trade. Logo/brand + barcode + company contact.', byGroup.trade)}
${section('Other papers', 'Statement, delivery, ticket, payslip, report card, month export.', byGroup.other)}
</main>
</body></html>`,
  'utf8',
)

writeFileSync(
  join(outRoot, 'README.txt'),
  `Screen-style PDF samples (match in-app Print / MerchantInvoice)

Open index.html
Each card = one page with that PDF.
Regenerate: node scripts/write-screen-pdf-samples.mjs
`,
  'utf8',
)

// Drop chrome profiles after success (keep pack small).
try {
  rmSync(join(outRoot, '.chrome-profile'), { recursive: true, force: true })
} catch {
  /* ignore */
}

console.log(`\nWrote ${SAMPLES.length} screen-style PDFs to ${outRoot}`)
