import { useEffect } from 'react'
import { supabase } from '../core/supabase'
import { openLocalStore, type LocalStore } from './db'
import { pull } from './pull'
import { supabasePullServer } from './supabaseServer'

let current: { userId: string; db: LocalStore } | null = null

/** The signed-in user's local store, opened once per user. */
export function localStoreFor(userId: string): LocalStore {
  if (current?.userId !== userId) {
    current?.db.close()
    current = { userId, db: openLocalStore(userId) }
  }
  return current.db
}

/** Pulls once when a user signs in (or the app starts signed in). */
export function usePullOnSignIn(userId: string | undefined): void {
  useEffect(() => {
    if (!userId) return
    pull(localStoreFor(userId), supabasePullServer(supabase)).catch((err: unknown) => {
      // Offline or a server fault: the next run (T10's sync loop) retries.
      console.warn('pull failed', err)
    })
  }, [userId])
}
