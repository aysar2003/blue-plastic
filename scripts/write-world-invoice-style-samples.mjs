/**
 * World ERP invoice style samples (QuickBooks + Xero + Zoho look-alikes).
 * Run: node scripts/write-world-invoice-style-samples.mjs
 * Output: Downloads/SOM-world-invoice-styles.pdf
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const outDir = join(homedir(), 'Downloads', 'SOM-world-invoice-styles')
const htmlPath = join(outDir, 'all.html')
const pdfPath = join(homedir(), 'Downloads', 'SOM-world-invoice-styles.pdf')

const STYLES = [
  {
    id: 'qb-airy',
    system: 'QuickBooks',
    name: 'Airy / Classic',
    accent: '#2CA01C',
    look: 'airy',
  },
  {
    id: 'qb-modern',
    system: 'QuickBooks',
    name: 'Modern',
    accent: '#2CA01C',
    look: 'modern',
  },
  {
    id: 'qb-fresh',
    system: 'QuickBooks',
    name: 'Fresh',
    accent: '#00A0DC',
    look: 'fresh',
  },
  {
    id: 'qb-bold',
    system: 'QuickBooks',
    name: 'Bold',
    accent: '#EC7A08',
    look: 'bold',
  },
  {
    id: 'qb-friendly',
    system: 'QuickBooks',
    name: 'Friendly',
    accent: '#7B68A6',
    look: 'friendly',
  },
  {
    id: 'xero-standard',
    system: 'Xero',
    name: 'Standard branding',
    accent: '#13B5EA',
    look: 'xero',
  },
  {
    id: 'zoho-professional',
    system: 'Zoho Books',
    name: 'Professional',
    accent: '#F0483E',
    look: 'zoho',
  },
  {
    id: 'zoho-retail',
    system: 'Zoho Books',
    name: 'Retail / POS',
    accent: '#E74C3C',
    look: 'retail',
  },
]

function esc(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function page(style) {
  const a = style.accent
  const chip = `${style.system} · ${style.name}`
  if (style.look === 'airy') {
    return `<section class="sheet airy" style="--a:${a}">
      <p class="chip">${esc(chip)}</p>
      <div class="airy-top">
        <div><div class="mark">AF</div><h1>AL FURAAT GROUP</h1><p class="muted">Balcad Street, Kismaayo</p></div>
        <div class="right"><h2>INVOICE</h2><p>#INV-1001</p><p>28 Nov 2026</p></div>
      </div>
      <div class="airy-party"><p class="label">Bill to</p><p class="strong">Amina Retail</p><p class="muted">Mogadishu</p></div>
      ${table(a, false)}
      ${totals(a, 'airy')}
    </section>`
  }
  if (style.look === 'modern') {
    return `<section class="sheet modern" style="--a:${a}">
      <p class="chip">${esc(chip)}</p>
      <div class="modern-band">
        <div class="mark light">AF</div>
        <div><h1>AL FURAAT GROUP</h1><p>Invoice #INV-1001 · 28 Nov 2026</p></div>
      </div>
      <div class="two">
        <div><p class="label">Bill to</p><p class="strong">Amina Retail</p></div>
        <div class="right"><p class="label">Amount due</p><p class="huge">$140.00</p></div>
      </div>
      ${table(a, true)}
      ${totals(a, 'modern')}
    </section>`
  }
  if (style.look === 'fresh') {
    return `<section class="sheet fresh" style="--a:${a}">
      <p class="chip">${esc(chip)}</p>
      <div class="fresh-head">
        <h1>AL FURAAT GROUP</h1>
        <span class="pill">INVOICE</span>
      </div>
      <p class="muted">Balcad Street · Tel 252-617305588</p>
      <div class="fresh-box">
        <div><p class="label">Customer</p><p class="strong">Amina Retail</p></div>
        <div class="right"><p class="label">Due</p><p class="strong">28 Dec 2026</p></div>
      </div>
      ${table(a, false)}
      ${totals(a, 'fresh')}
    </section>`
  }
  if (style.look === 'bold') {
    return `<section class="sheet bold" style="--a:${a}">
      <p class="chip">${esc(chip)}</p>
      <div class="bold-bar"><span>AL FURAAT GROUP OF COMPANY</span><span>INVOICE</span></div>
      <div class="two mt">
        <div><p class="label">Bill to</p><p class="strong">Amina Retail</p><p class="muted">Wadajir, Mogadishu</p></div>
        <div class="right"><p>#INV-1001</p><p>28 Nov 2026</p><p class="strong">UNPAID</p></div>
      </div>
      ${table(a, true)}
      ${totals(a, 'bold')}
    </section>`
  }
  if (style.look === 'friendly') {
    return `<section class="sheet friendly" style="--a:${a}">
      <p class="chip">${esc(chip)}</p>
      <div class="friendly-top">
        <div class="mark round">AF</div>
        <div><h1>AL FURAAT GROUP</h1><p class="tag">Thanks for your business</p></div>
        <div class="right"><h2 style="color:var(--a)">Invoice</h2><p>#INV-1001</p></div>
      </div>
      <div class="friendly-card">
        <p class="label">Bill to</p><p class="strong">Amina Retail</p>
      </div>
      ${table(a, false)}
      ${totals(a, 'friendly')}
    </section>`
  }
  if (style.look === 'xero') {
    return `<section class="sheet xero" style="--a:${a}">
      <p class="chip">${esc(chip)}</p>
      <div class="xero-top">
        <div><div class="mark">AF</div><h1>AL FURAAT GROUP OF COMPANY</h1></div>
        <div class="right"><p class="xero-title">TAX INVOICE</p><p>INV-1001</p><p>28 Nov 2026</p></div>
      </div>
      <div class="two">
        <div><p class="label">To</p><p class="strong">Amina Retail</p><p class="muted">Mogadishu, Somalia</p></div>
        <div class="right"><p class="label">From</p><p class="muted">Balcad Street, Kismaayo</p></div>
      </div>
      ${table(a, false)}
      ${totals(a, 'xero')}
      <p class="xero-pay">Payment details · Hormud Merchant 700579</p>
    </section>`
  }
  if (style.look === 'zoho') {
    return `<section class="sheet zoho" style="--a:${a}">
      <p class="chip">${esc(chip)}</p>
      <div class="zoho-stripe"></div>
      <div class="two">
        <div><div class="mark">AF</div><h1>AL FURAAT GROUP</h1><p class="muted">Kismaayo, Somalia</p></div>
        <div class="right"><h2 style="color:var(--a)">INVOICE</h2><p>#INV-1001</p><p>Balance Due <strong>$140.00</strong></p></div>
      </div>
      <div class="zoho-meta">
        <div><p class="label">Bill To</p><p class="strong">Amina Retail</p></div>
        <div><p class="label">Invoice Date</p><p>28 Nov 2026</p></div>
        <div><p class="label">Terms</p><p>Net 30</p></div>
      </div>
      ${table(a, true)}
      ${totals(a, 'zoho')}
    </section>`
  }
  return `<section class="sheet retail" style="--a:${a}">
    <p class="chip">${esc(chip)}</p>
    <div class="retail-head">
      <h1>AL FURAAT GROUP</h1>
      <p>POS / Retail invoice sample</p>
    </div>
    <p class="center muted">INV-1001 · 28 Nov 2026 · Cashier: Sample</p>
    ${table(a, false)}
    <div class="retail-total"><span>TOTAL</span><span>$140.00</span></div>
    <p class="center muted">Thank you · Visit again</p>
  </section>`
}

function table(accent, darkHead) {
  const head = darkHead
    ? `style="background:${accent};color:#fff"`
    : `style="border-bottom:2px solid ${accent}"`
  return `<table class="lines">
    <thead><tr ${head}><th>Description</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead>
    <tbody>
      <tr><td>PVC pipe 110mm</td><td class="num">10</td><td class="num">12.50</td><td class="num">125.00</td></tr>
      <tr><td>Elbow 90°</td><td class="num">5</td><td class="num">3.00</td><td class="num">15.00</td></tr>
    </tbody>
  </table>`
}

function totals(accent, kind) {
  if (kind === 'bold' || kind === 'modern' || kind === 'zoho') {
    return `<div class="totals">
      <div><span>Subtotal</span><span>140.00</span></div>
      <div class="grand" style="background:${accent};color:#fff"><span>Total</span><span>$140.00</span></div>
    </div>`
  }
  return `<div class="totals">
    <div><span>Subtotal</span><span>140.00</span></div>
    <div class="grand" style="border-top:2px solid ${accent}"><span>Total</span><span>$140.00</span></div>
  </div>`
}

const css = `
@page { size: A4; margin: 10mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: "Segoe UI", system-ui, sans-serif; color: #1f2933; background: #fff; }
.sheet { position: relative; min-height: 250mm; padding: 8mm 10mm; page-break-after: always; break-after: page; }
.sheet:last-child { page-break-after: auto; }
.chip { position: absolute; top: 4mm; right: 8mm; font-size: 10px; font-weight: 700; letter-spacing: .06em;
  text-transform: uppercase; color: #64748b; }
.mark { display:inline-grid; place-items:center; width:42px; height:42px; border-radius:8px; background:var(--a); color:#fff; font-weight:900; font-size:13px; }
.mark.light { background:#fff; color:var(--a); }
.mark.round { border-radius:999px; }
h1 { margin: .35rem 0 0; font-size: 1.25rem; }
h2 { margin: 0; font-size: 1.35rem; }
.muted { color:#64748b; font-size:12px; margin:.15rem 0 0; }
.strong { font-weight:700; margin:.1rem 0; }
.label { font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:.06em; color:#64748b; margin:0; }
.right { text-align:right; }
.center { text-align:center; }
.two { display:grid; grid-template-columns:1fr 1fr; gap:1rem; margin:1rem 0; }
.mt { margin-top:1rem; }
.lines { width:100%; border-collapse:collapse; margin-top:1rem; font-size:12px; }
.lines th, .lines td { padding:.4rem .5rem; text-align:left; }
.lines .num { text-align:right; font-variant-numeric: tabular-nums; }
.lines tbody tr:nth-child(even) td { background:#f8fafc; }
.totals { margin-left:auto; width:14rem; margin-top:1rem; font-size:12px; }
.totals > div { display:flex; justify-content:space-between; padding:.3rem .45rem; }
.grand { font-weight:800; }
.airy-top { display:flex; justify-content:space-between; gap:1rem; border-bottom:1px solid #e2e8f0; padding-bottom:1rem; }
.airy-party { margin-top:1rem; }
.modern-band { display:flex; gap:1rem; align-items:center; background:var(--a); color:#fff; padding:1rem 1.1rem; border-radius:10px; }
.modern-band h1, .modern-band p { color:#fff; margin:0; }
.huge { font-size:1.6rem; font-weight:800; color:var(--a); margin:.2rem 0 0; }
.fresh-head { display:flex; justify-content:space-between; align-items:center; }
.pill { background:var(--a); color:#fff; border-radius:999px; padding:.25rem .7rem; font-size:11px; font-weight:700; }
.fresh-box { margin-top:1rem; border:1px dashed var(--a); border-radius:10px; padding:.8rem 1rem; display:flex; justify-content:space-between; }
.bold-bar { display:flex; justify-content:space-between; background:var(--a); color:#fff; padding:.85rem 1rem; font-weight:800; letter-spacing:.02em; }
.friendly-top { display:flex; gap:1rem; align-items:center; }
.friendly-top .right { margin-left:auto; }
.tag { color:var(--a); font-weight:600; margin:.2rem 0 0; font-size:13px; }
.friendly-card { margin-top:1rem; background:#f5f3ff; border-radius:12px; padding:.8rem 1rem; }
.xero-title { color:var(--a); font-weight:800; font-size:1.1rem; margin:0; }
.xero-pay { margin-top:1.25rem; font-size:11px; color:#64748b; border-top:1px solid #e2e8f0; padding-top:.6rem; }
.zoho-stripe { height:6px; background:var(--a); margin:0 0 1rem; border-radius:4px; }
.zoho-meta { display:grid; grid-template-columns:1fr 1fr 1fr; gap:1rem; margin:1rem 0; padding:0.8rem; background:#fff5f5; border-radius:8px; }
.retail-head { text-align:center; border-bottom:2px dashed #cbd5e1; padding-bottom:.75rem; }
.retail-total { display:flex; justify-content:space-between; margin:1rem auto; max-width:16rem; background:var(--a); color:#fff; padding:.6rem .8rem; font-weight:800; border-radius:8px; }
`

mkdirSync(outDir, { recursive: true })
const body = STYLES.map(page).join('\n')
writeFileSync(
  htmlPath,
  `<!DOCTYPE html><html><head><meta charset="utf-8"><title>World invoice styles</title><style>${css}</style></head><body>${body}</body></html>`,
  'utf8',
)

if (!existsSync(CHROME)) {
  console.error('Chrome not found')
  process.exit(1)
}

const profile = join(outDir, '.chrome')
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
  { stdio: 'inherit', timeout: 120_000 },
)

try {
  rmSync(profile, { recursive: true, force: true })
} catch {
  /* ignore */
}

console.log('Wrote', pdfPath)
