import { redirect } from 'next/navigation'

import { requireOrgContext } from '@/server/auth/context'
import * as storeService from '@/server/services/store.service'

/**
 * Store opens on the office when unrestricted. Store-scoped staff land on
 * their first allowed store (never a store outside Membership.storeIds).
 */
export default async function StoresPage() {
  const ctx = await requireOrgContext('inventory:read')
  const stores = await storeService.list(ctx)
  if (stores.length === 0) redirect('/inventory/stock')

  if (ctx.allowedStoreIds == null) {
    const office = await storeService.officeId(ctx)
    if (office) redirect(`/stores/${office}`)
  }

  const preferred = stores.find((store) => store.isOffice) ?? stores[0]
  if (preferred) redirect(`/stores/${preferred.id}`)

  redirect('/inventory/stock')
}
