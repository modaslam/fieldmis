import type { SupabaseClient } from '@supabase/supabase-js'
import { APP_VERSION } from './appVersion'
import type { LocalStore, PushResult } from './db'
import { localStoreFor } from './localStore'
import { recordUpdateRequired } from './push'
import { toPushAnswer } from './supabaseServer'

// The push of the online-only screens (admin): the mutations go straight to
// sync_push, not through the outbox. It is the same version-aware call the
// outbox push makes, so these writes take part in the version check too: the
// server's answer is stored and the blocking screen shows when it asks for a
// newer app. The mutations are applied either way.

export interface OnlineMutation {
  mutation_id: string
  table: string
  op: 'upsert' | 'delete'
  row: Record<string, unknown>
}

export interface PushOnlineOptions {
  appVersion?: string
  /** The signed-in user's local store, where the version answer is kept. */
  storeFor?: (userId: string) => LocalStore
}

/** One result per mutation, in order; null when the server could not be reached. */
export async function pushOnline(
  client: SupabaseClient,
  mutations: OnlineMutation[],
  opts: PushOnlineOptions = {},
): Promise<PushResult[] | null> {
  const { data, error } = await client.rpc('sync_push', {
    p_mutations: mutations,
    p_app_version: opts.appVersion ?? APP_VERSION,
  })
  if (error || !data) return null
  const answer = toPushAnswer(data)
  // getSession reads the stored session: no request is made.
  const userId = (await client.auth.getSession()).data.session?.user.id
  if (userId) await recordUpdateRequired((opts.storeFor ?? localStoreFor)(userId), answer)
  return answer.results
}
