import { SYNCED_TABLES, type LocalStore } from './db'

// Pull follows cursors, so it cannot notice a row that left the user's reach,
// one that came into reach without changing (a new link to a place whose rows
// are old), or one that changed while out of reach and came back. Reconcile
// fixes all three: per table it asks the server which ids the user may keep
// and at which version, drops local rows not among them, and fetches the ones
// the device lacks or holds at another version.

export interface ReconcileServer {
  /** id → version of every row the user may keep. */
  syncIds(table: string): Promise<Record<string, number>>
  syncRows(table: string, ids: string[]): Promise<Record<string, unknown>[]>
}

export interface ReconcileOptions {
  /** Ids that must stay as they are whatever the server says, per table: rows
   *  written on the device and not yet sent. The outbox (T09) supplies them. */
  keep?: (table: string) => Set<string>
  /** Ids per sync_rows call (the server takes at most 5000). */
  chunkSize?: number
}

interface LocalRow { id: string; version?: number }

export async function reconcile(db: LocalStore, server: ReconcileServer, opts: ReconcileOptions = {}): Promise<void> {
  const chunkSize = opts.chunkSize ?? 1000

  for (const table of SYNCED_TABLES) {
    const serverVersions = await server.syncIds(table)
    const keep = opts.keep?.(table) ?? new Set<string>()
    const local = new Map(((await db.table(table).toArray()) as LocalRow[]).map((r) => [r.id, r.version]))

    const gone = [...local.keys()].filter((id) => !(id in serverVersions) && !keep.has(id))
    if (gone.length > 0) await db.table(table).bulkDelete(gone)

    const stale = Object.keys(serverVersions)
      .filter((id) => !keep.has(id) && local.get(id) !== serverVersions[id])
    for (let i = 0; i < stale.length; i += chunkSize) {
      const rows = await server.syncRows(table, stale.slice(i, i + chunkSize))
      // Only replace a row still as it was when listed: if a pull or a local
      // write changed it meanwhile, that copy wins.
      await db.transaction('rw', db.table(table), async () => {
        const now = (await db.table(table).bulkGet(rows.map((r) => r.id as string))) as (LocalRow | undefined)[]
        const fresh = rows.filter((r, j) => now[j]?.version === local.get(r.id as string))
        if (fresh.length > 0) await db.table(table).bulkPut(fresh)
      })
    }
  }
}
