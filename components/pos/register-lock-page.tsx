'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

import { RegisterLock, writeRegisterLocked } from '@/components/pos/register-lock'

/** Full-screen lock for one register. Unlock returns to that till. */
export function RegisterLockPage({
  orgName,
  registerId,
  hasLogo = false,
  logoVersion = null,
}: {
  orgName: string
  registerId: string
  hasLogo?: boolean
  logoVersion?: Date | string | number | null
}) {
  const router = useRouter()

  useEffect(() => {
    writeRegisterLocked(registerId, true)
  }, [registerId])

  return (
    <RegisterLock
      orgName={orgName}
      hasLogo={hasLogo}
      logoVersion={logoVersion}
      onUnlock={() => {
        writeRegisterLocked(registerId, false)
        router.push(`/pos/${registerId}`)
      }}
    />
  )
}
