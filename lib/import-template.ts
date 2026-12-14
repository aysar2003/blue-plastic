/**
 * The blank sheet a person fills in, and the columns the importer reads back.
 *
 * One header is one field. The name on the sheet is the name the import matches,
 * so a file filled from the template lands in the right column without a mapping
 * step. QuickBooks exports still match through the same loose names.
 */

import type { QbImportKind } from '@/lib/qb-import-templates'
import { qbSampleRows, qbTemplateFor } from '@/lib/qb-import-templates'

export type { QbImportKind }

export type TemplateList =
  | 'yesno'
  | 'itemType'
  | 'unit'
  | 'country'
  | 'terms'
  | 'income'
  | 'expense'
  | 'inventory'
  | 'store'
  | 'employmentType'
  | 'wageType'
  | 'paymentMethod'
  | 'salesDocType'
  | 'purchaseDocType'

export type ImportTemplateKind =
  | 'customer'
  | 'vendor'
  | 'item'
  | 'employee'
  | 'sales-document'
  | 'purchase-document'
  | 'payment'
  | 'bill-payment'
  | 'journal'
  | QbImportKind

export type TemplateColumn = {
  /** Exact header written on the sheet. */
  header: string
  required: boolean
  /** What to type in the cell, shown on the sheet and in the import dialog. */
  hint: string
  example: string
  /** Number or date formatting, or a dropdown. */
  entry?: 'money' | 'date' | TemplateList
}

const yesNo = 'Yes or No. Leave blank for the usual answer.'

const contactColumns = (side: 'customer' | 'vendor'): TemplateColumn[] => [
  {
    header: 'Display name',
    required: true,
    hint: `The name on the ${side} list and on documents. One row per ${side}.`,
    example: side === 'customer' ? 'Hodan Trading' : 'Port Supplier',
  },
  {
    header: 'Company name',
    required: false,
    hint: 'Legal or trading name, when it differs from the display name.',
    example: side === 'customer' ? 'Hodan Ltd' : 'Port Supplier Co',
  },
  { header: 'First name', required: false, hint: 'Given name.', example: 'Hodan' },
  { header: 'Last name', required: false, hint: 'Family name.', example: 'Ali' },
  { header: 'Email', required: false, hint: 'Email address.', example: 'hodan@example.com' },
  { header: 'Phone', required: false, hint: 'Phone number.', example: '555-0100' },
  { header: 'Mobile', required: false, hint: 'Mobile number.', example: '555-0199' },
  { header: 'Street', required: false, hint: 'Billing street.', example: 'Via Roma' },
  { header: 'City', required: false, hint: 'Billing city.', example: 'Mogadishu' },
  { header: 'State', required: false, hint: 'Region or state.', example: 'Banadir' },
  { header: 'Postal code', required: false, hint: 'Postal code.', example: '001' },
  {
    header: 'Country',
    required: false,
    hint: 'Country name or a 2-letter code. Somalia is accepted.',
    example: 'Somalia',
    entry: 'country',
  },
  {
    header: 'Payment terms',
    required: false,
    hint: 'Must match a payment term already set up. Leave blank to use none.',
    example: 'Net 30',
    entry: 'terms',
  },
  {
    header: 'Tax registration number',
    required: false,
    hint: 'VAT, TIN, or tax registration number.',
    example: '',
  },
  ...(side === 'customer'
    ? [
        {
          header: 'Credit limit',
          required: false,
          hint: 'A number. Leave blank for no limit.',
          example: '5000',
          entry: 'money' as const,
        },
      ]
    : []),
  {
    header: 'Open balance',
    required: false,
    hint:
      side === 'customer'
        ? 'What they owe you (positive), or a credit they already hold with you (negative, e.g. -1200). Both post to the ledger.'
        : 'What you owe them (positive), or a credit you already hold with them (negative, e.g. -1200). Both post to the ledger.',
    example: '4500',
    entry: 'money',
  },
  {
    header: 'Opening balance date',
    required: false,
    hint: 'The date that balance is as of. Use a date, or YYYY-MM-DD. Blank means today.',
    example: '2026-10-01',
    entry: 'date',
  },
  { header: 'Notes', required: false, hint: 'Anything else you want kept on the record.', example: '' },
  {
    header: 'Active',
    required: false,
    hint: `${yesNo} Blank means active.`,
    example: 'Yes',
    entry: 'yesno',
  },
]

