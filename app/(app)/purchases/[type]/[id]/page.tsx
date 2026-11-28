import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { CopyIcon, PackageIcon, PencilIcon } from 'lucide-react'

import { PageHeader } from '@/components/data/page-header'
import { SalesPaperFrame } from '@/components/sales/paper-width'
import { RecordedBy } from '@/components/data/recorded-by'
import { DeleteButton } from '@/components/data/delete-record'
import { DocumentActions } from '@/components/print/document-actions'
import {
  documentEmailBody,
  documentEmailSubject,
} from '@/lib/document-email'
import { ApproveMatchButton } from '@/components/purchases/approve-match-button'
import { ConvertPurchaseDocumentActions } from '@/components/purchases/convert-actions'
import { RfqPriceUpload } from '@/components/purchases/rfq-price-upload'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { documentStampLines } from '@/lib/document-stamp'
import { formatDate, formatTransactionDate, toCalendarDate, today } from '@/lib/date'
import { formatMoney } from '@/lib/money'
import { purchaseBySlug, purchaseByType } from '@/lib/purchase-types'
import { STATUS_LABELS, STATUS_VARIANTS } from '@/lib/sales-types'
import { ApprovalTrailPanel } from '@/app/(app)/approvals/approval-trail-panel'
import { DocumentAttachments } from '@/components/data/document-attachments'
import { DocumentHistory } from '@/components/data/document-history'
import { requireOrgContext } from '@/server/auth/context'
import { db } from '@/server/db'
import { listForPurchase } from '@/server/files/ledger-files'
import { historyFor, trailFor } from '@/server/services/audit.service'
import * as approvalService from '@/server/services/approval.service'
import * as purchaseService from '@/server/services/purchase.service'

export const metadata: Metadata = { title: 'Document' }

