// The admin's side of places (data model section 2): the tree, supply links,
// dated targets, calendar exceptions and the country-level settings. Online only:
// everything is read from the server and written through sync_push, so the
// server's can() and constraints stay the authority. The checks here only
// choose what to offer and build the mutations in the right order.
import type { SupabaseClient } from '@supabase/supabase-js'
import { todayHere } from '../../core/placeSettings'

export interface PlaceAdminRow {
  id: string; type_key: string; parent_id: string | null; name: string; code: string | null
  timezone: string | null; currency_code: string | null; locale: string | null
  working_weekdays: number[] | null; active: boolean
}
export interface PlaceTypeAdmin {
  key: string; label: string; parent_type_key: string | null; holds_stock: boolean; counted: boolean; sort: number
}
export interface DatedRow { id: string; valid_from: string; valid_to: string | null }
export interface LinkAdminRow extends DatedRow { from_place_id: string; to_place_id: string }
export interface TargetAdminRow extends DatedRow { place_id: string; target_key: string; value: number }
export interface ExceptionAdminRow { id: string; place_id: string; day: string; kind: 'closed' | 'open'; note: string | null }

export interface PlacesData {
  places: PlaceAdminRow[]
  types: PlaceTypeAdmin[]
  links: LinkAdminRow[]
  targets: TargetAdminRow[]
  exceptions: ExceptionAdminRow[]
  /** The target key the first active metric is measured against (metric.target_key), or null when none is. */
  targetKey: string | null
}

export interface Mutation {
  mutation_id: string; table: string; op: 'upsert' | 'delete'; row: Record<string, unknown>
}
export type Planned = { ok: true; mutations: Mutation[] } | { ok: false; error: string }

export async function loadPlaces(db: SupabaseClient): Promise<PlacesData> {
  const live = <T extends { is: (c: string, v: null) => T }>(q: T) => q.is('deleted_at', null)
  const m = await db.from('metric').select('target_key').eq('active', true).not('target_key', 'is', null).order('sort').limit(1)
  if (m.error) throw new Error(m.error.message)
  const targetKey = (m.data?.[0]?.target_key as string | undefined) ?? null
  const [p, ty, l, tg, ex] = await Promise.all([
    live(db.from('place').select('id, type_key, parent_id, name, code, timezone, currency_code, locale, working_weekdays, active')),
    db.from('place_type').select('key, label, parent_type_key, holds_stock, counted, sort').order('sort'),
    live(db.from('place_link').select('id, from_place_id, to_place_id, valid_from, valid_to').eq('kind', 'supplies')),
    live(db.from('place_target').select('id, place_id, target_key, value, valid_from, valid_to').eq('target_key', targetKey ?? '')),
    live(db.from('calendar_exception').select('id, place_id, day, kind, note')).order('day'),
  ])
  const error = p.error ?? ty.error ?? l.error ?? tg.error ?? ex.error
  if (error) throw new Error(error.message)
  return {
    places: (p.data ?? []) as PlaceAdminRow[],
    types: (ty.data ?? []) as PlaceTypeAdmin[],
    links: (l.data ?? []) as LinkAdminRow[],
    // numeric comes back as a number from PostgREST; keep it a number either way
    targets: ((tg.data ?? []) as TargetAdminRow[]).map((t) => ({ ...t, value: Number(t.value) })),
    exceptions: (ex.data ?? []) as ExceptionAdminRow[],
    targetKey,
  }
}

// ------------------------------------------------------------------ the tree

export interface TreeRow { place: PlaceAdminRow; depth: number }

