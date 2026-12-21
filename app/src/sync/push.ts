import type { LocalStore, OutboxRecord, PushResult } from './db'
import { localSetting } from './keyTables'
import { versionBelow } from './version'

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

/** sync_push's answer: one result per mutation, and whether this app
 *  version is below the minimum the server accepts (app_setting
 *  min_app_version). The mutations are applied either way. */
export interface PushAnswer {
  results: PushResult[]
  updateRequired: boolean
  minVersion: string | null
}

export interface PushServer {
  /** Sends the mutations with this app's version. */
  syncPush(mutations: PushMutation[]): Promise<PushAnswer>
}

export interface PushOptions {
  /** Records per call. */
  batchSize?: number
}

/** sync_state key holding the time the last push run finished. */
export const LAST_PUSH = '_last_push'

/** sync_state key present while the server says this app version is too old;
 *  min_version holds the version it asks for. */
export const UPDATE_REQUIRED = '_update_required'

export interface UpdateRequiredRow {
  table: typeof UPDATE_REQUIRED
  cursor: null
  min_version: string | null
}

export interface PushSummary {
  sent: number
  rejected: number
  /** Whether the server was called, and so answered the version check. */
  checked: boolean
}

export async function push(db: LocalStore, server: PushServer, opts: PushOptions = {}): Promise<PushSummary> {
  const batchSize = opts.batchSize ?? 50
  const summary: PushSummary = { sent: 0, rejected: 0, checked: false }
  // Records already tried in this run: a record whose answer could not be
  // stored is not sent again in a loop.
  const tried = new Set<string>()
  // The answer to the last call, for the version check. With nothing to send
  // the server is not called: runSync checks the version with checkVersion,
  // from the settings it pulled, so no empty call is made.
  let last: PushAnswer | null = null

  for (;;) {
    const batch = ((await db.table('outbox').where('status').equals('pending').sortBy('seq')) as OutboxRecord[])
      .filter((r) => !tried.has(r.mutation_id))
      .slice(0, batchSize)
    if (batch.length === 0) break
    for (const r of batch) tried.add(r.mutation_id)

    last = await server.syncPush(batch.map(toMutation))
    const byId = new Map(last.results.map((r) => [r.mutation_id, r]))

    await db.transaction('rw', ['outbox'], async () => {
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
  if (last) {
    await recordUpdateRequired(db, last)
    summary.checked = true
  }
  return summary
}

/** The version check for a sync that sent nothing, with no call to the
 *  server: the minimum is read from the local copy of app_setting, which the
 *  sync has just pulled, and compared here by the server's own rule. So an app
 *  with an empty outbox learns it is out of date too, at no extra request. */
export async function checkVersion(db: LocalStore, appVersion: string): Promise<void> {
  const value = await localSetting(db, 'min_app_version')
  const minVersion = typeof value === 'string' || typeof value === 'number' ? String(value) : null
  await recordUpdateRequired(db, {
    results: [],
    updateRequired: minVersion !== null && versionBelow(appVersion, minVersion),
    minVersion,
  })
}

/** Stores what the server said about this app version: the block is set or cleared. */
export async function recordUpdateRequired(db: LocalStore, answer: PushAnswer): Promise<void> {
  if (answer.updateRequired) {
    const row: UpdateRequiredRow = { table: UPDATE_REQUIRED, cursor: null, min_version: answer.minVersion }
    await db.table('sync_state').put(row)
  } else {
    await db.table('sync_state').delete(UPDATE_REQUIRED)
  }
}

/** The minimum version the server asks for, if this app is below it. */
export async function readUpdateRequired(db: LocalStore): Promise<{ minVersion: string | null } | null> {
  const row = (await db.table('sync_state').get(UPDATE_REQUIRED)) as UpdateRequiredRow | undefined
  return row ? { minVersion: row.min_version } : null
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
