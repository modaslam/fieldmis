import Dexie from 'dexie'
import { indexedDbStore, type LocalStore } from './store'

export type { LocalStore } from './store'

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
  'menu_option',
  'daily_report',
  'count_line',
  'item_category',
  'item',
  'item_place_setting',
  'item_price',
  'vendor',
  'vendor_category',
  'stock_movement',
  'notification',
  'requisition',
  'requisition_line',
  'invoice',
  'invoice_line',
] as const
export type SyncedTable = (typeof SYNCED_TABLES)[number]

export interface SyncStateRow {
  table: string
  cursor: unknown
  pulled_at?: string
  pushed_at?: string
}

/** One local write waiting for the server (architecture section 5). */
export interface OutboxRecord {
  /** Local order: push sends oldest first. Set by the store. */
  seq?: number
  mutation_id: string
  table: SyncedTable
  op: 'upsert' | 'delete'
  /** The id and the columns this write set. */
  row: Record<string, unknown>
  /** The row's server version when the write was made; null for a new row. */
  base_version: number | null
  reason: string | null
  /** Device time, for display only. */
  created_at: string
  /** pending: not yet acknowledged. rejected: the server refused it; kept
   *  with the server's answer until the user discards it. */
  status: 'pending' | 'rejected'
  result?: PushResult
}

/** sync_push's answer for one mutation. */
export interface PushResult {
  mutation_id: string
  status: 'applied' | 'overwrote' | 'rejected'
  version?: number
  reason?: string
  detail?: string
}

export interface PermissionRow {
  permission: string
  place_id: string
}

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
  db.version(2).stores({
    outbox: '++seq, &mutation_id, status',
  })
  // The day's entry. `metric` is not a synced table (the server has no sync
  // columns on it): the entry screen keeps a copy, refreshed when online.
  db.version(3).stores({
    menu_option: 'id, place_id',
    daily_report: 'id, [place_id+report_date]',
    count_line: 'id, report_id',
    metric: 'key',
  })
  // Items, units, vendors and prices (data model section 4).
  db.version(4).stores({
    item_category: 'id, key',
    item: 'id, category_id',
    item_place_setting: 'id, [item_id+place_id], place_id',
    item_price: 'id, item_id, place_id',
    vendor: 'id, place_id',
    vendor_category: 'id, vendor_id, category_id',
  })
  // The stock ledger (data model section 4). Balances are sums over these rows.
  db.version(5).stores({
    stock_movement: 'id, [place_id+item_id], [place_id+movement_date], report_id',
  })
  // Key tables without sync columns, copied whole on each sync (keyTables.ts).
  // `metric` has its store since version 3.
  db.version(6).stores({
    place_type: 'key',
    uom: 'code',
    app_setting: 'key',
  })
  // The user's notifications (data model section 6), pulled by sync. The bell
  // counts the unread ones; the list is newest first.
  db.version(7).stores({
    notification: 'id, created_at, read_at',
  })
  // Requisitions and their lines (data model section 5).
  db.version(8).stores({
    requisition: 'id, [place_id+status], place_id',
    requisition_line: 'id, requisition_id',
  })
  // Invoices and their lines (data model section 5), and the photos waiting
  // to upload: one entry per invoice, keyed by the invoice id.
  db.version(9).stores({
    invoice: 'id, place_id',
    invoice_line: 'id, invoice_id',
    blob_queue: 'invoice_id',
  })
  return indexedDbStore(db)
}

export function isSyncedTable(name: string): name is SyncedTable {
  return (SYNCED_TABLES as readonly string[]).includes(name)
}