export const CUSTOMER_TEMPLATE: TemplateColumn[] = contactColumns('customer')
export const VENDOR_TEMPLATE: TemplateColumn[] = contactColumns('vendor')

export const ITEM_TEMPLATE: TemplateColumn[] = [
  {
    header: 'Product/Service Name',
    required: true,
    hint: 'The name on sales and purchases. One row per product.',
    example: 'Blue drum',
  },
  { header: 'SKU', required: false, hint: 'Your code. It has to be unique.', example: 'DRM-1' },
  {
    header: 'Barcode',
    required: false,
    hint: 'Package barcode for the till. Paste or type the code. On an existing product (matched by name), this updates the barcode so POS can scan it.',
    example: '5901234123457',
  },
  {
    header: 'Type',
    required: false,
    hint: 'Service, Non-inventory, or Inventory. A quantity on hand makes it Inventory.',
    example: 'Inventory',
    entry: 'itemType',
  },
  {
    header: 'Unit',
    required: false,
    hint: 'How you count it: Pcs, kg, m, roll, bag, carton, litre, or box. Blank means Pcs.',
    example: 'Pcs',
    entry: 'unit',
  },
  {
    header: 'Sales Description',
    required: false,
    hint: 'Text shown on the invoice line.',
    example: '20L drum',
  },
  { header: 'Sales Price', required: false, hint: 'The price you sell at.', example: '25', entry: 'money' },
  {
    header: 'Taxable',
    required: false,
    hint: `${yesNo} Blank means taxable.`,
    example: 'Yes',
    entry: 'yesno',
  },
  {
    header: 'Income Account',
    required: false,
    hint: 'The income account name, as it appears on the chart. Blank uses Uncategorised income.',
    example: '',
    entry: 'income',
  },
  { header: 'Purchase Description', required: false, hint: 'Text shown on the bill line.', example: '' },
  {
    header: 'Purchase Cost',
    required: false,
    hint: 'What you pay. This is also the cost used to value the quantity on hand.',
    example: '12.50',
    entry: 'money',
  },
  {
    header: 'Expense Account',
    required: false,
    hint: 'For an inventory item, the cost of goods sold account. Otherwise the expense account.',
    example: '',
    entry: 'expense',
  },
  {
    header: 'Quantity on hand',
    required: false,
    hint: 'Opening stock. It is posted only when Purchase Cost is filled in.',
    example: '40',
    entry: 'money',
  },
  {
    header: 'Store',
    required: false,
    hint: 'Which store holds the quantity on hand. Must match a store name already set up. Blank uses the office store when stock is imported.',
    example: 'Office',
    entry: 'store',
  },
  { header: 'Reorder Point', required: false, hint: 'The quantity at which you want to reorder.', example: '10', entry: 'money' },
  {
    header: 'Inventory Asset Account',
    required: false,
    hint: 'For an inventory item. Blank uses the inventory asset account.',
    example: '',
    entry: 'inventory',
  },
  {
    header: 'Quantity as-of date',
    required: false,
    hint: 'The date the quantity is as of. Blank means today.',
    example: '2026-10-01',
    entry: 'date',
  },
  {
    header: 'Active',
    required: false,
    hint: `${yesNo} Blank means active.`,
    example: 'Yes',
    entry: 'yesno',
  },
]

