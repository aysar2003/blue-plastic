'use client'

import { useSyncExternalStore } from 'react'
import Link from 'next/link'
import { ShoppingBasketIcon } from 'lucide-react'

import {
  LockLogoMark,
  LockScreenChrome,
  lockExitClass,
  lockTileClass,
} from '@/components/security/lock-screen-chrome'
import { fullScreenOverlayZIndex } from '@/lib/dialog-stack'
import { orgLogoUrl } from '@/lib/org-brand'

export function lockStorageKey(registerId: string) {
  return `bp-register-lock:${registerId}`
}

export function readRegisterLocked(registerId: string) {
  if (typeof window === 'undefined') return false
  return window.sessionStorage.getItem(lockStorageKey(registerId)) === '1'
}

function lockEvent(registerId: string) {
  return `bp-register-lock-event:${registerId}`
}

export function writeRegisterLocked(registerId: string, locked: boolean) {
  const key = lockStorageKey(registerId)
  if (locked) window.sessionStorage.setItem(key, '1')
  else window.sessionStorage.removeItem(key)
  window.dispatchEvent(new Event(lockEvent(registerId)))
}

/** Whether this browser session has the register locked. Server render is unlocked. */
export function useRegisterLocked(registerId: string) {
  return (
    useSyncExternalStore(
      (onChange) => {
        const name = lockEvent(registerId)
        window.addEventListener(name, onChange)
        return () => window.removeEventListener(name, onChange)
      },
      () => (readRegisterLocked(registerId) ? '1' : '0'),
      () => '0',
    ) === '1'
  )
}

export function useClientReady() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  )
}

/**
 * The register lock. Unlock returns to the till; Backend leaves the register
 * for the rest of the books. Nothing is posted from this screen.
 * Colours are the active Appearance theme, same chrome as the desk lock.
 */
export function RegisterLock({
  orgName,
  hasLogo = false,
  logoVersion = null,
  onUnlock,
  unlockHref,
  backendHref = '/dashboard',
}: {
  orgName: string
  hasLogo?: boolean
  logoVersion?: Date | string | number | null
  onUnlock?: () => void
  unlockHref?: string
  backendHref?: string
}) {
  const logoSrc = orgLogoUrl(hasLogo, logoVersion)
  const unlock = (
    <span className="flex flex-col items-center gap-3 text-foreground">
      <ShoppingBasketIcon className="size-8" strokeWidth={1.75} />
      <span className="text-sm font-medium">Unlock Register</span>
    </span>
  )

  return (
    <LockScreenChrome
      orgName={orgName}
      zIndex={fullScreenOverlayZIndex(80)}
      corner={
        logoSrc ? (
          <LockLogoMark logoSrc={logoSrc} />
        ) : (
          <Link href="/settings/organization" className="hover:underline">
            <LockLogoMark />
          </Link>
        )
      }
      footer={
        <Link href={backendHref} className={lockExitClass}>
          Backend
        </Link>
      }
    >
      {onUnlock ? (
        <button type="button" onClick={onUnlock} className={lockTileClass}>
          {unlock}
        </button>
      ) : (
        <Link href={unlockHref ?? '/pos'} className={lockTileClass}>
          {unlock}
        </Link>
      )}
    </LockScreenChrome>
  )
}
