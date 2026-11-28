import { describe, expect, it } from 'vitest'

import { approxWidth } from '@/lib/pdf-text'
import { renderMonthPdf, type MonthExport } from '@/server/reports/period-export'
import type { JournalRow } from '@/server/services/journal.service'

function pdfRuns(bytes: Uint8Array) {
  const source = new TextDecoder().decode(bytes)
  const runs: { x: number; y: number; size: number; bold: boolean; text: string }[] = []
  const re = /\/F(\d) ([\d.]+) Tf 1 0 0 1 ([-\d.]+) ([-\d.]+) Tm \(((?:\\.|[^)\\])*)\) Tj/g
  for (const match of source.matchAll(re)) {
    runs.push({
      bold: match[1] === '2',
      size: Number(match[2]),
      x: Number(match[3]),
      y: Number(match[4]),
      text: match[5]!.replace(/\\([()\\])/g, '$1'),
    })
  }
  return runs
}

function journal(overrides: Partial<JournalRow> = {}): JournalRow {
  return {
    id: 'j1',
    journalNumber: 'JE-1001',
    date: new Date('2026-10-19T00:00:00.000Z'),
    postedAt: new Date('2026-10-19T00:31:00.000Z'),
    memo: 'INV-22419 MEESO KUURBO',
    sourceType: 'INVOICE',
    status: 'POSTED',
    isAdjusting: false,
    total: '50',
    lineCount: 2,
    source: { number: 'INV-22419', href: '/sales/invoices/s1', partyName: '22', partyHref: null },
    ...overrides,
  }
}

function month(rows: JournalRow[]): MonthExport {
  return {
    org: { name: 'AL FURAAT GROUP OF COMPANY', phone: '252-617305588', email: 'alfuraat.plastic@gmail.com' },
    label: 'October 2026',
    from: '2026-10-01',
    to: '2026-10-31',
    currency: 'USD',
    timeZone: 'UTC',
    income: '$50.00',
    expenses: '$0.00',
    net: '$50.00',
    paperStyle: 'trade',
    rows,
  }
}

describe('month journal PDF columns', () => {
  it('keeps the date clear of the description', () => {
    const runs = pdfRuns(renderMonthPdf(month([journal()])))
    const date = runs.find((run) => run.text.startsWith('Oct 19, 2026'))
    const description = runs.find((run) => run.text.includes('MEESO KUURBO'))
    expect(date?.text).toBe('Oct 19, 2026, 12:31 AM')
    expect(description?.text).toBe('INV-22419 MEESO KUURBO')
    expect(date && description).toBeTruthy()
    const dateEnd = date!.x + approxWidth(date!.text, date!.size, date!.bold)
    expect(dateEnd).toBeLessThan(description!.x - 4)
  })

  it('does not let a long source or customer name cover the next column', () => {
    const runs = pdfRuns(
      renderMonthPdf(
        month([
          journal({
            sourceType: 'INVENTORY_ADJUSTMENT',
            memo: 'A description that is far too long to sit in one column without being cut',
            source: {
              number: 'ADJ-10001',
              href: '/inventory/adjustments/a1',
              partyName: 'A customer name that is much too long for the vendor column',
              partyHref: null,
            },
          }),
        ]),
      ),
    )
    const sameLine = (left: string, right: string) => {
      const a = runs.find((run) => run.text.startsWith(left))
      const b = runs.find((run) => run.text.startsWith(right))
      expect(a && b && a.y === b.y).toBe(true)
      const end = a!.x + approxWidth(a!.text, a!.size, a!.bold)
      expect(end).toBeLessThan(b!.x - 4)
    }
    sameLine('Inventory', 'ADJ-10001')
    sameLine('A customer', '$50.00')
    const description = runs.find((run) => run.text.startsWith('A description'))
    expect(description?.text.endsWith('...')).toBe(true)
    const headings = runs.filter((run) =>
      ['Entry', 'Date', 'Description', 'Source', 'Document', 'Customer / vendor', 'Amount'].includes(run.text),
    )
    expect(headings.map((run) => run.text)).toEqual([
      'Entry',
      'Date',
      'Description',
      'Source',
      'Document',
      'Customer / vendor',
      'Amount',
    ])
  })
})
