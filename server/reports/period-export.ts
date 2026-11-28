import 'server-only'

import type { JournalSourceType } from '@prisma/client'

import { JOURNAL_SOURCE_LABELS } from '@/lib/accounting-labels'
import { MONTHS } from '@/lib/constants'
import { formatDate, formatTransactionDate, toCalendarDate } from '@/lib/date'
import { DEFAULT_DOCUMENT_TEMPLATE, type PaperStyle } from '@/lib/document-template'
import { letterheadOf, type LetterheadSource } from '@/lib/letterhead'
import { formatMoney } from '@/lib/money'
import { hexToPdfRgb } from '@/lib/merchant-pdf'
import { approxWidth, buildTextPdf, type PdfRow, type PdfRgb } from '@/lib/pdf-text'
import type { PrintInk } from '@/lib/print-ink'
import type { JournalRow } from '@/server/services/journal.service'

const PDF_WIDTH = 792
const PDF_HEIGHT = 612
const LEFT = 36
const RIGHT = PDF_WIDTH - 36
const GUTTER = 8
const CELL = 8
/**
 * Landscape columns: Entry, Date, Description, Source, Document, Customer, Amount.
 * The date column is wide enough for "Oct 19, 2026, 12:31 PM" so it cannot run
 * into the description. Widths sum to the content width (720).
 */
const WIDTHS = [58, 124, 154, 112, 76, 116, 80]

function columnX(index: number) {
  let x = LEFT
  for (let i = 0; i < index; i++) x += WIDTHS[i]!
  return x
}

/** Keep a cell inside its column. Overflow becomes an ellipsis instead of covering the next cell. */
function fit(text: string, column: number, bold = false) {
  const room = Math.max(12, WIDTHS[column]! - GUTTER)
  if (approxWidth(text, CELL, bold) <= room) return text
  let end = text.length
  while (end > 0 && approxWidth(`${text.slice(0, end)}...`, CELL, bold) > room) end -= 1
  return `${text.slice(0, end)}...`
}

export type MonthExport = {
  org: LetterheadSource & { tradingName?: string | null }
  label: string
  from: string
  to: string
  currency: string
  timeZone?: string
  income: string | null
  expenses: string | null
  net: string | null
  rows: JournalRow[]
  ink?: PrintInk
  /** Same accent and sheet as Settings → Templates, so this PDF matches the rest. */
  accent?: string
  paperStyle?: PaperStyle
}

export function monthTitle(periodNumber: number, start: Date) {
  if (periodNumber === 0) return 'Opening balances'
  return `${MONTHS[(start.getUTCMonth() + 12) % 12]} ${start.getUTCFullYear()}`
}

/** Company name, then the rest of the letterhead, each line meant to sit in the centre. */
export function companyHeader(org: LetterheadSource & { tradingName?: string | null }) {
  const block = letterheadOf(org)
  const lines = [block.name]
  const trading = org.tradingName?.trim()
  if (trading && trading !== block.name) lines.push(trading)
  if (block.address) lines.push(block.address)
  if (block.phone) lines.push(block.phone)
  if (block.email) lines.push(block.email)
  return lines
}

const INK: PdfRgb = [0.12, 0.16, 0.2]
const MUTED: PdfRgb = [0.36, 0.42, 0.48]
const WHITE: PdfRgb = [1, 1, 1]
const PAGE_RIGHT = RIGHT

