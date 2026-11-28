/**
 * Rewrites local .env / .env.local DB URLs for lower latency / correct migrations:
 * - DATABASE_URL: ensure sslmode=require (keeps pooler :6543)
 * - DIRECT_URL: move pooler host → db.<project>.supabase.co:5432 + sslmode=require
 *
 * Does not print secrets. Usage: node scripts/fix-local-db-urls.mjs
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

function projectRefFromUrl(url) {
  const x = new URL(url.replace(/^postgresql:/i, 'http:'))
  const user = decodeURIComponent(x.username)
  if (!user.includes('.')) return null
  return user.slice(user.indexOf('.') + 1) || null
}

function patchUrl(raw, { host, port, ensureParams }) {
  const x = new URL(raw.replace(/^postgresql:/i, 'http:'))
  if (host) x.hostname = host
  if (port) x.port = String(port)
  for (const [k, v] of Object.entries(ensureParams ?? {})) {
    if (!x.searchParams.has(k)) x.searchParams.set(k, v)
  }
  return x.toString().replace(/^http:/i, 'postgresql:')
}

function rewriteFile(path) {
  if (!existsSync(path)) return { path, skipped: true }
  const original = readFileSync(path, 'utf8')
  const lines = original.split(/\r?\n/)
  let databaseUrl = null
  let directUrl = null

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    const quoted =
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    if (quoted) value = value.slice(1, -1)
    if (key === 'DATABASE_URL') databaseUrl = value
    if (key === 'DIRECT_URL') directUrl = value
  }

  const ref =
    (directUrl && projectRefFromUrl(directUrl)) ||
    (databaseUrl && projectRefFromUrl(databaseUrl))
  if (!ref) {
    return { path, skipped: true, reason: 'no project ref in username' }
  }

  const directHost = `db.${ref}.supabase.co`
  let changed = false

  const next = lines.map((line) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) return line
    const eq = trimmed.indexOf('=')
    if (eq <= 0) return line
    const key = trimmed.slice(0, eq).trim()
    if (key !== 'DATABASE_URL' && key !== 'DIRECT_URL') return line

    let value = trimmed.slice(eq + 1).trim()
    const q =
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
      ? value[0]
      : '"'
    if (value.startsWith('"') || value.startsWith("'")) {
      value = value.slice(1, -1)
    }

    let patched = value
    if (key === 'DATABASE_URL') {
      patched = patchUrl(value, {
        ensureParams: { sslmode: 'require' },
      })
    } else if (key === 'DIRECT_URL') {
      patched = patchUrl(value, {
        host: directHost,
        port: 5432,
        ensureParams: { sslmode: 'require' },
      })
    }

    if (patched === value) return line
    changed = true
    return `${key}=${q}${patched}${q}`
  })

  if (!changed) return { path, changed: false, directHost }
  writeFileSync(path, next.join('\n'), 'utf8')
  return { path, changed: true, directHost }
}

const root = resolve(process.cwd())
const results = ['.env', '.env.local'].map((f) => rewriteFile(resolve(root, f)))
console.log(JSON.stringify({ results }, null, 2))
