/**
 * Extra QuickBooks-parity import sheets (classes, terms, tax, inventory, banking…).
 * Merged into templateFor / sampleRows via lib/import-template.ts.
 */

type TemplateColumn = {
  header: string
  required: boolean
  hint: string
  example: string
  entry?: 'money' | 'date' | 'yesno' | 'store'
}

const yesNo = 'Yes or No. Leave blank for the usual answer.'

export const PAYMENT_TERM_TEMPLATE: TemplateColumn[] = [
  { header: 'Name', required: true, hint: 'Payment term name.', example: 'Net 30' },
  {
    header: 'Type',
    required: true,
    hint: 'DUE_ON_RECEIPT, NET_DAYS, or DAY_OF_MONTH.',
    example: 'NET_DAYS',
  },
  {
    header: 'Due days',
    required: false,
    hint: 'Days until due (NET_DAYS) or day of month (DAY_OF_MONTH).',
    example: '30',
  },
  { header: 'Discount days', required: false, hint: 'Early-pay discount window.', example: '10' },
  {
    header: 'Discount percent',
    required: false,
    hint: 'Early-pay discount percent.',
    example: '2',
    entry: 'money',
  },
  {
    header: 'Default',
    required: false,
    hint: `${yesNo} Mark as the company default term.`,
    example: 'No',
    entry: 'yesno',
  },
]

export const CLASS_TEMPLATE: TemplateColumn[] = [
  { header: 'Name', required: true, hint: 'Class / tracking category name.', example: 'Retail' },
  {
    header: 'Restrict spending',
    required: false,
    hint: `${yesNo} When Yes, purchases need this class.`,
    example: 'No',
    entry: 'yesno',
  },
]

export const STORE_TEMPLATE: TemplateColumn[] = [
  { header: 'Name', required: true, hint: 'Store / location name.', example: 'Warehouse A' },
  { header: 'Address', required: false, hint: 'Street address.', example: 'Via Roma 12' },
  { header: 'Phone', required: false, hint: 'Store phone.', example: '555-0400' },
  { header: 'Key holder', required: false, hint: 'Person who holds the keys.', example: 'Omar Ali' },
  { header: 'Key holder phone', required: false, hint: 'Key holder phone.', example: '555-0499' },
  { header: 'Notes', required: false, hint: 'Anything else.', example: '' },
]

export const TAX_AGENCY_TEMPLATE: TemplateColumn[] = [
  { header: 'Name', required: true, hint: 'Tax agency name.', example: 'Revenue Authority' },
  {
    header: 'Registration number',
    required: false,
    hint: 'TIN / VAT registration.',
    example: 'TIN-900',
  },
  {
    header: 'Filing frequency',
    required: false,
    hint: 'MONTHLY, QUARTERLY, or ANNUALLY. Blank means MONTHLY.',
    example: 'MONTHLY',
  },
]

export const TAX_RATE_TEMPLATE: TemplateColumn[] = [
  { header: 'Name', required: true, hint: 'Tax rate name.', example: 'VAT 5%' },
  {
    header: 'Percent',
    required: true,
    hint: 'Percentage, e.g. 5 or 16.',
    example: '5',
    entry: 'money',
  },
  {
    header: 'Agency',
    required: true,
    hint: 'Must match an existing tax agency name.',
    example: 'Revenue Authority',
  },
  {
    header: 'Applies to',
    required: false,
    hint: 'SALES, PURCHASES, or BOTH. Blank means BOTH.',
    example: 'BOTH',
  },
  {
    header: 'Sales account',
    required: false,
    hint: 'Ledger account for sales tax collected.',
    example: '',
  },
  {
    header: 'Purchase account',
    required: false,
    hint: 'Ledger account for purchase tax.',
    example: '',
  },
]

export const TAX_CODE_TEMPLATE: TemplateColumn[] = [
  { header: 'Name', required: true, hint: 'Tax code name shown on documents.', example: 'Standard' },
  { header: 'Description', required: false, hint: 'Optional description.', example: '5% VAT' },
  {
    header: 'Inclusive',
    required: false,
    hint: `${yesNo} Prices already include this tax.`,
    example: 'No',
    entry: 'yesno',
  },
  {
    header: 'Tax rates',
    required: true,
    hint: 'Comma-separated tax rate names already set up.',
    example: 'VAT 5%',
  },
]

