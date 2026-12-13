/**
 * Live document PDF routes must capture the system print sheet — never import
 * the legacy text PDF builders (those ignore Classic / Odoo / Merchant HTML).
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const GLOBALS_CSS = path.join(process.cwd(), 'app', 'globals.css')
const PACK_PRINT_HTML = path.join(process.cwd(), 'lib', 'pack-print-html.ts')

const API = path.join(process.cwd(), 'app', 'api')

const LEGACY_IMPORTS = [
  'sales-document-pdf',
  'delivery-note-pdf',
  'delivery-report-pdf',
  'customer-statement-pdf',
  'store-ticket-pdf',
]

const SYSTEM_PAPER_ROUTES = [
  'sales/[id]/pdf/route.ts',
  'purchases/[id]/pdf/route.ts',
  'sales/pack/[type]/pdf/route.ts',
  'purchases/pack/[type]/pdf/route.ts',
  'sales/delivery/[id]/pdf/route.ts',
  'stores/tickets/[id]/pdf/route.ts',
  'projects/[id]/quotations/pdf/route.ts',
  'statements/customer/route.ts',
  'statements/vendor/route.ts',
  'purchases/delivery/report/route.ts',
]

function walkTsFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkTsFiles(full))
    else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) out.push(full)
  }
  return out
}

describe('system print PDF routes', () => {
  it('document PDF APIs require the system print paper helper', () => {
    for (const relative of SYSTEM_PAPER_ROUTES) {
      const file = path.join(API, ...relative.split('/'))
      const source = readFileSync(file, 'utf8')
      expect(source, relative).toMatch(/requireSystemPrintPdf/)
      for (const legacy of LEGACY_IMPORTS) {
        expect(source, `${relative} must not import ${legacy}`).not.toMatch(
          new RegExp(`from ['"]@/server/reports/${legacy}['"]`),
        )
      }
    }
  })

  it('no API route under app/api falls back to sales-document-pdf', () => {
    const offenders = walkTsFiles(API).filter((file) => {
      const source = readFileSync(file, 'utf8')
      return /from ['"]@\/server\/reports\/sales-document-pdf['"]/.test(source)
    })
    expect(offenders.map((file) => path.relative(API, file))).toEqual([])
  })

  it('globals.css keeps a system-wide print paper ink lock for night themes', () => {
    const css = readFileSync(GLOBALS_CSS, 'utf8')
    expect(css).toMatch(/SYSTEM PRINT \/ PDF PAPER INK/)
    expect(css).toMatch(/--foreground:\s*#1f2933\s*!important/)
    expect(css).toMatch(/\[data-print-root\].*#1f2933/s)
    expect(css).toMatch(/som-dark.*dark.*ink.*luxury.*ai.*odoo-dark.*quick-dark/s)
  })

  it('pack print HTML forces paper ink so headless PDF cannot keep night colours', () => {
    const source = readFileSync(PACK_PRINT_HTML, 'utf8')
    expect(source).toMatch(/--foreground:\s*#1f2933\s*!important/)
    expect(source).toMatch(/--muted-foreground:\s*#4b5563\s*!important/)
    expect(source).toMatch(/color:\s*#1f2933\s*!important/)
  })
})
