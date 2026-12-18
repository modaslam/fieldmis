// Shared helpers for the seed scripts. These run on a developer machine or in
// CI against a Supabase project and use the service-role key. They never ship
// in the app.
import { execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

type Row = Record<string, unknown>

/** URL and service-role key: from the environment, else from the local stack. */
export function connection(): { url: string; serviceKey: string; anonKey: string } {
  let url = process.env.SUPABASE_URL
  let serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  let anonKey = process.env.SUPABASE_ANON_KEY
  if (!url || !serviceKey || !anonKey) {
    const out = execSync('npx supabase status -o env', { cwd: ROOT, encoding: 'utf8' })
    const env = Object.fromEntries(
      out
        .split(/\r?\n/)
        .map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/))
        .filter((m): m is RegExpMatchArray => !!m)
        .map((m) => [m[1], m[2]]),
    )
    url ??= env.API_URL
    serviceKey ??= env.SERVICE_ROLE_KEY
    anonKey ??= env.ANON_KEY
  }
  if (!url || !serviceKey || !anonKey) throw new Error('Cannot find the Supabase URL and keys. Is `supabase start` running?')
  return { url, serviceKey, anonKey }
}

export function adminClient(): SupabaseClient {
  const { url, serviceKey } = connection()
  return createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
}

/** Stable uuid from a name, so demo rows keep their ids between runs. */
export function stableId(name: string): string {
  const h = createHash('sha1').update(`fieldmis-demo:${name}`).digest()
  h[6] = (h[6] & 0x0f) | 0x50
  h[8] = (h[8] & 0x3f) | 0x80
  const x = h.subarray(0, 16).toString('hex')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`
}

export async function tableExists(db: SupabaseClient, table: string): Promise<boolean> {
  const { error } = await db.from(table).select('*').limit(1)
  if (!error) return true
  if (error.code === 'PGRST205' || error.code === '42P01' || /could not find the table/i.test(error.message)) return false
  throw new Error(`${table}: ${error.message}`)
}

/**
 * Write rows only where they differ from what is stored. Synced tables bump
 * `version` and `updated_at` on every write, so an unconditional upsert would
 * change them on each run. Returns how many rows were written.
 */
export async function upsertChanged(db: SupabaseClient, table: string, keyCols: string[], rows: Row[]): Promise<number> {
  if (rows.length === 0) return 0
  const cols = Object.keys(rows[0])
  const { data, error } = await db.from(table).select(cols.join(',')).limit(10000)
  if (error) throw new Error(`${table}: ${error.message}`)
  const keyOf = (r: Row) => keyCols.map((k) => String(r[k])).join('\u0000')
  const stored = new Map((data as unknown as Row[]).map((r) => [keyOf(r), r]))
  const changed = rows.filter((r) => {
    const old = stored.get(keyOf(r))
    return !old || !cols.every((c) => isDeepStrictEqual(old[c] ?? null, r[c] ?? null))
  })
  if (changed.length === 0) return 0
  const { error: werr } = await db.from(table).upsert(changed, { onConflict: keyCols.join(',') })
  if (werr) throw new Error(`${table}: ${werr.message}`)
  return changed.length
}

/** Read KEY=value lines of a dotenv file. */
export function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {}
  return Object.fromEntries(
    readFileSync(path, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.match(/^([A-Za-z0-9_]+)=(.*)$/))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => [m[1], m[2]]),
  )
}

export function writeEnvFile(path: string, vars: Record<string, string>): void {
  writeFileSync(path, Object.entries(vars).map(([k, v]) => `${k}=${v}`).join('\n') + '\n')
}
