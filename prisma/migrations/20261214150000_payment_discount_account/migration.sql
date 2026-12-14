-- QuickBooks-style discounts on receive payment: write off part (or all) of an
-- invoice to an expense / sales-discount account while cash received can be 0.
ALTER TABLE "sales_applications" ADD COLUMN "discountAmount" DECIMAL(19,4) NOT NULL DEFAULT 0;
ALTER TABLE "sales_applications" ADD COLUMN "discountAccountId" TEXT;

ALTER TABLE "sales_applications" ADD CONSTRAINT "sales_applications_discountAccountId_fkey" FOREIGN KEY ("discountAccountId") REFERENCES "ledger_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
