'use client'

import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import type { AccountType } from '@prisma/client'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronsUpDownIcon,
  GripVerticalIcon,
  HighlighterIcon,
  SearchIcon,
} from 'lucide-react'

import { AccountTypeIcon } from '@/components/accounts/account-type-icon'
import { ColumnBand } from '@/components/data/column-band'
import { TableColumnCustomize } from '@/components/data/table-column-customize'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate, formatDateTime, isCalendarDate } from '@/lib/date'
import {
  columnShareWeights,
  columnsForViewport,
  compareSortValues,
  defaultColumnWidth,
  mergeGridLayout,
  moveItem,
  nextSort,
  sumAmounts,
  type GridLayout,
  type GridSort,
} from '@/lib/interactive-grid'
import { formatMoney, formatSignedQuantity } from '@/lib/money'
import { REPORT_DRILL_LINK } from '@/lib/report-drill'
import { cn } from '@/lib/utils'

export type InteractiveColumn = {
  id: string
  label: string
  kind?: 'text' | 'money' | 'number' | 'signed' | 'date' | 'datetime'
  /** When false, the Total row leaves this column blank. Defaults to on for figures. */
  total?: boolean
  defaultWidth?: number
  minWidth?: number
}

export type InteractiveCell = {
  /** Plain value: a decimal, an ISO timestamp, a calendar date, or text. */
  value: string | null
  href?: string | null
  badge?: string | null
  /** Chart-of-accounts type mark shown before the text. */
  accountType?: AccountType
  /** Used instead of `value` when the column should sort on something else. */
  sort?: string | null
}

export type InteractiveRow = {
  id: string
  cells: Record<string, InteractiveCell | null | undefined>
  /** Opening and closing rows stay on screen but are not added into Total. */
  excludeFromTotal?: boolean
  /**
   * Optional bucket for split footers (e.g. sales / purchases). When
   * `totalGroups` is set, each group totals only its rows.
   */
  totalGroup?: string
  emphasis?: boolean
  className?: string
}

export type InteractiveTotalGroup = {
  id: string
  label: string
}

export type InteractiveFooter = {
  id: string
  /** Written into the first visible column that does not already have a cell. */
  label?: string
  cells: Record<string, InteractiveCell | null | undefined>
}

const LINK = REPORT_DRILL_LINK

/** Pen marks a reader leaves on a report while reviewing it. */
export type RowMarkTone = 'amber' | 'green' | 'sky' | 'rose'

const MARK_TONES: RowMarkTone[] = ['amber', 'green', 'sky', 'rose']

const MARK_ROW: Record<RowMarkTone, string> = {
  amber: 'bg-amber-100/80 hover:bg-amber-100',
  green: 'bg-emerald-100/70 hover:bg-emerald-100',
  sky: 'bg-sky-100/70 hover:bg-sky-100',
  rose: 'bg-rose-100/70 hover:bg-rose-100',
}

const MARK_STICKY: Record<RowMarkTone, string> = {
  amber: 'bg-amber-100',
  green: 'bg-emerald-100',
  sky: 'bg-sky-100',
  rose: 'bg-rose-100',
}

const MARK_DOT: Record<RowMarkTone, string> = {
  amber: 'bg-amber-500',
  green: 'bg-emerald-500',
  sky: 'bg-sky-500',
  rose: 'bg-rose-500',
}

function marksKey(storageKey: string) {
  return `${storageKey}:marks`
}

function nextMarkTone(current: RowMarkTone | undefined): RowMarkTone | null {
  if (!current) return 'amber'
  const index = MARK_TONES.indexOf(current)
  if (index < 0 || index >= MARK_TONES.length - 1) return null
  return MARK_TONES[index + 1]!
}

const layoutListeners = new Set<() => void>()
const layoutCache = new Map<string, string>()

function subscribeLayout(onChange: () => void) {
  layoutListeners.add(onChange)
  return () => layoutListeners.delete(onChange)
}