/** Country names the sheet offers. Each one is a name the importer already understands. */
export const COUNTRY_CHOICES = [
  'Somalia',
  'Kenya',
  'Ethiopia',
  'Djibouti',
  'Uganda',
  'Tanzania',
  'Rwanda',
  'Sudan',
  'Egypt',
  'Nigeria',
  'Ghana',
  'South Africa',
  'United States',
  'United Kingdom',
  'United Arab Emirates',
  'Canada',
  'Australia',
  'India',
  'Pakistan',
  'China',
  'Germany',
  'France',
  'Netherlands',
  'Saudi Arabia',
  'Qatar',
  'Oman',
  'Yemen',
  'Turkey',
]

export const ITEM_TYPE_CHOICES = ['Service', 'Non-inventory', 'Inventory']

/** Units the product sheet offers. Blank on the sheet still means Pcs. */
export const ITEM_UNIT_CHOICES = ['Pcs', 'kg', 'g', 'm', 'roll', 'bag', 'carton', 'litre', 'box']

export const EMPLOYEE_TEMPLATE: TemplateColumn[] = [
  {
    header: 'Name',
    required: true,
    hint: 'Full name on the employee list. One row per person.',
    example: 'Amina Hassan',
  },
  { header: 'Job title', required: false, hint: 'Role or title.', example: 'Store keeper' },
  { header: 'Department', required: false, hint: 'Team or department.', example: 'Warehouse' },
  { header: 'Email', required: false, hint: 'Work email.', example: 'amina@example.com' },
  { header: 'Phone', required: false, hint: 'Work phone.', example: '555-0300' },
  { header: 'Mobile', required: false, hint: 'Mobile number.', example: '555-0399' },
  {
    header: 'Employment type',
    required: false,
    hint: 'EMPLOYEE, CONTRACTOR, or INTERN. Blank means EMPLOYEE.',
    example: 'EMPLOYEE',
    entry: 'employmentType',
  },
  {
    header: 'Wage type',
    required: false,
    hint: 'MONTHLY, DAILY, or HOURLY. Blank means MONTHLY.',
    example: 'MONTHLY',
    entry: 'wageType',
  },
  {
    header: 'Wage amount',
    required: false,
    hint: 'Pay amount. Blank means 0.',
    example: '800',
    entry: 'money',
  },
  {
    header: 'Hire date',
    required: false,
    hint: 'Start date. Use YYYY-MM-DD or a date Excel understands.',
    example: '2026-01-15',
    entry: 'date',
  },
  {
    header: 'Active',
    required: false,
    hint: `${yesNo} Blank means active.`,
    example: 'Yes',
    entry: 'yesno',
  },
]

export const SALES_DOCUMENT_TEMPLATE: TemplateColumn[] = [
  {
    header: 'Document number',
    required: false,
    hint: 'Same number on every line of one document. Blank rows inherit the number above. Leave blank for a single-line document to get an auto number.',
    example: 'INV-1001',
  },
  {
    header: 'Type',
    required: true,
    hint: 'INVOICE, ESTIMATE, QUOTATION, SALES_ORDER, SALES_RECEIPT, CREDIT_MEMO, or REFUND_RECEIPT.',
    example: 'INVOICE',
    entry: 'salesDocType',
  },
  { header: 'Date', required: true, hint: 'Document date.', example: '2026-10-01', entry: 'date' },
  {
    header: 'Customer',
    required: true,
    hint: 'Must match an existing customer display name.',
    example: 'Hodan Trading',
  },
  {
    header: 'Payment terms',
    required: false,
    hint: 'Must match a payment term already set up.',
    example: 'Net 30',
    entry: 'terms',
  },
  {
    header: 'Class',
    required: false,
    hint: 'Tracking class name already set up.',
    example: 'Retail',
  },
  {
    header: 'Deposit account',
    required: false,
    hint: 'Required for sales receipts and refunds. Account name or code.',
    example: 'Undeposited Funds',
  },
  {
    header: 'Payment method',
    required: false,
    hint: 'Cash, Bank transfer, Cheque, Card, Mobile money, or Other. Used on receipts/refunds.',
    example: 'Cash',
    entry: 'paymentMethod',
  },
  { header: 'Reference', required: false, hint: 'External reference.', example: 'PO-88' },
  { header: 'Memo', required: false, hint: 'Internal memo.', example: '' },
  {
    header: 'Item',
    required: true,
    hint: 'Product or service name or SKU. Must already exist.',
    example: 'Blue drum',
  },
  { header: 'Qty', required: false, hint: 'Quantity. Blank means 1.', example: '2', entry: 'money' },
  {
    header: 'Unit price',
    required: false,
    hint: 'Blank uses the item price.',
    example: '25',
    entry: 'money',
  },
  { header: 'Description', required: false, hint: 'Line description.', example: '20L drum' },
  { header: 'Tax code', required: false, hint: 'Tax code name if used.', example: '' },
  {
    header: 'Store',
    required: false,
    hint: 'Store name for inventory lines. Blank uses the office store.',
    example: 'Office',
    entry: 'store',
  },
]

