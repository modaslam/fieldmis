// The day's entry: pure rules. Which rows the reporting place counts on a date, how the
// typed values add up, and how the form becomes daily_report and count_line rows.
import { todayHere } from '../../core/placeSettings'

export interface PlaceRow { id: string; type_key: string; parent_id: string | null; name: string; deleted_at?: string | null }
export interface LinkRow { from_place_id: string; to_place_id: string; kind: string; valid_from: string; valid_to: string | null; deleted_at?: string | null }
export interface TargetRow { place_id: string; target_key: string; value: number | string; valid_from: string; valid_to: string | null; deleted_at?: string | null }

export interface Metric {
  key: string
  label: string
  value_kind: 'int' | 'decimal'
  counted_type_key: string
  target_key: string | null
  sort: number
  active: boolean
}

export interface CountRow { placeId: string; name: string; target: number | null }
export interface CountGroup { id: string; name: string; rows: CountRow[] }

/** A date range holds `day` (both ends included; no end means open). */
function covers(from: string, to: string | null, day: string): boolean {
  return from <= day && (to === null || day <= to)
}

/**
 * The rows the reporting place counts on `day`, in groups: first the counted
 * places beneath the reporting place itself, then each place
 * it supplies on that day with the counted places beneath that. The same
 * two ways the server's count_line rule allows.
 */
export function buildGroups(
  reportPlaceId: string,
  day: string,
  metric: Metric,
  places: PlaceRow[],
  links: LinkRow[],
  targets: TargetRow[],
): CountGroup[] {
  const live = places.filter((p) => !p.deleted_at)
  const byId = new Map(live.map((p) => [p.id, p]))
  const under = (id: string, root: string): boolean => {
    for (let cur: string | null = id, n = 0; cur && n < 20; n++) {
      if (cur === root) return true
      cur = byId.get(cur)?.parent_id ?? null
    }
    return false
  }
  const targetOf = (placeId: string): number | null => {
    if (!metric.target_key) return null
    const t = targets.find((x) => !x.deleted_at && x.place_id === placeId && x.target_key === metric.target_key && covers(x.valid_from, x.valid_to, day))
    return t === undefined ? null : Number(t.value)
  }
  const supplied = links
    .filter((l) => !l.deleted_at && l.kind === 'supplies' && l.from_place_id === reportPlaceId && covers(l.valid_from, l.valid_to, day))
    .map((l) => byId.get(l.to_place_id))
    .filter((p): p is PlaceRow => p !== undefined)
    .sort((a, b) => a.name.localeCompare(b.name))
  const groupOf = (head: PlaceRow, ownPlace: boolean): CountGroup => ({
    id: head.id,
    name: head.name,
    rows: live
      .filter((p) => p.type_key === metric.counted_type_key && under(p.id, head.id) && !(ownPlace && p.id === head.id))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map((p) => ({ placeId: p.id, name: p.name, target: targetOf(p.id) })),
  })
  const self = byId.get(reportPlaceId)
  const own = self ? groupOf(self, true) : null
  return [...(own && own.rows.length > 0 ? [own] : []), ...supplied.map((head) => groupOf(head, false))]
}

/** What was typed, by place. An empty box is absent. */
export type Values = Record<string, string>

/** The number in a box, or null when empty or not a number of the metric's kind. */
export function parseCount(text: string, kind: Metric['value_kind']): number | null {
  const s = text.trim()
  const ok = kind === 'int' ? /^\d+$/.test(s) : /^\d+(\.\d{1,3})?$/.test(s)
  return ok ? Number(s) : null
}

export function isValidEntry(text: string, kind: Metric['value_kind']): boolean {
  return text.trim() === '' || parseCount(text, kind) !== null
}

export function groupTotal(group: CountGroup, values: Values, kind: Metric['value_kind']): number {
  return group.rows.reduce((sum, r) => sum + (parseCount(values[r.placeId] ?? '', kind) ?? 0), 0)
}

export function grandTotal(groups: CountGroup[], values: Values, kind: Metric['value_kind']): number {
  return groups.reduce((sum, g) => sum + groupTotal(g, values, kind), 0)
}

export interface DayForm {
  menuOptionIds: string[]
  note: string
  values: Values
}

export interface ReportRow {
  id: string
  place_id: string
  report_date: string
  status: 'draft' | 'submitted'
  menu_option_ids: string[]
  note: string | null
}

export interface LineRow { id: string; report_id: string; metric_key: string; place_id: string; value: number }

export interface Rows {
  report: ReportRow
  /** Lines to create or change. */
  lines: LineRow[]
  /** Existing lines whose box is now empty. */
  removed: string[]
}

export interface ExistingDay {
  report: { id: string; status: 'draft' | 'submitted' } | null
  /** Live lines by place. */
  lines: Map<string, { id: string }>
}

/** The form as rows. Ids already on the server or in the store are kept. */
export function formToRows(
  reportPlaceId: string,
  day: string,
  metric: Metric,
  groups: CountGroup[],
  form: DayForm,
  existing: ExistingDay,
  status: 'draft' | 'submitted',
  newId: () => string = () => crypto.randomUUID(),
): Rows {
  const reportId = existing.report?.id ?? newId()
  const lines: LineRow[] = []
  const removed: string[] = []
  // A line for a place not shown for this day is left as it is.
  for (const g of groups) for (const r of g.rows) {
    const n = parseCount(form.values[r.placeId] ?? '', metric.value_kind)
    const old = existing.lines.get(r.placeId)
    if (n === null) { if (old) removed.push(old.id); continue }
    lines.push({ id: old?.id ?? newId(), report_id: reportId, metric_key: metric.key, place_id: r.placeId, value: n })
  }
  return {
    report: {
      id: reportId,
      place_id: reportPlaceId,
      report_date: day,
      status,
      menu_option_ids: form.menuOptionIds,
      note: form.note.trim() === '' ? null : form.note,
    },
    lines,
    removed,
  }
}

// ---- dates (plain yyyy-mm-dd, the day at the place) ----

export function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + by)
  return d.toISOString().slice(0, 10)
}

/** Today in the device's calendar. The server judges "the future" at the place. */
export function todayLocal(now: Date = new Date()): string {
  return todayHere(now)
}
