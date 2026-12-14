'use client'

import { useEffect, useState } from 'react'

import { AccountPicker } from '@/components/forms/account-picker'
import { Field } from '@/components/forms/field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { AccountPickerOption } from '@/lib/account-options'
import { formatMoney, parseMoneyInput, ZERO } from '@/lib/money'

export type PaymentDiscountDraft = {
  amount: string
  accountId: string
}

/**
 * QuickBooks-style Discount and Credits panel for one invoice on Receive Payment.
 * Cash stay on the payment amount; this only writes the balance off to an expense
 * / sales-discount account.
 */
export function PaymentDiscountDialog({
  open,
  onOpenChange,
  invoiceNumber,
  amountDue,
  creditsUsed = '0',
  currency,
  discountAccounts,
  value,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  invoiceNumber: string
  amountDue: string
  creditsUsed?: string
  currency: string
  discountAccounts: AccountPickerOption[]
  value: PaymentDiscountDraft
  onSave: (next: PaymentDiscountDraft) => void
}) {
  const [amount, setAmount] = useState(value.amount)
  const [accountId, setAccountId] = useState(value.accountId)

  useEffect(() => {
    if (!open) return
    setAmount(value.amount)
    setAccountId(value.accountId || discountAccounts[0]?.id || '')
  }, [open, value.amount, value.accountId, discountAccounts])

  const due = parseMoneyInput(amountDue) ?? ZERO
  const credits = parseMoneyInput(creditsUsed) ?? ZERO
  const discount = parseMoneyInput(amount) ?? ZERO
  const balance = due.minus(credits).minus(discount)
  const over = discount.greaterThan(due.minus(credits))
  const needsAccount = discount.greaterThan(0)
  const canDone = !over && (!needsAccount || accountId !== '')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Discount and Credits</DialogTitle>
          <DialogDescription>
            Write off part of invoice {invoiceNumber} to an expense account. Cash received stays on
            the payment amount (it can be 0.00).
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-2 text-sm">
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Amount Due</span>
            <span className="tabular font-medium">{formatMoney(due, currency)}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Credits Used</span>
            <span className="tabular font-medium">{formatMoney(credits, currency)}</span>
          </div>
          <div className="flex justify-between gap-4 border-t pt-2">
            <span className="text-muted-foreground">Balance Due</span>
            <span className={`tabular font-medium ${balance.isNegative() ? 'text-destructive' : ''}`}>
              {formatMoney(balance.abs(), currency)}
              {balance.isNegative() ? ' over' : ''}
            </span>
          </div>
        </div>

        <div className="space-y-3 border-t pt-3">
          <p className="text-sm font-semibold">Discount</p>
          <Field name="discountAmount" label="Amount of Discount">
            <Input
              inputMode="decimal"
              className="tabular"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0.00"
            />
          </Field>
          <Field
            name="discountAccountId"
            label="Discount Account"
            hint="Expense or sales-discount account this write-off posts to."
            required={needsAccount}
          >
            <AccountPicker
              id="discountAccountId"
              name="discountAccountId"
              options={discountAccounts}
              value={accountId || null}
              onChange={(next) => setAccountId(next ?? '')}
              required={needsAccount}
            />
          </Field>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!canDone}
            onClick={() => {
              onSave({
                amount: discount.isZero() ? '' : amount,
                accountId: discount.isZero() ? '' : accountId,
              })
              onOpenChange(false)
            }}
          >
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
