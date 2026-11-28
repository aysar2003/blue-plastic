import { z } from 'zod'

import { DESK_PIN_LENGTH_MESSAGE, isDeskPin } from '@/lib/desk-unlock'
import { PERMISSIONS } from '@/lib/permissions-catalog'
import { isStoreScopedRole } from '@/lib/roles'
import { optionalPhone } from './auth'
import { cuid, email, password, requiredText } from './common'

const deskPinField = z
  .string()
  .trim()
  .refine(isDeskPin, { message: DESK_PIN_LENGTH_MESSAGE })

const assignableOrCustom = z.enum([
  'ADMIN',
  'MANAGER',
  'ACCOUNTANT',
  'BOOKKEEPER',
  'SALES_MANAGER',
  'SALES',
  'AR_CLERK',
  'PURCHASING_MANAGER',
  'PURCHASING',
  'AP_CLERK',
  'BANK_CLERK',
  'POS_SUPERVISOR',
  'CASHIER',
  'WAREHOUSE_MANAGER',
  'STORE_KEEPER',
  'PROJECT_MANAGER',
  'MASTER_DATA',
  'AUDITOR',
  'VIEWER',
  'CUSTOM',
])

const permissionKey = z.enum(PERMISSIONS as unknown as [string, ...string[]])

const permissionsOverrideSchema = z.array(permissionKey).max(PERMISSIONS.length)

/**
 * Invite: either a ready-made role (permissionsOverride empty) or manual access
 * (role CUSTOM + at least one permission).
 */
const storeIdsSchema = z.array(cuid).max(200).default([])

export const inviteUserSchema = z
  .object({
    name: requiredText('Name', 120),
    email,
    role: assignableOrCustom,
    permissionsOverride: permissionsOverrideSchema.default([]),
    /** Empty = all stores. Store-scoped roles need at least one. */
    storeIds: storeIdsSchema,
    /**
     * Email delivery does not exist yet, so an invited user is created with a
     * password set by the inviter. Phase 10 replaces this with a signed invitation
     * link; the shape of this action does not change.
     */
    temporaryPassword: password,
  })
  .superRefine((value, ctx) => {
    if (value.role === 'CUSTOM' && value.permissionsOverride.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['permissionsOverride'],
        message: 'Choose at least one permission for custom access.',
      })
    }
    if (isStoreScopedRole(value.role) && value.storeIds.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['storeIds'],
        message: 'Choose at least one store for this role.',
      })
    }
  })

export type InviteUserInput = z.infer<typeof inviteUserSchema>

export const updateMemberRoleSchema = z
  .object({
    membershipId: cuid,
    role: assignableOrCustom,
    permissionsOverride: permissionsOverrideSchema.default([]),
    storeIds: storeIdsSchema,
  })
  .superRefine((value, ctx) => {
    if (value.role === 'CUSTOM' && value.permissionsOverride.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['permissionsOverride'],
        message: 'Choose at least one permission for custom access.',
      })
    }
    if (isStoreScopedRole(value.role) && value.storeIds.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['storeIds'],
        message: 'Choose at least one store for this role.',
      })
    }
  })

export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>

export const membershipIdSchema = z.object({ membershipId: cuid })

/** Company admin sets a new work password — never reads the old one. */
export const resetMemberPasswordSchema = z.object({
  membershipId: cuid,
  temporaryPassword: password,
})

export type ResetMemberPasswordInput = z.infer<typeof resetMemberPasswordSchema>

/** System owner sets a new work password for any login on the installation. */
export const resetSystemUserPasswordSchema = z.object({
  userId: cuid,
  temporaryPassword: password,
})

export type ResetSystemUserPasswordInput = z.infer<typeof resetSystemUserPasswordSchema>

export const updateProfileSchema = z.object({
  name: requiredText('Name', 120),
  phone: optionalPhone,
})

/** Company admin edits a member’s name, email (login), and phone. */
export const adminUpdateMemberIdentitySchema = z.object({
  membershipId: cuid,
  name: requiredText('Name', 120),
  email,
  phone: optionalPhone,
})

export type AdminUpdateMemberIdentityInput = z.infer<typeof adminUpdateMemberIdentitySchema>

export const twoFactorCodeOnlySchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code'),
})

export const disableTwoFactorSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password'),
})

/** Odoo Security Control — password before showing QR / secret. */
export const beginTotpSetupSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password'),
})

export const adminDisableMemberTwoFactorSchema = z.object({
  membershipId: cuid,
})

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: password,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  })

/** Opt-in desk idle-lock PIN (off until set). */
export const setDeskPinSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    pin: deskPinField,
    confirmPin: z.string().trim(),
  })
  .refine((v) => v.pin === v.confirmPin, {
    message: 'PINs do not match',
    path: ['confirmPin'],
  })

export type SetDeskPinInput = z.infer<typeof setDeskPinSchema>

export const clearDeskPinSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password'),
})

export type ClearDeskPinInput = z.infer<typeof clearDeskPinSchema>

export const unlockIdleScreenSchema = z.object({
  method: z.enum(['password', 'pin']),
  secret: z.string().min(1, 'Enter your password or PIN.'),
})

export type UnlockIdleScreenInput = z.infer<typeof unlockIdleScreenSchema>