function readLayoutRaw(key: string): string {
  const hit = layoutCache.get(key)
  if (hit !== undefined) return hit
  let raw = ''
  try {
    raw = window.localStorage.getItem(key) ?? ''
  } catch {
    raw = ''
  }
  layoutCache.set(key, raw)
  return raw
}

function writeLayout(key: string, layout: GridLayout) {
  const raw = JSON.stringify(layout)
  try {
    window.localStorage.setItem(key, raw)
  } catch {
    // Private mode or a full disk: the arrangement just is not remembered.
  }
  layoutCache.set(key, raw)
  for (const listener of layoutListeners) listener()
}

function parseLayout(raw: string): Partial<GridLayout> | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<GridLayout>
    if (!parsed || typeof parsed !== 'object') return null
    return parsed
  } catch {
    return null
  }
}

function parseMarks(raw: string): Record<string, RowMarkTone> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return {}
    const out: Record<string, RowMarkTone> = {}
    for (const [id, tone] of Object.entries(parsed)) {
      if (tone === 'amber' || tone === 'green' || tone === 'sky' || tone === 'rose') out[id] = tone
    }
    return out
  } catch {
    return {}
  }
}

function writeMarks(storageKey: string, marks: Record<string, RowMarkTone>) {
  const key = marksKey(storageKey)
  const raw = JSON.stringify(marks)
  try {
    if (Object.keys(marks).length === 0) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, raw)
  } catch {
    // Private mode or a full disk: marks are session-only.
  }
  layoutCache.set(key, raw)
  for (const listener of layoutListeners) listener()
}

function isFigure(kind: InteractiveColumn['kind']) {
  return kind === 'money' || kind === 'number' || kind === 'signed'
}

function totalsColumn(column: InteractiveColumn) {
  if (column.total !== undefined) return column.total
  return isFigure(column.kind)
}

function present(
  column: InteractiveColumn,
  cell: InteractiveCell | null | undefined,
  currency: string,
  timeZone: string,
): string {
  const value = cell?.value
  if (value == null || value === '') return ''
  if (column.kind === 'money' && /^-?\d+(\.\d+)?$/.test(value)) return formatMoney(value, currency)
  if (column.kind === 'signed' && /^-?\d+(\.\d+)?$/.test(value)) return formatSignedQuantity(value)
  if (column.kind === 'number' && /^-?\d+(\.\d+)?$/.test(value)) return value
  if (column.kind === 'date' || column.kind === 'datetime') {
    if (isCalendarDate(value)) return formatDate(value)
    if (/^\d{4}-\d{2}-\d{2}T/.test(value)) {
      const parsed = new Date(value)
      if (!Number.isNaN(parsed.getTime())) return formatDateTime(parsed, timeZone)
    }
  }
  return value
}

