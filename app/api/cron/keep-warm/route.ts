import { NextResponse } from 'next/server'

import { db } from '@/server/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** Cheap probe — keep the Node function + pooler path warm. */
export const maxDuration = 10

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return false
  const header = request.headers.get('authorization') ?? ''
  const bearer = /^Bearer\s+(.+)$/i.exec(header.trim())?.[1]?.trim()
  const alt = request.headers.get('x-cron-secret')?.trim()
  return bearer === secret || alt === secret
}

/**
 * Vercel Cron hits this every few minutes (Pro) so cold starts and a paused
 * Supabase free project hurt less. Requires CRON_SECRET like other cron routes.
 */
async function run(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  }

  const started = Date.now()
  try {
    await db.$queryRaw`SELECT 1`
    return NextResponse.json({
      ok: true,
      ms: Date.now() - started,
    })
  } catch (error) {
    console.error('[cron/keep-warm]', error)
    return NextResponse.json(
      { ok: false, error: 'Database probe failed.', ms: Date.now() - started },
      { status: 503 },
    )
  }
}

export async function GET(request: Request) {
  return run(request)
}

export async function POST(request: Request) {
  return run(request)
}