export function renderMonthPdf(input: MonthExport): Uint8Array {
  const money = (value: string) => formatMoney(value, input.currency)
  const header: PdfRow[] = []
  const accent = hexToPdfRgb(input.accent || DEFAULT_DOCUMENT_TEMPLATE.accent)
  const trade = input.paperStyle === 'trade'
  const [name, ...rest] = companyHeader(input.org)

  header.push({
    size: 16,
    height: 22,
    runs: [{ text: name ?? input.org.name, x: 36, bold: true, color: accent }],
  })
  for (const line of rest) {
    header.push({
      size: 8,
      height: 11,
      runs: [{ text: line, x: PAGE_RIGHT, align: 'right', color: MUTED }],
    })
  }
  header.push({
    size: 12,
    height: 18,
    runs: [{ text: input.label, x: 36, bold: true, color: INK }],
  })
  header.push({
    size: 9,
    height: 13,
    runs: [{ text: `${formatDate(input.from)} to ${formatDate(input.to)}`, x: 36, color: MUTED }],
  })
  if (input.income && input.expenses && input.net) {
    header.push({
      size: 9,
      height: 14,
      runs: [
        {
          text: `Income ${input.income}    Expenses ${input.expenses}    Net income ${input.net}`,
          x: 36,
          bold: true,
          color: INK,
        },
      ],
    })
  }
  header.push({ height: 6, runs: [] })
  const headings = ['Entry', 'Date', 'Description', 'Source', 'Document', 'Customer / vendor', 'Amount']
  header.push({
    size: 8,
    height: 14,
    fill: trade ? undefined : accent,
    fillInset: 24,
    rule: trade,
    runs: headings.map((label, index) => {
      const last = index === headings.length - 1
      return {
        text: fit(label, index, true),
        x: last ? PAGE_RIGHT : columnX(index),
        align: last ? ('right' as const) : ('left' as const),
        bold: true,
        color: trade ? INK : WHITE,
      }
    }),
  })

  const body: PdfRow[] = input.rows.map((journal) => {
    const cells = [
      journal.journalNumber,
      formatTransactionDate(toCalendarDate(journal.date), journal.postedAt, input.timeZone || 'UTC'),
      journal.memo ?? '',
      JOURNAL_SOURCE_LABELS[journal.sourceType as JournalSourceType] ?? journal.sourceType,
      journal.source.number ?? '',
      journal.source.partyName ?? '',
      money(journal.total),
    ]
    return {
      size: CELL,
      height: 13,
      runs: cells.map((text, index) => {
        const last = index === cells.length - 1
        return {
          text: fit(text, index),
          x: last ? PAGE_RIGHT : columnX(index),
          align: last ? ('right' as const) : ('left' as const),
        }
      }),
    }
  })

  if (body.length === 0) {
    body.push({ size: 9, height: 16, runs: [{ text: 'Nothing posted in this month.', x: 36 }] })
  }

  return buildTextPdf(body, { width: PDF_WIDTH, height: PDF_HEIGHT, header, ink: input.ink })
}

export async function renderMonthWorkbook(input: MonthExport): Promise<Uint8Array> {
  const { renderListXlsx } = await import('@/server/reports/list-xlsx')
  const summary =
    input.income && input.expenses && input.net
      ? `Income ${input.income} · Expenses ${input.expenses} · Net ${input.net}`
      : undefined
  const range = `${formatDate(input.from)} to ${formatDate(input.to)}`
  return renderListXlsx({
    org: input.org,
    title: input.label,
    subtitle: summary ? `${range}  ·  ${summary}` : range,
    currency: input.currency,
    sheetName: input.label.slice(0, 31),
    columns: [
      { header: 'Entry', width: 16, kind: 'text' },
      { header: 'Date', width: 14, kind: 'text' },
      { header: 'Description', width: 42, kind: 'text' },
      { header: 'Source', width: 22, kind: 'text' },
      { header: 'Document', width: 16, kind: 'text' },
      { header: 'Customer / vendor', width: 28, kind: 'text' },
      { header: 'Amount', width: 14, kind: 'money' },
    ],
    rows: input.rows.map((journal) => [
      journal.journalNumber,
      formatTransactionDate(toCalendarDate(journal.date), journal.postedAt, input.timeZone || 'UTC'),
      journal.memo ?? '',
      JOURNAL_SOURCE_LABELS[journal.sourceType as JournalSourceType] ?? journal.sourceType,
      journal.source.number ?? '',
      journal.source.partyName ?? '',
      journal.total,
    ]),
  })
}

