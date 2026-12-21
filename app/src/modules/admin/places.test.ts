import { describe, expect, it } from 'vitest'
import {
  childTypes, dayBefore, flattenTree, hasActiveChildren, moveTargets, placeMutations, planDated, planEndSupply,
  planSupply, planTarget, pushAll, suppliedTypeKeys,
  type LinkAdminRow, type PlaceAdminRow, type PlaceTypeAdmin, type TargetAdminRow,
} from './places'

const types: PlaceTypeAdmin[] = [
  { key: 'top', label: 'Top', parent_type_key: null, holds_stock: false, counted: false, sort: 1 },
  { key: 'mid', label: 'Mid', parent_type_key: 'top', holds_stock: false, counted: false, sort: 2 },
  { key: 'hub', label: 'Hub', parent_type_key: 'mid', holds_stock: true, counted: false, sort: 3 },
  { key: 'site', label: 'Site', parent_type_key: 'mid', holds_stock: false, counted: true, sort: 4 },
  { key: 'unit', label: 'Unit', parent_type_key: 'site', holds_stock: false, counted: true, sort: 5 },
]
const p = (id: string, type_key: string, parent_id: string | null, name: string, active = true): PlaceAdminRow => ({
  id, type_key, parent_id, name, code: null, timezone: null, currency_code: null, locale: null, working_weekdays: null, active,
})
const places = [p('t', 'top', null, 'T'), p('m1', 'mid', 't', 'M1'), p('m2', 'mid', 't', 'M2'), p('h', 'hub', 'm1', 'H'),
  p('s', 'site', 'm1', 'S'), p('u', 'unit', 's', 'U', false)]

describe('tree', () => {
  it('lists parents before children with depth', () => {
    expect(flattenTree(places, types).map((r) => `${r.depth}:${r.place.id}`)).toEqual(['0:t', '1:m1', '2:h', '2:s', '3:u', '1:m2'])
  })
  it('offers only the child types of the parent type', () => {
    expect(childTypes(types, places[1]).map((t) => t.key)).toEqual(['hub', 'site'])
    expect(childTypes(types, null).map((t) => t.key)).toEqual(['top'])
  })
  it('moves a place only to another place of its parent type', () => {
    expect(moveTargets(places, types, places[3]).map((x) => x.id)).toEqual(['m2'])
    expect(moveTargets(places, types, places[0])).toEqual([])
  })
  it('knows which places can be supplied and whether a place has active children', () => {
    expect([...suppliedTypeKeys(types)]).toEqual(['site'])
    expect(hasActiveChildren(places, 's')).toBe(false)
    expect(hasActiveChildren(places, 'm1')).toBe(true)
  })
})

describe('dated figures', () => {
  it('computes the day before across month and year ends', () => {
    expect(dayBefore('2027-03-01')).toBe('2027-02-28')
    expect(dayBefore('2027-01-01')).toBe('2026-12-31')
  })
  it('closes the figure in force the day before the new one starts', () => {
    const rows = [{ id: 'a', valid_from: '2026-01-01', valid_to: null }]
    expect(planDated(rows, '2026-06-01')).toEqual({ kind: 'insert', close: { id: 'a', valid_to: '2026-05-31' } })
  })
  it('needs no close when the earlier figure already ended', () => {
    expect(planDated([{ id: 'a', valid_from: '2026-01-01', valid_to: '2026-03-31' }], '2026-06-01')).toEqual({ kind: 'insert' })
  })
  it('replaces a figure that starts the same day and refuses one before a later figure', () => {
    expect(planDated([{ id: 'a', valid_from: '2026-06-01', valid_to: null }], '2026-06-01')).toEqual({ kind: 'replace', id: 'a' })
    expect(planDated([{ id: 'a', valid_from: '2026-09-01', valid_to: null }], '2026-06-01')).toEqual({ kind: 'error', error: 'later_exists' })
    expect(planDated([], 'soon')).toEqual({ kind: 'error', error: 'bad_date' })
  })
})

