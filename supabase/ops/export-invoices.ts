// Copies every file in the private `invoices` bucket to a folder on disk and
// writes manifest.json beside them. Run weekly (see docs/deploy.md).
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx tsx supabase/ops/export-invoices.ts [out-dir]
//
// Uses the service-role key, so it runs only on a trusted machine or in CI
// secrets, never in app/. Exits non-zero if any file could not be copied.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const BUCKET = 'invoices'
const PAGE = 100

export interface Entry { path: string; bytes: number }

/** Every file path in the bucket, walking folders (a folder entry has no id). */
export async function listAll(db: SupabaseClient, prefix = ''): Promise<string[]> {
  const out: string[] = []
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await db.storage.from(BUCKET).list(prefix, { limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } })
    if (error) throw new Error(`list ${prefix || '/'}: ${error.message}`)
    for (const item of data) {
      const path = prefix ? `${prefix}/${item.name}` : item.name
      if (item.id === null) out.push(...(await listAll(db, path)))
      else out.push(path)
    }
    if (data.length < PAGE) return out
  }
}

export async function exportBucket(db: SupabaseClient, outDir: string): Promise<{ copied: Entry[]; failed: string[] }> {
  const copied: Entry[] = []
  const failed: string[] = []
  for (const path of await listAll(db)) {
    const { data, error } = await db.storage.from(BUCKET).download(path)
    if (error || !data) {
      failed.push(path)
      continue
    }
    const bytes = Buffer.from(await data.arrayBuffer())
    const target = join(outDir, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, bytes)
    copied.push({ path, bytes: bytes.length })
  }
  writeFileSync(
    join(outDir, 'manifest.json'),
    JSON.stringify({ bucket: BUCKET, exported_at: new Date().toISOString(), files: copied, failed }, null, 2),
  )
  return { copied, failed }
}

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.')
  process.exit(2)
}
const outDir = resolve(process.argv[2] ?? `invoices-${new Date().toISOString().slice(0, 10)}`)
mkdirSync(outDir, { recursive: true })
const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
exportBucket(db, outDir).then(
  ({ copied, failed }) => {
    console.log(`copied ${copied.length} files (${copied.reduce((n, f) => n + f.bytes, 0)} bytes) to ${outDir}`)
    if (failed.length) {
      console.error(`FAILED ${failed.length}: ${failed.join(', ')}`)
      process.exit(1)
    }
  },
  (e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  },
)
