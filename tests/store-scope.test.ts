import { describe, expect, it } from 'vitest'

import { resolveAllowedStoreIds } from '@/server/auth/store-scope'

describe('resolveAllowedStoreIds', () => {
  it('leaves owner and admin unrestricted', () => {
    expect(
      resolveAllowedStoreIds({ role: 'OWNER', storeIds: ['store_1'] }),
    ).toBeNull()
    expect(
      resolveAllowedStoreIds({ role: 'ADMIN', storeIds: ['store_1'] }),
    ).toBeNull()
  })

  it('treats empty storeIds as unrestricted for store keepers', () => {
    expect(
      resolveAllowedStoreIds({ role: 'STORE_KEEPER', storeIds: [] }),
    ).toBeNull()
  })

  it('returns the allow-list for store-scoped roles', () => {
    expect(
      resolveAllowedStoreIds({ role: 'CASHIER', storeIds: ['a', 'b'] }),
    ).toEqual(['a', 'b'])
  })

  it('unrestricts system-owner break-glass', () => {
    expect(
      resolveAllowedStoreIds({
        role: 'STORE_KEEPER',
        storeIds: ['a'],
        systemOwnerBreakGlass: true,
      }),
    ).toBeNull()
  })
})
