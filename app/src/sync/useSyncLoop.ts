import { useEffect } from 'react'
import { supabase } from '../core/supabase'
import { createSyncController, type SyncController } from './controller'
import { localStoreFor } from './localStore'
import { onLocalWrite } from './outbox'
import { runSync } from './runSync'
import { supabaseSyncServer } from './supabaseServer'

let active: SyncController | null = null

/** Ask the running loop to sync now (after a discard, for example). */
export function syncNow(): void {
  active?.online()
}

/** Runs the sync loop while a user is signed in: on start, when the browser
 *  goes online, 2 seconds after a local write and every 5 minutes. */
export function useSyncLoop(userId: string | undefined): void {
  useEffect(() => {
    if (!userId) return
    const db = localStoreFor(userId)
    const server = supabaseSyncServer(supabase)
    const controller = createSyncController({
      run: () => runSync(db, server),
      onRun: (ok, err) => {
        if (!ok) console.warn('sync failed', err)
      },
    })
    active = controller
    const offWrite = onLocalWrite(() => controller.noteWrite())
    const onOnline = () => controller.online()
    window.addEventListener('online', onOnline)
    controller.start()
    return () => {
      window.removeEventListener('online', onOnline)
      offWrite()
      controller.stop()
      if (active === controller) active = null
    }
  }, [userId])
}