describe('dated target', () => {
  const rows: TargetAdminRow[] = [{ id: 'a', place_id: 's', target_key: 'enrolment', value: 100, valid_from: '2026-01-01', valid_to: null }]
  it('a new figure closes the previous one, in that order', () => {
    const r = planTarget(rows, 's', 'enrolment', 120, '2026-06-01')
    expect(r.ok && r.mutations.map((m) => m.row)).toEqual([
      { id: 'a', valid_to: '2026-05-31' },
      expect.objectContaining({ place_id: 's', target_key: 'enrolment', value: 120, valid_from: '2026-06-01', valid_to: null }),
    ])
  })
  it('ignores another place and refuses a bad value', () => {
    const r = planTarget(rows, 'other', 'enrolment', 50, '2026-06-01')
    expect(r.ok && r.mutations).toHaveLength(1)
    expect(planTarget(rows, 's', 'enrolment', -1, '2026-06-01')).toEqual({ ok: false, error: 'bad_value' })
  })
  it('writes the key it is given and leaves figures under another key alone', () => {
    const r = planTarget(rows, 's', 'daily_capacity', 40, '2026-06-01')
    expect(r.ok && r.mutations.map((m) => m.row)).toEqual([
      expect.objectContaining({ place_id: 's', target_key: 'daily_capacity', value: 40, valid_from: '2026-06-01' }),
    ])
  })
})

describe('supply links', () => {
  const links: LinkAdminRow[] = [{ id: 'l1', from_place_id: 'hOld', to_place_id: 's', valid_from: '2026-01-01', valid_to: null }]
  it('moving a school to a new kitchen ends the old link the day before', () => {
    const r = planSupply(links, 'h', 's', '2026-07-01')
    expect(r.ok && r.mutations.map((m) => m.row)).toEqual([
      { id: 'l1', valid_to: '2026-06-30' },
      expect.objectContaining({ kind: 'supplies', from_place_id: 'h', to_place_id: 's', valid_from: '2026-07-01', valid_to: null }),
    ])
  })
  it('a first link is one insert, and ending a link cannot precede its start', () => {
    const r = planSupply([], 'h', 's', '2026-07-01')
    expect(r.ok && r.mutations).toHaveLength(1)
    expect(planEndSupply(links[0], '2025-12-31')).toEqual({ ok: false, error: 'bad_date' })
    expect(planEndSupply(links[0], '2026-08-31')).toMatchObject({ ok: true })
  })
})

describe('place mutations', () => {
  it('trim names, null empty codes and sort weekdays', () => {
    expect(placeMutations.add('m1', 'site', '  North  ').row).toMatchObject({ name: 'North', parent_id: 'm1', code: null, active: true })
    expect(placeMutations.settings('t', { timezone: 'Asia/Kolkata', currency_code: 'inr', locale: '', working_weekdays: [5, 1, 1, 2] }).row)
      .toEqual({ id: 't', timezone: 'Asia/Kolkata', currency_code: 'INR', locale: null, working_weekdays: [1, 2, 5] })
  })
})

describe('pushAll', () => {
  // The version-aware sync_push: results inside an answer, no session (so no local store) in these tests.
  const calls: unknown[] = []
  const db = (results: unknown, error: unknown = null) => ({
    rpc: async (fn: string, args: unknown) => {
      calls.push({ fn, args })
      return { data: results ? { results, update_required: false, min_version: null } : null, error }
    },
    auth: { getSession: async () => ({ data: { session: null } }) },
  }) as never
  const two = [placeMutations.setActive('a', false), placeMutations.setActive('b', false)]
  it('succeeds when every mutation is applied', async () => {
    expect(await pushAll(db([{ status: 'applied' }, { status: 'overwrote' }]), two)).toEqual({ ok: true })
  })
  it('reports the server reason of a refusal, and a missing answer as network', async () => {
    expect(await pushAll(db([{ status: 'applied' }, { status: 'rejected', reason: 'not_permitted' }]), two)).toEqual({ ok: false, error: 'not_permitted' })
    expect(await pushAll(db(null, { message: 'x' }), two)).toEqual({ ok: false, error: 'network' })
  })
  it('sends the app version, so an admin write takes part in the version check', async () => {
    calls.length = 0
    await pushAll(db([{ status: 'applied' }, { status: 'applied' }]), two)
    expect(calls).toEqual([{ fn: 'sync_push', args: { p_mutations: two, p_app_version: expect.any(String) } }])
  })
})
