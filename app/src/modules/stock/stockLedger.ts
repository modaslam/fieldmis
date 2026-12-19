import type { ItemRow } from './stockDay'
import { stockBalance, stockDaily, type MovementKind, type StockMovementRow } from './sums'

// The view model of the stock screens: the balances list, an item's ledger
// and the adjustment form. Pure functions over rows from the local store or
// from the server; no text here, the screens turn the kinds into words.

export interface CategoryRow { id: string; key: string; label: string; sort: number; deleted_at?: string | null }
export interface UomLabel { code: string; label: string }
export interface SettingRow {
  item_id: string
  place_id: string
  reorder_level: number | string | null
  deleted_at?: string | null
}
export interface PlaceNode { id: string; parent_id: string | null }

const milli = (qty: number | string): number => Math.round(Number(qty) * 1000)
const fromMilli = (m: number): number => m / 1000 + 0

/** A place, then each place above it. */
export function chainOf(placeId: string, places: readonly PlaceNode[]): string[] {
  const byId = new Map(places.map((p) => [p.id, p]))
  const out: string[] = []
  let cur: string | null = placeId
  while (cur && !out.includes(cur)) {
    out.push(cur)
    cur = byId.get(cur)?.parent_id ?? null
  }
  return out
}

/** The reorder level of an item: the nearest place in `chain` with a live, non-null value. Like item_setting(). */
export function reorderLevel(settings: readonly SettingRow[], itemId: string, chain: readonly string[]): number | null {
  for (const placeId of chain) {
    const s = settings.find((x) => x.item_id === itemId && x.place_id === placeId && !x.deleted_at && x.reorder_level !== null)
    if (s) return Number(s.reorder_level)
  }
  return null
}

export interface BalanceListRow {
  itemId: string
  name: string
  categoryId: string
  unit: string
  balance: number
  reorder: number | null
  negative: boolean
  /** Below the reorder level (not at it). */
  low: boolean
  /** Shown red: negative or low. */
  red: boolean
}

export interface BalanceListInput {
  items: readonly ItemRow[]
  categories: readonly CategoryRow[]
  uoms: readonly UomLabel[]
  movements: readonly StockMovementRow[]
  settings: readonly SettingRow[]
  places: readonly PlaceNode[]
  placeId: string
  /** Only this category; empty or missing for all. */
  categoryId?: string
}

/**
 * The balance of every item that has a live movement at the place, and of
 * every active item nobody has moved there whose reorder level is above zero
 * (at zero, so below the level and red), ordered by category and then name.
 */
export function balanceRows(input: BalanceListInput): BalanceListRow[] {
  const chain = chainOf(input.placeId, input.places)
  const sort = new Map(input.categories.map((c) => [c.id, c.sort]))
  const unitOf = new Map(input.uoms.map((u) => [u.code, u.label]))
  const itemById = new Map(input.items.map((i) => [i.id, i]))
  const balances = stockBalance(input.movements).filter((b) => b.place_id === input.placeId)
  const moved = new Set(balances.map((b) => b.item_id))
  for (const i of input.items) {
    if (moved.has(i.id) || !i.active || i.deleted_at) continue
    const level = reorderLevel(input.settings, i.id, chain)
    if (level !== null && level > 0) balances.push({ place_id: input.placeId, item_id: i.id, qty: 0 })
  }
  const rows: BalanceListRow[] = []
  for (const b of balances) {
    const item = itemById.get(b.item_id)
    if (!item || (input.categoryId && item.category_id !== input.categoryId)) continue
    const reorder = reorderLevel(input.settings, item.id, chain)
    const negative = b.qty < 0
    const low = reorder !== null && b.qty < reorder
    rows.push({
      itemId: item.id, name: item.name, categoryId: item.category_id,
      unit: unitOf.get(item.uom_code) ?? item.uom_code,
      balance: b.qty, reorder, negative, low, red: negative || low,
    })
  }
  return rows.sort((a, c) =>
    (sort.get(a.categoryId) ?? 0) - (sort.get(c.categoryId) ?? 0) || a.name.localeCompare(c.name) || a.itemId.localeCompare(c.itemId))
}

