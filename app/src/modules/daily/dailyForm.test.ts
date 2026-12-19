import { describe, expect, it } from 'vitest'
import {
  buildGroups, formToRows, grandTotal, groupTotal, isValidEntry, parseCount, shiftDay, todayLocal,
  type LinkRow, type Metric, type PlaceRow, type TargetRow,
} from './dailyForm'

const metric: Metric = { key: 'meals_served', label: 'Meals', value_kind: 'int', counted_type_key: 'T3', target_key: 'enrolment', sort: 1, active: true }
const places: PlaceRow[] = [
  { id: 'k', type_key: 'T1', parent_id: null, name: 'Hub' },
  { id: 's1', type_key: 'T2', parent_id: null, name: 'North' },
  { id: 's2', type_key: 'T2', parent_id: null, name: 'South' },
  { id: 's3', type_key: 'T2', parent_id: null, name: 'Elsewhere' },
  { id: 'c1', type_key: 'T3', parent_id: 's1', name: 'Row 2' },
  { id: 'c2', type_key: 'T3', parent_id: 's1', name: 'Row 10' },
  { id: 'c3', type_key: 'T3', parent_id: 's2', name: 'Row 1' },
  { id: 'c4', type_key: 'T3', parent_id: 's3', name: 'Row 1' },
]
const links: LinkRow[] = [
  { from_place_id: 'k', to_place_id: 's1', kind: 'supplies', valid_from: '2026-01-01', valid_to: null },
  { from_place_id: 'k', to_place_id: 's2', kind: 'supplies', valid_from: '2026-01-01', valid_to: '2026-06-30' },
]
const targets: TargetRow[] = [
  { place_id: 'c1', target_key: 'enrolment', value: 30, valid_from: '2026-01-01', valid_to: '2026-06-30' },
  { place_id: 'c1', target_key: 'enrolment', value: 35, valid_from: '2026-07-01', valid_to: null },
  { place_id: 'c2', target_key: 'enrolment', value: '28', valid_from: '2026-01-01', valid_to: null },
]

describe('buildGroups', () => {
  it('lists the supplied schools with their counted places and the enrolment on that day', () => {
    const g = buildGroups('k', '2026-03-10', metric, places, links, targets)
    expect(g.map((x) => x.name)).toEqual(['North', 'South'])
    expect(g[0].rows).toEqual([
      { placeId: 'c1', name: 'Row 2', target: 30 },
      { placeId: 'c2', name: 'Row 10', target: 28 },
    ])
    expect(g[1].rows).toEqual([{ placeId: 'c3', name: 'Row 1', target: null }])
  })

  it('counts places beneath the reporting place itself, with no link (wards of a clinic)', () => {
    const own: PlaceRow[] = [
      { id: 'h', type_key: 'T1', parent_id: null, name: 'Clinic' },
      { id: 'w2', type_key: 'T3', parent_id: 'h', name: 'Ward 2' },
      { id: 'w1', type_key: 'T3', parent_id: 'h', name: 'Ward 1' },
      { id: 'x', type_key: 'T3', parent_id: null, name: 'Ward elsewhere' },
    ]
    const g = buildGroups('h', '2026-03-10', metric, own, [], [{ place_id: 'w1', target_key: 'enrolment', value: 12, valid_from: '2026-01-01', valid_to: null }])
    expect(g).toEqual([{ id: 'h', name: 'Clinic', rows: [
      { placeId: 'w1', name: 'Ward 1', target: 12 },
      { placeId: 'w2', name: 'Ward 2', target: null },
    ] }])
  })

  it('lists its own counted places before the supplied ones when it has both', () => {
    const both: PlaceRow[] = [...places, { id: 'kc', type_key: 'T3', parent_id: 'k', name: 'Own row' }]
    expect(buildGroups('k', '2026-03-10', metric, both, links, targets).map((x) => x.name)).toEqual(['Hub', 'North', 'South'])
  })

  it('follows the dates: a link that ended, a target that changed', () => {
    const g = buildGroups('k', '2026-08-01', metric, places, links, targets)
    expect(g.map((x) => x.name)).toEqual(['North'])
    expect(g[0].rows[0].target).toBe(35)
  })

  it('ignores deleted links', () => {
    const gone = links.map((l) => ({ ...l, deleted_at: '2026-02-01T00:00:00Z' }))
    expect(buildGroups('k', '2026-03-10', metric, places, gone, targets)).toEqual([])
  })
})

describe('totals', () => {
  const groups = buildGroups('k', '2026-03-10', metric, places, links, targets)
  it('adds what was typed per school and overall, skipping empty and bad boxes', () => {
    const values = { c1: '20', c2: '5', c3: '7', c4: '100' }
    expect(groupTotal(groups[0], values, 'int')).toBe(25)
    expect(groupTotal(groups[1], values, 'int')).toBe(7)
    expect(grandTotal(groups, values, 'int')).toBe(32)
    expect(grandTotal(groups, { c1: 'x', c2: '' }, 'int')).toBe(0)
  })
  it('reads whole numbers and, for decimals, up to three places', () => {
    expect(parseCount(' 12 ', 'int')).toBe(12)
    expect(parseCount('1.5', 'int')).toBeNull()
    expect(parseCount('1.5', 'decimal')).toBe(1.5)
    expect(parseCount('1.5555', 'decimal')).toBeNull()
    expect(parseCount('-3', 'int')).toBeNull()
    expect(isValidEntry('', 'int')).toBe(true)
    expect(isValidEntry('abc', 'int')).toBe(false)
  })
})

describe('formToRows', () => {
  const groups = buildGroups('k', '2026-03-10', metric, places, links, targets)
  let n = 0
  const newId = () => `id${++n}`

  it('makes a report row and a line for each filled box, with no line for an empty one', () => {
    n = 0
    const r = formToRows('k', '2026-03-10', metric, groups, { menuOptionIds: ['m1'], note: ' ', values: { c1: '20', c2: '' } },
      { report: null, lines: new Map() }, 'draft', newId)
    expect(r.report).toEqual({ id: 'id1', place_id: 'k', report_date: '2026-03-10', status: 'draft', menu_option_ids: ['m1'], note: null })
    expect(r.lines).toEqual([{ id: 'id2', report_id: 'id1', metric_key: 'meals_served', place_id: 'c1', value: 20 }])
    expect(r.removed).toEqual([])
  })

  it('keeps ids of the report and lines already there, and lists lines whose box was emptied', () => {
    n = 0
    const existing = { report: { id: 'R', status: 'draft' as const }, lines: new Map([['c1', { id: 'L1' }], ['c2', { id: 'L2' }]]) }
    const r = formToRows('k', '2026-03-10', metric, groups, { menuOptionIds: [], note: 'late bus', values: { c1: '21', c2: '' } },
      existing, 'submitted', newId)
    expect(r.report.id).toBe('R')
    expect(r.report.status).toBe('submitted')
    expect(r.report.note).toBe('late bus')
    expect(r.lines).toEqual([{ id: 'L1', report_id: 'R', metric_key: 'meals_served', place_id: 'c1', value: 21 }])
    expect(r.removed).toEqual(['L2'])
  })
})

describe('days', () => {
  it('moves by whole days across month and year ends', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28')
  })
  it('writes today as the device calendar day', () => {
    expect(todayLocal(new Date(2026, 11, 5, 23, 59))).toBe('2026-12-05')
  })
})