export const INVENTORY_ADJUSTMENT_TEMPLATE: TemplateColumn[] = [
  {
    header: 'Adjustment number',
    required: false,
    hint: 'Same number on every line of one adjustment.',
    example: 'ADJ-1',
  },
  { header: 'Date', required: true, hint: 'Adjustment date.', example: '2026-10-01', entry: 'date' },
  {
    header: 'Mode',
    required: false,
    hint: 'count, damage, or cost. Blank means count.',
    example: 'count',
  },
  {
    header: 'Store',
    required: false,
    hint: 'Store name. Blank uses the office store.',
    example: 'Office',
    entry: 'store',
  },
  {
    header: 'Account',
    required: false,
    hint: 'Expense/shrinkage account. Blank uses Inventory Shrinkage.',
    example: '',
  },
  { header: 'Reason', required: false, hint: 'Short reason.', example: 'Stocktake' },
  { header: 'Memo', required: false, hint: 'Internal memo.', example: '' },
  { header: 'Item', required: true, hint: 'Product name or SKU.', example: 'Blue drum' },
  {
    header: 'Quantity',
    required: true,
    hint: 'Counted qty (count), qty lost (damage), or value units (cost).',
    example: '38',
    entry: 'money',
  },
  {
    header: 'Unit cost',
    required: false,
    hint: 'Optional cost when adding stock.',
    example: '12.50',
    entry: 'money',
  },
]

export const STORE_TRANSFER_TEMPLATE: TemplateColumn[] = [
  { header: 'Date', required: true, hint: 'Transfer date.', example: '2026-10-01', entry: 'date' },
  {
    header: 'From store',
    required: true,
    hint: 'Source store name.',
    example: 'Office',
    entry: 'store',
  },
  {
    header: 'To store',
    required: true,
    hint: 'Destination store name.',
    example: 'Warehouse A',
    entry: 'store',
  },
  { header: 'Item', required: true, hint: 'Product name or SKU.', example: 'Blue drum' },
  { header: 'Quantity', required: true, hint: 'Qty to move.', example: '5', entry: 'money' },
  { header: 'Memo', required: false, hint: 'Internal memo.', example: '' },
]

export const BANK_TRANSFER_TEMPLATE: TemplateColumn[] = [
  { header: 'Date', required: true, hint: 'Transfer date.', example: '2026-10-01', entry: 'date' },
  {
    header: 'From account',
    required: true,
    hint: 'Source bank/cash account name or code.',
    example: 'Cash',
  },
  {
    header: 'To account',
    required: true,
    hint: 'Destination account name or code.',
    example: 'Bank',
  },
  { header: 'Amount', required: true, hint: 'Amount to move.', example: '500', entry: 'money' },
  { header: 'Reference', required: false, hint: 'External reference.', example: '' },
  { header: 'Memo', required: false, hint: 'Internal memo.', example: '' },
]

export const ASSEMBLY_BUILD_TEMPLATE: TemplateColumn[] = [
  { header: 'Date', required: true, hint: 'Build date.', example: '2026-10-01', entry: 'date' },
  {
    header: 'Assembly item',
    required: true,
    hint: 'Inventory assembly product name or SKU.',
    example: 'Kit A',
  },
  { header: 'Quantity', required: true, hint: 'How many to build.', example: '2', entry: 'money' },
  {
    header: 'Store',
    required: false,
    hint: 'Store for components and finished goods.',
    example: 'Office',
    entry: 'store',
  },
  { header: 'Memo', required: false, hint: 'Internal memo.', example: '' },
]

export const PRICE_LIST_TEMPLATE: TemplateColumn[] = [
  {
    header: 'List name',
    required: true,
    hint: 'Same name on every line of one price list.',
    example: 'Wholesale',
  },
  {
    header: 'Starts on',
    required: false,
    hint: 'Optional start date.',
    example: '2026-01-01',
    entry: 'date',
  },
  {
    header: 'Ends on',
    required: false,
    hint: 'Optional end date.',
    example: '',
    entry: 'date',
  },
  { header: 'Item', required: true, hint: 'Product name or SKU.', example: 'Blue drum' },
  {
    header: 'Unit price',
    required: true,
    hint: 'Price on this list.',
    example: '20',
    entry: 'money',
  },
]

