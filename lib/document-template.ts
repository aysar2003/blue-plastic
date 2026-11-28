/**
 * The paper every invoice and customer statement is drawn from.
 *
 * Stored as JSON on the organisation so the books can be restyled from
 * Settings without a new column for each line of the bill. A missing value
 * is the merchant paper: teal bands, bank lines, terms, and the older sheet
 * kept off until somebody turns it on.
 */

export type BankLine = {
  name: string
  account: string
}

/** Where the account block sits on an invoice or a bill. */
export const FOOTER_LAYOUTS = ['side', 'bottom', 'band'] as const
export type FooterLayout = (typeof FOOTER_LAYOUTS)[number]

/**
 * Sheet the company prints on. Merchant / Trade are SOM papers.
 * Light → Folder match Odoo 18+ Configure Document Layout.
 */
export const PAPER_STYLES = [
  'merchant',
  'trade',
  'light',
  'boxed',
  'bold',
  'striped',
  'bubble',
  'wave',
  'folder',
] as const
export type PaperStyle = (typeof PAPER_STYLES)[number]

/** Odoo-style external document layouts (Settings → Templates). */
export const ODOO_PAPER_STYLES = [
  'light',
  'boxed',
  'bold',
  'striped',
  'bubble',
  'wave',
  'folder',
] as const
export type OdooPaperStyle = (typeof ODOO_PAPER_STYLES)[number]

export const PAPER_STYLE_OPTIONS: { id: PaperStyle; label: string; blurb: string; group: 'som' | 'odoo' }[] = [
  {
    id: 'merchant',
    label: 'Merchant',
    blurb: 'Coloured header, line band, and total strips.',
    group: 'som',
  },
  {
    id: 'trade',
    label: 'Trade',
    blurb: 'Plain purchase-order sheet — title, party block, striped lines, totals on the right.',
    group: 'som',
  },
  {
    id: 'light',
    label: 'Light',
    blurb: 'Odoo standard — logo, tagline, company details, thin table rule.',
    group: 'odoo',
  },
  {
    id: 'boxed',
    label: 'Boxed',
    blurb: 'Odoo — boxed line table, tagline in the footer.',
    group: 'odoo',
  },
  {
    id: 'bold',
    label: 'Bold',
    blurb: 'Odoo — thick primary rules on table head and foot.',
    group: 'odoo',
  },
  {
    id: 'striped',
    label: 'Striped',
    blurb: 'Odoo — alternating row wash, logo + address header.',
    group: 'odoo',
  },
  {
    id: 'bubble',
    label: 'Bubble',
    blurb: 'Odoo — corner circles, rounded boxed table, primary totals.',
    group: 'odoo',
  },
  {
    id: 'wave',
    label: 'Wave',
    blurb: 'Odoo — SVG wave header/footer, striped lines.',
    group: 'odoo',
  },
  {
    id: 'folder',
    label: 'Folder',
    blurb: 'Odoo — folder tab title shape, striped body.',
    group: 'odoo',
  },
]

export function isTradePaper(style: PaperStyle | null | undefined): boolean {
  return style === 'trade'
}

export function isOdooPaperLayout(style: PaperStyle | null | undefined): style is OdooPaperStyle {
  return (ODOO_PAPER_STYLES as readonly string[]).includes(style ?? '')
}

export type DocumentTemplate = {
  /** Header and total bands. A CSS colour. */
  accent: string
  /** Vendor bills / purchase orders. Same family as the invoice, slightly different. */
  vendorAccent?: string
  banks: BankLine[]
  /** Heading above the account lines. Empty uses "Account". */
  footerTitle: string
  /** Extra lines under the accounts: branch, name on the account, a note. */
  footerNote: string
  /** side sits left of the totals, bottom is a full row, band is a coloured strip. */
  footerLayout: FooterLayout
  /** Terms printed under the totals. */
  terms: string
  /**
   * The older invoice sheet, renamed Classic paper. Off until somebody
   * turns the hidden button on in Settings → Templates.
   */
  showClassicPaper: boolean
  /** Which sheet invoices, bills, and purchase orders print on. */
  paperStyle: PaperStyle
}

/** Close to the invoice teal, shifted toward cyan so a vendor bill is obvious. */
export const DEFAULT_VENDOR_ACCENT = '#0e7490'

/** Light sky blue — soft band + quiet row wash. */
export const SOFT_SKY_BAND = '#bae6fd'
export const SOFT_SKY_BAND_INK = '#0c4a6e'
export const SOFT_SKY_WASH = '#f0f9ff'
/** Clear light sky for titles / marks. */
export const LIGHT_SKY_ACCENT = '#38bdf8'

export const DEFAULT_DOCUMENT_TEMPLATE: DocumentTemplate = {
  accent: LIGHT_SKY_ACCENT,
  vendorAccent: DEFAULT_VENDOR_ACCENT,
  banks: [],
  footerTitle: '',
  footerNote: '',
  footerLayout: 'side',
  terms: '',
  showClassicPaper: false,
  paperStyle: 'merchant',
}

const ACCENT = /^#[0-9a-fA-F]{6}$/

export function parseDocumentTemplate(raw: unknown): DocumentTemplate {
  const base: DocumentTemplate = {
    ...DEFAULT_DOCUMENT_TEMPLATE,
    banks: [],
  }
  if (!raw || typeof raw !== 'object') return base
  const data = raw as Record<string, unknown>

  if (typeof data.accent === 'string' && ACCENT.test(data.accent)) base.accent = data.accent
  if (typeof data.vendorAccent === 'string' && ACCENT.test(data.vendorAccent)) {
    base.vendorAccent = data.vendorAccent
  }
  if (typeof data.terms === 'string') base.terms = data.terms.slice(0, 2000)
  if (typeof data.footerTitle === 'string') base.footerTitle = data.footerTitle.trim().slice(0, 80)
  if (typeof data.footerNote === 'string') base.footerNote = data.footerNote.slice(0, 2000)
  if (FOOTER_LAYOUTS.includes(data.footerLayout as FooterLayout)) {
    base.footerLayout = data.footerLayout as FooterLayout
  }
  if (typeof data.showClassicPaper === 'boolean') base.showClassicPaper = data.showClassicPaper
  if (PAPER_STYLES.includes(data.paperStyle as PaperStyle)) {
    base.paperStyle = data.paperStyle as PaperStyle
  }

  if (Array.isArray(data.banks)) {
    base.banks = data.banks.flatMap((row) => {
      if (!row || typeof row !== 'object') return []
      const bank = row as Record<string, unknown>
      const name = typeof bank.name === 'string' ? bank.name.trim().slice(0, 80) : ''
      const account = typeof bank.account === 'string' ? bank.account.trim().slice(0, 64) : ''
      if (!name && !account) return []
      return [{ name, account }]
    }).slice(0, 6)
  }

  return base
}

/** Soft light-sky wash for alternating table rows. */
export function accentWash(_accent?: string): string {
  return SOFT_SKY_WASH
}

/** Customer invoice colour, or the vendor colour when printing a bill. */
export function paperAccent(template: DocumentTemplate, side: 'customer' | 'vendor' = 'customer'): string {
  if (side === 'vendor') return template.vendorAccent || DEFAULT_VENDOR_ACCENT
  return template.accent
}