export const PURCHASE_DOCUMENT_TEMPLATE: TemplateColumn[] = [
  {
    header: 'Document number',
    required: false,
    hint: 'Same number on every line of one document. Blank rows inherit the number above.',
    example: 'BILL-200',
  },
  {
    header: 'Type',
    required: true,
    hint: 'BILL, EXPENSE, VENDOR_CREDIT, PURCHASE_ORDER, PURCHASE_REQUEST, or RFQ.',
    example: 'BILL',
    entry: 'purchaseDocType',
  },
  { header: 'Date', required: true, hint: 'Document date.', example: '2026-10-01', entry: 'date' },
  {
    header: 'Vendor',
    required: false,
    hint: 'Required for bills, credits, orders, and RFQs. Must match a vendor display name.',
    example: 'Port Supplier',
  },
  {
    header: 'Class',
    required: false,
    hint: 'Tracking class name already set up.',
    example: 'Retail',
  },
  {
    header: 'Payment account',
    required: false,
    hint: 'Required for expenses. Bank or cash account name or code.',
    example: 'Cash',
  },
  { header: 'Reference', required: false, hint: 'Vendor invoice / reference.', example: 'VS-11' },
  { header: 'Memo', required: false, hint: 'Internal memo.', example: '' },
  {
    header: 'Item',
    required: false,
    hint: 'Product name or SKU. Leave blank when using an expense account line.',
    example: 'Blue drum',
  },
  {
    header: 'Expense account',
    required: false,
    hint: 'Account name or code when the line is not an item.',
    example: '',
    entry: 'expense',
  },
  { header: 'Qty', required: false, hint: 'Quantity. Blank means 1.', example: '10', entry: 'money' },
  {
    header: 'Unit price',
    required: false,
    hint: 'Unit cost. Blank may use the item cost.',
    example: '12.50',
    entry: 'money',
  },
  { header: 'Description', required: false, hint: 'Line description.', example: '' },
  { header: 'Tax code', required: false, hint: 'Tax code name if used.', example: '' },
  {
    header: 'Store',
    required: false,
    hint: 'Store that receives inventory. Blank uses the office store.',
    example: 'Office',
    entry: 'store',
  },
]

