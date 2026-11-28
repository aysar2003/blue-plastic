'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTransition } from 'react'
import { Loader2Icon } from 'lucide-react'

import { Combobox } from '@/components/ui/combobox'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import type { ActivityKind, PriceView } from '@/server/services/item-activity'

const KINDS: { value: ActivityKind; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'sales', label: 'Sales' },
  { value: 'purchases', label: 'Purchases' },
  { value: 'tickets', label: 'Tickets' },
  { value: 'adjustments', label: 'Adjustments' },
]

const PRICES: { value: PriceView; label: string }[] = [
  { value: 'both', label: 'Cost and sales price' },
  { value: 'cost', label: 'Cost' },
  { value: 'sales', label: 'Sales price' },
]

/**
 * Detail filters for an item quick report — activity kind, price columns, and store.
 * Writes to the URL so Apply / Print / Save view keep the same cut of the ledger.
 */
export function ItemReportFilters({
  kind,
  price,
  storeId,
  stores,
}: {
  kind: ActivityKind
  price: PriceView
  storeId: string | null
  stores: { value: string; label: string }[]
}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [pending, startTransition] = useTransition()

  const setParam = (key: string, value: string | null, clearWhen?: string) => {
    const params = new URLSearchParams(searchParams.toString())
    if (!value || value === clearWhen) params.delete(key)
    else params.set(key, value)
    startTransition(() => router.push(`${pathname}?${params.toString()}`, { scroll: false }))
  }

  return (
    <div className="mb-4 flex flex-wrap items-end gap-3 print:hidden">
      <div className="space-y-1.5">
        <Label htmlFor="kind">
          Activity
          {pending ? <Loader2Icon className="ml-1.5 inline size-3 animate-spin" /> : null}
        </Label>
        <NativeSelect
          id="kind"
          className="w-44"
          value={kind}
          onChange={(event) => setParam('kind', event.target.value, 'all')}
        >
          {KINDS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </NativeSelect>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="price">Prices</Label>
        <NativeSelect
          id="price"
          className="w-52"
          value={price}
          onChange={(event) => setParam('price', event.target.value, 'both')}
        >
          {PRICES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </NativeSelect>
      </div>

      {stores.length > 0 ? (
        <div className="space-y-1.5">
          <Label htmlFor="storeId">Store</Label>
          <Combobox
            id="storeId"
            className="w-64"
            options={stores}
            value={storeId}
            placeholder="All stores"
            clearable
            onChange={(next) => setParam('storeId', next)}
          />
        </div>
      ) : null}
    </div>
  )
}
