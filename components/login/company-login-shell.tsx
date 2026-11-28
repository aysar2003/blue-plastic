'use client'

import Link from 'next/link'

import { LoginThemeToggle } from '@/components/login/login-theme-toggle'
import { loginSurfaceClass, useLoginDark } from '@/components/login/login-mode'
import { LOGIN_HUB, LOGIN_PORTAL, LOGIN_STAFF } from '@/lib/login-paths'
import { PRODUCT_CREDIT, PRODUCT_NAME } from '@/lib/product-brand'
import { cn } from '@/lib/utils'

/** Company door — cyan only (never Luxury). Staff keeps champagne VIP. */
export function CompanyLoginShell({
  children,
  showBrand,
  canRegister,
}: {
  children: React.ReactNode
  showBrand: boolean
  canRegister: boolean
}) {
  const dark = useLoginDark()

  return (
    <div
      suppressHydrationWarning
      data-login-mode={dark ? 'dark' : 'light'}
      className={cn(
        'login-company relative flex min-h-svh items-center justify-center overflow-hidden px-4 py-12',
        loginSurfaceClass(dark),
        dark ? 'bg-[#041018] text-white' : 'bg-cyan-50 text-slate-900',
      )}
    >
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-0',
          dark
            ? 'bg-[radial-gradient(ellipse_70%_50%_at_20%_20%,rgba(34,211,238,0.35),transparent),radial-gradient(ellipse_60%_45%_at_85%_75%,rgba(14,165,233,0.3),transparent)]'
            : 'bg-[radial-gradient(ellipse_60%_50%_at_20%_10%,rgba(34,211,238,0.22),transparent),radial-gradient(ellipse_50%_40%_at_90%_80%,rgba(14,165,233,0.14),transparent)]',
        )}
      />

      <div className="absolute right-4 top-4 z-20 sm:right-6 sm:top-6">
        <LoginThemeToggle />
      </div>

      <div className="relative z-10 w-full max-w-md">
        <div className="mb-8 text-center">
          <p
            className={cn(
              'text-[0.65rem] font-bold uppercase tracking-[0.25em]',
              dark ? 'text-cyan-300' : 'text-cyan-800',
            )}
          >
            {PRODUCT_NAME}
          </p>
          <h1
            className={cn(
              'mt-2 text-2xl font-semibold tracking-tight',
              dark ? 'text-white' : 'text-slate-900',
            )}
          >
            Company login
          </h1>
          <p className={cn('mt-2 text-sm', dark ? 'text-cyan-100' : 'text-slate-600')}>
            Sign in to the company you work for — invoices, stock, and banking.
          </p>
        </div>

        <div
          className={cn(
            'rounded-2xl border p-6 backdrop-blur-xl',
            dark
              ? 'border-white/10 bg-white/10 shadow-[0_25px_60px_-20px_rgba(34,211,238,0.45)]'
              : 'border-cyan-200 bg-white shadow-[0_20px_50px_-28px_rgba(8,145,178,0.35)]',
          )}
        >
          {children}
        </div>

        <div
          className={cn(
            'mt-6 space-y-2 text-center text-sm',
            dark ? 'text-cyan-200' : 'text-slate-500',
          )}
        >
          <p>
            SOM ERP staff?{' '}
            <Link
              href={LOGIN_STAFF}
              className={cn(
                'font-medium hover:underline',
                dark ? 'text-violet-300' : 'text-indigo-700',
              )}
            >
              Staff login
            </Link>
          </p>
          <p>
            Customer?{' '}
            <Link
              href={LOGIN_PORTAL}
              className={cn(
                'font-medium hover:underline',
                dark ? 'text-emerald-300' : 'text-emerald-800',
              )}
            >
              Portal login
            </Link>
          </p>
          {canRegister ? (
            <p>
              New business?{' '}
              <Link
                href="/register"
                className={cn(
                  'font-medium hover:underline',
                  dark ? 'text-cyan-300' : 'text-cyan-800',
                )}
              >
                Create your company
              </Link>
            </p>
          ) : null}
          <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <Link
              href={LOGIN_HUB}
              className={cn(
                'text-xs hover:underline',
                dark ? 'text-cyan-200' : 'text-slate-400',
              )}
            >
              All sign-in options
            </Link>
            <span className={dark ? 'text-cyan-300' : 'text-slate-300'}>·</span>
            <Link
              href="/"
              className={cn(
                'text-xs hover:underline',
                dark ? 'text-cyan-200' : 'text-slate-400',
              )}
            >
              Website
            </Link>
          </p>
        </div>

        <p
          className={cn(
            'mt-8 text-center text-[0.65rem] tracking-wide',
            dark ? 'text-cyan-200' : 'text-slate-400',
          )}
        >
          <span className={cn('font-medium', dark ? 'text-cyan-100' : 'text-slate-600')}>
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
