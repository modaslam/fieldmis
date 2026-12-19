import { describe, expect, it } from 'vitest'
import {
  balanceLines, barsByGroup, percentOfEnrolment, placesAtOrBeneath, reportedTile, timeSeries, total, usageByItem,
} from './watchData'
import { defaultGrain, presetRange } from './dateRange'

const names: Record<string, string> = { a: 'Alpha', b: 'Bravo', c: 'Charlie' }
const label = (id: string) => names[id] ?? id

describe('time series', () => {
  it('adds groups per period and sorts oldest first, reading numeric strings', () => {
    const rows = [
      { period: '2026-12-02', group_id: 'a', value: '10' },
      { period: '2026-12-01', group_id: 'a', value: 5 },
      { period: '2026-12-02', group_id: 'b', value: 7 },
    ]
    expect(timeSeries(rows)).toEqual([{ x: '2026-12-01', y: 5 }, { x: '2026-12-02', y: 17 }])
    expect(total(rows)).toBe(22)
    expect(timeSeries([])).toEqual([])
  })
})

describe('bars', () => {
  it('sums a group over periods, largest first, and keeps the top few', () => {
    const rows = [
      { period: '1', group_id: 'a', value: 3 },
      { period: '2', group_id: 'a', value: 4 },
      { period: '1', group_id: 'b', value: 9 },
      { period: '1', group_id: 'c', value: 1 },
      { period: '1', group_id: null, value: 100 },
    ]
    expect(barsByGroup(rows, label)).toEqual([
      { id: 'b', label: 'Bravo', value: 9 },
      { id: 'a', label: 'Alpha', value: 7 },
      { id: 'c', label: 'Charlie', value: 1 },
    ])
    expect(barsByGroup(rows, label, 2).map((b) => b.id)).toEqual(['b', 'a'])
  })

  it('stock used by item adds the places and periods together', () => {
    const rows = [
      { place_id: 'k1', item_id: 'a', period: '1', qty: '2.5' },
      { place_id: 'k2', item_id: 'a', period: '1', qty: 1.5 },
      { place_id: 'k1', item_id: 'b', period: '2', qty: 3 },
    ]
    expect(usageByItem(rows, label)).toEqual([
      { id: 'a', label: 'Alpha', value: 4 },
      { id: 'b', label: 'Bravo', value: 3 },
    ])
  })
})

describe('enrolment percentage', () => {
  it('uses the school rows only, so classes are not counted twice', () => {
    const rows = [
      { school_id: 's', class_id: null, served: 90, target: 100 },
      { school_id: 's', class_id: 'c1', served: 40, target: 50 },
      { school_id: 's', class_id: 'c2', served: 50, target: 50 },
      { school_id: 't', class_id: null, served: '30', target: '50' },
    ]
    expect(percentOfEnrolment(rows)).toBe(80)
  })
  it('is null when there is no target', () => {
    expect(percentOfEnrolment([])).toBeNull()
    expect(percentOfEnrolment([{ school_id: 's', class_id: null, served: 5, target: null }])).toBeNull()
  })
})

describe('kitchens reported', () => {
  it('counts entered out of entered plus missing on the day; closed and future days are not expected', () => {
    const rows = [
      { place_id: 'k1', day: '2026-12-18', state: 'entered' },
      { place_id: 'k2', day: '2026-12-18', state: 'missing' },
      { place_id: 'k3', day: '2026-12-18', state: 'not_working' },
      { place_id: 'k4', day: '2026-12-18', state: 'future' },
      { place_id: 'k1', day: '2026-12-17', state: 'missing' },
    ]
    expect(reportedTile(rows, '2026-12-18')).toEqual({ entered: 1, expected: 2 })
  })
})

describe('balances', () => {
  it('names and sorts by place then item', () => {
    const rows = [
      { place_id: 'b', item_id: 'b', qty: '2' },
      { place_id: 'a', item_id: 'c', qty: -1 },
      { place_id: 'a', item_id: 'a', qty: 4 },
    ]
    expect(balanceLines(rows, label, label)).toEqual([
      { place: 'Alpha', item: 'Alpha', qty: 4 },
      { place: 'Alpha', item: 'Charlie', qty: -1 },
      { place: 'Bravo', item: 'Bravo', qty: 2 },
    ])
  })
})

describe('date presets', () => {
  const now = new Date(2026, 11, 18) // Friday 18 Dec 2026
  it('ends today and starts at the right boundary', () => {
    expect(presetRange('today', now)).toEqual({ from: '2026-12-18', to: '2026-12-18' })
    expect(presetRange('week', now)).toEqual({ from: '2026-12-14', to: '2026-12-18' })
    expect(presetRange('month', now)).toEqual({ from: '2026-12-01', to: '2026-12-18' })
    expect(presetRange('quarter', now)).toEqual({ from: '2026-10-01', to: '2026-12-18' })
    expect(presetRange('year', now)).toEqual({ from: '2026-01-01', to: '2026-12-18' })
  })
  it('a Monday starts its own week and a Sunday belongs to the week before', () => {
    expect(presetRange('week', new Date(2026, 11, 14)).from).toBe('2026-12-14')
    expect(presetRange('week', new Date(2026, 11, 20)).from).toBe('2026-12-14')
  })
  it('picks a grain that suits the range', () => {
    expect(defaultGrain('week')).toBe('day')
    expect(defaultGrain('year')).toBe('month')
  })
})

describe('places at or beneath a place', () => {
  const places = [
    { id: 'c', parent_id: null },
    { id: 'r1', parent_id: 'c' },
    { id: 'r2', parent_id: 'c' },
    { id: 'k1', parent_id: 'r1' },
    { id: 's1', parent_id: 'r1' },
    { id: 'cl1', parent_id: 's1' },
    { id: 'k2', parent_id: 'r2' },
  ]

  it('a region gives itself and everything under it, not its sibling', () => {
    expect(placesAtOrBeneath(places, 'r1').sort()).toEqual(['cl1', 'k1', 'r1', 's1'])
  })

  it('a leaf gives itself only', () => {
    expect(placesAtOrBeneath(places, 'k2')).toEqual(['k2'])
  })
})
