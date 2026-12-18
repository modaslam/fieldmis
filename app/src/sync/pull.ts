import { isSyncedTable, type LocalStore, type PermissionRow, type SyncStateRow } from './db'
import { overlayUnsent } from './outbox'

// Pull (architecture section 5): ask sync_pull for rows changed since the
// stored cursors, write them and the new cursors in one transaction per page,
// and repeat until the server says there is nothing more.

export interface PullTable {
  rows: Record<string, unknown>[]
  cursor: unknown
  more: boolean
}

export interface PullResponse {
  tables: Record<string, PullTable>
  more: boolean
}

export interface PullServer {
  syncPull(cursors: Record<string, unknown>, limit: number): Promise<PullResponse>
  myPermissions(): Promise<PermissionRow[]>
}

export interface PullOptions {
  /** Rows per table per call. */
  pageSize?: number
  /** Stop after this many calls, so a server fault cannot loop forever. */
  maxPages?: number
}

export async function pull(db: LocalStore, server: PullServer, opts: PullOptions = {}): Promise<void> {
  const pageSize = opts.pageSize ?? 500
  const maxPages = opts.maxPages ?? 1000

  for (let page = 0; ; page++) {
    if (page >= maxPages) throw new Error('sync pull: too many pages')

    const states = (await db.table('sync_state').toArray()) as SyncStateRow[]
    const cursors: Record<string, unknown> = {}
    for (const s of states) if (isSyncedTable(s.table) && s.cursor != null) cursors[s.table] = s.cursor

    const res = await server.syncPull(cursors, pageSize)
    const now = new Date().toISOString()
    // Tables the server has but this app version does not know are skipped,
    // with no cursor kept, so a later version pulls them from the start.
    const known = Object.entries(res.tables).filter(([name]) => isSyncedTable(name))

    // The outbox is in the transaction so a local write cannot land between
    // reading it and putting the rows: unsent changes stay on top.
    const tables = [...known.map(([name]) => db.table(name)), db.table('sync_state'), db.table('outbox')]
    await db.transaction('rw', tables, async () => {
      for (const [name, t] of known) {
        if (t.rows.length > 0) await db.table(name).bulkPut(await overlayUnsent(db, name, t.rows))
        if (t.cursor != null) await db.table('sync_state').put({ table: name, cursor: t.cursor, pulled_at: now })
      }
    })

    // Only known tables count: an unknown one gets no cursor, so it would
    // report "more" on every call.
    if (!known.some(([, t]) => t.more)) break
  }

  const perms = await server.myPermissions()
  await db.transaction('rw', db.table('my_permissions'), db.table('sync_state'), async () => {
    await db.table('my_permissions').clear()
    await db.table('my_permissions').bulkPut(perms.map((p) => ({ permission: p.permission, place_id: p.place_id })))
    await db.table('sync_state').put({ table: LAST_PULL, cursor: null, pulled_at: new Date().toISOString() })
  })
}

/** sync_state key holding the time of the last pull that ran to the end. */
export const LAST_PULL = '_last_pull'
