import type { LocalStore, OutboxRecord, PushResult } from './db'

// Push (architecture section 5): send pending outbox records to sync_push,
// oldest first, in batches; remove the ones the server acknowledged and keep
// the rejected ones, with the server's reason, for the user to see.

export interface PushMutation {
  mutation_id: string
  table: string
  op: 'upsert' | 'delete'
  row: Record<string, unknown>
  base_version: number | null
  reason: string | null
}

export interface PushServer {
  syncPush(mutations: PushMutation[]): Promise<PushResult[]>
}

export interface PushOptions {
  /** Records per call. */
  batchSize?: number
}

/** sync_state key holding the time the last push run finished. */
export const LAST_PUSH = '_last_push'

export interface PushSummary {
  sent: number
  rejected: number
}

export async function push(db: LocalStore, server: PushServer, opts: PushOptions = {}): Promise<PushSummary> {
  const batchSize = opts.batchSize ?? 50
  const summary: PushSummary = { sent: 0, rejected: 0 }
  // Records already tried in this run: a record whose answer could not be
  // stored is not sent again in a loop.
  const tried = new Set<string>()

  for (;;) {
    const batch = ((await db.table('outbox').where('status').equals('pending').sortBy('seq')) as OutboxRecord[])
      .filter((r) => !tried.has(r.mutation_id))
      .slice(0, batchSize)
    if (batch.length === 0) break
    for (const r of batch) tried.add(r.mutation_id)

    const results = await server.syncPush(batch.map(toMutation))
    const byId = new Map(results.map((r) => [r.mutation_id, r]))

    await db.transaction('rw', db.table('outbox'), async () => {
      for (const record of batch) {
        const result = byId.get(record.mutation_id)
        if (!result) continue // no answer: stays pending for the next run
        if (result.status === 'rejected') {
          await db.table('outbox').update(record.seq!, { status: 'rejected', result })
          summary.rejected++
        } else {
          await db.table('outbox').delete(record.seq!)
          summary.sent++
        }
      }
    })
  }

  await db.table('sync_state').put({ table: LAST_PUSH, cursor: null, pushed_at: new Date().toISOString() })
  return summary
}

function toMutation(r: OutboxRecord): PushMutation {
  return {
    mutation_id: r.mutation_id,
    table: r.table,
    op: r.op,
    row: r.row,
    base_version: r.base_version,
    reason: r.reason,
  }
}
