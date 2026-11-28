/**
 * Prints DATABASE_URL / DIRECT_URL shape only (no passwords).
 * Usage: node scripts/inspect-db-urls.mjs
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

function loadEnvFile(path) {
  if (!existsSync(path)) return {}
  const out = {}
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    out[key] = value
  }
  return out
}

function info(name, url) {
  if (!url) return { name, missing: true }
  try {
    const x = new URL(url.replace(/^postgresql:/i, 'http:'))
    const userBase = x.username.includes('.')
      ? `${x.username.split('.')[0]}.…`
      : x.username
    return {
      name,
      host: x.hostname,
      port: x.port || '(default)',
      isPoolerHost: /pooler\.supabase\.com$/i.test(x.hostname),
      isDirectDbHost: /^db\.[a-z0-9]+\.supabase\.co$/i.test(x.hostname),
      pgbouncer: x.searchParams.get('pgbouncer'),
      connection_limit: x.searchParams.get('connection_limit'),
      sslmode: x.searchParams.get('sslmode'),
      user: userBase,
      db: x.pathname,
    }
  } catch {
    return { name, unparseable: true }
  }
}

const root = resolve(process.cwd())
const env = {
  ...loadEnvFile(resolve(root, '.env')),
  ...loadEnvFile(resolve(root, '.env.local')),
}

function projectRefFromUser(url) {
  if (!url) return null
  try {
    const x = new URL(url.replace(/^postgresql:/i, 'http:'))
    const user = decodeURIComponent(x.username)
    if (!user.includes('.')) return null
    return user.slice(user.indexOf('.') + 1) || null
  } catch {
    return null
  }
}

const ref =
  projectRefFromUser(env.DIRECT_URL) || projectRefFromUser(env.DATABASE_URL)

console.log(
  JSON.stringify(
    {
      DATABASE_URL: info('DATABASE_URL', env.DATABASE_URL),
      DIRECT_URL: info('DIRECT_URL', env.DIRECT_URL),
      suggestedDirectHost: ref ? `db.${ref}.supabase.co` : null,
      warnings: [
        ...(info('DIRECT_URL', env.DIRECT_URL).isPoolerHost
          ? [
              'DIRECT_URL uses the pooler host — migrations/harden need db.<project>.supabase.co:5432',
            ]
          : []),
        ...(info('DATABASE_URL', env.DATABASE_URL).sslmode !== 'require'
          ? ['DATABASE_URL should include sslmode=require']
          : []),
      ],
    },
    null,
    2,
  ),
)
