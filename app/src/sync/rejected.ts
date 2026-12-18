import type { LocalStore, OutboxRecord } from './db'

/** Writes the server refused, oldest first, with its answer. */
export async function listRejected(db: LocalStore): Promise<OutboxRecord[]> {
  return (await db.table('outbox').where('status').equals('rejected').sortBy('seq')) as OutboxRecord[]
}

/**
 * Throws away a refused write. A row the server never had is removed from the
 * local store too; for a row it has, the table's cursor is cleared so the next
 * pull brings the server's version back over the discarded change.
 */
export async function discardRejected(db: LocalStore, seq: number): Promise<void> {
  const record = (await db.table('outbox').get(seq)) as OutboxRecord | undefined
  if (!record || record.status !== 'rejected') return
  await db.transaction('rw', db.table(record.table), db.table('outbox'), db.table('sync_state'), async () => {
    await db.table('outbox').delete(seq)
    const stillQueued = (await db.table('outbox').toArray()) as OutboxRecord[]
    if (stillQueued.some((r) => r.table === record.table && r.row.id === record.row.id)) return
    if (record.base_version === null) await db.table(record.table).delete(record.row.id as string)
    else await db.table('sync_state').delete(record.table)
  })
}