export const PAYMENT_TEMPLATE: TemplateColumn[] = [
  { header: 'Date', required: true, hint: 'Payment date.', example: '2026-10-05', entry: 'date' },
  {
    header: 'Customer',
    required: true,
    hint: 'Must match an existing customer display name.',
    example: 'Hodan Trading',
  },
  {
    header: 'Amount',
    required: true,
    hint: 'Cash received. Use 0 when only applying a QuickBooks-style discount.',
    example: '100',
    entry: 'money',
  },
  {
    header: 'Method',
    required: true,
    hint: 'Cash, Bank transfer, Cheque, Card, Mobile money, or Other.',
    example: 'Bank transfer',
    entry: 'paymentMethod',
  },
  {
    header: 'Deposit account',
    required: true,
    hint: 'Bank or undeposited funds account name or code.',
    example: 'Undeposited Funds',
  },
  { header: 'Reference', required: false, hint: 'Cheque or transfer reference.', example: 'TRX-9' },
  { header: 'Memo', required: false, hint: 'Internal memo.', example: '' },
  {
    header: 'Invoice numbers',
    required: false,
    hint: 'Comma-separated invoice numbers. Optional cash after a colon, e.g. INV-1:100. Blank cash with a discount uses 0.',
    example: 'INV-1001',
  },
  {
    header: 'Discount amount',
    required: false,
    hint: 'QuickBooks Discount and Credits amount. Applied to the first listed invoice.',
    example: '25',
    entry: 'money',
  },
  {
    header: 'Discount account',
    required: false,
    hint: 'Expense or sales-discount account for the write-off (required when Discount amount is set).',
    example: 'KHARASHAAD GUUD:DISCOUNT',
  },
]

export const BILL_PAYMENT_TEMPLATE: TemplateColumn[] = [
  { header: 'Date', required: true, hint: 'Payment date.', example: '2026-10-05', entry: 'date' },
  {
    header: 'Vendor',
    required: true,
    hint: 'Must match an existing vendor display name.',
    example: 'Port Supplier',
  },
  { header: 'Amount', required: true, hint: 'Payment amount.', example: '250', entry: 'money' },
  {
    header: 'Method',
    required: true,
    hint: 'Cash, Bank transfer, Cheque, Card, Mobile money, or Other.',
    example: 'Bank transfer',
    entry: 'paymentMethod',
  },
  {
    header: 'Payment account',
    required: true,
    hint: 'Bank or cash account name or code.',
    example: 'Cash',
  },
  { header: 'Reference', required: false, hint: 'Transfer or cheque reference.', example: '' },
  { header: 'Memo', required: false, hint: 'Internal memo.', example: '' },
  {
    header: 'Bill numbers',
    required: true,
    hint: 'Comma-separated bill numbers. Optional amount after a colon, e.g. BILL-1:100, BILL-2:50. Without amounts, the payment amount is split across the listed bills in order.',
    example: 'BILL-200:250',
  },
]

export const JOURNAL_TEMPLATE: TemplateColumn[] = [
  {
    header: 'Journal number',
    required: false,
    hint: 'Same number on every line of one journal. Blank rows inherit the number above.',
    example: 'JE-50',
  },
  { header: 'Date', required: true, hint: 'Journal date.', example: '2026-10-01', entry: 'date' },
  { header: 'Memo', required: false, hint: 'Journal memo.', example: 'Opening reclass' },
  {
    header: 'Class',
    required: false,
    hint: 'Optional tracking class on each line.',
    example: 'Retail',
  },
  {
    header: 'Account',
    required: true,
    hint: 'Ledger account name or code.',
    example: 'Opening Balance Equity',
  },
  { header: 'Debit', required: false, hint: 'Debit amount. Leave blank on credit lines.', example: '500', entry: 'money' },
  { header: 'Credit', required: false, hint: 'Credit amount. Leave blank on debit lines.', example: '', entry: 'money' },
  { header: 'Description', required: false, hint: 'Line description.', example: '' },
  {
    header: 'Customer',
    required: false,
    hint: 'Optional customer display name (required on AR lines).',
    example: '',
  },
  {
    header: 'Vendor',
    required: false,
    hint: 'Optional vendor display name (required on AP lines).',
    example: '',
  },
]

