/**
 * Faithful Odoo 18 Configure Document Layout PDF samples.
 * Colours: classic Odoo primary #714B67 + secondary #017E84.
 * Run: node scripts/write-odoo-layout-pdf-samples.mjs
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PRIMARY = '#714B67'
const SECONDARY = '#017E84'
const INFO_WASH = '#F7F3F5'
const HEAD_INK = '#FFFFFF'

const LAYOUTS = [
  { id: 'light', label: 'Light', table: 'o_table_standard' },
  { id: 'boxed', label: 'Boxed', table: 'o_table_boxed' },
  { id: 'bold', label: 'Bold', table: 'o_table_bold' },
  { id: 'striped', label: 'Striped', table: 'o_table_striped' },
  { id: 'bubble', label: 'Bubble', table: 'o_table_boxed-rounded' },
  { id: 'wave', label: 'Wave', table: 'o_table_striped' },
  { id: 'folder', label: 'Folder', table: 'o_table_striped' },
]

const outRoot = join(homedir(), 'Downloads', 'SOM-odoo-layout-samples')
const htmlDir = join(outRoot, 'html')
const pdfDir = join(outRoot, 'pdfs')

function esc(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function css() {
  return `
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; }
.odoo-report-paper {
  --o-primary: ${PRIMARY};
  --o-secondary: ${SECONDARY};
  --o-info-wash: ${INFO_WASH};
  --o-head-ink: ${HEAD_INK};
  position: relative; overflow: hidden; background: #fff; color: #212529;
  font-family: Lato, "Segoe UI", system-ui, sans-serif; font-size: 13px; line-height: 1.5;
  padding: 11mm; -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
.o_company_mark { display:inline-grid; place-items:center; width:3.5rem; height:3.5rem; border-radius:.35rem;
  font-weight:900; font-size:.85rem; background:var(--o-primary); color:var(--o-head-ink); }
.o_company_address_list { list-style:none; margin:0; padding:0; font-size:12px; line-height:1.45; }
.o_company_name { font-weight:700; }
.o_company_tagline { font-weight:700; max-width:16rem; color:var(--o-primary); }
.o_report_header { position:relative; z-index:1; margin-bottom:1rem; }
.o_header_row { display:flex; justify-content:space-between; gap:1.25rem; }
.o_header_row_between { align-items:center; margin-bottom:.75rem; }
.o_header_left, .o_header_right { min-width:0; width:50%; }
.text-end { text-align:right; } .mt-2 { margin-top:.5rem; }
.o_shape_bubble_1, .o_shape_bubble_2, .o_shape_wave_header, .o_shape_wave_footer, .o_shape_bubble_footer {
  position:absolute; pointer-events:none; z-index:0;
}
.o_shape_bubble_1 { top:-28rem; right:-18rem; }
.o_shape_bubble_2 { left:-16rem; bottom:-10rem; }
.o_shape_wave_header { left:0; top:0; width:100%; height:230px; }
.o_shape_wave_footer { left:0; bottom:0; width:100%; height:140px; }
.o_shape_bubble_footer { left:0; bottom:0; width:280px; height:140px; }
.o_folder_header_container { position:absolute; inset:0 0 auto 0; z-index:0; pointer-events:none; }
.o_folder_band { display:block; width:100%; height:174px; }
.o_folder_adaptative_shape { display:flex; align-items:stretch; position:relative; top:-1px; height:3rem; }
.o_folder_fill { flex:1; height:3rem; }
.o_folder_angle_shape { position:relative; left:-1px; flex:0 0 auto; }
.o_folder_title { margin:.5rem 0 0; white-space:nowrap; font-size:1.35rem; font-weight:800; line-height:1.2; color:var(--o-primary); pointer-events:auto; }
.o_folder_company_info { position:relative; z-index:1; display:flex; justify-content:space-between; gap:1.25rem; max-height:174px; overflow:hidden; padding-bottom:.5rem; }
.o_folder_company_info .o_header_left, .o_folder_company_info .o_header_right { width:50%; min-width:0; }
.o_report_layout_folder .o_report_header { min-height:calc(174px + 3rem); padding-top:0; margin-bottom:1.25rem; }
.o_report_layout_wave .o_report_header { padding-top:.5rem; min-height:8rem; }
.o_report_article { position:relative; z-index:1; }
.o_informations { display:grid; grid-template-columns:1fr 1fr; gap:1.25rem; margin-bottom:1rem; }
.o_informations_panel { border:2px solid var(--o-primary); border-radius:.5rem; padding:.75rem 1rem; background:var(--o-info-wash); }
.o_info_label { margin:0; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:.06em; color:#6c757d; }
.o_info_party { margin:.2rem 0 0; font-size:1rem; font-weight:700; }
.o_info_muted { margin:.15rem 0 0; font-size:12px; color:#6c757d; }
.o_doc_title { margin:0; font-size:1.35rem; font-weight:800; color:var(--o-primary); }
.o_doc_number { margin:.2rem 0 0; font-weight:600; }
.o_doc_status { margin:.35rem 0 0; font-size:11px; font-weight:700; }
.o_doc_dates { margin:.75rem 0 0; display:grid; gap:.35rem; }
.o_doc_dates dt { margin:0; font-size:11px; color:#6c757d; }
.o_doc_dates dd { margin:0; font-weight:600; }
.o_layout_document_title { margin:0 0 .75rem; font-size:1.5rem; font-weight:800; color:var(--o-primary); }
.o_main_table { width:100%; border-collapse:collapse; margin-top:.5rem; }
.o_main_table th, .o_main_table td { padding:.45rem .55rem; vertical-align:top; }
.o_main_table .num { text-align:right; font-variant-numeric:tabular-nums; }
.o_table_standard .o_main_table thead { border-bottom:1px solid #212529; }
.o_table_bold .o_main_table thead th { border-top:3px solid var(--o-secondary); text-transform:uppercase; }
.o_table_bold .o_main_table tbody tr:last-child td { border-bottom:3px solid var(--o-secondary); }
.o_table_striped .o_main_table tbody tr:nth-child(odd) td { background:rgb(233 236 239 / .5); }
.o_table_striped .o_main_table tbody tr { border-top:1px solid #e9ecef; }
.o_table_boxed .o_main_table, .o_table_boxed-rounded .o_main_table { border-collapse:separate; border-spacing:0; }
.o_table_boxed .o_main_table th, .o_table_boxed .o_main_table td,
.o_table_boxed-rounded .o_main_table th, .o_table_boxed-rounded .o_main_table td { border:1px solid #495057; }
.o_table_boxed .o_main_table thead th, .o_table_boxed-rounded .o_main_table thead th { text-transform:uppercase; background:#f8f9fa; }
.o_table_boxed-rounded .o_main_table thead th:first-child { border-top-left-radius:.5rem; }
.o_table_boxed-rounded .o_main_table thead th:last-child { border-top-right-radius:.5rem; }
.o_report_layout_bubble .o_main_table thead th { background:var(--o-primary); color:var(--o-head-ink); border-color:var(--o-primary); }
.o_report_layout_boxed .o_total td, .o_report_layout_bubble .o_total td { background:var(--o-primary); color:var(--o-head-ink); }
.o_totals_wrap { display:grid; grid-template-columns:1fr 15rem; gap:1.25rem; margin-top:1.25rem; }
.o_terms { font-size:12px; color:#6c757d; }
.o_total_table { width:100%; border-collapse:collapse; }
.o_total_table td { padding:.35rem .5rem; }
.o_total_table .o_total td { border-top:1px solid #dee2e6; }
.o_report_footer { position:relative; z-index:1; margin-top:1.5rem; }
.o_footer_content { display:flex; justify-content:space-between; gap:1rem; border-top:1px solid #dee2e6; padding-top:.5rem; font-size:12px; }
.o_report_layout_wave .o_footer_content, .o_report_layout_bubble .o_footer_content {
  border-top:0; text-align:center; flex-direction:column; align-items:center; padding-top:2rem;
}
.text-muted { color:#6c757d; }
.layout-chip { position:absolute; top:4mm; right:11mm; z-index:2; font-size:10px; font-weight:700;
  letter-spacing:.08em; text-transform:uppercase; color:#6c757d; }
`
}

function companyList() {
  return `<ul class="o_company_address_list">
    <li class="o_company_name">AL FURAAT GROUP OF COMPANY</li>
    <li>Balcad Street, Kismaayo, Somalia</li>
    <li>Tel: 252-617305588</li>
    <li>alfuraat.plastic@gmail.com</li>
    <li>Tax ID: TIN-123456</li>
  </ul>`
}

function logo() {
  return `<span class="o_company_mark">AF</span>`
}

function header(layout) {
  const tag = `<div class="o_company_tagline">Your Trusted Partner</div>`
  if (layout === 'light') {
    return `<header class="o_report_header">
      <div class="o_header_row o_header_row_between">${logo()}${tag}</div>
      <div class="o_header_company">${companyList()}</div>
    </header>`
  }
  if (layout === 'folder') {
    return `<header class="o_report_header">
      <div class="o_folder_header_container">
        <svg class="o_folder_band" viewBox="0 0 1000 174" preserveAspectRatio="none" aria-hidden="true"><rect width="1000" height="174" fill="${INFO_WASH}"/></svg>
        <div class="o_folder_adaptative_shape">
          <svg class="o_folder_fill" viewBox="0 0 100 48" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="48" fill="${INFO_WASH}"/></svg>
          <svg class="o_folder_angle_shape" width="80" height="48" viewBox="0 0 80 48" fill="none" aria-hidden="true">
            <path d="M5.70364 48H0V0.00100806H73.5404L80 0C74.2028 0.665869 68.7417 3.06684 64.332 6.88852L25.3513 40.6709C19.8969 45.3979 12.9212 48 5.70364 48Z" fill="${INFO_WASH}"/>
          </svg>
          <h2 class="o_folder_title">Invoice</h2>
        </div>
      </div>
      <div class="o_folder_company_info">
        <div class="o_header_left">${logo()}${tag.replace('o_company_tagline', 'o_company_tagline mt-2')}</div>
        <div class="o_header_right text-end">${companyList()}</div>
      </div>
    </header>`
  }
  const shapes =
    layout === 'wave'
      ? `<svg class="o_shape_wave_header" viewBox="0 0 1000 240" preserveAspectRatio="none"><path d="M1000 230.734C937.384 240.621 803.83 250.266 562.185 220.602C311.343 189.809 104.626 201.375 0 211.598V0.5H1000V230.734Z" fill="${PRIMARY}" fill-opacity=".1"/></svg>`
      : layout === 'bubble'
        ? `<svg class="o_shape_bubble_1" width="1100" height="1100"><circle cx="550" cy="550" r="550" fill="${PRIMARY}" fill-opacity=".1"/></svg>
           <svg class="o_shape_bubble_2" width="900" height="900"><circle cx="450" cy="450" r="450" fill="${SECONDARY}" fill-opacity=".08"/></svg>`
        : ''
  return `${shapes}<header class="o_report_header">
    <div class="o_header_row">
      <div class="o_header_left">${logo()}${(layout === 'striped' || layout === 'wave' || layout === 'bubble') ? tag.replace('o_company_tagline', 'o_company_tagline mt-2') : ''}</div>
      <div class="o_header_right text-end">${companyList()}</div>
    </div>
  </header>`
}

function htmlFor(layout) {
  const panel = layout.id === 'bubble' || layout.id === 'wave' ? ' o_informations_panel' : ''
  const titleH2 =
    layout.id === 'folder'
      ? ''
      : layout.id === 'bubble'
        ? `<h2 class="o_layout_document_title text-end">Invoice</h2>`
        : `<h2 class="o_layout_document_title">Invoice</h2>`
  const footerShapes =
    layout.id === 'wave'
      ? `<svg class="o_shape_wave_footer" viewBox="0 0 1000 180" preserveAspectRatio="none"><path d="M427.731 19.757C686.904 51.3469 898.971 38.039 1000 27.6922V180H0V8.20934C66.363 -0.991089 198.347 -8.20218 427.731 19.757Z" fill="${SECONDARY}" fill-opacity=".1"/></svg>`
      : layout.id === 'bubble'
        ? `<svg class="o_shape_bubble_footer" viewBox="0 0 500 228"><path d="M500 228H0V6.52743C26.3323 2.23278 53.3561 0 80.9008 0C256.522 0 410.969 90.7656 500 228Z" fill="${SECONDARY}" fill-opacity=".1"/></svg>`
        : ''
  const footerClass =
    layout.id === 'wave' || layout.id === 'bubble' ? 'o_report_footer o_report_footer_shaped' : 'o_report_footer'
  const boxedTag =
    layout.id === 'boxed' || layout.id === 'bold'
      ? `<strong class="o_company_tagline">Your Trusted Partner</strong>`
      : ''

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Odoo ${esc(layout.label)}</title>
<style>${css()}</style></head><body>
<article class="odoo-report-paper o_report_layout_${layout.id} ${layout.table}">
<span class="layout-chip">Odoo · ${esc(layout.label)}</span>
${header(layout.id)}
<div class="o_report_article">
  <div class="o_informations${panel}">
    <div>
      <p class="o_info_label">Bill to</p>
      <p class="o_info_party">Amina Retail</p>
      <p class="o_info_muted">Wadajir, Mogadishu</p>
      <p class="o_info_muted">+252 61 111 2222</p>
    </div>
    <div>
      <p class="o_doc_title">Invoice</p>
      <p class="o_doc_number">INV/2026/${layout.id.toUpperCase().slice(0, 3)}/0001</p>
      <p class="o_doc_status">UNPAID</p>
      <dl class="o_doc_dates">
        <div><dt>Invoice Date</dt><dd>28 November 2026</dd></div>
        <div><dt>Due Date</dt><dd>28 December 2026</dd></div>
      </dl>
    </div>
  </div>
  ${titleH2}
  <table class="o_main_table">
    <thead><tr><th>Description</th><th class="num">Quantity</th><th class="num">Unit Price</th><th class="num">Amount</th></tr></thead>
    <tbody>
      <tr><td>[PVC-110] PVC pipe 110mm</td><td class="num">10.00</td><td class="num">12.50</td><td class="num">125.00</td></tr>
      <tr><td>[ELB-90] Elbow 90°</td><td class="num">5.00</td><td class="num">3.00</td><td class="num">15.00</td></tr>
    </tbody>
  </table>
  <div class="o_totals_wrap">
    <div class="o_terms"><p>Payment terms: 30 Days</p><p>Payment Communication: INV/2026/${layout.id.toUpperCase().slice(0, 3)}/0001</p></div>
    <table class="o_total_table">
      <tbody>
        <tr><td>Untaxed Amount</td><td class="num">140.00</td></tr>
        <tr><td>Taxes</td><td class="num">0.00</td></tr>
        <tr class="o_total"><td><strong>Total</strong></td><td class="num"><strong>$ 140.00</strong></td></tr>
      </tbody>
    </table>
  </div>
</div>
<footer class="${footerClass}">
  ${footerShapes}
  <div class="o_footer_content">
    <div class="o_footer_left">Tel 252-617305588 · alfuraat.plastic@gmail.com ${boxedTag}</div>
    <div class="o_footer_right text-muted">INV/2026/${layout.id.toUpperCase().slice(0, 3)}/0001, Page 1 / 1</div>
  </div>
</footer>
</article></body></html>`
}

if (!existsSync(CHROME)) {
  console.error('Chrome not found at', CHROME)
  process.exit(1)
}

for (const dir of [outRoot, htmlDir, pdfDir]) mkdirSync(dir, { recursive: true })

for (const layout of LAYOUTS) {
  const slug = `odoo-${layout.id}`
  const htmlPath = join(htmlDir, `${slug}.html`)
  const pdfPath = join(pdfDir, `${slug}.pdf`)
  writeFileSync(htmlPath, htmlFor(layout), 'utf8')
  const profile = join(outRoot, '.chrome-profile', slug)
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
  console.log('OK', slug)
}

try {
  rmSync(join(outRoot, '.chrome-profile'), { recursive: true, force: true })
} catch {
  /* ignore */
}

writeFileSync(
  join(outRoot, 'README.txt'),
  `SOM ERP — Odoo 18 document layout clones

Primary: ${PRIMARY} (classic Odoo)
Secondary: ${SECONDARY}

pdfs/odoo-light.pdf … odoo-folder.pdf

In app: Settings → Templates → Odoo layouts → pick → Save.
Colour (primary) + Vendor colour (secondary) drive the layout paint.
`,
  'utf8',
)

console.log(`\nWrote ${LAYOUTS.length} Odoo clone PDFs to ${pdfDir}`)
