import { watchQuery } from './store'
import { useEffect, useState } from 'react'
import type { LocalStore, OutboxRecord } from './db'
import { LAST_PUSH, readUpdateRequired } from './push'

export interface SyncStatus {
  /** Writes waiting for the server. */
  unsent: number
  /** Writes the server refused. */
  rejected: number
  /** When the last push finished, ISO time. */
  lastSent: string | null
  offline: boolean
  /** Set while the server says this app version is too old (version check). */
  updateRequired: { minVersion: string | null } | null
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
  const [counts, setCounts] = useState({
    unsent: 0, rejected: 0, lastSent: null as string | null, updateRequired: null as SyncStatus['updateRequired'],
  })
  useEffect(() => {
    if (!db) return
    return watchQuery(async () => {
      const records = (await db.table('outbox').toArray()) as OutboxRecord[]
      const last = (await db.table('sync_state').get(LAST_PUSH)) as { pushed_at?: string } | undefined
      return {
        unsent: records.filter((r) => r.status === 'pending').length,
        rejected: records.filter((r) => r.status === 'rejected').length,
        lastSent: last?.pushed_at ?? null,
        updateRequired: await readUpdateRequired(db),
      }
    }, setCounts, (e) => console.warn('status', e))
  }, [db])
  return { ...counts, offline: !online }
}

/** Live list of refused writes. */
export function useRejected(db: LocalStore | null, load: (db: LocalStore) => Promise<OutboxRecord[]>): OutboxRecord[] {
  const [rows, setRows] = useState<OutboxRecord[]>([])
  useEffect(() => {
    if (!db) return
    return watchQuery(() => load(db), setRows, (e) => console.warn('rejected', e))
  }, [db, load])
  return rows
}
