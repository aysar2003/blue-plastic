import 'server-only'

import { STORE_UNRESTRICTED_ROLES } from '@/lib/roles'
import type { OrgContext } from '@/server/auth/context'
import { forbidden, notFound } from '@/server/errors'

/**
 * `null` = every store in the company.
 * Non-empty = allow-list from Membership.storeIds.
 */
export function resolveAllowedStoreIds(input: {
  role: OrgContext['role']
  storeIds: readonly string[]
  systemOwnerBreakGlass?: boolean
}): string[] | null {
  if (input.systemOwnerBreakGlass) return null
  if (STORE_UNRESTRICTED_ROLES.has(input.role)) return null
  if (!input.storeIds.length) return null
  return [...input.storeIds]
}

export function isStoreUnrestricted(ctx: OrgContext): boolean {
  return ctx.allowedStoreIds == null
}

function restrictedStoreIds(ctx: OrgContext): string[] | null {
  return ctx.allowedStoreIds
}

export function assertStoreAllowed(ctx: OrgContext, storeId: string): void {
  const allowed = restrictedStoreIds(ctx)
  if (allowed == null) return
  if (!allowed.includes(storeId)) {
    throw forbidden('You do not have access to that store.')
  }
}

/** For page loads — same check, 404 so we do not leak store existence. */
export function assertStoreVisible(ctx: OrgContext, storeId: string): void {
  const allowed = restrictedStoreIds(ctx)
  if (allowed == null) return
  if (!allowed.includes(storeId)) {
    throw notFound('Store')
  }
}

export function filterByAllowedStores<T extends { id: string }>(
  ctx: OrgContext,
  stores: T[],
): T[] {
  const allowedIds = restrictedStoreIds(ctx)
  if (allowedIds == null) return stores
  const allowed = new Set(allowedIds)
  return stores.filter((store) => allowed.has(store.id))
}

export function storeIdWhere(ctx: OrgContext): { id?: { in: string[] } } {
  const allowed = restrictedStoreIds(ctx)
  if (allowed == null) return {}
  return { id: { in: allowed } }
}
