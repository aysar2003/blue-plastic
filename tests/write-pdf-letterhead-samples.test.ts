/**
 * Smoke: text PDF renderers still build bytes.
 * Visual samples that match in-app Print:
 *   node scripts/write-screen-pdf-samples.mjs
 */
import { describe, expect, it } from 'vitest'

import { Decimal } from '@/lib/money'
import { renderCustomerStatementPdf } from '@/server/reports/customer-statement-pdf'
import { renderDeliveryNotePdf } from '@/server/reports/delivery-note-pdf'
import { renderMonthPdf } from '@/server/reports/period-export'
import { renderPayslipPdf } from '@/server/reports/payslip-pdf'
import { renderReportCardPdf } from '@/server/reports/report-card-pdf'
import { renderSalesDocumentPdf } from '@/server/reports/sales-document-pdf'
import { renderStoreTicketPdf } from '@/server/reports/store-ticket-pdf'
import { renderTrashRecordPdf } from '@/server/reports/trash-record-pdf'

const ORG = {
  orgName: 'Blue Plastic Trading',
  orgAddress: ['Balcad Street, Kismaayo', 'Somalia'],
  orgPhone: '+252 61 000 0000',
  orgEmail: 'info@blueplastic.example',
}

describe('PDF renderers (smoke)', () => {
  it('builds sales / purchase / statement / delivery / payroll papers', () => {
    const invoice = renderSalesDocumentPdf({
      ...ORG,
      title: 'INVOICE',
      documentType: 'INVOICE',
      number: 'INV-1001',
      date: '2026-11-28',
      customerName: 'Amina Retail',
      customerAddress: ['Mogadishu'],
      customerEmail: null,
      currency: 'USD',
      lines: [
        {
          quantity: '1',
          sku: 'A',
          description: 'Item',
          unitPrice: '10',
          amount: '10',
        },
      ],
      subtotal: '10',
      discountAmount: '0',
      taxTotal: '0',
      total: '10',
    })
    expect(invoice.byteLength).toBeGreaterThan(400)

    expect(
      renderCustomerStatementPdf({
        ...ORG,
        customerName: 'Amina Retail',
        address: ['Mogadishu'],
        email: null,
        currency: 'USD',
        from: '2026-11-01',
        to: '2026-11-28',
        opening: '0',
        charges: '10',
        credits: '0',
        closing: '10',
        filter: { view: 'summary', type: 'all', status: 'all', totals: 'band' },
        ledger: true,
        entries: [
          {
            id: '1',
            kind: 'INVOICE',
            number: 'INV-1',
            date: new Date('2026-11-05'),
            dueDate: null,
            description: 'Sale',
            charge: new Decimal(10),
            credit: new Decimal(0),
            openAmount: new Decimal(10),
            original: new Decimal(10),
            balance: new Decimal(10),
            status: 'OPEN',
            lines: [],
            href: '/sales/invoices/1',
          },
        ],
      }).byteLength,
    ).toBeGreaterThan(400)

    expect(
      renderDeliveryNotePdf({
        ...ORG,
        number: 'DN-1',
        date: '2026-11-28',
        issuedAt: new Date(),
        timeZone: 'UTC',
        customerName: 'Amina Retail',
        shipping: ['Mogadishu'],
        customerPhone: null,
        salesNumber: 'INV-1',
        storeName: 'Main',
        carrier: null,
        notes: null,
        lines: [
          {
            lineNumber: 1,
            itemName: 'Pipe',
            description: null,
            storeName: 'Main',
            quantity: '1',
            ticketNumber: null,
          },
        ],
      }).byteLength,
    ).toBeGreaterThan(400)

    expect(
      renderStoreTicketPdf({
        ...ORG,
        number: 'TK-1',
        date: '2026-11-28',
        createdAt: new Date(),
        timeZone: 'UTC',
        originLabel: 'Sale',
        itemName: 'Pipe',
        quantity: '1',
        storeName: 'Main',
        toStoreName: null,
        customerName: 'Amina',
        salesNumber: 'INV-1',
        deliveryNumber: null,
        sellerName: null,
      }).byteLength,
    ).toBeGreaterThan(300)

    expect(
      renderPayslipPdf({
        ...ORG,
        number: 'PS-1',
        employeeName: 'Hodan',
        department: null,
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
        gross: '100',
        deductions: '0',
        employer: '0',
        net: '100',
        ytdGross: '100',
        ytdNet: '100',
        lines: [{ label: 'Basic', amount: '100', kind: 'EARNING', affectsNet: true }],
      }).byteLength,
    ).toBeGreaterThan(300)

    expect(
      renderReportCardPdf({
        ...ORG,
        studentName: 'Yusuf',
        admissionNumber: null,
        programName: 'Form 2',
        termName: 'Term 1',
        overallAverage: '80%',
        overallHorn: 'A',
        classRank: null,
        attendanceRate: '100%',
        classes: [],
      }).byteLength,
    ).toBeGreaterThan(300)

    expect(
      renderMonthPdf({
        org: { name: ORG.orgName, phone: ORG.orgPhone, email: ORG.orgEmail },
        label: 'November 2026',
        from: '2026-11-01',
        to: '2026-11-30',
        currency: 'USD',
        income: '10',
        expenses: '0',
        net: '10',
        rows: [],
      }).byteLength,
    ).toBeGreaterThan(300)

    expect(
      renderTrashRecordPdf({
        ...ORG,
        kind: 'Invoice',
        name: 'INV-1',
        who: 'User',
        at: new Date(),
        timeZone: 'UTC',
        reason: null,
        fields: [],
      }).byteLength,
    ).toBeGreaterThan(200)
  })
})
