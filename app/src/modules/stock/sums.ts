// Stock sums over local stock_movement rows: the same answers as the
// server's stock_balance view and stock_daily and stock_usage functions
// (data model section 4). Both are tested on supabase/tests/fixtures/stock-ledger.json.
//
// No balance is stored: every figure is a sum of live movements. Quantities
// are numeric(14,3) on the server; here they are added as whole thousandths
// so that 0.1 + 0.2 is 0.3.

export type MovementKind =
  | 'opening'
  | 'receipt'
  | 'consumption'
  | 'adjustment'
  | 'wastage'
  | 'transfer_in'
  | 'transfer_out'

/** The columns of a local stock_movement row the sums use. */
export interface StockMovementRow {
  id: string
  place_id: string
  item_id: string
  /** The day at the place, YYYY-MM-DD. */
  movement_date: string
  kind: MovementKind
  /** Signed: consumption, wastage and transfer_out are negative. */
  qty: number | string
  deleted_at?: string | null
}

export interface BalanceRow {
  place_id: string
  item_id: string
  qty: number
}

export interface DailyRow {
  item_id: string
  day: string
  /** Sum of everything before the day. */
  opening: number
  /** Receipts that day. */
  received: number
  /** Consumption that day, as a positive amount. */
  consumed: number
  /** Every other kind that day, signed. */
  other: number
  /** opening + received - consumed + other */
  closing: number
}

export type Grain = 'day' | 'week' | 'month' | 'quarter' | 'year'

export interface UsageRow {
  place_id: string
  item_id: string
  /** First day of the period. Weeks start on Monday. */
  period: string
  /** Consumption, as a positive amount. */
  qty: number
}

const GRAINS: readonly Grain[] = ['day', 'week', 'month', 'quarter', 'year']

function milli(qty: number | string): number {
  return Math.round(Number(qty) * 1000)
}

function fromMilli(m: number): number {
  return m / 1000 + 0 // + 0 turns -0 into 0
}

function live(movements: readonly StockMovementRow[]): StockMovementRow[] {
  return movements.filter((m) => !m.deleted_at)
}

/** Balance per place and item: the sum of live movements. Like the stock_balance view. */
export function stockBalance(movements: readonly StockMovementRow[]): BalanceRow[] {
  const sums = new Map<string, BalanceRow & { m: number }>()
  for (const mv of live(movements)) {
    const key = `${mv.place_id}|${mv.item_id}`
    const row = sums.get(key) ?? { place_id: mv.place_id, item_id: mv.item_id, qty: 0, m: 0 }
    row.m += milli(mv.qty)
    sums.set(key, row)
  }
  return [...sums.values()].map(({ m, ...row }) => ({ ...row, qty: fromMilli(m) }))
}

/**
 * Per item and day at one place, every day from `from` to `to`, for the items
 * with a live movement there on or before `to`. Like stock_daily(p_place, p_from, p_to).
 */
export function stockDaily(
  movements: readonly StockMovementRow[],
  placeId: string,
  from: string,
  to: string,
): DailyRow[] {
  const mine = live(movements).filter((m) => m.place_id === placeId && m.movement_date <= to)
  const items = [...new Set(mine.map((m) => m.item_id))].sort()
  const days: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d)

  const out: DailyRow[] = []
  for (const item of items) {
    const rows = mine.filter((m) => m.item_id === item)
    let opening = rows.filter((m) => m.movement_date < from).reduce((s, m) => s + milli(m.qty), 0)
    for (const day of days) {
      let received = 0
      let consumed = 0
      let other = 0
      for (const m of rows) {
        if (m.movement_date !== day) continue
        if (m.kind === 'receipt') received += milli(m.qty)
        else if (m.kind === 'consumption') consumed -= milli(m.qty)
        else other += milli(m.qty)
      }
      const closing = opening + received - consumed + other
      out.push({
        item_id: item,
        day,
        opening: fromMilli(opening),
        received: fromMilli(received),
        consumed: fromMilli(consumed),
        other: fromMilli(other),
        closing: fromMilli(closing),
      })
      opening = closing
    }
  }
  return out
}

/**
 * Consumption per place, item and period from `from` to `to`, as a positive
 * amount. Periods with none are left out. Like stock_usage(p_places, p_from,
 * p_to, p_grain), except that the server also takes the places beneath each
 * of p_places: here the caller passes the stock-holding places themselves.
 */
export function stockUsage(
  movements: readonly StockMovementRow[],
  placeIds: readonly string[],
  from: string,
  to: string,
  grain: Grain,
): UsageRow[] {
  if (!GRAINS.includes(grain)) throw new Error(`stockUsage: unknown grain ${String(grain)}`)
  const places = new Set(placeIds)
  const sums = new Map<string, UsageRow & { m: number }>()
  for (const mv of live(movements)) {
    if (mv.kind !== 'consumption' || !places.has(mv.place_id)) continue
    if (mv.movement_date < from || mv.movement_date > to) continue
    const period = periodStart(mv.movement_date, grain)
    const key = `${mv.place_id}|${mv.item_id}|${period}`
    const row = sums.get(key) ?? { place_id: mv.place_id, item_id: mv.item_id, period, qty: 0, m: 0 }
    row.m -= milli(mv.qty)
    sums.set(key, row)
  }
  return [...sums.values()]
    .map(({ m, ...row }) => ({ ...row, qty: fromMilli(m) }))
    .sort((a, b) =>
      a.place_id === b.place_id
        ? a.item_id === b.item_id
          ? a.period.localeCompare(b.period)
          : a.item_id.localeCompare(b.item_id)
        : a.place_id.localeCompare(b.place_id),
    )
}

/** The first day of the period a day falls in, as Postgres date_trunc gives it. */
export function periodStart(day: string, grain: Grain): string {
  const [y, m] = day.split('-').map(Number)
  switch (grain) {
    case 'day':
      return day
    case 'week': {
      const dow = new Date(`${day}T00:00:00Z`).getUTCDay() // 0 Sunday
      return addDays(day, -((dow + 6) % 7))
    }
    case 'month':
      return `${y}-${pad(m)}-01`
    case 'quarter':
      return `${y}-${pad(Math.floor((m - 1) / 3) * 3 + 1)}-01`
    case 'year':
      return `${y}-01-01`
  }
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}
