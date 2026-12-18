import Dexie from 'dexie'

// The local store (data model section 8). Stores mirror the synced tables
// with the same names and columns. Only the primary key and the fields
// screens look rows up by are indexed; every other column is still stored.
//
// One database per signed-in user, so a second user on the same phone never
// sees the first one's rows.

/** Synced tables this app version keeps, in the server's names. */
export const SYNCED_TABLES = [
  'place',
  'place_link',
  'place_target',
  'calendar_exception',
  'profile',
  'assignment',
] as const
export type SyncedTable = (typeof SYNCED_TABLES)[number]

export interface SyncStateRow {
  table: string
  cursor: unknown
  pulled_at: string
}

export interface PermissionRow {
  permission: string
  place_id: string
}

export type LocalStore = Dexie

export function openLocalStore(userId: string): LocalStore {
  const db = new Dexie(`fieldmis-${userId}`)
  db.version(1).stores({
    place: 'id, parent_id, type_key',
    place_link: 'id, from_place_id, to_place_id',
    place_target: 'id, place_id',
    calendar_exception: 'id, place_id, day',
    profile: 'id',
    assignment: 'id, user_id, place_id',
    sync_state: 'table',
    my_permissions: '[permission+place_id], place_id',
  })
  return db
}

export function isSyncedTable(name: string): name is SyncedTable {
  return (SYNCED_TABLES as readonly string[]).includes(name)
}