export const EMPLOYMENT_TYPE_CHOICES = ['EMPLOYEE', 'CONTRACTOR', 'INTERN']
export const WAGE_TYPE_CHOICES = ['MONTHLY', 'DAILY', 'HOURLY']
export const PAYMENT_METHOD_CHOICES = [
  'Cash',
  'Bank transfer',
  'Cheque',
  'Card',
  'Mobile money',
  'Other',
]
export const SALES_DOC_TYPE_CHOICES = [
  'INVOICE',
  'ESTIMATE',
  'QUOTATION',
  'SALES_ORDER',
  'SALES_RECEIPT',
  'CREDIT_MEMO',
  'REFUND_RECEIPT',
]
export const PURCHASE_DOC_TYPE_CHOICES = [
  'BILL',
  'EXPENSE',
  'VENDOR_CREDIT',
  'PURCHASE_ORDER',
  'PURCHASE_REQUEST',
  'RFQ',
]

export function templateFor(kind: ImportTemplateKind): TemplateColumn[] {
  if (kind === 'customer') return CUSTOMER_TEMPLATE
  if (kind === 'vendor') return VENDOR_TEMPLATE
  if (kind === 'item') return ITEM_TEMPLATE
  if (kind === 'employee') return EMPLOYEE_TEMPLATE
  if (kind === 'sales-document') return SALES_DOCUMENT_TEMPLATE
  if (kind === 'purchase-document') return PURCHASE_DOCUMENT_TEMPLATE
  if (kind === 'payment') return PAYMENT_TEMPLATE
  if (kind === 'bill-payment') return BILL_PAYMENT_TEMPLATE
  if (kind === 'journal') return JOURNAL_TEMPLATE
  return qbTemplateFor(kind) as TemplateColumn[]
}

/** Column guide shown in the import dialog — the same headers as the blank sheet. */
export function dialogColumns(columns: TemplateColumn[]): { name: string; required: boolean; aliases: string }[] {
  return columns.map((column) => ({ name: column.header, required: column.required, aliases: column.hint }))
}

export const CONTACT_IMPORT_COLUMNS = dialogColumns(CUSTOMER_TEMPLATE)
export const ITEM_IMPORT_COLUMNS = dialogColumns(ITEM_TEMPLATE)
export const EMPLOYEE_IMPORT_COLUMNS = dialogColumns(EMPLOYEE_TEMPLATE)

/**
 * Finished sample rows for the sample file.
 *
 * The first row fills every column. Later rows leave optional columns blank,
 * so a person can see that only the required heading has to be filled.
 */
export function sampleRows(kind: ImportTemplateKind): string[][] {
  if (
    kind !== 'customer' &&
    kind !== 'vendor' &&
    kind !== 'item' &&
    kind !== 'employee' &&
    kind !== 'sales-document' &&
    kind !== 'purchase-document' &&
    kind !== 'payment' &&
    kind !== 'bill-payment' &&
    kind !== 'journal'
  ) {
    return qbSampleRows(kind)
  }
  const columns = templateFor(kind)
  const records =
    kind === 'item'
      ? ITEM_SAMPLES
      : kind === 'vendor'
        ? VENDOR_SAMPLES
        : kind === 'customer'
          ? CUSTOMER_SAMPLES
          : kind === 'employee'
            ? EMPLOYEE_SAMPLES
            : kind === 'sales-document'
              ? SALES_DOCUMENT_SAMPLES
              : kind === 'purchase-document'
                ? PURCHASE_DOCUMENT_SAMPLES
                : kind === 'payment'
                  ? PAYMENT_SAMPLES
                  : kind === 'bill-payment'
                    ? BILL_PAYMENT_SAMPLES
                    : JOURNAL_SAMPLES
  return records.map((record) => columns.map((column) => record[column.header] ?? ''))
}