export interface LedgerEntry {
  id: string
  date: string
  kind: MovementKind
  /** Signed, as stored. */
  qty: number
  note: string | null
  /** The balance after this movement. */
  balance: number
}

export interface ItemLedger {
  /** Everything before `from`. */
  opening: number
  entries: LedgerEntry[]
  /** Everything up to and including `to`. */
  closing: number
}

// Within one day: stock coming in first, then what goes out.
const KIND_ORDER: readonly MovementKind[] = [
  'opening', 'transfer_in', 'receipt', 'adjustment', 'transfer_out', 'wastage', 'consumption',
]

/** An item's ledger at a place from `from` to `to`: opening, each live movement with its running balance, closing. */
export function itemLedger(
  movements: readonly (StockMovementRow & { note?: string | null })[],
  placeId: string,
  itemId: string,
  from: string,
  to: string,
): ItemLedger {
  // The opening and closing are stock_daily's, so the screen and the server's sums cannot disagree.
  const days = stockDaily(movements, placeId, from, to).filter((d) => d.item_id === itemId)
  if (days.length === 0) return { opening: 0, entries: [], closing: 0 }
  const opening = days[0].opening
  const inRange = movements
    .filter((m) => !m.deleted_at && m.place_id === placeId && m.item_id === itemId && m.movement_date >= from && m.movement_date <= to)
    .sort((a, b) =>
      a.movement_date.localeCompare(b.movement_date)
      || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
      || a.id.localeCompare(b.id))
  let running = milli(opening)
  const entries = inRange.map((m): LedgerEntry => {
    running += milli(m.qty)
    return { id: m.id, date: m.movement_date, kind: m.kind, qty: fromMilli(milli(m.qty)), note: m.note ?? null, balance: fromMilli(running) }
  })
  return { opening, entries, closing: days[days.length - 1].closing }
}

export interface AdjustmentForm {
  itemId: string
  kind: 'opening' | 'adjustment'
  date: string
  /** Typed text. An adjustment may be negative. */
  qty: string
  note: string
}

export type AdjustmentError = 'item' | 'date' | 'qty' | 'note'

export interface AdjustmentWrite {
  id: string
  place_id: string
  item_id: string
  movement_date: string
  kind: 'opening' | 'adjustment'
  qty: number
  note: string | null
}

export type AdjustmentResult = { ok: true; row: AdjustmentWrite } | { ok: false; error: AdjustmentError }

const QTY = /^-?\d+(\.\d{1,3})?$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * The movement row an "Opening stock / adjustment" form makes, or the first
 * thing wrong with it. Opening stock is not below zero, an adjustment is not
 * zero and carries a note saying why.
 */
export function adjustmentRow(
  form: AdjustmentForm,
  ctx: { placeId: string; today: string; id: string },
): AdjustmentResult {
  if (!form.itemId) return { ok: false, error: 'item' }
  if (!DAY.test(form.date) || form.date > ctx.today) return { ok: false, error: 'date' }
  const text = form.qty.trim()
  if (!QTY.test(text)) return { ok: false, error: 'qty' }
  const qty = Number(text)
  if (qty === 0 || (form.kind === 'opening' && qty < 0)) return { ok: false, error: 'qty' }
  const note = form.note.trim()
  if (form.kind === 'adjustment' && note === '') return { ok: false, error: 'note' }
  return {
    ok: true,
    row: {
      id: ctx.id, place_id: ctx.placeId, item_id: form.itemId, movement_date: form.date,
      kind: form.kind, qty, note: note === '' ? null : note,
    },
  }
}

/**
 * The quantity as adjustmentRow takes it, from the box and the add/remove
 * choice. "Remove" makes it negative whether or not a minus was typed; "add"
 * keeps what was typed, so a typed minus still removes.
 */
export function withDirection(typed: string, direction: 'add' | 'remove'): string {
  const text = typed.trim()
  return direction === 'remove' ? `-${text.replace(/^[-+]/, '')}` : text
}

const p2 = (n: number) => String(n).padStart(2, '0')

/** Today's date on this device, YYYY-MM-DD. */
export function todayLocal(now: Date = new Date()): string {
  return `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`
}

/** A day moved by `n` days, YYYY-MM-DD. */
export function shiftDay(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
