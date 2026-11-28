import { describe, expect, it } from 'vitest'

import { normalizeRuntimeDatabaseUrl } from '@/lib/db-url'

describe('normalizeRuntimeDatabaseUrl', () => {
  it('adds sslmode and pooler params for Supabase transaction pooler', () => {
    const out = normalizeRuntimeDatabaseUrl(
      'postgresql://erp_app.ref:secret@aws-1-eu-west-1.pooler.supabase.com:6543/postgres',
    )
    const url = new URL(out.replace(/^postgresql:/i, 'http:'))
    expect(url.searchParams.get('sslmode')).toBe('require')
    expect(url.searchParams.get('pgbouncer')).toBe('true')
    expect(url.searchParams.get('connection_limit')).toBe('1')
  })

  it('does not overwrite existing params', () => {
    const out = normalizeRuntimeDatabaseUrl(
      'postgresql://u:p@aws-1-eu-west-1.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=1&sslmode=require',
    )
    const url = new URL(out.replace(/^postgresql:/i, 'http:'))
    expect(url.searchParams.get('connection_limit')).toBe('1')
    expect(url.searchParams.get('sslmode')).toBe('require')
  })
})