/** Depth-first rows: parents before children, children by type order then name. */
export function flattenTree(places: PlaceAdminRow[], types: PlaceTypeAdmin[]): TreeRow[] {
  const sortOf = new Map(types.map((t) => [t.key, t.sort]))
  const ids = new Set(places.map((p) => p.id))
  const byParent = new Map<string | null, PlaceAdminRow[]>()
  for (const p of places) {
    // a place whose parent is not visible to this admin is shown at the top
    const key = p.parent_id && ids.has(p.parent_id) ? p.parent_id : null
    byParent.set(key, [...(byParent.get(key) ?? []), p])
  }
  const order = (a: PlaceAdminRow, b: PlaceAdminRow) =>
    (sortOf.get(a.type_key) ?? 0) - (sortOf.get(b.type_key) ?? 0) || a.name.localeCompare(b.name)
  const out: TreeRow[] = []
  const seen = new Set<string>()
  const walk = (parent: string | null, depth: number) => {
    for (const p of [...(byParent.get(parent) ?? [])].sort(order)) {
      if (seen.has(p.id)) continue
      seen.add(p.id)
      out.push({ place: p, depth })
      walk(p.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

export function descendantIds(places: PlaceAdminRow[], id: string): Set<string> {
  const out = new Set<string>([id])
  let grew = true
  while (grew) {
    grew = false
    for (const p of places) {
      if (p.parent_id && out.has(p.parent_id) && !out.has(p.id)) { out.add(p.id); grew = true }
    }
  }
  return out
}

/** The types a new place can have under `parent` (null: top level). */
export function childTypes(types: PlaceTypeAdmin[], parent: PlaceAdminRow | null): PlaceTypeAdmin[] {
  return types.filter((t) => (parent ? t.parent_type_key === parent.type_key : t.parent_type_key === null))
}

/** Where `place` can move: active places of the type its type sits under, never itself or beneath itself. */
export function moveTargets(places: PlaceAdminRow[], types: PlaceTypeAdmin[], place: PlaceAdminRow): PlaceAdminRow[] {
  const parentType = types.find((t) => t.key === place.type_key)?.parent_type_key
  if (!parentType) return []
  const beneath = descendantIds(places, place.id)
  return places.filter((p) => p.type_key === parentType && p.active && !beneath.has(p.id) && p.id !== place.parent_id)
}

export const hasActiveChildren = (places: PlaceAdminRow[], id: string) =>
  places.some((p) => p.parent_id === id && p.active)

/** Places that can be supplied: counted places whose own parent level is not counted (the top counted level). */
export function suppliedTypeKeys(types: PlaceTypeAdmin[]): Set<string> {
  const byKey = new Map(types.map((t) => [t.key, t]))
  return new Set(types.filter((t) => t.counted && !(t.parent_type_key && byKey.get(t.parent_type_key)?.counted)).map((t) => t.key))
}

// --------------------------------------------------------------- dated rows

export function dayBefore(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

export type DatedPlan =
  | { kind: 'insert'; close?: { id: string; valid_to: string } }
  | { kind: 'replace'; id: string }
  | { kind: 'error'; error: 'later_exists' | 'bad_date' }

/**
 * A new dated figure (a target, a supplier) starting on `from`
 * closes the one in force the day before. One that starts the same day is
 * replaced; one that starts later blocks it, because ranges may not overlap.
 */
export function planDated(existing: DatedRow[], from: string): DatedPlan {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || Number.isNaN(Date.parse(from))) return { kind: 'error', error: 'bad_date' }
  if (existing.some((r) => r.valid_from === from)) return { kind: 'replace', id: existing.find((r) => r.valid_from === from)!.id }
  if (existing.some((r) => r.valid_from > from)) return { kind: 'error', error: 'later_exists' }
  const current = existing.find((r) => r.valid_from < from && (r.valid_to === null || r.valid_to >= from))
  return current ? { kind: 'insert', close: { id: current.id, valid_to: dayBefore(from) } } : { kind: 'insert' }
}

const mut = (table: string, op: 'upsert' | 'delete', row: Record<string, unknown>): Mutation =>
  ({ mutation_id: crypto.randomUUID(), table, op, row })

export const placeMutations = {
  add: (parentId: string | null, typeKey: string, name: string, code?: string): Mutation =>
    mut('place', 'upsert', { id: crypto.randomUUID(), type_key: typeKey, parent_id: parentId, name: name.trim(), code: code?.trim() || null, active: true }),
  rename: (id: string, name: string, code: string): Mutation => mut('place', 'upsert', { id, name: name.trim(), code: code.trim() || null }),
  move: (id: string, parentId: string): Mutation => mut('place', 'upsert', { id, parent_id: parentId }),
  setActive: (id: string, active: boolean): Mutation => mut('place', 'upsert', { id, active }),
  settings: (id: string, s: { timezone: string; currency_code: string; locale: string; working_weekdays: number[] }): Mutation =>
    mut('place', 'upsert', {
      id,
      timezone: s.timezone.trim() || null,
      currency_code: s.currency_code.trim().toUpperCase() || null,
      locale: s.locale.trim() || null,
      working_weekdays: s.working_weekdays.length ? [...new Set(s.working_weekdays)].sort((a, b) => a - b) : null,
    }),
}

export function planTarget(rows: TargetAdminRow[], placeId: string, targetKey: string, value: number, from: string): Planned {
  if (!Number.isFinite(value) || value < 0) return { ok: false, error: 'bad_value' }
  const own = rows.filter((r) => r.place_id === placeId && r.target_key === targetKey)
  const plan = planDated(own, from)
  if (plan.kind === 'error') return { ok: false, error: plan.error }
  if (plan.kind === 'replace') return { ok: true, mutations: [mut('place_target', 'upsert', { id: plan.id, value })] }
  return {
    ok: true,
    mutations: [
      ...(plan.close ? [mut('place_target', 'upsert', { id: plan.close.id, valid_to: plan.close.valid_to })] : []),
      mut('place_target', 'upsert', { id: crypto.randomUUID(), place_id: placeId, target_key: targetKey, value, valid_from: from, valid_to: null }),
    ],
  }
}

/** A supplier starts supplying a place on `from`; whoever supplied it before stops the day before. */
export function planSupply(links: LinkAdminRow[], supplierId: string, suppliedId: string, from: string): Planned {
  const own = links.filter((l) => l.to_place_id === suppliedId)
  const plan = planDated(own, from)
  if (plan.kind === 'error') return { ok: false, error: plan.error }
  if (plan.kind === 'replace') return { ok: true, mutations: [mut('place_link', 'upsert', { id: plan.id, from_place_id: supplierId })] }
  return {
    ok: true,
    mutations: [
      ...(plan.close ? [mut('place_link', 'upsert', { id: plan.close.id, valid_to: plan.close.valid_to })] : []),
      mut('place_link', 'upsert', { id: crypto.randomUUID(), kind: 'supplies', from_place_id: supplierId, to_place_id: suppliedId, valid_from: from, valid_to: null }),
    ],
  }
}

export function planEndSupply(link: LinkAdminRow, last: string): Planned {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(last) || last < link.valid_from) return { ok: false, error: 'bad_date' }
  return { ok: true, mutations: [mut('place_link', 'upsert', { id: link.id, valid_to: last })] }
}

export const exceptionMutations = {
  add: (placeId: string, day: string, kind: 'closed' | 'open', note: string): Mutation =>
    mut('calendar_exception', 'upsert', { id: crypto.randomUUID(), place_id: placeId, day, kind, note: note.trim() || null }),
  remove: (id: string): Mutation => mut('calendar_exception', 'delete', { id }),
}

/** The current figure on `day`, or undefined. */
export function figureOn<T extends DatedRow>(rows: T[], day: string): T | undefined {
  return rows.find((r) => r.valid_from <= day && (r.valid_to === null || r.valid_to >= day))
}

/** Sends the mutations in order in one call; the first refusal stops the report with the server's reason. */
export async function pushAll(db: SupabaseClient, mutations: Mutation[]): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await db.rpc('sync_push', { p_mutations: mutations })
  const out = data as { status?: string; reason?: string }[] | null
  if (error || !out || out.length !== mutations.length) return { ok: false, error: 'network' }
  const bad = out.find((r) => r.status === 'rejected')
  return bad ? { ok: false, error: bad.reason ?? 'failed' } : { ok: true }
}

export function todayIso(now = new Date()): string {
  return todayHere(now)
}
