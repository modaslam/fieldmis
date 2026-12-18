import { liveQuery } from 'dexie'
import { useEffect, useState } from 'react'
import type { LocalStore, OutboxRecord } from './db'
import { LAST_PUSH } from './push'

export interface SyncStatus {
  /** Writes waiting for the server. */
  unsent: number
  /** Writes the server refused. */
  rejected: number
  /** When the last push finished, ISO time. */
  lastSent: string | null
  offline: boolean
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])
  return online
}

/** Live status of the outbox, for the always-visible status element. */
export function useSyncStatus(db: LocalStore | null): SyncStatus {
  const online = useOnline()
  const [counts, setCounts] = useState({ unsent: 0, rejected: 0, lastSent: null as string | null })
  useEffect(() => {
    if (!db) return
    const sub = liveQuery(async () => {
      const records = (await db.table('outbox').toArray()) as OutboxRecord[]
      const last = (await db.table('sync_state').get(LAST_PUSH)) as { pushed_at?: string } | undefined
      return {
        unsent: records.filter((r) => r.status === 'pending').length,
        rejected: records.filter((r) => r.status === 'rejected').length,
        lastSent: last?.pushed_at ?? null,
      }
    }).subscribe({ next: setCounts, error: (e) => console.warn('status', e) })
    return () => sub.unsubscribe()
  }, [db])
  return { ...counts, offline: !online }
}

/** Live list of refused writes. */
export function useRejected(db: LocalStore | null, load: (db: LocalStore) => Promise<OutboxRecord[]>): OutboxRecord[] {
  const [rows, setRows] = useState<OutboxRecord[]>([])
  useEffect(() => {
    if (!db) return
    const sub = liveQuery(() => load(db)).subscribe({ next: setRows, error: (e) => console.warn('rejected', e) })
    return () => sub.unsubscribe()
  }, [db, load])
  return rows
}
