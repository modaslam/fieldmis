import type { LocalStore, OutboxRecord } from '../../sync/db'
import { write } from '../../sync/outbox'
import type { ExistingDay, Metric, PlaceRow, LinkRow, TargetRow, Rows } from './dailyForm'

// The entry screen's reads and writes. Local store only; writes go through
// write(), which also queues them for sync_push.

export interface StoredReport {
  id: string
  place_id: string
  report_date: string
  status: 'draft' | 'submitted'
  menu_option_ids: string[] | null
  note: string | null
}
export interface StoredLine { id: string; report_id: string; metric_key: string; place_id: string; value: number | string }
export interface MenuOption { id: string; place_id: string; name: string; active: boolean }

export interface DayRows {
  report: StoredReport | null
  lines: StoredLine[]
}

export async function readDay(db: LocalStore, reportPlaceId: string, day: string): Promise<DayRows> {
  const found = (await db.table('daily_report').where('[place_id+report_date]').equals([reportPlaceId, day]).toArray()) as (StoredReport & { deleted_at?: string | null })[]
  const report = found.find((r) => !r.deleted_at) ?? null
  if (!report) return { report: null, lines: [] }
  const lines = (await db.table('count_line').where('report_id').equals(report.id).toArray()) as (StoredLine & { deleted_at?: string | null })[]
  return { report, lines: lines.filter((l) => !l.deleted_at) }
}

export function existingOf(rows: DayRows, metricKey: string): ExistingDay {
  return {
    report: rows.report ? { id: rows.report.id, status: rows.report.status } : null,
    lines: new Map(rows.lines.filter((l) => l.metric_key === metricKey).map((l) => [l.place_id, { id: l.id }])),
  }
}

/**
 * Writes what changed between the stored day and `rows`. A change to a day
 * already submitted carries `reason` (the server refuses it without one).
 */
export async function saveRows(db: LocalStore, stored: DayRows, rows: Rows, reason?: string): Promise<void> {
  // A draft save never touches a submitted day: a submitted report cannot go
  // back to draft, and changing it needs a reason (data model section 3).
  if (stored.report?.status === 'submitted' && rows.report.status === 'draft') return
  const opts = reason ? { reason } : {}
  // The report goes first: the server checks a line against its report, so a
  // line sent before it is refused.
  const old = stored.report
  const same = old
    && old.status === rows.report.status
    && (old.note ?? null) === rows.report.note
    && JSON.stringify(old.menu_option_ids ?? []) === JSON.stringify(rows.report.menu_option_ids)
  if (!same) await write(db, 'daily_report', rows.report as unknown as Record<string, unknown>, opts)
  const oldLines = new Map(stored.lines.map((l) => [l.id, l]))
  for (const line of rows.lines) {
    const old = oldLines.get(line.id)
    if (old && Number(old.value) === line.value) continue
    await write(db, 'count_line', line as unknown as Record<string, unknown>, opts)
  }
  for (const id of rows.removed) await write(db, 'count_line', { id }, { ...opts, op: 'delete' })
}

/** Writes the server has not acknowledged for this day's report and its
 *  lines, including lines removed on the device whose delete is still queued. */
export async function unsentFor(db: LocalStore, rows: DayRows): Promise<{ pending: number; rejected: number }> {
  const all = rows.report
    ? ((await db.table('count_line').where('report_id').equals(rows.report.id).toArray()) as StoredLine[])
    : []
  const moves = rows.report
    ? ((await db.table('stock_movement').where('report_id').equals(rows.report.id).toArray()) as { id: string; vendor_id?: string | null }[])
    : []
  const ids = new Set<string>([
    ...all.map((l) => l.id), ...rows.lines.map((l) => l.id), ...(rows.report ? [rows.report.id] : []),
    // The day's stock movements, and the vendors they name (one typed on the day waits to be sent first).
    ...moves.map((m) => m.id), ...moves.flatMap((m) => (m.vendor_id ? [m.vendor_id] : [])),
  ])
  const records = (await db.table('outbox').toArray()) as OutboxRecord[]
  const mine = records.filter((r) =>
    (r.table === 'daily_report' || r.table === 'count_line' || r.table === 'stock_movement' || r.table === 'vendor')
    && ids.has(r.row.id as string))
  return { pending: mine.filter((r) => r.status === 'pending').length, rejected: mine.filter((r) => r.status === 'rejected').length }
}

export async function readLayout(db: LocalStore): Promise<{ places: PlaceRow[]; links: LinkRow[]; targets: TargetRow[]; options: MenuOption[] }> {
  const [places, links, targets, options] = await Promise.all([
    db.table('place').toArray(),
    db.table('place_link').toArray(),
    db.table('place_target').toArray(),
    db.table('menu_option').toArray(),
  ])
  return { places, links, targets, options: (options as (MenuOption & { deleted_at?: string | null })[]).filter((o) => o.active && !o.deleted_at) }
}

export async function readMetric(db: LocalStore): Promise<Metric | null> {
  const all = (await db.table('metric').toArray()) as Metric[]
  return all.filter((m) => m.active).sort((a, b) => a.sort - b.sort)[0] ?? null
}
