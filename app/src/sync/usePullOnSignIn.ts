import { useEffect } from 'react'
import { supabase } from '../core/supabase'
import { openLocalStore, type LocalStore } from './db'
import { pull } from './pull'
import { reconcile } from './reconcile'
import { supabaseSyncServer } from './supabaseServer'

let current: { userId: string; db: LocalStore } | null = null

/** The signed-in user's local store, opened once per user. */
export function localStoreFor(userId: string): LocalStore {
  if (current?.userId !== userId) {
    current?.db.close()
    current = { userId, db: openLocalStore(userId) }
  }
  return current.db
}

/** Pulls, then reconciles reach, once when a user signs in (or the app starts
 *  signed in). There is no outbox yet, so nothing needs keeping: T09 passes
 *  its unsent ids to reconcile as `keep`. */
export function usePullOnSignIn(userId: string | undefined): void {
  useEffect(() => {
    if (!userId) return
    const db = localStoreFor(userId)
    const server = supabaseSyncServer(supabase)
    pull(db, server).then(() => reconcile(db, server)).catch((err: unknown) => {
      // Offline or a server fault: the next run (T10's sync loop) retries.
      console.warn('pull failed', err)
    })
  }, [userId])
}
