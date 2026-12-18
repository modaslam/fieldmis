import { SYNCED_TABLES, type LocalStore } from './db'

// Pull follows cursors, so it cannot notice a row that left the user's reach
// (a supplies link ended) or one that came into reach without changing (a
// new link to a place whose rows are old). Reconcile fixes both: per table it
// asks the server which ids the user may keep, drops local rows not among
// them, and fetches the ones the device lacks.

export interface ReconcileServer {
  syncIds(table: string): Promise<string[]>
  syncRows(table: string, ids: string[]): Promise<Record<string, unknown>[]>
}

export interface ReconcileOptions {
  /** Ids that must stay whatever the server says, per table: rows written on
   *  the device and not yet sent. The outbox (T09) supplies them. */
  keep?: (table: string) => Set<string>
  /** Ids per sync_rows call (the server takes at most 5000). */
  chunkSize?: number
}

export async function reconcile(db: LocalStore, server: ReconcileServer, opts: ReconcileOptions = {}): Promise<void> {
  const chunkSize = opts.chunkSize ?? 1000

  for (const table of SYNCED_TABLES) {
    const serverIds = new Set(await server.syncIds(table))
    const keep = opts.keep?.(table) ?? new Set<string>()
    const localIds = (await db.table(table).toCollection().primaryKeys()) as string[]
    const local = new Set(localIds)

    const gone = localIds.filter((id) => !serverIds.has(id) && !keep.has(id))
    if (gone.length > 0) await db.table(table).bulkDelete(gone)

    const missing = [...serverIds].filter((id) => !local.has(id))
    for (let i = 0; i < missing.length; i += chunkSize) {
      const rows = await server.syncRows(table, missing.slice(i, i + chunkSize))
      // A row written locally meanwhile wins: only add rows still absent.
      await db.transaction('rw', db.table(table), async () => {
        const present = new Set((await db.table(table).bulkGet(rows.map((r) => r.id as string)))
          .filter((r) => r !== undefined).map((r) => (r as { id: string }).id))
        await db.table(table).bulkPut(rows.filter((r) => !present.has(r.id as string)))
      })
    }
  }
}