const CUSTOMER_SAMPLES: Record<string, string>[] = [
  {
    'Display name': 'Hodan Trading',
    'Company name': 'Hodan Ltd',
    'First name': 'Hodan',
    'Last name': 'Ali',
    Email: 'hodan@example.com',
    Phone: '555-0100',
    Mobile: '555-0199',
    Street: 'Via Roma',
    City: 'Mogadishu',
    State: 'Banadir',
    'Postal code': '001',
    Country: 'Somalia',
    'Payment terms': 'Net 30',
    'Tax registration number': 'TIN-100',
    'Credit limit': '5000',
    'Open balance': '4500',
    'Opening balance date': '2026-10-01',
    Notes: 'Pays by transfer',
    Active: 'Yes',
  },
  {
    'Display name': 'Amina Shop',
    Phone: '555-0142',
    City: 'Hargeisa',
    Country: 'Somalia',
    Active: 'Yes',
  },
  {
    'Display name': 'Blue Star Co',
    'Company name': 'Blue Star Co',
    Email: 'accounts@bluestar.example',
    'Open balance': '1200',
    'Opening balance date': '2026-10-01',
    Active: 'Yes',
  },
]

const VENDOR_SAMPLES: Record<string, string>[] = [
  {
    'Display name': 'Port Supplier',
    'Company name': 'Port Supplier Co',
    'First name': 'Hassan',
    'Last name': 'Omar',
    Email: 'hassan@port.example',
    Phone: '555-0200',
    Mobile: '555-0299',
    Street: 'Harbour Road',
    City: 'Berbera',
    State: 'Woqooyi Galbeed',
    'Postal code': '002',
    Country: 'Somalia',
    'Payment terms': 'Net 30',
    'Tax registration number': 'TIN-200',
    'Open balance': '800',
    'Opening balance date': '2026-10-01',
    Notes: 'Delivers weekly',
    Active: 'Yes',
  },
  {
    'Display name': 'City Plastics',
    Phone: '555-0210',
    City: 'Mogadishu',
    Active: 'Yes',
  },
  {
    'Display name': 'Gulf Resin',
    Email: 'sales@gulfresin.example',
    Country: 'United Arab Emirates',
    'Open balance': '300',
    Active: 'Yes',
  },
]

const ITEM_SAMPLES: Record<string, string>[] = [
  {
    'Product/Service Name': 'Blue drum',
    SKU: 'DRM-1',
    Barcode: '5901234123457',
    Type: 'Inventory',
    Unit: 'Pcs',
    'Sales Description': '20L drum',
    'Sales Price': '25',
    Taxable: 'Yes',
    'Purchase Description': '20L drum, purchased',
    'Purchase Cost': '12.50',
    'Quantity on hand': '40',
    Store: 'Office',
    'Reorder Point': '10',
    'Quantity as-of date': '2026-10-01',
    Active: 'Yes',
  },
  {
    'Product/Service Name': 'Delivery',
    Type: 'Service',
    Barcode: '5901234123458',
    'Sales Description': 'Local delivery',
    'Sales Price': '15',
    Taxable: 'Yes',
    Active: 'Yes',
  },
  {
    'Product/Service Name': 'Printed cap',
    Type: 'Non-inventory',
    'Sales Price': '8',
    'Purchase Cost': '3',
    Active: 'Yes',
  },
]

const EMPLOYEE_SAMPLES: Record<string, string>[] = [
  {
    Name: 'Amina Hassan',
    'Job title': 'Store keeper',
    Department: 'Warehouse',
    Email: 'amina@example.com',
    Phone: '555-0300',
    Mobile: '555-0399',
    'Employment type': 'EMPLOYEE',
    'Wage type': 'MONTHLY',
    'Wage amount': '800',
    'Hire date': '2026-01-15',
    Active: 'Yes',
  },
  {
    Name: 'Omar Ali',
    'Job title': 'Driver',
    Department: 'Logistics',
    'Employment type': 'CONTRACTOR',
    Active: 'Yes',
  },
  {
    Name: 'Sara Nur',
    Department: 'Office',
    Active: 'Yes',
  },
]

