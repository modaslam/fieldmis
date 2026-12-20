import type { SupabaseClient } from '@supabase/supabase-js'
import { INVOICE_BUCKET, type BlobServer } from './blobQueue'
import type { PushResult } from './db'
import { KEY_TABLES, type KeyTableServer } from './keyTables'
import type { PullResponse, PullServer } from './pull'
import type { PushAnswer, PushServer } from './push'
import { APP_VERSION } from './appVersion'
import type { ReconcileServer } from './reconcile'

/** The sync server functions, backed by the Supabase API. appVersion is sent
 *  with each push for the version check. */
export function supabaseSyncServer(
  client: SupabaseClient,
  appVersion: string = APP_VERSION,
): PullServer & PushServer & ReconcileServer & KeyTableServer & BlobServer {
  return {
    async syncPull(cursors, limit) {
      const { data, error } = await client.rpc('sync_pull', { p_cursors: cursors, p_limit: limit })
      if (error) throw new Error(`sync_pull: ${error.message}`)
      return data as PullResponse
    },
    async syncPush(mutations) {
      const { data, error } = await client.rpc('sync_push', { p_mutations: mutations, p_app_version: appVersion })
      if (error) throw new Error(`sync_push: ${error.message}`)
      return toPushAnswer(data)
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
    async uploadBlob(path, blob, contentType) {
      const { error } = await client.storage.from(INVOICE_BUCKET).upload(path, blob, { upsert: true, contentType })
      if (error) throw new Error(`upload ${path}: ${error.message}`)
    },
    async keyTable(table) {
      const { data, error } = await client.from(table).select('*').order(KEY_TABLES[table])
      if (error) throw new Error(`${table}: ${error.message}`)
      return data ?? []
    },
  }
}

/** Reads sync_push(mutations, app_version)'s answer. */
export function toPushAnswer(data: unknown): PushAnswer {
  const d = (data ?? {}) as { results?: PushResult[]; update_required?: boolean; min_version?: string | null }
  return { results: d.results ?? [], updateRequired: d.update_required === true, minVersion: d.min_version ?? null }
}
