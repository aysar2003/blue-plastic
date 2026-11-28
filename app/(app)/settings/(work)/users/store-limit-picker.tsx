'use client'

import { isStoreScopedRole } from '@/lib/roles'
import { cn } from '@/lib/utils'
import type { Role } from '@prisma/client'

export type StoreOption = { id: string; name: string; isOffice: boolean }

export function StoreLimitPicker({
  stores,
  role,
  selected,
  onChange,
  error,
}: {
  stores: StoreOption[]
  role: string
  selected: string[]
  onChange: (ids: string[]) => void
  error?: string[]
}) {
  const scoped = isStoreScopedRole(role as Role)
  const selectedSet = new Set(selected)

  function toggle(id: string) {
    const next = new Set(selectedSet)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onChange([...next])
  }

  if (stores.length === 0) return null

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Stores</legend>
      <p className="text-xs text-muted-foreground">
        {scoped
          ? 'This role must be limited to one or more stores. They will not see other stores’ stock.'
          : 'Optional. Leave empty to allow every store. Tick stores to limit what they see.'}
      </p>
      <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-border/60 p-2">
        {stores.map((store) => {
          const checked = selectedSet.has(store.id)
          return (
            <label
              key={store.id}
              className={cn(
                'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm',
                checked ? 'bg-primary/10' : 'hover:bg-muted/50',
              )}
            >
              <input
                type="checkbox"
                className="size-3.5 accent-primary"
                checked={checked}
                onChange={() => toggle(store.id)}
              />
              <span className="min-w-0 truncate font-medium">{store.name}</span>
              {store.isOffice ? (
                <span className="text-[0.65rem] text-muted-foreground uppercase">Office</span>
              ) : null}
            </label>
          )
        })}
      </div>
      {error?.length ? <p className="text-sm text-destructive">{error[0]}</p> : null}
    </fieldset>
  )
}