export function InteractiveGrid({
  storageKey,
  columns,
  rows,
  currency,
  timeZone = 'UTC',
  defaultHidden = [],
  initialSort = null,
  showTotal = true,
  totalLabel = 'Total',
  totalGroups = [],
  footers = [],
  customizable = false,
  searchable = false,
  searchPlaceholder = 'Find in this report…',
  markable = true,
  note,
}: {
  storageKey: string
  columns: InteractiveColumn[]
  rows: InteractiveRow[]
  currency: string
  timeZone?: string
  defaultHidden?: string[]
  initialSort?: GridSort | null
  showTotal?: boolean
  totalLabel?: string
  /** When set, footer shows one line per group (Sales / Purchases) then Total. */
  totalGroups?: InteractiveTotalGroup[]
  footers?: InteractiveFooter[]
  customizable?: boolean
  /** Client-side find across visible cell text (QBD-style filter box). */
  searchable?: boolean
  searchPlaceholder?: string
  /** Side pen marks for reading / analysis. Remembered in this browser. */
  markable?: boolean
  note?: string
}) {
  const idsKey = columns.map((column) => column.id).join('|')
  const hiddenKey = defaultHidden.join('|')
  const widthDefaults = useMemo(() => {
    const widths: Record<string, number> = {}
    for (const column of columns) widths[column.id] = column.defaultWidth ?? defaultColumnWidth(column.kind)
    return widths
  }, [columns])
  const ids = useMemo(() => (idsKey ? idsKey.split('|') : []), [idsKey])
  const hidden = useMemo(() => (hiddenKey ? hiddenKey.split('|') : []), [hiddenKey])
  const stored = useSyncExternalStore(subscribeLayout, () => readLayoutRaw(storageKey), () => '')
  const saved = useMemo(() => parseLayout(stored), [stored])
  const marksStored = useSyncExternalStore(
    subscribeLayout,
    () => readLayoutRaw(marksKey(storageKey)),
    () => '',
  )
  const marks = useMemo(() => parseMarks(marksStored), [marksStored])
  const baseLayout = useMemo(
    () => mergeGridLayout(saved, ids, hidden, widthDefaults),
    [saved, ids, hidden, widthDefaults],
  )
  const [liveWidth, setLiveWidth] = useState<{ id: string; width: number } | null>(null)
  const layout = useMemo(() => {
    if (!liveWidth) return baseLayout
    return { ...baseLayout, widths: { ...baseLayout.widths, [liveWidth.id]: liveWidth.width } }
  }, [baseLayout, liveWidth])
  const [sort, setSort] = useState<GridSort | null>(initialSort)
  const [dragId, setDragId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [markedOnly, setMarkedOnly] = useState(false)
  const shellRef = useRef<HTMLDivElement>(null)
  const [containerWidth, setContainerWidth] = useState(0)

  useEffect(() => {
    const node = shellRef.current
    if (!node) return
    const measure = () => setContainerWidth(Math.max(0, Math.floor(node.clientWidth)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const byId = useMemo(() => new Map(columns.map((column) => [column.id, column])), [columns])
  const visible = layout.order
    .filter((id) => !layout.hidden.includes(id))
    .map((id) => byId.get(id))
    .filter((column): column is InteractiveColumn => Boolean(column))

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((row) => {
      if (row.emphasis) {
        if (markedOnly) return false
        return true
      }
      if (markedOnly && !marks[row.id]) return false
      if (!searchable || !needle) return true
      return columns.some((column) => {
        const value = row.cells[column.id]?.value
        return value != null && String(value).toLowerCase().includes(needle)
      })
    })
  }, [rows, query, searchable, columns, markedOnly, marks])

  const markCount = useMemo(
    () => rows.reduce((count, row) => (marks[row.id] ? count + 1 : count), 0),
    [rows, marks],
  )

  function cycleMark(rowId: string) {
    if (!markable) return
    const next = nextMarkTone(marks[rowId])
    const updated = { ...marks }
    if (next) updated[rowId] = next
    else delete updated[rowId]
    writeMarks(storageKey, updated)
  }

  function clearMarks() {
    writeMarks(storageKey, {})
    setMarkedOnly(false)
  }

  const sortedRows = useMemo(() => {
    if (!sort) return filteredRows
    const column = byId.get(sort.id)
    const numeric = isFigure(column?.kind)
    return [...filteredRows].sort((a, b) => {
      const left = a.cells[sort.id]
      const right = b.cells[sort.id]
      return compareSortValues(left?.sort ?? left?.value, right?.sort ?? right?.value, sort.dir, numeric)
    })
  }, [filteredRows, sort, byId])

  const findActive = searchable && query.trim().length > 0
  const useLiveTotals = showTotal || findActive || totalGroups.length > 0

  // When Find filters the grid, always total the visible rows — never keep a
  // server-wide Total footer that ignores the matches on screen. Split groups
  // (Sales / Purchases) recompute the same way from the matches.
  const liveFooters = useMemo<InteractiveFooter[]>(() => {
    if (!useLiveTotals) return []
    const counted = filteredRows.filter((row) => !row.excludeFromTotal)
    const sumRows = (subset: InteractiveRow[]) => {
      const cells: InteractiveFooter['cells'] = {}
      let any = false
      for (const column of columns) {
        if (!totalsColumn(column)) continue
        any = true
        cells[column.id] = {
          value: sumAmounts(subset.map((row) => row.cells[column.id]?.value)),
        }
      }
      return any ? cells : null
    }

    const out: InteractiveFooter[] = []
    for (const group of totalGroups) {
      const subset = counted.filter((row) => row.totalGroup === group.id)
      if (subset.length === 0) continue
      const cells = sumRows(subset)
      if (cells) out.push({ id: `__total-${group.id}`, label: group.label, cells })
    }
    const allCells = sumRows(counted)
    if (allCells) out.push({ id: '__total', label: totalLabel, cells: allCells })
    return out
  }, [useLiveTotals, columns, filteredRows, totalGroups, totalLabel])

  const renderedFooters =
    findActive || totalGroups.length > 0
      ? liveFooters
      : [...liveFooters, ...footers]

  function toggleSort(column: InteractiveColumn) {
    setSort((current) => nextSort(current, column.id, isFigure(column.kind)))
  }

  function reorder(from: string, to: string) {
    writeLayout(storageKey, { ...baseLayout, order: moveItem(baseLayout.order, from, to) })
  }

  function toggleColumn(id: string) {
    writeLayout(storageKey, {
      ...baseLayout,
      hidden: baseLayout.hidden.includes(id)
        ? baseLayout.hidden.filter((item) => item !== id)
        : [...baseLayout.hidden, id],
    })
  }

  function startResize(event: React.PointerEvent, column: InteractiveColumn) {
    event.preventDefault()
    event.stopPropagation()
    const min = column.minWidth ?? 72
    const startX = event.clientX
    const startWidth = baseLayout.widths[column.id] ?? column.defaultWidth ?? defaultColumnWidth(column.kind)
    let width = startWidth
    const move = (moveEvent: PointerEvent) => {
      width = Math.max(min, Math.round(startWidth + moveEvent.clientX - startX))
      setLiveWidth({ id: column.id, width })
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      writeLayout(storageKey, { ...baseLayout, widths: { ...baseLayout.widths, [column.id]: width } })
      setLiveWidth(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  const preferred: Record<string, number> = {}
  for (const column of visible) {
    preferred[column.id] = layout.widths[column.id] ?? column.defaultWidth ?? defaultColumnWidth(column.kind)
  }
  const viewportWidth = containerWidth > 0 ? containerWidth : 1180
  const placed = columnsForViewport(visible, preferred, viewportWidth)
  const main = placed.main.length > 0 ? placed.main : visible
  const extra = placed.main.length > 0 ? placed.extra : []
  const shareWeights = columnShareWeights(main, preferred, viewportWidth)
  const shareTotal = shareWeights.reduce((sum, weight) => sum + weight, 0) || 1

  const matchCount = filteredRows.filter((row) => !row.emphasis).length

  const markColSpan = main.length + (markable ? 1 : 0)
  const showToolbar = customizable || searchable || markable

  return (
    <div ref={shellRef} className="w-full min-w-0 max-w-full">
      {showToolbar ? (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 print:hidden">
          {searchable ? (
            <div className="relative min-w-[14rem] flex-1 max-w-md">
              <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={searchPlaceholder}
                className="h-8 pl-8"
                aria-label="Find in this report"
              />
            </div>
          ) : (
            <div />
          )}
          <div className="flex flex-wrap items-center gap-2">
            {findActive ? (
              <span className="text-xs text-muted-foreground">
                {matchCount} match{matchCount === 1 ? '' : 'es'}
              </span>
            ) : null}
            {markable && markCount > 0 ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant={markedOnly ? 'secondary' : 'ghost'}
                  className="h-8 gap-1.5"
                  onClick={() => setMarkedOnly((value) => !value)}
                  title="Show only rows you marked"
                >
                  <HighlighterIcon className="size-3.5" />
                  Marked ({markCount})
                </Button>
                <Button type="button" size="sm" variant="ghost" className="h-8" onClick={clearMarks}>
                  Clear marks
                </Button>
              </>
            ) : markable ? (
              <span className="text-xs text-muted-foreground" title="Click the mark on a row to highlight it">
                <HighlighterIcon className="mr-1 inline size-3.5" />
                Mark rows while reading
              </span>
            ) : null}
            {customizable ? (
              <TableColumnCustomize
                columns={columns.map((column) => ({ id: column.id, label: column.label }))}
                prefs={layout}
                onToggle={toggleColumn}
                onReorder={reorder}
              />
            ) : null}
          </div>
        </div>
      ) : null}

      <Table
        data-layout="grid"
        containerClassName="rounded-md border bg-card"
        style={{ width: '100%', tableLayout: 'fixed' }}
      >
          <colgroup>
            {markable ? <col style={{ width: 36 }} /> : null}
            {main.map((column, index) => (
              <col
                key={column.id}
                style={{
                  width: `${((shareWeights[index] ?? 1) / shareTotal) * 100}%`,
                }}
              />
            ))}
          </colgroup>
          <TableHeader>
            <TableRow>
              {markable ? (
                <TableHead className="sticky left-0 z-40 w-9 px-1 print:hidden" aria-label="Mark">
                  <span className="sr-only">Mark</span>
                </TableHead>
              ) : null}
              {main.map((column, columnIndex) => {
                const numeric = isFigure(column.kind)
                const active = sort?.id === column.id
                const Icon = active ? (sort.dir === 'asc' ? ArrowUpIcon : ArrowDownIcon) : ChevronsUpDownIcon
                return (
                  <TableHead
                    key={column.id}
                    className={cn(
                      'overflow-visible',
                      numeric && 'numeric',
                      dragId === column.id && 'bg-primary/10',
                      columnIndex === 0 && !markable && 'sticky left-0 z-40',
                    )}
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault()
                      const from = event.dataTransfer.getData('text/plain') || dragId
                      if (from) reorder(from, column.id)
                      setDragId(null)
                    }}
                  >
                    <div className={cn('flex items-start gap-1', numeric && 'flex-row-reverse')}>
                      <span
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.setData('text/plain', column.id)
                          event.dataTransfer.effectAllowed = 'move'
                          setDragId(column.id)
                        }}
                        onDragEnd={() => setDragId(null)}
                        className="print:hidden inline-flex shrink-0 cursor-grab text-inherit opacity-55 active:cursor-grabbing"
                        aria-label={`Drag to move ${column.label}`}
                        title="Drag to move this column"
                      >
                        <GripVerticalIcon className="size-3.5" aria-hidden />
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleSort(column)}
                        className={cn(
                          'inline-flex min-w-0 flex-1 items-start gap-1 rounded-sm text-left text-inherit transition-opacity hover:opacity-100',
                          numeric && 'flex-row-reverse text-right',
                          active ? 'opacity-100' : 'opacity-80',
                        )}
                      >
                        <span className="min-w-0 flex-1 whitespace-normal break-words leading-tight">{column.label}</span>
                        <Icon className={cn('size-3.5 shrink-0', !active && 'opacity-55')} />
                      </button>
                    </div>
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={`Resize ${column.label}`}
                      className="absolute top-0 right-0 z-10 h-full w-1.5 cursor-col-resize touch-none hover:bg-primary/30 print:hidden"
                      onPointerDown={(event) => startResize(event, column)}
                    />
                  </TableHead>
                )
              })}
            </TableRow>
            {extra.length > 0 ? (
              <TableRow data-column-band="" className="hover:bg-transparent">
                <TableHead
                  colSpan={markColSpan}
                  className="static top-auto z-auto h-auto bg-[var(--band)] py-2 normal-case tracking-normal shadow-none"
                >
                  <ColumnBand>
                    {extra.map((column) => {
                      const numeric = isFigure(column.kind)
                      const active = sort?.id === column.id
                      const Icon = active ? (sort.dir === 'asc' ? ArrowUpIcon : ArrowDownIcon) : ChevronsUpDownIcon
                      return (
                        <div key={column.id} data-split-account={column.id.startsWith('split:') ? column.label : undefined}>
                          <button
                            type="button"
                            onClick={() => toggleSort(column)}
                            className={cn(
                              'flex w-full min-w-0 items-start gap-1 text-[0.65rem] font-semibold uppercase leading-tight tracking-wide text-inherit',
                              numeric && 'flex-row-reverse text-right',
                              active ? 'opacity-100' : 'opacity-80',
                            )}
                          >
                            <span className="min-w-0 flex-1 whitespace-normal break-words">{column.label}</span>
                            <Icon className={cn('mt-0.5 size-3.5 shrink-0', !active && 'opacity-55')} />
                          </button>
                        </div>
                      )
                    })}
                  </ColumnBand>
                </TableHead>
              </TableRow>
            ) : null}
          </TableHeader>
          <TableBody>
            {sortedRows.map((row) => {
              const extraCells = extra.map((column) => ({
                column,
                text: present(column, row.cells[column.id], currency, timeZone),
              }))
              const showBand = extraCells.some((item) => item.text)
              const mark = marks[row.id]
              return (
              <Fragment key={row.id}>
                <TableRow
                  data-row-id={row.id}
                  data-marked={mark || undefined}
                  className={cn(
                    row.emphasis && 'bg-muted/40',
                    mark && MARK_ROW[mark],
                    showBand && 'border-b-0',
                    row.className,
                  )}
                >
                  {markable ? (
                    <TableCell
                      className={cn(
                        'sticky left-0 z-20 w-9 px-1 print:hidden',
                        mark ? MARK_STICKY[mark] : row.emphasis ? 'bg-muted/40' : 'bg-card',
                      )}
                    >
                      {row.emphasis ? null : (
                        <button
                          type="button"
                          className={cn(
                            'mx-auto flex size-6 items-center justify-center rounded-sm border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-background/80',
                            mark && 'border-border/60',
                          )}
                          aria-label={mark ? 'Change or clear mark' : 'Mark this row'}
                          title={mark ? 'Click again to change colour, or clear' : 'Mark this row while reading'}
                          onClick={(event) => {
                            event.preventDefault()
                            event.stopPropagation()
                            cycleMark(row.id)
                          }}
                        >
                          <span
                            className={cn(
                              'size-2.5 rounded-full',
                              mark ? MARK_DOT[mark] : 'bg-muted-foreground/35',
                            )}
                          />
                        </button>
                      )}
                    </TableCell>
                  ) : null}
                  {main.map((column, columnIndex) => (
                    <GridCellView
                      key={column.id}
                      column={column}
                      cell={row.cells[column.id]}
                      currency={currency}
                      timeZone={timeZone}
                      emphasis={row.emphasis}
                      stickyStart={columnIndex === 0 && !markable}
                      stickyTone={mark ? MARK_STICKY[mark] : undefined}
                    />
                  ))}
                </TableRow>
                {showBand ? (
                  <TableRow
                    data-column-band=""
                    className={cn('bg-muted/30 hover:bg-muted/40', mark && MARK_ROW[mark])}
                  >
                    <TableCell colSpan={markColSpan} className="py-1.5">
                      <ColumnBand>
                        {extraCells.map(({ column, text }) => (
                          <div
                            key={column.id}
                            data-split-account={column.id.startsWith('split:') ? column.label : undefined}
                            className={cn(
                              'min-w-0 break-words text-[0.8125rem]',
                              isFigure(column.kind) && 'tabular',
                            )}
                          >
                            {column.id.startsWith('split:') || isFigure(column.kind) ? (
                              <div className="flex min-w-0 items-baseline justify-between gap-2">
                                <span className="min-w-0 truncate text-[0.65rem] font-semibold uppercase tracking-wide text-muted-foreground">
                                  {column.label}
                                </span>
                                <span className="shrink-0 tabular">{text}</span>
                              </div>
                            ) : (
                              text
                            )}
                          </div>
                        ))}
                      </ColumnBand>
                    </TableCell>
                  </TableRow>
                ) : null}
              </Fragment>
              )
            })}
          </TableBody>
          {renderedFooters.length > 0 ? (
            <TableFooter>
              {renderedFooters.map((footer) => {
                const shown = new Set([...main, ...extra].map((column) => column.id))
                const hiddenFigures = columns
                  .filter((column) => !shown.has(column.id))
                  .map((column) => present(column, footer.cells[column.id], currency, timeZone))
                  .filter(Boolean)
                const extraFigures = extra
                  .map((column) => ({
                    column,
                    text: present(column, footer.cells[column.id], currency, timeZone),
                  }))
                  .filter((item) => item.text)
                return (
                  <Fragment key={footer.id}>
                    <TableRow>
                      {markable ? <TableCell className="print:hidden" /> : null}
                      {main.map((column, index) => {
                        const explicit = footer.cells[column.id]
                        const labelHere = Boolean(footer.label) && !explicit?.value && index === firstLabelIndex(main, footer)
                        const text = labelHere
                          ? hiddenFigures.length
                            ? `${footer.label} ${hiddenFigures.join(' · ')}`
                            : footer.label!
                          : present(column, explicit, currency, timeZone)
                        return (
                          <TableCell
                            key={column.id}
                            className={cn('font-semibold', isFigure(column.kind) && 'numeric tabular')}
                          >
                            {text || (labelHere ? footer.label : '')}
                          </TableCell>
                        )
                      })}
                    </TableRow>
                    {extraFigures.length > 0 ? (
                      <TableRow data-column-band="" className="hover:bg-transparent">
                        <TableCell colSpan={markColSpan} className="py-1.5">
                          <ColumnBand>
                            {extraFigures.map(({ column, text }) => (
                              <div
                                key={column.id}
                                data-split-account={column.id.startsWith('split:') ? column.label : undefined}
                                className="min-w-0 text-right text-[0.8125rem] font-semibold tabular"
                              >
                                <div className="text-[0.65rem] font-semibold uppercase leading-tight tracking-wide text-muted-foreground">
                                  {column.label}
                                </div>
                                {text}
                              </div>
                            ))}
                          </ColumnBand>
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                )
              })}
            </TableFooter>
          ) : null}
      </Table>
      {note ? <p className="mt-3 text-xs text-muted-foreground">{note}</p> : null}
    </div>
  )
}

function firstLabelIndex(visible: InteractiveColumn[], footer: InteractiveFooter) {
  const index = visible.findIndex((column) => !footer.cells[column.id]?.value)
  return index < 0 ? 0 : index
}

function GridCellView({
  column,
  cell,
  currency,
  timeZone,
  emphasis,
  stickyStart,
  stickyTone,
}: {
  column: InteractiveColumn
  cell: InteractiveCell | null | undefined
  currency: string
  timeZone: string
  emphasis?: boolean
  /** Keep the lead column with the row while the sheet scrolls sideways. */
  stickyStart?: boolean
  stickyTone?: string
}) {
  const numeric = isFigure(column.kind)
  const text = present(column, cell, currency, timeZone)
  const className = cn(
    'max-w-0 overflow-hidden',
    numeric && 'numeric tabular',
    (column.kind === 'date' || column.kind === 'datetime') && 'tabular',
    emphasis && 'font-medium',
    stickyStart && cn('sticky left-0 z-10', stickyTone ?? 'bg-card'),
  )
  if (!text) {
    return (
      <TableCell className={className}>
        {numeric ? '' : <span className="text-muted-foreground">—</span>}
      </TableCell>
    )
  }
  const body = (
    <>
      {cell?.accountType ? <AccountTypeIcon type={cell.accountType} size="sm" /> : null}
      <span className="min-w-0 truncate">{text}</span>
      {cell?.badge ? (
        <Badge variant="outline" className="ml-1.5 shrink-0">
          {cell.badge}
        </Badge>
      ) : null}
    </>
  )
  return (
    <TableCell className={className} title={text}>
      {cell?.href ? (
        <Link href={cell.href} className={cn(LINK, 'inline-flex max-w-full min-w-0 items-center gap-1.5')}>
          {body}
        </Link>
      ) : (
        <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">{body}</span>
      )}
    </TableCell>
  )
}
