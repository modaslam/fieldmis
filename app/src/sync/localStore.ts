import { openLocalStore, type LocalStore } from './db'

let current: { userId: string; db: LocalStore } | null = null

/** The signed-in user's local store, opened once per user. */
export function localStoreFor(userId: string): LocalStore {
  if (current?.userId !== userId) {
    current?.db.close()
    current = { userId, db: openLocalStore(userId) }
  }
  return current.db
}
