import { describe, expect, it } from 'vitest'
import {
  balanceLines, barsByGroup, countedPlaces, targetByPeriod, workingDays, isLow, missingByPeriod, percentOfTarget, placesAtOrBeneath, rankByShare, reportedTile, servedPoints, stockLines, timeSeries, total, usageByItem,
} from './watchData'
import { defaultGrain, periodEnd, periodStart, presetRange } from './dateRange'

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
      { top_id: 's', place_id: null, served: 90, target: 100 },
      { top_id: 's', place_id: 'c1', served: 40, target: 50 },
      { top_id: 's', place_id: 'c2', served: 50, target: 50 },
      { top_id: 't', place_id: null, served: '30', target: '50' },
    ]
    expect(percentOfTarget(rows)).toBe(80)
  })
  it('is null when there is no target', () => {
    expect(percentOfTarget([])).toBeNull()
    expect(percentOfTarget([{ top_id: 's', place_id: null, served: 5, target: null }])).toBeNull()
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

describe('ranked by share (T47)', () => {
  const name = (id: string) => ({ a: 'Alpha', b: 'Bravo', c: 'Charlie', d: 'Delta' })[id] ?? ''
  it('takes the top rows only, highest share first, places without a target last', () => {
    const { lines, total } = rankByShare([
      { top_id: 'a', place_id: null, served: 90, target: 100 },
      { top_id: 'a', place_id: 'a1', served: 90, target: 100 },
      { top_id: 'b', place_id: null, served: '97', target: '100' },
      { top_id: 'c', place_id: null, served: 40, target: null },
      { top_id: 'd', place_id: null, served: 84, target: 100 },
    ], name)
    expect(lines.map((l) => l.label)).toEqual(['Bravo', 'Alpha', 'Delta', 'Charlie'])
    expect(lines[0].share).toBe(97)
    expect(lines[3].share).toBeNull()
    expect(total).toEqual({ served: 311, target: 300, share: 103.7 })
  })
  it('marks a line low only when it is well under the total share', () => {
    expect(isLow({ share: 84 }, 93)).toBe(true)
    expect(isLow({ share: 90 }, 93)).toBe(false)
    expect(isLow({ share: null }, 93)).toBe(false)
    expect(isLow({ share: 50 }, null)).toBe(false)
  })
})

describe('missing reports on the chart (T47)', () => {
  it('counts missing places per period and keeps a point for a period with nothing served', () => {
    const missing = missingByPeriod([
      { place_id: 'k1', day: '2026-12-16', state: 'missing' },
      { place_id: 'k2', day: '2026-12-16', state: 'entered' },
      { place_id: 'k1', day: '2026-12-17', state: 'missing' },
      { place_id: 'k2', day: '2026-12-17', state: 'missing' },
      { place_id: 'k1', day: '2026-12-19', state: 'not_working' },
    ], (d) => periodStart(d, 'day'))
    expect([...missing.entries()]).toEqual([['2026-12-16', 1], ['2026-12-17', 2]])
    const points = servedPoints([{ x: '2026-12-15', y: 200 }, { x: '2026-12-16', y: 120 }], new Map([['2026-12-15', 210]]), missing)
    expect(points).toEqual([
      { x: '2026-12-15', served: 200, target: 210, missing: 0 },
      { x: '2026-12-16', served: 120, target: null, missing: 1 },
      { x: '2026-12-17', served: 0, target: null, missing: 2 },
    ])
  })
  it('names periods the way count_summary does', () => {
    expect(periodStart('2026-12-17', 'week')).toBe('2026-12-14')
    expect(periodStart('2026-12-14', 'week')).toBe('2026-12-14')
    expect(periodStart('2026-12-20', 'week')).toBe('2026-12-14')
    expect(periodStart('2026-11-17', 'quarter')).toBe('2026-10-01')
    expect(periodStart('2026-02-17', 'month')).toBe('2026-02-01')
    expect(periodEnd('2026-12-14', 'week')).toBe('2026-12-20')
    expect(periodEnd('2026-02-01', 'month')).toBe('2026-02-28')
    expect(periodEnd('2026-10-01', 'quarter')).toBe('2026-12-31')
  })
})

describe('stock lines (T47)', () => {
  it('puts balance and use side by side per place and item', () => {
    const lines = stockLines(
      [{ place_id: 'k1', item_id: 'rice', qty: '72.5' }, { place_id: 'k1', item_id: 'oil', qty: -2 }],
      [{ place_id: 'k1', item_id: 'rice', period: '2026-01-01', qty: 164 }, { place_id: 'k2', item_id: 'rice', period: '2026-01-01', qty: '3' }],
      (id) => ({ k1: 'North kitchen', k2: 'Lake kitchen' })[id] ?? '', (id) => ({ rice: 'Rice', oil: 'Oil' })[id] ?? '', (id) => (id === 'oil' ? 'l' : 'kg'),
    )
    expect(lines).toEqual([
      { key: 'k2|rice', place: 'Lake kitchen', item: 'Rice', unit: 'kg', qty: 0, used: 3 },
      { key: 'k1|oil', place: 'North kitchen', item: 'Oil', unit: 'l', qty: -2, used: 0 },
      { key: 'k1|rice', place: 'North kitchen', item: 'Rice', unit: 'kg', qty: 72.5, used: 164 },
    ])
  })
})

describe('the comparison line (T47)', () => {
  it('takes the places beneath each top place, or the top place when its lines sit there', () => {
    expect(countedPlaces([
      { top_id: 's1', place_id: null, served: 10, target: 12 },
      { top_id: 's1', place_id: 'c1', served: 10, target: 12 },
      { top_id: 's2', place_id: null, served: 5, target: 6 },
    ]).sort()).toEqual(['c1', 's2'])
  })
  it('adds every counted target on every working day, reported or not', () => {
    const days = workingDays([
      { place_id: 'k1', day: '2026-12-14', state: 'entered' },
      { place_id: 'k1', day: '2026-12-15', state: 'missing' },
      { place_id: 'k1', day: '2026-12-19', state: 'not_working' },
    ])
    expect(days).toEqual(['2026-12-14', '2026-12-15'])
    const spans = [
      { place_id: 'c1', value: 40, valid_from: '2026-01-01', valid_to: '2026-12-14' },
      { place_id: 'c1', value: '42', valid_from: '2026-12-15', valid_to: null },
      { place_id: 'c2', value: 30, valid_from: '2026-01-01', valid_to: null },
    ]
    expect([...targetByPeriod(spans, days, (d) => periodStart(d, 'day')).entries()])
      .toEqual([['2026-12-14', 70], ['2026-12-15', 72]])
    expect([...targetByPeriod(spans, days, (d) => periodStart(d, 'week')).entries()]).toEqual([['2026-12-14', 142]])
  })
})
