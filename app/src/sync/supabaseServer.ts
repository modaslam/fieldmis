import type { SupabaseClient } from '@supabase/supabase-js'
import type { PushResult } from './db'
import { KEY_TABLES, type KeyTableServer } from './keyTables'
import type { PullResponse, PullServer } from './pull'
import type { PushServer } from './push'
import type { ReconcileServer } from './reconcile'

/** The sync server functions, backed by the Supabase API. */
export function supabaseSyncServer(client: SupabaseClient): PullServer & PushServer & ReconcileServer & KeyTableServer {
  return {
    async syncPull(cursors, limit) {
      const { data, error } = await client.rpc('sync_pull', { p_cursors: cursors, p_limit: limit })
      if (error) throw new Error(`sync_pull: ${error.message}`)
      return data as PullResponse
    },
    async syncPush(mutations) {
      const { data, error } = await client.rpc('sync_push', { p_mutations: mutations })
      if (error) throw new Error(`sync_push: ${error.message}`)
      return (data ?? []) as PushResult[]
    },
    async myPermissions() {
      const { data, error } = await client.from('my_permissions').select('permission, place_id')
      if (error) throw new Error(`my_permissions: ${error.message}`)
      return data ?? []
    },
    async syncIds(table) {
      const { data, error } = await client.rpc('sync_ids', { p_table: table })
      if (error) throw new Error(`sync_ids: ${error.message}`)
      return (data ?? {}) as Record<string, number>
    },
    async syncRows(table, ids) {
      const { data, error } = await client.rpc('sync_rows', { p_table: table, p_ids: ids })
      if (error) throw new Error(`sync_rows: ${error.message}`)
      return (data ?? []) as Record<string, unknown>[]
    },
    async keyTable(table) {
      const { data, error } = await client.from(table).select('*').order(KEY_TABLES[table])
      if (error) throw new Error(`${table}: ${error.message}`)
      return data ?? []
    },
  }
}
