'use client'

import { AlertTriangleIcon } from 'lucide-react'

import { ForgetMissingPlace } from '@/components/layout/app-memory'
import { AccessDenied } from '@/components/system/access-denied'
import { Button } from '@/components/ui/button'
import { isForbiddenError } from '@/lib/access-denied'

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  if (isForbiddenError(error)) return <AccessDenied />

  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-md border border-dashed px-6 py-16 text-center">
      <ForgetMissingPlace />
      <AlertTriangleIcon className="size-8 text-destructive/70" />
      <p className="text-sm font-medium">Error page</p>
      <Button variant="outline" size="sm" onClick={reset}>
        Try again
      </Button>
    </div>
  )
}
