// Mapping from what the report functions return to what the dashboard draws.
// No place or role words here: names come from the places and items read.

export interface SummaryRow { period: string; group_id: string | null; value: number | string }
export interface TargetRow { top_id: string; place_id: string | null; served: number | string; target: number | string | null }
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

/** Served as a percentage of the target: the top-level rows added up. Null with no target. */
export function percentOfTarget(rows: TargetRow[]): number | null {
  let served = 0
  let target = 0
  for (const r of rows) {
    if (r.place_id !== null) continue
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

/** One place in the ranked list: served against its target over the range. */
export interface RankLine { id: string; label: string; served: number; target: number; share: number | null }

const shareOf = (served: number, target: number) => (target > 0 ? Math.round((1000 * served) / target) / 10 : null)

/**
 * The top counted places (the rows with place_id null), highest share of their
 * target first; places without a target after them, by served. The total adds
 * up every row shown.
 */
export function rankByShare(rows: TargetRow[], label: (id: string) => string): { lines: RankLine[]; total: Omit<RankLine, 'id' | 'label'> } {
  const lines = rows
    .filter((r) => r.place_id === null)
    .map((r) => ({ id: r.top_id, label: label(r.top_id), served: num(r.served), target: num(r.target), share: shareOf(num(r.served), num(r.target)) }))
    .sort((a, b) => (b.share ?? -1) - (a.share ?? -1) || b.served - a.served || a.label.localeCompare(b.label))
  const served = lines.reduce((s, l) => s + l.served, 0)
  const target = lines.reduce((s, l) => s + l.target, 0)
  return { lines, total: { served, target, share: shareOf(served, target) } }
}

/**
 * A line is marked low when its share is more than `gap` points under the
 * share of all the lines together: the list points at the places pulling the
 * total down, with no threshold to configure.
 */
export function isLow(line: { share: number | null }, totalShare: number | null, gap = 5): boolean {
  return line.share !== null && totalShare !== null && line.share < totalShare - gap
}

/** How many reporting places were missing, per period (`periodOf` maps a day to its period). */
export function missingByPeriod(rows: CalendarRow[], periodOf: (day: string) => string): Map<string, number> {
  const out = new Map<string, number>()
  for (const r of rows) if (r.state === 'missing') out.set(periodOf(r.day), (out.get(periodOf(r.day)) ?? 0) + 1)
  return out
}

/** A point of the served chart: served, the target over the same days, and missing reports. */
export interface ServedPoint { x: string; served: number; target: number | null; missing: number }

/**
 * The served series with its comparison and missing reports. A period with
 * missing reports and nothing served still gets a point, at zero, so the gap
 * shows on the line.
 */
export function servedPoints(series: Point[], targets: Map<string, number | null>, missing: Map<string, number>): ServedPoint[] {
  const xs = new Set([...series.map((p) => p.x), ...missing.keys()])
  const served = new Map(series.map((p) => [p.x, p.y]))
  return [...xs].sort().map((x) => ({ x, served: served.get(x) ?? 0, target: targets.get(x) ?? null, missing: missing.get(x) ?? 0 }))
}

/** A line of the dashboard's stock table: balance now and use over the range, per place and item. */
export interface StockLine { key: string; place: string; item: string; unit: string; qty: number; used: number }
export function stockLines(
  balances: BalanceRow[], usage: UsageRow[],
  placeName: (id: string) => string, itemName: (id: string) => string, unit: (itemId: string) => string,
): StockLine[] {
  const lines = new Map<string, StockLine>()
  const line = (placeId: string, itemId: string) => {
    const key = `${placeId}|${itemId}`
    let l = lines.get(key)
    if (!l) {
      l = { key, place: placeName(placeId), item: itemName(itemId), unit: unit(itemId), qty: 0, used: 0 }
      lines.set(key, l)
    }
    return l
  }
  for (const b of balances) line(b.place_id, b.item_id).qty += num(b.qty)
  for (const u of usage) line(u.place_id, u.item_id).used += num(u.qty)
  return [...lines.values()].sort((a, b) => a.place.localeCompare(b.place) || a.item.localeCompare(b.item))
}

/** A target of one place from one day on (place_target). */
export interface TargetSpan { place_id: string; value: number | string; valid_from: string; valid_to: string | null }

/**
 * The places whose lines count_vs_target added up: the places beneath each top
 * place, or the top place itself when its lines were entered there.
 */
export function countedPlaces(rows: TargetRow[]): string[] {
  const out = new Set<string>()
  const withChildren = new Set(rows.filter((r) => r.place_id !== null).map((r) => r.top_id))
  for (const r of rows) {
    if (r.place_id !== null) out.add(r.place_id)
    else if (!withChildren.has(r.top_id)) out.add(r.top_id)
  }
  return [...out]
}

/** Working days: days on which any reporting place was expected (entered or missing). */
export function workingDays(rows: CalendarRow[]): string[] {
  return [...new Set(rows.filter((r) => r.state === 'entered' || r.state === 'missing').map((r) => r.day))].sort()
}

/**
 * The comparison line: per period, the targets of the places counted in the range,
 * added over the period's working days. Every counted place counts on every working
 * day, reported or not, so a missing report shows as a gap under the line instead
 * of pulling the line down with it.
 */
export function targetByPeriod(spans: TargetSpan[], days: string[], periodOf: (day: string) => string): Map<string, number> {
  const out = new Map<string, number>()
  for (const d of days) {
    let sum = 0
    for (const s of spans) if (s.valid_from <= d && (s.valid_to === null || d <= s.valid_to)) sum += num(s.value)
    if (sum > 0) out.set(periodOf(d), (out.get(periodOf(d)) ?? 0) + sum)
  }
  return out
}
