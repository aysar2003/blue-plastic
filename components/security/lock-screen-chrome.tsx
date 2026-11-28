'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { CameraIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

function clockParts(now: Date) {
  const hours = now.getHours()
  const suffix = hours >= 12 ? 'PM' : 'AM'
  const hour12 = hours % 12 || 12
  return {
    time: `${String(hour12).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')} ${suffix}`,
    weekday: WEEKDAYS[now.getDay()] ?? '',
    date: `${MONTHS[now.getMonth()]} ${String(now.getDate()).padStart(2, '0')}, ${now.getFullYear()}`,
  }
}

/** Org logo when uploaded; otherwise a placeholder nudge in the theme primary. */
export function LockLogoMark({
  className,
  logoSrc,
}: {
  className?: string
  logoSrc?: string | null
}) {
  if (logoSrc) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- auth-gated org logo API
      <img
        src={logoSrc}
        alt=""
        className={cn('h-10 w-auto max-w-[9rem] object-contain object-right', className)}
      />
    )
  }

  return (
    <span className={cn('inline-flex items-center gap-2 text-sm font-medium text-primary', className)}>
      <CameraIcon className="size-4" />
      Your logo
    </span>
  )
}

export const lockTileClass =
  'grid size-40 place-items-center rounded-2xl border border-border bg-card text-foreground shadow-sm'

export const lockExitClass =
  'rounded-md bg-foreground px-5 py-2 text-sm font-medium text-background hover:opacity-90'

/**
 * Odoo register-lock chrome: clock, company name, logo slot, then the action.
 * Paint comes only from the active Appearance theme.
 */
export function LockScreenChrome({
  orgName,
  corner,
  children,
  footer,
  zIndex,
  labelledBy,
  onKeyDown,
}: {
  orgName: string
  corner: ReactNode
  children: ReactNode
  footer: ReactNode
  zIndex: number
  labelledBy?: string
  onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void
}) {
  const [now, setNow] = useState<Date | null>(null)

  useEffect(() => {
    const tick = () => setNow(new Date())
    const start = window.setTimeout(tick, 0)
    const id = window.setInterval(tick, 1000)
    return () => {
      window.clearTimeout(start)
      window.clearInterval(id)
    }
  }, [])

  const shown = now ? clockParts(now) : null

  return (
    <div
      role={labelledBy ? 'dialog' : undefined}
      aria-modal={labelledBy ? true : undefined}
      aria-labelledby={labelledBy}
      className="appearance-lock fixed inset-0 flex flex-col overflow-hidden"
      style={{ zIndex }}
      onKeyDown={onKeyDown}
    >
      <header className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-4 px-6 pt-7 sm:px-10">
        <div className="flex min-w-0 items-start gap-3">
          <p className="text-[1.65rem] font-light leading-none tracking-tight text-foreground tabular-nums sm:text-3xl">
            {shown?.time ?? '—'}
          </p>
          <div className="pt-0.5 text-xs leading-snug text-muted-foreground sm:text-sm">
            <p>{shown?.weekday ?? ''}</p>
            <p>{shown?.date ?? ''}</p>
          </div>
        </div>
        <p className="max-w-[34vw] truncate pt-1 text-center text-sm font-semibold tracking-[0.14em] text-foreground sm:text-lg">
          {orgName.toUpperCase()}
        </p>
        <div className="flex justify-end pt-1">{corner}</div>
      </header>

      <div className="relative flex flex-1 items-center justify-center px-4">{children}</div>

      <footer className="relative flex justify-center pb-10">{footer}</footer>
    </div>
  )
}