const SALES_DOCUMENT_SAMPLES: Record<string, string>[] = [
  {
    'Document number': 'INV-1001',
    Type: 'INVOICE',
    Date: '2026-10-01',
    Customer: 'Hodan Trading',
    'Payment terms': 'Net 30',
    Reference: 'PO-88',
    Item: 'Blue drum',
    Qty: '2',
    'Unit price': '25',
    Description: '20L drum',
    Store: 'Office',
  },
  {
    'Document number': 'INV-1001',
    Type: 'INVOICE',
    Date: '2026-10-01',
    Customer: 'Hodan Trading',
    Item: 'Delivery',
    Qty: '1',
    'Unit price': '15',
  },
  {
    'Document number': 'SR-10',
    Type: 'SALES_RECEIPT',
    Date: '2026-10-02',
    Customer: 'Amina Shop',
    'Deposit account': 'Undeposited Funds',
    'Payment method': 'Cash',
    Item: 'Blue drum',
    Qty: '1',
    'Unit price': '25',
  },
]

const PURCHASE_DOCUMENT_SAMPLES: Record<string, string>[] = [
  {
    'Document number': 'BILL-200',
    Type: 'BILL',
    Date: '2026-10-01',
    Vendor: 'Port Supplier',
    Reference: 'VS-11',
    Item: 'Blue drum',
    Qty: '10',
    'Unit price': '12.50',
    Store: 'Office',
  },
  {
    'Document number': 'BILL-200',
    Type: 'BILL',
    Date: '2026-10-01',
    Vendor: 'Port Supplier',
    Item: 'Delivery',
    Qty: '1',
    'Unit price': '5',
  },
  {
    'Document number': 'EXP-1',
    Type: 'EXPENSE',
    Date: '2026-10-03',
    Vendor: 'City Plastics',
    'Payment account': 'Cash',
    'Expense account': 'Uncategorised Expense',
    Qty: '1',
    'Unit price': '40',
    Description: 'Office supplies',
  },
]

const PAYMENT_SAMPLES: Record<string, string>[] = [
  {
    Date: '2026-10-05',
    Customer: 'Hodan Trading',
    Amount: '100',
    Method: 'Bank transfer',
    'Deposit account': 'Undeposited Funds',
    Reference: 'TRX-9',
    Memo: '',
    'Invoice numbers': 'INV-1001',
    'Discount amount': '',
    'Discount account': '',
  },
  {
    Date: '2026-10-06',
    Customer: 'Amina Shop',
    Amount: '0',
    Method: 'Other',
    'Deposit account': 'Undeposited Funds',
    Reference: '',
    Memo: 'Discount only',
    'Invoice numbers': 'INV-1002',
    'Discount amount': '50',
    'Discount account': 'KHARASHAAD GUUD:DISCOUNT',
  },
]

const BILL_PAYMENT_SAMPLES: Record<string, string>[] = [
  {
    Date: '2026-10-05',
    Vendor: 'Port Supplier',
    Amount: '250',
    Method: 'Bank transfer',
    'Payment account': 'Cash',
    'Bill numbers': 'BILL-200:250',
  },
  {
    Date: '2026-10-06',
    Vendor: 'City Plastics',
    Amount: '40',
    Method: 'Cash',
    'Payment account': 'Cash',
    'Bill numbers': 'BILL-201',
  },
]

const JOURNAL_SAMPLES: Record<string, string>[] = [
  {
    'Journal number': 'JE-50',
    Date: '2026-10-01',
    Memo: 'Opening reclass',
    Account: 'Opening Balance Equity',
    Debit: '500',
    Credit: '',
    Description: 'Clear equity',
  },
  {
    'Journal number': 'JE-50',
    Date: '2026-10-01',
    Memo: 'Opening reclass',
    Account: 'Owner Capital',
    Debit: '',
    Credit: '500',
  },
]
