import { stockBalance, type StockMovementRow } from '../../core/stockSums'

// The stock part of the day's entry (data model section 4): what was used and
// what was received on one day at one place, as a form and as stock_movement
// rows. Pure functions; the reads and writes are in stockStore.ts.
//
// Used today:     one consumption row per item (qty negative).
// Received today: any number of receipt rows (qty positive), each with a
//                 vendor and an optional unit cost.

export interface ItemRow {
  id: string
  category_id: string
  name: string
  uom_code: string
  active: boolean
  deleted_at?: string | null
}

export interface VendorRow {
  id: string
  place_id: string
  name: string
  active: boolean
  deleted_at?: string | null
}

export interface VendorCategoryRow {
  vendor_id: string
  category_id: string
  deleted_at?: string | null
}

/** A local stock_movement row, with the columns the day's screen writes. */
export interface DayMovementRow extends StockMovementRow {
  report_id?: string | null
  vendor_id?: string | null
  unit_cost?: number | string | null
}

export interface ReceiptForm {
  /** Kept when the row is stored, so editing it changes the same movement. */
  id: string
  itemId: string
  qty: string
  /** The vendor as the name typed or picked; empty for none. */
  vendor: string
  unitCost: string
}

export interface StockForm {
  /** Item id to the quantity used, as typed. */
  used: Record<string, string>
  receipts: ReceiptForm[]
}

export const RECENT_DAYS = 14

// ---- numbers ----

const QTY = /^\d{1,11}(\.\d{1,3})?$/
const COST = /^\d{1,12}(\.\d{1,2})?$/

export function isValidQty(text: string): boolean {
  const t = text.trim()
  return t === '' || QTY.test(t)
}

export function isValidCost(text: string): boolean {
  const t = text.trim()
  return t === '' || COST.test(t)
}

/** The quantity typed, or null when empty or zero. */
export function parseQty(text: string): number | null {
  const t = text.trim()
  if (!QTY.test(t)) return null
  const n = Number(t)
  return n > 0 ? n : null
}

const milli = (n: number | string) => Math.round(Number(n) * 1000)
const fromMilli = (m: number) => m / 1000 + 0

function blankReceipt(r: ReceiptForm): boolean {
  return r.itemId === '' && r.qty.trim() === '' && r.vendor.trim() === '' && r.unitCost.trim() === ''
}

export function receiptValid(r: ReceiptForm): boolean {
  if (blankReceipt(r)) return true
  return r.itemId !== '' && parseQty(r.qty) !== null && isValidCost(r.unitCost)
}

export function isValidStock(form: StockForm): boolean {
  return Object.values(form.used).every(isValidQty) && form.receipts.every(receiptValid)
}

// ---- reading the store into a form ----

const live = <T extends { deleted_at?: string | null }>(rows: readonly T[]) => rows.filter((r) => !r.deleted_at)

/** The consumption and receipt rows the day's screen owns: this place, this day, linked to this report. */
export function dayRows(movements: readonly DayMovementRow[], placeId: string, day: string, reportId: string | null): DayMovementRow[] {
  if (!reportId) return []
  return live(movements).filter((m) =>
    m.place_id === placeId && m.movement_date === day && m.report_id === reportId
    && (m.kind === 'consumption' || m.kind === 'receipt'))
}

export function formFromRows(rows: readonly DayMovementRow[], vendors: readonly VendorRow[]): StockForm {
  const names = new Map(vendors.map((v) => [v.id, v.name]))
  const used: Record<string, string> = {}
  const receipts: ReceiptForm[] = []
  for (const m of rows) {
    if (m.kind === 'consumption') used[m.item_id] = String(-Number(m.qty))
    else receipts.push({
      id: m.id,
      itemId: m.item_id,
      qty: String(Number(m.qty)),
      vendor: m.vendor_id ? (names.get(m.vendor_id) ?? '') : '',
      unitCost: m.unit_cost == null ? '' : String(Number(m.unit_cost)),
    })
  }
  return { used, receipts }
}

// ---- balances ----

/**
 * The balance of an item at the end of `day`: every live movement up to the
 * day, except the rows this form owns, plus what the form says. Like
 * stock_balance on the server when the day is the last one with movements.
 */
