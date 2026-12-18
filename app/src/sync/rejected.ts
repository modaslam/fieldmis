import type { LocalStore, OutboxRecord } from './db'

/** Writes the server refused, oldest first, with its answer. */
export async function listRejected(db: LocalStore): Promise<OutboxRecord[]> {
  return (await db.table('outbox').where('status').equals('rejected').sortBy('seq')) as OutboxRecord[]
}

/**
 * Throws away a refused write. The local row keeps the discarded change until
 * the next sync, but its version is cleared, so reconcile (which ends every
 * sync run) treats it as unknown: it brings the server's copy back, or drops
 * the row if the server never had it. The device cannot tell those apart
 * itself: a row created offline and then edited has no version either way.
 */
export async function discardRejected(db: LocalStore, seq: number): Promise<void> {
  const record = (await db.table('outbox').get(seq)) as OutboxRecord | undefined
  if (!record || record.status !== 'rejected') return
  await db.transaction('rw', db.table(record.table), db.table('outbox'), async () => {
    await db.table('outbox').delete(seq)
    const stillQueued = (await db.table('outbox').toArray()) as OutboxRecord[]
    if (stillQueued.some((r) => r.table === record.table && r.row.id === record.row.id)) return
    await db.table(record.table).update(record.row.id as string, { version: null })
  })
}
