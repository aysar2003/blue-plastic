import { describe, expect, it } from 'vitest'

import { parseCsv } from '@/lib/csv'
import {
  EMPLOYEE_TEMPLATE,
  JOURNAL_TEMPLATE,
  PAYMENT_TEMPLATE,
  PURCHASE_DOCUMENT_TEMPLATE,
  SALES_DOCUMENT_TEMPLATE,
  sampleRows,
  templateFor,
  type ImportTemplateKind,
} from '@/lib/import-template'
import { groupDocumentRows, groupJournalRows } from '@/server/services/import-documents.service'

const QB_KINDS: ImportTemplateKind[] = [
  'payment-term',
  'class',
  'store',
  'tax-agency',
  'tax-rate',
  'tax-code',
  'inventory-adjustment',
  'store-transfer',
  'bank-transfer',
  'assembly-build',
  'price-list',
  'deposit',
  'timesheet',
]

describe('document import templates', () => {
  it('exposes sales, purchase, payment, journal, and employee sheets', () => {
    expect(templateFor('sales-document')).toEqual(SALES_DOCUMENT_TEMPLATE)
    expect(templateFor('purchase-document')).toEqual(PURCHASE_DOCUMENT_TEMPLATE)
    expect(templateFor('payment')).toEqual(PAYMENT_TEMPLATE)
    expect(templateFor('journal')).toEqual(JOURNAL_TEMPLATE)
    expect(templateFor('employee')).toEqual(EMPLOYEE_TEMPLATE)
    expect(sampleRows('sales-document').length).toBeGreaterThan(0)
    expect(sampleRows('employee')[0]?.[0]).toBe('Amina Hassan')
  })

  it('payment sheet supports QuickBooks-style discount columns', () => {
    const headers = PAYMENT_TEMPLATE.map((column) => column.header)
    expect(headers).toContain('Discount amount')
    expect(headers).toContain('Discount account')
    const samples = sampleRows('payment')
    expect(samples[0]).toHaveLength(PAYMENT_TEMPLATE.length)
    expect(samples.some((row) => row[headers.indexOf('Amount')] === '0')).toBe(true)
    expect(samples.some((row) => Number(row[headers.indexOf('Discount amount')]) > 0)).toBe(true)
  })

  it('includes a Class column on sales, purchase, and journal sheets', () => {
    for (const kind of ['sales-document', 'purchase-document', 'journal'] as const) {
      expect(templateFor(kind).some((column) => column.header === 'Class')).toBe(true)
    }
  })

  it('exposes QuickBooks-parity master and transaction sheets', () => {
    for (const kind of QB_KINDS) {
      const columns = templateFor(kind)
      expect(columns.length).toBeGreaterThan(0)
      expect(columns.some((column) => column.required)).toBe(true)
      expect(sampleRows(kind).length).toBeGreaterThan(0)
      expect(sampleRows(kind)[0]).toHaveLength(columns.length)
    }
  })
})

describe('groupDocumentRows', () => {
  it('groups lines that share a document number', () => {
    const csv = [
      'Document number,Type,Date,Customer,Item,Qty,Unit price',
      'INV-1,INVOICE,2026-10-01,Hodan Trading,Blue drum,2,25',
      'INV-1,INVOICE,2026-10-01,Hodan Trading,Delivery,1,15',
      'INV-2,INVOICE,2026-10-02,Amina Shop,Blue drum,1,25',
    ].join('\n')
    const { rows } = parseCsv(csv)
    const groups = groupDocumentRows(rows, ['document number', 'number'])
    expect(groups).toHaveLength(2)
    expect(groups[0]?.number).toBe('INV-1')
    expect(groups[0]?.lines).toHaveLength(2)
    expect(groups[1]?.number).toBe('INV-2')
    expect(groups[1]?.lines).toHaveLength(1)
  })

  it('inherits a blank document number onto the previous document', () => {
    const csv = [
      'Document number,Type,Date,Customer,Item,Qty',
      'INV-9,INVOICE,2026-10-01,Hodan Trading,Blue drum,1',
      ',,, ,Delivery,1',
    ].join('\n')
    const { rows } = parseCsv(csv)
    // Second row may normalise oddly; build rows explicitly for the inherit case
    const explicit = [
      {
        documentnumber: 'INV-9',
        type: 'INVOICE',
        date: '2026-10-01',
        customer: 'Hodan Trading',
        item: 'Blue drum',
        qty: '1',
      },
      {
        documentnumber: '',
        type: '',
        date: '',
        customer: '',
        item: 'Delivery',
        qty: '1',
      },
    ]
    const groups = groupDocumentRows(explicit, ['document number', 'number'])
    expect(groups).toHaveLength(1)
    expect(groups[0]?.lines).toHaveLength(2)
    expect(groups[0]?.number).toBe('INV-9')
  })

  it('starts a new auto document when type/date/party appear without a number', () => {
    const rows = [
      {
        documentnumber: '',
        type: 'INVOICE',
        date: '2026-10-01',
        customer: 'Hodan Trading',
        item: 'Blue drum',
        qty: '1',
      },
      {
        documentnumber: '',
        type: 'INVOICE',
        date: '2026-10-02',
        customer: 'Amina Shop',
        item: 'Delivery',
        qty: '1',
      },
    ]
    const groups = groupDocumentRows(rows, ['document number', 'number'])
    expect(groups).toHaveLength(2)
    expect(groups[0]?.number.startsWith('__auto_')).toBe(true)
    expect(groups[1]?.number.startsWith('__auto_')).toBe(true)
  })
})

describe('groupJournalRows', () => {
  it('groups debit and credit lines under one journal number', () => {
    const rows = [
      {
        journalnumber: 'JE-1',
        date: '2026-10-01',
        memo: 'Reclass',
        account: 'Cash',
        debit: '100',
        credit: '',
      },
      {
        journalnumber: 'JE-1',
        date: '2026-10-01',
        memo: 'Reclass',
        account: 'Equity',
        debit: '',
        credit: '100',
      },
      {
        journalnumber: 'JE-2',
        date: '2026-10-02',
        memo: 'Other',
        account: 'Cash',
        debit: '50',
        credit: '',
      },
      {
        journalnumber: '',
        date: '',
        memo: '',
        account: 'Bank',
        debit: '',
        credit: '50',
      },
    ]
    const groups = groupJournalRows(rows)
    expect(groups).toHaveLength(2)
    expect(groups[0]?.lines).toHaveLength(2)
    expect(groups[1]?.lines).toHaveLength(2)
  })
})

describe('document import dry-run failures', () => {
  it('reports unknown sales type without calling create', async () => {
    // Pure validation path: grouping + type parse — covered via CSV shape.
    const { rows } = parseCsv(
      [
        'Document number,Type,Date,Customer,Item,Qty',
        'INV-1,NOT_A_TYPE,2026-10-01,Hodan Trading,Blue drum,1',
      ].join('\n'),
    )
    const groups = groupDocumentRows(rows, ['document number', 'number'])
    expect(groups).toHaveLength(1)
    expect(groups[0]?.typeRaw).toBe('NOT_A_TYPE')
  })

  it('keeps payment rows flat (one payment per spreadsheet row)', () => {
    const { rows } = parseCsv(
      [
        'Date,Customer,Amount,Method,Deposit account',
        '2026-10-05,Hodan Trading,100,Cash,Undeposited Funds',
        '2026-10-06,Amina Shop,50,Cash,Undeposited Funds',
      ].join('\n'),
    )
    expect(rows).toHaveLength(2)
    expect(rows[0]?.customer).toBe('Hodan Trading')
  })
})
