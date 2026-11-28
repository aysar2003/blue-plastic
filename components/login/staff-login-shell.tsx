'use client'

import type { CSSProperties } from 'react'
import Link from 'next/link'

import { LoginThemeToggle } from '@/components/login/login-theme-toggle'
import { loginSurfaceClass, useLoginDark } from '@/components/login/login-mode'
import { LOGIN_COMPANY, LOGIN_HUB, LOGIN_PORTAL } from '@/lib/login-paths'
import { PRODUCT_CREDIT, PRODUCT_NAME } from '@/lib/product-brand'
import { LOGIN_LUXURY_LIGHT_STYLE, LOGIN_LUXURY_STYLE } from '@/lib/use-login-luxury'
import { cn } from '@/lib/utils'

/** Staff door — Luxury champagne only (light cream or dark ink). Company stays cyan. */
export function StaffLoginShell({
  children,
  showBrand,
}: {
  children: React.ReactNode
  showBrand: boolean
}) {
  const dark = useLoginDark()
  const style = (dark ? LOGIN_LUXURY_STYLE : LOGIN_LUXURY_LIGHT_STYLE) as CSSProperties

  return (
    <div
      suppressHydrationWarning
      data-login-mode={dark ? 'dark' : 'light'}
      style={style}
      className={cn(
        'login-staff relative flex min-h-svh items-center justify-center overflow-hidden px-4 py-12',
        loginSurfaceClass(dark),
        dark ? 'bg-[#07060a] text-[#f3eee6]' : 'bg-[#f6f0e6] text-[#1c1610]',
      )}
    >
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-0',
          dark
            ? 'bg-[radial-gradient(ellipse_70%_50%_at_20%_20%,rgba(196,165,116,0.32),transparent),radial-gradient(ellipse_60%_45%_at_85%_75%,rgba(196,165,116,0.2),transparent)]'
            : 'bg-[radial-gradient(ellipse_70%_50%_at_20%_10%,rgba(154,112,64,0.18),transparent),radial-gradient(ellipse_55%_40%_at_90%_85%,rgba(196,165,116,0.22),transparent)]',
        )}
      />

      <div className="absolute right-4 top-4 z-20 sm:right-6 sm:top-6">
        <LoginThemeToggle
          className={
            dark
              ? 'border-[rgb(196_165_116/0.28)] bg-[rgb(196_165_116/0.12)] text-[#e4d0a8] hover:bg-[rgb(196_165_116/0.2)]'
              : 'border-[rgb(154_112_64/0.3)] bg-[#fffcf7] text-[#6b4a28] hover:bg-[#efe6d6]'
          }
        />
      </div>

      <div className="relative z-10 w-full max-w-md">
        <div className="mb-8 text-center">
          <p className="text-[0.65rem] font-bold uppercase tracking-[0.25em] text-primary">
            {PRODUCT_NAME}
          </p>
          <h1
            className={cn(
              'mt-2 text-2xl font-semibold tracking-tight',
              dark ? 'text-[#f3eee6]' : 'text-[#1c1610]',
            )}
          >
            Staff login
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            For installation owners. Opens Databases across every company.
          </p>
        </div>

        <div
          className={cn(
            'rounded-2xl border p-6 backdrop-blur-xl',
            dark
              ? 'border-[rgb(196_165_116/0.18)] bg-[#100e14] shadow-[0_25px_60px_-20px_rgba(196,165,116,0.4)]'
              : 'border-[rgb(154_112_64/0.22)] bg-[#fffcf7] shadow-[0_25px_60px_-24px_rgba(154,112,64,0.35)]',
          )}
        >
          {children}
        </div>

        <div className="mt-6 space-y-2 text-center text-sm text-muted-foreground">
          <p>
            Company staff?{' '}
            <Link href={LOGIN_COMPANY} className="font-medium text-primary hover:underline">
              Company login
            </Link>
          </p>
          <p>
            Customer?{' '}
            <Link href={LOGIN_PORTAL} className="font-medium text-primary hover:underline">
              Portal login
            </Link>
          </p>
          <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <Link
              href={LOGIN_HUB}
              className="text-xs text-muted-foreground hover:text-primary hover:underline"
            >
              All sign-in options
            </Link>
            <span className="text-border">·</span>
            <Link
              href="/"
              className="text-xs text-muted-foreground hover:text-primary hover:underline"
            >
              Website
            </Link>
          </p>
        </div>

        <p className="mt-8 text-center text-[0.65rem] tracking-wide text-muted-foreground">
          <span className={cn('font-medium', dark ? 'text-[#f3eee6]' : 'text-[#1c1610]')}>
            {PRODUCT_NAME}
          </span>
          {showBrand ? (
            <>
              <span className="mx-1.5">·</span>
              <span>{PRODUCT_CREDIT}</span>
            </>
          ) : null}
        </p>
      </div>
    </div>
  )
}