export const DEPOSIT_TEMPLATE: TemplateColumn[] = [
  {
    header: 'Deposit number',
    required: false,
    hint: 'Same number on every line of one deposit.',
    example: 'DEP-1',
  },
  { header: 'Date', required: true, hint: 'Deposit date.', example: '2026-10-05', entry: 'date' },
  {
    header: 'Bank account',
    required: true,
    hint: 'Bank account name or code receiving the deposit.',
    example: 'Bank',
  },
  { header: 'Reference', required: false, hint: 'Slip / reference.', example: '' },
  { header: 'Memo', required: false, hint: 'Internal memo.', example: '' },
  {
    header: 'Payment numbers',
    required: false,
    hint: 'Comma-separated customer payment numbers from Undeposited Funds.',
    example: 'RCV-10',
  },
  {
    header: 'Other account',
    required: false,
    hint: 'Optional other line account (not a customer payment).',
    example: '',
  },
  {
    header: 'Other amount',
    required: false,
    hint: 'Amount for the other account line.',
    example: '',
    entry: 'money',
  },
  {
    header: 'Other description',
    required: false,
    hint: 'Description for the other line.',
    example: '',
  },
]

export const TIMESHEET_TEMPLATE: TemplateColumn[] = [
  { header: 'Date', required: true, hint: 'Work date.', example: '2026-10-01', entry: 'date' },
  {
    header: 'Project',
    required: true,
    hint: 'Project name or number already set up.',
    example: 'PRJ-1',
  },
  { header: 'Task', required: false, hint: 'Optional task name on that project.', example: '' },
  { header: 'Hours', required: true, hint: 'Hours worked.', example: '4', entry: 'money' },
  { header: 'Description', required: false, hint: 'What was done.', example: 'Site visit' },
  {
    header: 'Billable',
    required: false,
    hint: `${yesNo} Blank means billable.`,
    example: 'Yes',
    entry: 'yesno',
  },
  {
    header: 'Billable rate',
    required: false,
    hint: 'Optional hourly rate.',
    example: '25',
    entry: 'money',
  },
]

export const PAYMENT_TERM_SAMPLES: Record<string, string>[] = [
  {
    Name: 'Net 30',
    Type: 'NET_DAYS',
    'Due days': '30',
    'Discount days': '10',
    'Discount percent': '2',
    Default: 'Yes',
  },
  { Name: 'Due on receipt', Type: 'DUE_ON_RECEIPT', 'Due days': '0', Default: 'No' },
]

export const CLASS_SAMPLES: Record<string, string>[] = [
  { Name: 'Retail', 'Restrict spending': 'No' },
  { Name: 'Wholesale', 'Restrict spending': 'Yes' },
]

export const STORE_SAMPLES: Record<string, string>[] = [
  {
    Name: 'Warehouse A',
    Address: 'Via Roma 12',
    Phone: '555-0400',
    'Key holder': 'Omar Ali',
    'Key holder phone': '555-0499',
  },
  { Name: 'Shop Front', Address: 'Main Street', Phone: '555-0410' },
]

export const TAX_AGENCY_SAMPLES: Record<string, string>[] = [
  {
    Name: 'Revenue Authority',
    'Registration number': 'TIN-900',
    'Filing frequency': 'MONTHLY',
  },
]

export const TAX_RATE_SAMPLES: Record<string, string>[] = [
  {
    Name: 'VAT 5%',
    Percent: '5',
    Agency: 'Revenue Authority',
    'Applies to': 'BOTH',
  },
]

export const TAX_CODE_SAMPLES: Record<string, string>[] = [
  {
    Name: 'Standard',
    Description: '5% VAT',
    Inclusive: 'No',
    'Tax rates': 'VAT 5%',
  },
]

export const INVENTORY_ADJUSTMENT_SAMPLES: Record<string, string>[] = [
  {
    'Adjustment number': 'ADJ-1',
    Date: '2026-10-01',
    Mode: 'count',
    Store: 'Office',
    Reason: 'Stocktake',
    Item: 'Blue drum',
    Quantity: '38',
  },
  {
    'Adjustment number': 'ADJ-1',
    Date: '2026-10-01',
    Mode: 'count',
    Store: 'Office',
    Item: 'Delivery',
    Quantity: '0',
  },
]