export function balanceAfter(
  movements: readonly DayMovementRow[],
  placeId: string,
  itemId: string,
  day: string,
  owned: readonly DayMovementRow[],
  form: StockForm,
): number {
  const ownedIds = new Set(owned.map((m) => m.id))
  const others = movements.filter((m) =>
    m.place_id === placeId && m.item_id === itemId && m.movement_date <= day && !ownedIds.has(m.id))
  const base = stockBalance(others).reduce((s, b) => s + milli(b.qty), 0)
  const used = parseQty(form.used[itemId] ?? '') ?? 0
  const received = form.receipts
    .filter((r) => r.itemId === itemId)
    .reduce((s, r) => s + milli(parseQty(r.qty) ?? 0), 0)
  return fromMilli(base - milli(used) + received)
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * The items to list first: those with stock at the place at the end of the
 * day (balance above zero) or used in the 14 days up to it. By name.
 */
export function suggestedItems(
  items: readonly ItemRow[],
  movements: readonly DayMovementRow[],
  placeId: string,
  day: string,
): ItemRow[] {
  const mine = live(movements).filter((m) => m.place_id === placeId && m.movement_date <= day)
  const inStock = new Set(stockBalance(mine).filter((b) => b.qty > 0).map((b) => b.item_id))
  const from = addDays(day, -RECENT_DAYS)
  const used = new Set(mine.filter((m) => m.kind === 'consumption' && m.movement_date >= from).map((m) => m.item_id))
  return activeItems(items).filter((i) => inStock.has(i.id) || used.has(i.id))
}

export function activeItems(items: readonly ItemRow[]): ItemRow[] {
  return live(items).filter((i) => i.active).sort((a, b) => a.name.localeCompare(b.name))
}

/** Items matching a search, leaving out those already listed. */
export function searchItems(items: readonly ItemRow[], query: string, exclude: ReadonlySet<string>, limit = 20): ItemRow[] {
  const q = query.trim().toLowerCase()
  if (q === '') return []
  return activeItems(items).filter((i) => !exclude.has(i.id) && i.name.toLowerCase().includes(q)).slice(0, limit)
}

/**
 * The vendors to offer for an item's category: active vendors that supply
 * the category or have no categories listed, and every vendor awaiting review
 * (so one typed on another day can be picked again).
 */
export function vendorChoices(
  vendors: readonly VendorRow[],
  links: readonly VendorCategoryRow[],
  categoryId: string | null,
): VendorRow[] {
  const byVendor = new Map<string, Set<string>>()
  for (const l of live(links)) byVendor.set(l.vendor_id, (byVendor.get(l.vendor_id) ?? new Set()).add(l.category_id))
  return live(vendors)
    .filter((v) => {
      if (!v.active) return true
      const cats = byVendor.get(v.id)
      return !cats || categoryId === null || cats.has(categoryId)
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

// ---- the form as rows ----

export interface MovementWrite {
  id: string
  place_id: string
  item_id: string
  movement_date: string
  kind: 'consumption' | 'receipt'
  qty: number
  report_id: string
  vendor_id: string | null
  unit_cost: number | null
}

export interface VendorWrite { id: string; place_id: string; name: string; active: false }

export interface StockPlan {
  /** Vendors to create first, awaiting review. */
  vendors: VendorWrite[]
  /** Movements to create or change. */
  movements: MovementWrite[]
  /** Stored movements the form no longer has. */
  removed: string[]
}

/**
 * What to write so the store matches the form. A typed vendor name that
 * matches a vendor (any case) uses it; otherwise a new vendor is made at
 * `vendorPlaceId` and left inactive for an admin to review. A stored receipt
 * whose vendor name was not edited keeps its vendor. Rows already as the form
 * says are left out.
 */
export function formToPlan(
  placeId: string,
  day: string,
  reportId: string,
  form: StockForm,
  stored: readonly DayMovementRow[],
  vendors: readonly VendorRow[],
  vendorPlaceId: string,
  newId: () => string = () => crypto.randomUUID(),
): StockPlan {
  const byName = new Map(live(vendors).map((v) => [v.name.trim().toLowerCase(), v.id]))
  const fresh: VendorWrite[] = []
  const vendorFor = (typed: string): string | null => {
    const name = typed.trim()
    if (name === '') return null
    const key = name.toLowerCase()
    let id = byName.get(key)
    if (!id) {
      id = newId()
      byName.set(key, id)
      fresh.push({ id, place_id: vendorPlaceId, name, active: false })
    }
    return id
  }
  // A stored receipt keeps its vendor while the name shown for it is not
  // edited, even when the vendor has since been rejected (deleted) or is
  // missing from the device, where formFromRows shows it blank. Otherwise any
  // save of the day would re-create a rejected vendor or drop the receipt's.
  const anyName = new Map(vendors.map((v) => [v.id, v.name.trim().toLowerCase()]))
  const vendorTextUnchanged = (vendorId: string, typed: string): boolean =>
    (anyName.get(vendorId) ?? '') === typed.trim().toLowerCase()

  const old = new Map(stored.map((m) => [m.id, m]))
  const keep = new Set<string>()
  const movements: MovementWrite[] = []
  const oldConsumption = new Map(stored.filter((m) => m.kind === 'consumption').map((m) => [m.item_id, m]))

  for (const [itemId, text] of Object.entries(form.used)) {
    const n = parseQty(text)
    const prev = oldConsumption.get(itemId)
    if (n === null) continue
    const id = prev?.id ?? newId()
    keep.add(id)
    if (prev && milli(prev.qty) === -milli(n)) continue
    movements.push({
      id, place_id: placeId, item_id: itemId, movement_date: day, kind: 'consumption',
      qty: -n, report_id: reportId, vendor_id: null, unit_cost: null,
    })
  }

  for (const r of form.receipts) {
    const n = parseQty(r.qty)
    if (blankReceipt(r) || !r.itemId || n === null) continue
    const prev = old.get(r.id)
    keep.add(r.id)
    const vendorId = prev?.vendor_id && vendorTextUnchanged(prev.vendor_id, r.vendor) ? prev.vendor_id : vendorFor(r.vendor)
    const cost = r.unitCost.trim() === '' ? null : Number(r.unitCost)
    if (prev && prev.kind === 'receipt' && milli(prev.qty) === milli(n) && prev.item_id === r.itemId
      && (prev.vendor_id ?? null) === vendorId
      && (prev.unit_cost == null ? null : Number(prev.unit_cost)) === cost) continue
    movements.push({
      id: r.id, place_id: placeId, item_id: r.itemId, movement_date: day, kind: 'receipt',
      qty: n, report_id: reportId, vendor_id: vendorId, unit_cost: cost,
    })
  }

  const removed = stored.filter((m) => !keep.has(m.id)).map((m) => m.id)
  return { vendors: fresh, movements, removed }
}
