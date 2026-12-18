import type { LocalStore } from '../../sync/db'
import { write } from '../../sync/outbox'
import type {
  DayMovementRow, ItemRow, StockPlan, VendorCategoryRow, VendorRow,
} from './stockDay'

// The stock part of the day's screen: reads and writes on the local store
// only. Writes go through write(), which queues them for sync_push.

export interface UomRow { code: string; label: string }

export interface StockInputs {
  items: ItemRow[]
  uoms: UomRow[]
  vendors: VendorRow[]
  vendorCategories: VendorCategoryRow[]
  /** Every movement the device holds for the place. */
  movements: DayMovementRow[]
  /** The place above the one that holds stock: where a new vendor goes. */
  vendorPlaceId: string | null
}

export async function readStockInputs(db: LocalStore, placeId: string): Promise<StockInputs> {
  const [items, uoms, vendors, vendorCategories, movements, place] = await Promise.all([
    db.table('item').toArray(),
    db.table('uom').toArray(),
    db.table('vendor').toArray(),
    db.table('vendor_category').toArray(),
    db.table('stock_movement').where('[place_id+item_id]').between([placeId, ''], [placeId, '\uffff']).toArray(),
    db.table('place').get(placeId),
  ])
  return {
    items, uoms, vendors, vendorCategories, movements,
    vendorPlaceId: (place as { parent_id: string | null } | undefined)?.parent_id ?? null,
  }
}

/**
 * Writes a plan. New vendors go first and the movements after them, so the
 * server meets each vendor before the receipt that names it. A change to a
 * submitted day carries `reason`.
 */
export async function saveStock(db: LocalStore, plan: StockPlan, reason?: string): Promise<void> {
  const opts = reason ? { reason } : {}
  for (const v of plan.vendors) await write(db, 'vendor', v as unknown as Record<string, unknown>)
  for (const m of plan.movements) await write(db, 'stock_movement', m as unknown as Record<string, unknown>, opts)
  for (const id of plan.removed) await write(db, 'stock_movement', { id }, { ...opts, op: 'delete' })
}