export const STORE_TRANSFER_SAMPLES: Record<string, string>[] = [
  {
    Date: '2026-10-01',
    'From store': 'Office',
    'To store': 'Warehouse A',
    Item: 'Blue drum',
    Quantity: '5',
  },
]

export const BANK_TRANSFER_SAMPLES: Record<string, string>[] = [
  {
    Date: '2026-10-01',
    'From account': 'Cash',
    'To account': 'Bank',
    Amount: '500',
  },
]

export const ASSEMBLY_BUILD_SAMPLES: Record<string, string>[] = [
  {
    Date: '2026-10-01',
    'Assembly item': 'Kit A',
    Quantity: '2',
    Store: 'Office',
  },
]

export const PRICE_LIST_SAMPLES: Record<string, string>[] = [
  {
    'List name': 'Wholesale',
    'Starts on': '2026-01-01',
    Item: 'Blue drum',
    'Unit price': '20',
  },
  {
    'List name': 'Wholesale',
    'Starts on': '2026-01-01',
    Item: 'Delivery',
    'Unit price': '12',
  },
]

export const DEPOSIT_SAMPLES: Record<string, string>[] = [
  {
    'Deposit number': 'DEP-1',
    Date: '2026-10-05',
    'Bank account': 'Bank',
    'Payment numbers': 'RCV-10',
  },
]

export const TIMESHEET_SAMPLES: Record<string, string>[] = [
  {
    Date: '2026-10-01',
    Project: 'PRJ-1',
    Hours: '4',
    Description: 'Site visit',
    Billable: 'Yes',
    'Billable rate': '25',
  },
]

export type QbImportKind =
  | 'payment-term'
  | 'class'
  | 'store'
  | 'tax-agency'
  | 'tax-rate'
  | 'tax-code'
  | 'inventory-adjustment'
  | 'store-transfer'
  | 'bank-transfer'
  | 'assembly-build'
  | 'price-list'
  | 'deposit'
  | 'timesheet'

export function qbTemplateFor(kind: QbImportKind): TemplateColumn[] {
  switch (kind) {
    case 'payment-term':
      return PAYMENT_TERM_TEMPLATE
    case 'class':
      return CLASS_TEMPLATE
    case 'store':
      return STORE_TEMPLATE
    case 'tax-agency':
      return TAX_AGENCY_TEMPLATE
    case 'tax-rate':
      return TAX_RATE_TEMPLATE
    case 'tax-code':
      return TAX_CODE_TEMPLATE
    case 'inventory-adjustment':
      return INVENTORY_ADJUSTMENT_TEMPLATE
    case 'store-transfer':
      return STORE_TRANSFER_TEMPLATE
    case 'bank-transfer':
      return BANK_TRANSFER_TEMPLATE
    case 'assembly-build':
      return ASSEMBLY_BUILD_TEMPLATE
    case 'price-list':
      return PRICE_LIST_TEMPLATE
    case 'deposit':
      return DEPOSIT_TEMPLATE
    case 'timesheet':
      return TIMESHEET_TEMPLATE
  }
}

export function qbSampleRows(kind: QbImportKind): string[][] {
  const columns = qbTemplateFor(kind)
  const records: Record<string, string>[] =
    kind === 'payment-term'
      ? PAYMENT_TERM_SAMPLES
      : kind === 'class'
        ? CLASS_SAMPLES
        : kind === 'store'
          ? STORE_SAMPLES
          : kind === 'tax-agency'
            ? TAX_AGENCY_SAMPLES
            : kind === 'tax-rate'
              ? TAX_RATE_SAMPLES
              : kind === 'tax-code'
                ? TAX_CODE_SAMPLES
                : kind === 'inventory-adjustment'
                  ? INVENTORY_ADJUSTMENT_SAMPLES
                  : kind === 'store-transfer'
                    ? STORE_TRANSFER_SAMPLES
                    : kind === 'bank-transfer'
                      ? BANK_TRANSFER_SAMPLES
                      : kind === 'assembly-build'
                        ? ASSEMBLY_BUILD_SAMPLES
                        : kind === 'price-list'
                          ? PRICE_LIST_SAMPLES
                          : kind === 'deposit'
                            ? DEPOSIT_SAMPLES
                            : TIMESHEET_SAMPLES
  return records.map((record) => columns.map((column) => record[column.header] ?? ''))
}