export default async function PurchaseDocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ type: string; id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { type, id } = await params
  const query = await searchParams
  const openSend = query.send === '1' || query.send === 'true'
  const config = purchaseBySlug(type)
  if (!config) notFound()

  const ctx = await requireOrgContext('bill:read')
  const document = await purchaseService.get(ctx, id).catch(() => null)
  if (!document) notFound()
  const canConvert =
    (config.type === 'PURCHASE_REQUEST' || config.type === 'RFQ') &&
    ctx.permissions.has('bill:create') &&
    document.status !== 'VOID' &&
    document.status !== 'CLOSED' &&
    document.status !== 'DRAFT' &&
    document.status !== 'PENDING_APPROVAL' &&
    document.convertedTo.length === 0
  const [trail, history, papers, vendors] = await Promise.all([
    trailFor(ctx, document.id),
    historyFor(ctx, document.id),
    listForPurchase(ctx, document.id),
    canConvert ? purchaseService.vendorChoices(ctx) : Promise.resolve([]),
  ])

  const [approvals, creator] = await Promise.all([
    approvalService.latestApprovals(ctx.orgId, [id]),
    document.createdById
      ? db.user.findUnique({ where: { id: document.createdById }, select: { name: true } })
      : Promise.resolve(null),
  ])
  const approval = approvals.get(id) ?? null
  const currency = ctx.organization.baseCurrency
  const isOrder = config.type === 'PURCHASE_ORDER'
  const vendorName = document.vendor?.displayName ?? 'No vendor yet'
  // One control, one verb. A document already voided under the old scheme is
  // left alone: its entry has been reversed and there is nothing left to remove.
  const canDelete = ctx.features.allowDocumentDelete && ctx.permissions.has('bill:void') && document.status !== 'VOID'

  // The same rule the service enforces: no editing a voided document, or one
  // with a payment or credit already applied to it.
  const canEdit =
    ctx.permissions.has('bill:update') && document.status !== 'VOID' && document.applications.length === 0
  // Same rule as QuickBooks: clear payments/credits before rewriting a posted bill.
  const editBlockedBySettlement =
    config.type === 'BILL' &&
    ctx.permissions.has('bill:update') &&
    document.status !== 'VOID' &&
    document.applications.length > 0
  const canAttach = ctx.permissions.has('bill:update') && document.status !== 'VOID'
  // An order can be received against until nothing is outstanding. It used to be
  // "until a bill exists", which meant a part delivery closed the order for good.
  const canReceive =
    config.type === 'PURCHASE_ORDER' &&
    ctx.permissions.has('bill:create') &&
    document.status !== 'VOID' &&
    document.status !== 'CLOSED' &&
    document.status !== 'DRAFT'

  return (
    <SalesPaperFrame>
      <PageHeader
        className="print:hidden"
        title={`${config.singular} ${document.number}`}
        description={
          document.offsetCustomer
            ? `${document.offsetCustomer.displayName} (customer balance)`
            : vendorName
        }
        actions={
          <>
            <DocumentActions
              paper={config.singular.toLowerCase()}
              printHref={`/purchases/${config.slug}/${id}/print`}
              pdfHref={`/api/purchases/${id}/pdf`}
              excelHref={`/api/purchases/${id}/xlsx`}
              filename={`${config.slug.replace(/s$/, '')}-${document.number
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')}`}
              defaultTo={document.offsetCustomer?.email ?? document.vendor?.email ?? ''}
              canEmail={ctx.permissions.has('invoice:send')}
              defaultEmailOpen={openSend && ctx.permissions.has('invoice:send')}
              defaultSubject={documentEmailSubject(
                config.singular,
                document.number,
                ctx.organization.name,
              )}
              defaultBody={documentEmailBody({
                partyName: document.offsetCustomer?.displayName ?? vendorName,
                singular: config.singular,
                number: document.number,
                extraLines: [
                  document.offsetCustomer
                    ? `Customer: ${document.offsetCustomer.displayName}`
                    : `Vendor: ${vendorName}`,
                  `Date: ${formatTransactionDate(toCalendarDate(document.date), document.createdAt, ctx.organization.timeZone)}`,
                  `Total: ${formatMoney(document.total, currency)}`,
                  ...documentStampLines({
                    createdBy: creator?.name,
                    approvedBy: approval?.name,
                    approvedAt: approval?.at,
                    status: document.status,
                  }),
                ],
              })}
              whatsappPhone={document.offsetCustomer?.phone ?? document.vendor?.phone ?? null}
            />
            {canConvert && (config.type === 'PURCHASE_REQUEST' || config.type === 'RFQ') ? (
              <ConvertPurchaseDocumentActions
                id={id}
                number={document.number}
                sourceType={config.type}
                today={today(ctx.organization.timeZone)}
                vendors={vendors.map((vendor) => ({ id: vendor.id, label: vendor.displayName }))}
                initialVendorId={document.vendor?.id}
              />
            ) : null}
            {canReceive ? (
              <Link
                href={`/purchases/purchase-orders/${id}/receive`}
                className={buttonVariants({ size: 'sm' })}
              >
                <PackageIcon /> Receive items
              </Link>
            ) : null}
            {config.type === 'BILL' &&
            document.status !== 'VOID' &&
            document.status !== 'DRAFT' &&
            document.status !== 'PENDING_APPROVAL' &&
            ctx.permissions.has('inventory:adjust') ? (
              <Link
                href={`/purchases/bills/${id}/landed-cost`}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
              >
                Allocate to receipts
              </Link>
            ) : null}
            {ctx.permissions.has('bill:create') && document.status !== 'VOID' ? (
              <Link
                href={`/purchases/${config.slug}/new?copy=${id}`}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
                title={`Make a copy of this ${config.singular.toLowerCase()}`}
              >
                <CopyIcon /> Copy
              </Link>
            ) : null}
            {canEdit ? (
              <Link
                href={`/purchases/${config.slug}/${id}/edit`}
                className={buttonVariants({
                  variant: config.type === 'BILL' ? 'default' : 'outline',
                  size: 'sm',
                })}
                title={
                  config.type === 'BILL'
                    ? 'Correct amounts — reverses and reposts the journal (QuickBooks-style)'
                    : undefined
                }
              >
                <PencilIcon /> Edit
              </Link>
            ) : null}
            {canDelete ? (
              <DeleteButton
                kind="purchase"
                id={id}
                number={document.number}
                redirectTo={`/purchases/${config.slug}`}
              />
            ) : null}
          </>
        }
      />

      <RecordedBy trail={trail} timeZone={ctx.organization.timeZone} />

      {canEdit && config.type === 'BILL' && document.journal ? (
        <p className="mb-4 rounded-lg border border-border/80 bg-muted/40 px-3.5 py-2.5 text-sm text-muted-foreground print:hidden">
          Wrong rate or total? Use{' '}
          <Link
            href={`/purchases/${config.slug}/${id}/edit`}
            className="font-medium text-foreground underline underline-offset-4"
          >
            Edit
          </Link>{' '}
          — the ledger and inventory cost reverse and repost. Quantity on hand does not change.
        </p>
      ) : null}

      {editBlockedBySettlement ? (
        <p className="mb-4 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-sm print:hidden">
          Edit is locked while a payment or vendor credit is applied. Remove it under Settled by
          below (delete the payment from{' '}
          <Link href="/bill-payments" className="font-medium underline underline-offset-4">
            Bill payments
          </Link>
          ), then Edit amounts like QuickBooks.
        </p>
      ) : null}

      {canEdit && config.type === 'RFQ' ? <RfqPriceUpload id={id} /> : null}

      <DocumentAttachments
        target={{ kind: 'purchase', id }}
        files={papers}
        canEdit={canAttach}
        title={config.type === 'EXPENSE' ? 'Receipt & papers' : 'Attachments'}
        hint={
          config.type === 'EXPENSE'
            ? 'Vendor receipt or photo · PDF or image · 4 MB or smaller'
            : config.type === 'RFQ'
              ? 'PDF or photo only · for Excel prices use Vendor prices above'
              : 'Vendor invoice, delivery note, or photo · PDF or image · 4 MB or smaller'
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Detail label="Status">
          <Badge variant={STATUS_VARIANTS[document.status] ?? 'secondary'}>
            {STATUS_LABELS[document.status] ?? document.status}
          </Badge>
        </Detail>
        <Detail label="Date">
          {formatTransactionDate(toCalendarDate(document.date), document.createdAt, ctx.organization.timeZone)}
        </Detail>
        {document.dueDate ? (
          <Detail label="Due">{formatDate(toCalendarDate(document.dueDate))}</Detail>
        ) : null}
        <Detail label="Total">
          <span className="tabular font-semibold">{formatMoney(document.total, currency)}</span>
        </Detail>
        {document.project ? (
          <Detail label="Project">
            <Link
              href={`/projects/${document.project.id}`}
              className="text-primary underline-offset-2 hover:underline"
            >
              {document.project.number} · {document.project.name}
            </Link>
          </Detail>
        ) : null}
        {config.type === 'BILL' ? (
          <Detail label="Still owing">
            <span className="tabular font-semibold">{formatMoney(document.balance, currency)}</span>
          </Detail>
        ) : null}
        {/*
          Where the money came from. An expense is settled the moment it is
          entered, so the account it left is the most useful thing on the
          document after the total — and it was not shown anywhere.
        */}
        {document.offsetCustomer ? (
          <Detail label="Paid from">
            <Link
              href={`/customers/${document.offsetCustomer.id}`}
              className="underline-offset-4 hover:underline"
            >
              {document.offsetCustomer.displayName}
            </Link>
            <span className="block text-xs text-muted-foreground">Customer balance</span>
          </Detail>
        ) : null}
        {document.paymentAccount ? (
          <Detail label={document.offsetCustomer ? 'Also paid from' : 'Paid from'}>
            <Link
              href={`/accounts/${document.paymentAccount.id}`}
              className="underline-offset-4 hover:underline"
            >
              <span className="tabular text-muted-foreground">{document.paymentAccount.code}</span>{' '}
              {document.paymentAccount.name}
            </Link>
          </Detail>
        ) : null}
        {document.reference ? <Detail label="Their reference">{document.reference}</Detail> : null}
      </div>

      {document.status === 'VOID' ? (
        <div className="mb-4 rounded-md border border-destructive/30 bg-destructive/8 px-3 py-2 text-sm text-destructive">
          Voided{document.voidReason ? ` — ${document.voidReason}` : ''}. Its entry was reversed; both
          remain in the ledger. Voiding was replaced by deleting — no new document reaches this
          state.
        </div>
      ) : null}

      {document.status === 'MATCH_HOLD' ? (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <div>
            <p className="font-medium text-amber-950 dark:text-amber-100">Held for 3-way match</p>
            <p className="mt-1 text-muted-foreground">
              {document.matchVarianceNote ??
                'This bill does not agree with the purchase order or goods received.'}
            </p>
            {document.convertedFrom ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Against{' '}
                <Link
                  href={`/purchases/${purchaseByType(document.convertedFrom.type).slug}/${document.convertedFrom.id}`}
                  className="underline-offset-2 hover:underline"
                >
                  {document.convertedFrom.number}
                </Link>
              </p>
            ) : null}
          </div>
          {ctx.permissions.has('bill:approve') ? <ApproveMatchButton id={id} /> : null}
        </div>
      ) : null}

      {document.convertedTo.length > 0 ? (
        <div className="mb-4 rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          {isOrder
            ? document.convertedTo.length === 1
              ? 'Received on bill '
              : 'Received on bills '
            : 'Became '}
          {document.convertedTo.map((child, index) => {
            const childConfig = purchaseByType(child.type)
            return (
              <span key={child.id}>
                {index > 0 ? ', ' : ''}
                <Link
                  href={`/purchases/${childConfig.slug}/${child.id}`}
                  className="font-medium underline underline-offset-4"
                >
                  {child.number}
                </Link>
              </span>
            )
          })}
          {isOrder
            ? document.status === 'CLOSED'
              ? '. Everything ordered has arrived.'
              : '. Part of the order is still outstanding.'
            : '.'}
        </div>
      ) : null}

      <Card className="overflow-hidden p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Description</TableHead>
              <TableHead>Category or product</TableHead>
              <TableHead className="numeric w-20">Qty</TableHead>
              <TableHead className="w-20">Unit</TableHead>
              {isOrder ? <TableHead className="numeric w-24">Received</TableHead> : null}
              {isOrder ? <TableHead className="numeric w-28">Outstanding</TableHead> : null}
              <TableHead className="numeric w-28">Cost</TableHead>
              <TableHead>Tax</TableHead>
              <TableHead className="numeric w-32">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {document.lines.map((line) => (
              <TableRow key={line.id}>
                <TableCell>{line.description ?? line.item?.name ?? '—'}</TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {/*
                    A line is one thing or the other. An item line shows the
                    product, because that is what was chosen and where its account
                    came from; a category line shows the account.
                  */}
                  {line.item ? (
                    <span className="inline-flex items-center gap-1.5">
                      <PackageIcon className="size-3" /> {line.item.name}
                    </span>
                  ) : line.expenseAccount ? (
                    `${line.expenseAccount.code} ${line.expenseAccount.name}`
                  ) : (
                    'Uncategorised'
                  )}
                </TableCell>
                <TableCell className="numeric tabular">
                  {line.item ? Number(line.quantity) : <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell className="text-xs font-medium uppercase text-muted-foreground">
                  {line.item ? (line.item.unitOfMeasure?.trim() || 'EACH').toUpperCase() : '—'}
                </TableCell>
                {isOrder ? (
                  <TableCell className="numeric tabular text-muted-foreground">
                    {Number(line.quantityReceived)}
                  </TableCell>
                ) : null}
                {isOrder ? (
                  <TableCell className="numeric tabular font-medium">
                    {Number(line.quantityRemaining) === 0 ? (
                      <Badge variant="secondary">complete</Badge>
                    ) : (
                      Number(line.quantityRemaining)
                    )}
                  </TableCell>
                ) : null}
                <TableCell className="numeric tabular">
                  {line.item ? (
                    formatMoney(line.unitPrice, currency)
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">{line.taxCode?.name ?? '—'}</TableCell>
                <TableCell className="numeric tabular">{formatMoney(line.amount, currency)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        <div className="flex justify-end border-t p-4">
          <dl className="min-w-56 space-y-1 text-sm">
            <Row label="Subtotal" value={formatMoney(document.subtotal, currency)} />
            <Row label="Tax" value={formatMoney(document.taxTotal, currency)} />
            <Row label="Total" value={formatMoney(document.total, currency)} bold />
            {config.type === 'BILL' ? (
              <>
                <Row label="Paid" value={formatMoney(document.amountApplied, currency)} />
                <Row label="Still owing" value={formatMoney(document.balance, currency)} bold />
              </>
            ) : null}
          </dl>
        </div>
      </Card>

      {document.applications.length > 0 ? (
        <Card className="mt-4 overflow-hidden p-0">
          <div className="panel-head text-sm font-semibold">Settled by</div>
          <Table>
            <TableBody>
              {document.applications.map((application) => (
                <TableRow key={application.id}>
                  <TableCell>
                    {application.payment ? (
                      <Link
                        href="/bill-payments"
                        className="font-medium underline underline-offset-4"
                      >
                        Payment {application.payment.number}
                      </Link>
                    ) : null}
                    {application.creditDocument ? (
                      <Link
                        href={`/purchases/vendor-credits/${application.creditDocument.id}`}
                        className="font-medium underline underline-offset-4"
                      >
                        Vendor credit {application.creditDocument.number}
                      </Link>
                    ) : null}
                  </TableCell>
                  <TableCell className="numeric tabular">
                    {formatMoney(application.amount, currency)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      ) : null}

      {document.journal ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Posted as{' '}
          <Link href={`/journals/${document.journal.id}`} className="font-medium underline underline-offset-4">
            {document.journal.journalNumber}
          </Link>
          {config.type === 'BILL'
            ? '. Edit reverses that entry and posts the corrected bill (stock quantity unchanged; cost and AP update).'
            : '. Editing this document reverses that entry and posts a new one.'}
        </p>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          {config.posts ? 'Not posted to the ledger yet.' : config.effect}
        </p>
      )}

      <ApprovalTrailPanel entityType="PURCHASE_DOCUMENT" entityId={document.id} />
      <DocumentHistory events={history} timeZone={ctx.organization.timeZone} />
    </SalesPaperFrame>
  )
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="p-3">
        <p className="text-xs text-muted-foreground">{label}</p>
        <div className="mt-0.5 text-sm font-medium">{children}</div>
      </CardContent>
    </Card>
  )
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between gap-8 ${bold ? 'border-t pt-1 font-semibold' : ''}`}>
      <dt className={bold ? '' : 'text-muted-foreground'}>{label}</dt>
      <dd className="tabular">{value}</dd>
    </div>
  )
}
