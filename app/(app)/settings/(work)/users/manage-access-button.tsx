'use client'

import { useState } from 'react'
import { KeyRoundIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { EditMemberAccessDialog } from './edit-member-access-dialog'
import type { StoreOption } from './store-limit-picker'

/** Primary control to open/close apps and change role for one member. */
export function ManageAccessButton({
  membershipId,
  role,
  name,
  permissionsOverride,
  storeIds = [],
  roles,
  roleTemplates,
  stores = [],
}: {
  membershipId: string
  role: string
  name: string
  permissionsOverride: string[]
  storeIds?: string[]
  roles: string[]
  roleTemplates: Record<string, string[]>
  stores?: StoreOption[]
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        <KeyRoundIcon className="size-3.5" />
        Manage access
      </Button>
      <EditMemberAccessDialog
        open={open}
        onOpenChange={setOpen}
        membershipId={membershipId}
        name={name}
        initialRole={role}
        initialPermissions={permissionsOverride}
        initialStoreIds={storeIds}
        roles={roles}
        roleTemplates={roleTemplates}
        stores={stores}
      />
    </>
  )
}
