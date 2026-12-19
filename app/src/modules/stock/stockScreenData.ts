import type { SupabaseClient } from '@supabase/supabase-js'
import type { LocalStore } from '../../sync/db'
import { write } from '../../sync/outbox'
import type { ItemRow } from './stockDay'
import type { AdjustmentWrite, CategoryRow, SettingRow, UomLabel } from './stockLedger'
import type { StockMovementRow } from '../../core/stockSums'

// What the stock screens read: the local store for the user's own place,
// the server for a manager looking at a place that is not theirs. Writes
// always go through write(), which queues them for sync_push.

export type LedgerMovement = StockMovementRow & { note?: string | null }

export interface StockData {
  items: ItemRow[]
  categories: CategoryRow[]
  uoms: UomLabel[]
  settings: SettingRow[]
  /** Every movement at the place. */
  movements: LedgerMovement[]
}

export async function readLocalStockData(db: LocalStore, placeId: string): Promise<StockData> {
  const [items, categories, uoms, settings, movements] = await Promise.all([
    db.table('item').toArray(),
    db.table('item_category').toArray(),
    db.table('uom').toArray(),
    db.table('item_place_setting').toArray(),
    db.table('stock_movement').where('[place_id+item_id]').between([placeId, ''], [placeId, '\uffff']).toArray(),
  ])
  return { items, categories, uoms, settings, movements }
}

const PAGE = 1000

async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1)
    if (error) throw error
    out.push(...(data ?? []))
    if ((data?.length ?? 0) < PAGE) return out
  }
}

/** The same rows from the server. Needs a connection. */
export async function readServerStockData(client: SupabaseClient, placeId: string): Promise<StockData> {
  const [items, categories, uoms, settings, movements] = await Promise.all([
    allRows<ItemRow>((a, b) => client.from('item').select('id, category_id, name, uom_code, active, deleted_at').is('deleted_at', null).order('id').range(a, b)),
    allRows<CategoryRow>((a, b) => client.from('item_category').select('id, key, label, sort, deleted_at').is('deleted_at', null).order('id').range(a, b)),
    allRows<UomLabel>((a, b) => client.from('uom').select('code, label').order('code').range(a, b)),
    allRows<SettingRow>((a, b) => client.from('item_place_setting').select('item_id, place_id, reorder_level, deleted_at').is('deleted_at', null).order('id').range(a, b)),
    allRows<LedgerMovement>((a, b) => client.from('stock_movement').select('id, place_id, item_id, movement_date, kind, qty, note, deleted_at')
      .eq('place_id', placeId).is('deleted_at', null).order('id').range(a, b)),
  ])
  return { items, categories, uoms, settings, movements }
}

/** Queues an opening stock or adjustment row for sync_push. */
export async function saveAdjustment(db: LocalStore, row: AdjustmentWrite): Promise<void> {
  await write(db, 'stock_movement', row as unknown as Record<string, unknown>)
}
