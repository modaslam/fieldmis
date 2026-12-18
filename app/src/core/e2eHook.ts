import { supabase } from './supabase'
import { localStoreFor } from '../sync/localStore'
import { write, type WriteOptions } from '../sync/outbox'
import { isSyncedTable } from '../sync/db'
import type { OutboxRecord } from '../sync/db'

/**
 * Test hook for the end-to-end suite. Only built in when VITE_E2E=1 (see
 * main.tsx); a normal build contains none of this. It goes through the same
 * write() the screens use, so the local store and outbox behave as in the app.
 */
async function store() {
  const { data } = await supabase.auth.getSession()
  const id = data.session?.user.id
  if (!id) throw new Error('e2e hook: not signed in')
  return localStoreFor(id)
}

export interface E2EHook {
  localRow(table: string, id: string): Promise<Record<string, unknown> | undefined>
  write(table: string, row: Record<string, unknown>, opts?: WriteOptions): Promise<void>
  outbox(): Promise<{ pending: number; rejected: number }>
}

export function installE2EHook(): void {
  const hook: E2EHook = {
    async localRow(table, id) {
      return (await store()).table(table).get(id) as Promise<Record<string, unknown> | undefined>
    },
    async write(table, row, opts) {
      if (!isSyncedTable(table)) throw new Error(`e2e hook: ${table} is not synced`)
      await write(await store(), table, row, opts)
    },
    async outbox() {
      const rows = (await (await store()).table('outbox').toArray()) as OutboxRecord[]
      return {
        pending: rows.filter((r) => r.status === 'pending').length,
        rejected: rows.filter((r) => r.status === 'rejected').length,
      }
    },
  }
  ;(window as unknown as { __fieldmisE2E: E2EHook }).__fieldmisE2E = hook
}
