import type { LocalStore } from '../../sync/db'
import type { PlaceRow } from '../../core/access'
import { buildGroups, shiftDay } from './dailyForm'
import { readLayout, readMetric, type StoredReport } from './dailyStore'

// The list of recent days for the entry screen. Local store only, so it works
// offline. No text here: the screen shows the state through i18next.

export const HISTORY_DAYS = 60

export interface DayListRow {
  day: string
  /** The day's report state; null when nothing has been entered for the day. */
  status: 'draft' | 'submitted' | null
  /** The active metric summed over the day's live lines for the places supplied that
   *  day, as the entry screen totals them; null when there is no report or no metric. */
  total: number | null
  /** A submitted report that is still in the outbox, so not yet on the server. */
  waiting: boolean
  /** Whether the place works that day. A day that is not a working day is never missing. */
  working: boolean
}

/** The last `n` days, today first. */
export function lastDays(today: string, n: number = HISTORY_DAYS): string[] {
  return Array.from({ length: n }, (_, i) => shiftDay(today, -i))
}

/** ISO weekday, 1 for Monday to 7 for Sunday, as place.working_weekdays uses. */
function isoWeekday(day: string): number {
  const [y, m, d] = day.split('-').map(Number)
  return ((new Date(y, m - 1, d).getDay() + 6) % 7) + 1
}

/** The working weekdays of the place, or of its nearest ancestor that sets them; null means every day. */
function workingWeekdays(places: (PlaceRow & { working_weekdays?: number[] | null })[], placeId: string): number[] | null {
  const byId = new Map(places.map((p) => [p.id, p]))
  for (let cur: string | null = placeId, n = 0; cur && n < 20; n++) {
    const p = byId.get(cur)
    if (!p) return null
    if (p.working_weekdays) return p.working_weekdays
    cur = p.parent_id
  }
  return null
}

/** One row per day for the last 60 days at the reporting place, newest first. */
export async function readDayList(db: LocalStore, reportPlaceId: string, today: string, n: number = HISTORY_DAYS): Promise<DayListRow[]> {
  const days = lastDays(today, n)
  const from = days[days.length - 1]
  const reports = (await db.table('daily_report')
    .where('[place_id+report_date]')
    .between([reportPlaceId, from], [reportPlaceId, today], true, true)
    .toArray()) as (StoredReport & { deleted_at?: string | null })[]
  // As in readDay: the first live report for a day is the day's report.
  const byDay = new Map<string, StoredReport>()
  for (const r of reports) if (!r.deleted_at && !byDay.has(r.report_date)) byDay.set(r.report_date, r)

  const layout = await readLayout(db)
  const weekdays = workingWeekdays(layout.places, reportPlaceId)

  const outbox = (await db.table('outbox').toArray()) as { table: string; row: { id?: unknown }; status: string }[]
  const unsent = new Set(outbox
    .filter((r) => r.table === 'daily_report' && r.status === 'pending' && typeof r.row.id === 'string')
    .map((r) => r.row.id as string))

  const metric = await readMetric(db)
  const totals = new Map<string, number>()
  const ids = [...byDay.values()].map((r) => r.id)
  if (metric && ids.length > 0) {
    const shown = new Map<string, Set<string>>()
    for (const r of byDay.values()) {
      const groups = buildGroups(reportPlaceId, r.report_date, metric, layout.places, layout.links, [])
      shown.set(r.id, new Set(groups.flatMap((g) => g.rows.map((row) => row.placeId))))
    }
    const lines = (await db.table('count_line').where('report_id').anyOf(ids).toArray()) as
      { report_id: string; metric_key: string; place_id: string; value: number | string; deleted_at?: string | null }[]
    for (const l of lines) {
      if (l.deleted_at || l.metric_key !== metric.key) continue
      if (!shown.get(l.report_id)?.has(l.place_id)) continue
      totals.set(l.report_id, (totals.get(l.report_id) ?? 0) + Number(l.value))
    }
  }

  return days.map((day) => {
    const working = weekdays === null || weekdays.includes(isoWeekday(day))
    const report = byDay.get(day)
    if (!report) return { day, status: null, total: null, waiting: false, working }
    return {
      day,
      status: report.status,
      total: metric ? (totals.get(report.id) ?? 0) : null,
      waiting: report.status === 'submitted' && unsent.has(report.id),
      working,
    }
  })
}
