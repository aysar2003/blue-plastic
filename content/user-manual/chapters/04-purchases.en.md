### Bill versus expense

- A **Bill** is something you still owe the vendor. It posts to Accounts Payable.
- An **Expense** is something already paid (cash/card/bank on the spot).

Open [Bills](/purchases/bills/new) or Expenses from Purchases. Enter costs as categories (rent, fuel) and goods as **items**. Only item lines move stock.

### Paying vendors

Use [Bill payments](/bill-payments/new): one payment can settle many bills. The payment posts the cash out and clears payables.

### Vendor credits

A **Vendor credit** reduces what you owe and is applied like a payment ([Vendor credits](/purchases/vendor-credits/new)).

### Purchase orders and receiving

1. Raise a **Purchase order** when you are ordering but have not received goods yet.
2. When goods arrive, use **Delivery** / receive flow so quantities match what was ordered.
3. Enter the **Bill** for the vendor invoice; link to the PO when the system offers it so ordered counts stay honest.

### Wrong price on a posted bill (QuickBooks-style)

Open the bill → **Edit** → change unit prices or amounts → **Save and close**.

The system reverses the original journal and stock costs, then posts the corrected bill. On-hand **quantity** stays the same; **unit cost / inventory value** updates to the new prices. Accounts Payable follows the new total.

- If a **payment or vendor credit** is already on the bill, remove/unapply it first (Edit is hidden until then) — same idea as QuickBooks.
- Use a **Vendor credit** when the supplier issued a credit note and you are not rewriting the original invoice.
- **Do not** post a second bill for the same goods — that receives stock twice.
