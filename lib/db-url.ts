/**
 * Normalize a Postgres URL for serverless runtime (Supabase / Neon poolers).
 *
 * Ensures transaction-pooler-friendly query params without rewriting host/port —
 * those must stay correct in the deployment env.
 */
export function normalizeRuntimeDatabaseUrl(raw: string): string {
  const url = new URL(raw.replace(/^postgresql:/i, 'http:'))

  if (!url.searchParams.has('sslmode')) {
    url.searchParams.set('sslmode', 'require')
  }

  const isSupabasePooler =
    /pooler\.supabase\.com$/i.test(url.hostname) &&
    (url.port === '6543' || url.port === '')

  if (isSupabasePooler) {
    if (url.searchParams.get('pgbouncer') !== 'true') {
      url.searchParams.set('pgbouncer', 'true')
    }
    if (!url.searchParams.has('connection_limit')) {
      url.searchParams.set('connection_limit', '1')
    }
  }

  return url.toString().replace(/^http:/i, 'postgresql:')
}
