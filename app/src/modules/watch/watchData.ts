// Mapping from what the report functions return to what the dashboard draws.
// No place or role words here: names come from the places and items read.

export interface SummaryRow { period: string; group_id: string | null; value: number | string }
export interface TargetRow { school_id: string; class_id: string | null; served: number | string; target: number | string | null }
export interface CalendarRow { place_id: string; day: string; state: string }
export interface UsageRow { place_id: string; item_id: string; period: string; qty: number | string }
export interface BalanceRow { place_id: string; item_id: string; qty: number | string }

export interface Point { x: string; y: number }
export interface Bar { id: string; label: string; value: number }

const num = (v: number | string | null | undefined): number => (v == null ? 0 : Number(v))

/** Total over all periods and groups. */
export function total(rows: SummaryRow[]): number {
  return rows.reduce((s, r) => s + num(r.value), 0)
}

/** One point per period, groups added together, oldest first. */
export function timeSeries(rows: SummaryRow[]): Point[] {
  const byPeriod = new Map<string, number>()
  for (const r of rows) byPeriod.set(r.period, (byPeriod.get(r.period) ?? 0) + num(r.value))
  return [...byPeriod.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([x, y]) => ({ x, y }))
}

function topBars(totals: Map<string, number>, label: (id: string) => string, limit: number): Bar[] {
  return [...totals.entries()]
    .map(([id, value]) => ({ id, label: label(id), value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
    .slice(0, limit)
}

/** One bar per group over the whole range, largest first. */
export function barsByGroup(rows: SummaryRow[], label: (id: string) => string, limit = 12): Bar[] {
  const totals = new Map<string, number>()
  for (const r of rows) {
    if (!r.group_id) continue
    totals.set(r.group_id, (totals.get(r.group_id) ?? 0) + num(r.value))
  }
  return topBars(totals, label, limit)
}

/** Stock used per item over the range, largest first. */
export function usageByItem(rows: UsageRow[], label: (id: string) => string, limit = 12): Bar[] {
  const totals = new Map<string, number>()
  for (const r of rows) totals.set(r.item_id, (totals.get(r.item_id) ?? 0) + num(r.qty))
  return topBars(totals, label, limit)
}

/** Served as a percentage of enrolment: the top-level rows added up. Null with no target. */
export function percentOfEnrolment(rows: TargetRow[]): number | null {
  let served = 0
  let target = 0
  for (const r of rows) {
    if (r.class_id !== null) continue
    served += num(r.served)
    target += num(r.target)
  }
  return target > 0 ? Math.round((1000 * served) / target) / 10 : null
}

/** Reporting places with a report in, out of those expected to have one, on `day`. */
export function reportedTile(rows: CalendarRow[], day: string): { entered: number; expected: number } {
  let entered = 0
  let missing = 0
  for (const r of rows) {
    if (r.day !== day) continue
    if (r.state === 'entered') entered++
    else if (r.state === 'missing') missing++
  }
  return { entered, expected: entered + missing }
}

/** Balances for the table: named, positive and negative alike, sorted by place then item. */
export interface BalanceLine { place: string; item: string; qty: number }
export function balanceLines(
  rows: BalanceRow[], placeName: (id: string) => string, itemName: (id: string) => string,
): BalanceLine[] {
  return rows
    .map((r) => ({ place: placeName(r.place_id), item: itemName(r.item_id), qty: num(r.qty) }))
    .sort((a, b) => a.place.localeCompare(b.place) || a.item.localeCompare(b.item))
}

/**
 * The place and every place under it, by parent links among `places`.
 * Alerts sit at the place they are about, at any level, so a
 * filter on a higher place must cover everything beneath it.
 */
export function placesAtOrBeneath(places: { id: string; parent_id: string | null }[], rootId: string): string[] {
  const children = new Map<string, string[]>()
  for (const p of places) {
    if (p.parent_id) children.set(p.parent_id, [...(children.get(p.parent_id) ?? []), p.id])
  }
  const out: string[] = []
  const seen = new Set<string>()
  const stack = [rootId]
  while (stack.length > 0) {
    const id = stack.pop() as string
    if (seen.has(id)) continue
    seen.add(id)
    out.push(id)
    stack.push(...(children.get(id) ?? []))
  }
  return out
}
