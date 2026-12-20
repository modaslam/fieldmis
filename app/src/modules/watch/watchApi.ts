import type { SupabaseClient } from '@supabase/supabase-js'
import type { BalanceRow, CalendarRow, SummaryRow, TargetRow, TargetSpan, UsageRow } from './watchData'
import type { Grain } from './dateRange'

// Everything the dashboard reads, straight from the server (online only).
// The report functions run as the caller, so row-level security already
// limits every answer to the places the user reaches.

async function rpc<T>(client: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T[]> {
  const { data, error } = await client.rpc(fn, args)
  if (error) throw error
  return (data ?? []) as T[]
}

export interface Scope { places: string[]; from: string; to: string }

export async function readServedMetric(client: SupabaseClient): Promise<string | null> {
  const { data, error } = await client.from('metric').select('key')
    .eq('active', true).order('sort').limit(1)
  if (error) throw error
  return (data?.[0]?.key as string | undefined) ?? null
}

export const countSummary = (c: SupabaseClient, metric: string, s: Scope, grain: Grain, group: string) =>
  rpc<SummaryRow>(c, 'count_summary', { p_metric: metric, p_places: s.places, p_from: s.from, p_to: s.to, p_grain: grain, p_group: group })

/**
 * The two grouping names count_summary takes besides none, as the place type
 * keys they stand for: the type that reports daily, and the highest counted
 * type. Read from place_type so no place word is written in the app.
 */
export interface GroupKeys { reporter: string | null; top: string | null }
export async function readGroupKeys(c: SupabaseClient): Promise<GroupKeys> {
  const { data, error } = await c.from('place_type').select('key, reports_daily, counted, parent_type_key')
  if (error) throw error
  const rows = (data ?? []) as { key: string; reports_daily: boolean; counted: boolean; parent_type_key: string | null }[]
  const counted = new Set(rows.filter((r) => r.counted).map((r) => r.key))
  return {
    reporter: rows.find((r) => r.reports_daily)?.key ?? null,
    top: rows.find((r) => r.counted && !(r.parent_type_key && counted.has(r.parent_type_key)))?.key ?? null,
  }
}

/**
 * The highest counted place type and the counted type directly under it, with
 * their labels from place_type. Nothing here names them: the labels are data.
 */
export interface Level { key: string; label: string }
export interface CountedLevels { top: Level | null; child: Level | null }
export async function readCountedLevels(c: SupabaseClient): Promise<CountedLevels> {
  const { data, error } = await c.from('place_type').select('key, label, counted, parent_type_key')
  if (error) throw error
  const rows = (data ?? []) as { key: string; label: string; counted: boolean; parent_type_key: string | null }[]
  const counted = rows.filter((r) => r.counted)
  const keys = new Set(counted.map((r) => r.key))
  const topRow = counted.find((r) => !(r.parent_type_key && keys.has(r.parent_type_key))) ?? null
  const childRow = topRow ? counted.find((r) => r.parent_type_key === topRow.key) ?? null : null
  const level = (r: { key: string; label: string } | null): Level | null => (r ? { key: r.key, label: r.label } : null)
  return { top: level(topRow), child: level(childRow) }
}

export const countVsTarget =(c: SupabaseClient, metric: string, s: Scope) =>
  rpc<TargetRow>(c, 'count_vs_target', { p_metric: metric, p_places: s.places, p_from: s.from, p_to: s.to })

/**
 * The targets (enrolment) of `placeIds` for the metric's target key, every
 * valid-from span of them. Empty when the metric has no target.
 */
export async function readTargets(c: SupabaseClient, metric: string, placeIds: string[]): Promise<TargetSpan[]> {
  if (placeIds.length === 0) return []
  const { data: m, error } = await c.from('metric').select('target_key').eq('key', metric).maybeSingle()
  if (error) throw error
  const key = (m?.target_key as string | null | undefined) ?? null
  if (!key) return []
  const out: TargetSpan[] = []
  // In slices, so a large programme does not make the address too long.
  for (let i = 0; i < placeIds.length; i += 100) {
    const { data, error: e } = await c.from('place_target').select('place_id, value, valid_from, valid_to')
      .eq('target_key', key).is('deleted_at', null).in('place_id', placeIds.slice(i, i + 100))
    if (e) throw e
    out.push(...((data ?? []) as TargetSpan[]))
  }
  return out
}

export async function entryCalendar(c: SupabaseClient, s: Scope): Promise<CalendarRow[]> {
  const parts = await Promise.all(s.places.map((p) => rpc<CalendarRow>(c, 'entry_calendar', { p_place: p, p_from: s.from, p_to: s.to })))
  // A reporting place can sit under two selected places; count it once.
  const seen = new Set<string>()
  return parts.flat().filter((r) => {
    const k = `${r.place_id}|${r.day}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export const stockUsage = (c: SupabaseClient, s: Scope) =>
  rpc<UsageRow>(c, 'stock_usage', { p_places: s.places, p_from: s.from, p_to: s.to, p_grain: 'year' })

/** placeIds null: everything the caller may read (row-level security limits it). */
export async function openAlertCount(c: SupabaseClient, placeIds: string[] | null, kind: string | null = null): Promise<number> {
  let q = c.from('alert').select('id', { count: 'exact', head: true }).eq('status', 'open')
  if (placeIds) q = q.in('place_id', placeIds)
  if (kind) q = q.eq('kind', kind)
  const { count, error } = await q
  if (error) throw error
  return count ?? 0
}

export async function readBalances(c: SupabaseClient, placeIds: string[] | null): Promise<BalanceRow[]> {
  let q = c.from('stock_balance').select('place_id, item_id, qty')
  if (placeIds) q = q.in('place_id', placeIds)
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as BalanceRow[]
}

export async function readItemNames(c: SupabaseClient): Promise<{ id: string; name: string; uom_code: string }[]> {
  const { data, error } = await c.from('item').select('id, name, uom_code').is('deleted_at', null)
  if (error) throw error
  return (data ?? []) as { id: string; name: string; uom_code: string }[]
}

export async function readUnits(c: SupabaseClient): Promise<{ code: string; label: string }[]> {
  const { data, error } = await c.from('uom').select('code, label')
  if (error) throw error
  return (data ?? []) as { code: string; label: string }[]
}

export interface AlertRow {
  id: string
  kind: string
  place_id: string
  item_id: string | null
  day: string | null
  ref_id: string | null
  details: Record<string, unknown> | null
  status: 'open' | 'acknowledged' | 'resolved'
  created_at: string
}

/** Alerts the user may read (row-level security), newest first. Online only: alert is not synced. */
/** Alerts, newest first. `placeIds`: the chosen place and every place beneath it; null for all. */
export async function listAlerts(c: SupabaseClient, f: { kind: string | null; placeIds: string[] | null }): Promise<AlertRow[]> {
  let q = c.from('alert')
    .select('id, kind, place_id, item_id, day, ref_id, details, status, created_at')
    .order('created_at', { ascending: false })
    .limit(200)
  if (f.kind) q = q.eq('kind', f.kind)
  if (f.placeIds) q = q.in('place_id', f.placeIds)
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as AlertRow[]
}

/** The newest open alerts, for the dashboard. `placeIds` null: everything the caller may read. */
export async function openAlerts(c: SupabaseClient, placeIds: string[] | null, limit: number): Promise<AlertRow[]> {
  let q = c.from('alert')
    .select('id, kind, place_id, item_id, day, ref_id, details, status, created_at')
    .eq('status', 'open')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (placeIds) q = q.in('place_id', placeIds)
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as AlertRow[]
}

/** Moves an open alert to acknowledged; the alert guard allows nothing else from the app. */
export async function acknowledgeAlert(c: SupabaseClient, id: string): Promise<void> {
  const { error } = await c.from('alert').update({ status: 'acknowledged' }).eq('id', id).eq('status', 'open')
  if (error) throw error
}
