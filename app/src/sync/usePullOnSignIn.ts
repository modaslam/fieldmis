import { useEffect } from 'react'
import { supabase } from '../core/supabase'
import { openLocalStore, type LocalStore } from './db'
import { unsentIds } from './outbox'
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
 *  signed in). Rows with a write still in the outbox are kept: the server may
 *  not have them yet. */
export function usePullOnSignIn(userId: string | undefined): void {
  useEffect(() => {
    if (!userId) return
    const db = localStoreFor(userId)
    const server = supabaseSyncServer(supabase)
    pull(db, server)
      .then(() => unsentIds(db))
      .then((unsent) => reconcile(db, server, { keep: (table) => unsent.get(table) ?? new Set<string>() }))
      .catch((err: unknown) => {
        // Offline or a server fault: the next run (T10's sync loop) retries.
        console.warn('pull failed', err)
      })
  }, [userId])
}
