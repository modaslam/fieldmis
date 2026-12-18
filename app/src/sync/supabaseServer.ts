import type { SupabaseClient } from '@supabase/supabase-js'
import type { PullResponse, PullServer } from './pull'

/** The PullServer backed by the Supabase API. */
export function supabasePullServer(client: SupabaseClient): PullServer {
  return {
    async syncPull(cursors, limit) {
      const { data, error } = await client.rpc('sync_pull', { p_cursors: cursors, p_limit: limit })
      if (error) throw new Error(`sync_pull: ${error.message}`)
      return data as PullResponse
    },
    async myPermissions() {
      const { data, error } = await client.from('my_permissions').select('permission, place_id')
      if (error) throw new Error(`my_permissions: ${error.message}`)
      return data ?? []
    },
  }
}
