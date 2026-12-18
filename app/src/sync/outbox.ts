import type { LocalStore, OutboxRecord, SyncedTable } from './db'

// Local writes (architecture section 5). Screens never write a synced store
// directly: they call write(), which changes the local row and appends the
// matching outbox record in one IndexedDB transaction, so the two are
// together or not at all. push() later sends the outbox to sync_push.

/** Columns the server keeps; the device never sends them. */
const SERVER_COLUMNS = ['created_at', 'created_by', 'updated_at', 'updated_by', 'version', 'deleted_at']

export interface WriteOptions {
  /** Why the change was made; reaches the audit log. */
  reason?: string
  /** 'delete' marks the row deleted (soft); default 'upsert'. */
  op?: 'upsert' | 'delete'
}

const writeListeners = new Set<() => void>()

/** Calls `fn` after every local write (the sync loop schedules a push). */
export function onLocalWrite(fn: () => void): () => void {
  writeListeners.add(fn)
  return () => void writeListeners.delete(fn)
}

/**
 * Saves `row` (its id and the columns being set) to the local store and the
 * outbox. A row without an id is new and gets one. Returns the row as stored.
 */
export async function write(
  db: LocalStore,
  table: SyncedTable,
  row: Record<string, unknown>,
  opts: WriteOptions = {},
): Promise<Record<string, unknown>> {
  const op = opts.op ?? 'upsert'
  const id = (row.id as string | undefined) ?? crypto.randomUUID()
  const sent: Record<string, unknown> = { id }
  if (op === 'upsert') {
    for (const [k, v] of Object.entries(row)) if (!SERVER_COLUMNS.includes(k)) sent[k] = v
  }

  const stored = await db.transaction('rw', db.table(table), db.table('outbox'), async () => {
    const existing = (await db.table(table).get(id)) as Record<string, unknown> | undefined
    if (op === 'delete' && !existing) throw new Error(`write: no ${table} row ${id} to delete`)

    const stored: Record<string, unknown> = { ...existing, ...sent }
    // Shown as deleted until the server's own deleted_at arrives by pull.
    if (op === 'delete') stored.deleted_at = existing?.deleted_at ?? new Date().toISOString()
    await db.table(table).put(stored)

    const record: OutboxRecord = {
      mutation_id: crypto.randomUUID(),
      table,
      op,
      row: sent,
      base_version: typeof existing?.version === 'number' ? existing.version : null,
      reason: opts.reason ?? null,
      created_at: new Date().toISOString(),
      status: 'pending',
    }
    await db.table('outbox').add(record)
    return stored
  })
  for (const fn of writeListeners) fn()
  return stored
}

/**
 * Server rows with the device's unacknowledged writes (pending or rejected)
 * laid over them, oldest first, so a pull never hides a local change.
 * Call inside a transaction that includes the outbox and the table.
 */
export async function overlayUnsent(
  db: LocalStore,
  table: string,
  rows: Record<string, unknown>[],
): Promise<Record<string, unknown>[]> {
  const records = ((await db.table('outbox').toArray()) as OutboxRecord[])
    .filter((r) => r.table === table)
    .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
  if (records.length === 0) return rows
  return rows.map((row) => {
    let out = row
    for (const r of records) {
      if (r.row.id !== row.id) continue
      out = r.op === 'delete'
        ? { ...out, deleted_at: out.deleted_at ?? r.created_at }
        : { ...out, ...r.row }
    }
    return out
  })
}

/** Ids in one table with an unacknowledged write. Call inside a transaction
 *  that includes the outbox, so a write cannot slip in between. */
export async function unsentIdsIn(db: LocalStore, table: string): Promise<Set<string>> {
  const records = (await db.table('outbox').toArray()) as OutboxRecord[]
  return new Set(records.filter((r) => r.table === table).map((r) => r.row.id as string))
}

/** Per table, the ids of rows with a write the server has not acknowledged
 *  (pending or rejected). Reconcile must keep them. */
export async function unsentIds(db: LocalStore): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>()
  const records = (await db.table('outbox').toArray()) as OutboxRecord[]
  for (const r of records) {
    let ids = out.get(r.table)
    if (!ids) out.set(r.table, (ids = new Set()))
    ids.add(r.row.id as string)
  }
  return out
}
