import { describe, expect, it } from 'vitest'
import { monthCells, monthDays, monthRange, shiftMonth, tally } from './calendarMonth'

describe('month days', () => {
  it('lists every day of the month as yyyy-mm-dd, leap years included', () => {
    expect(monthDays(2026, 2)).toHaveLength(28)
    expect(monthDays(2028, 2)).toHaveLength(29)
    expect(monthRange(2026, 2)).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(monthRange(2026, 12)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  })

  it('moves across year ends', () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 })
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 })
    expect(shiftMonth(2026, 6, 0)).toEqual({ year: 2026, month: 6 })
  })
})

describe('month cells', () => {
  const days = monthDays(2026, 12)
  const rows = [
    { place_id: 'a', day: '2026-12-01', state: 'entered' },
    { place_id: 'a', day: '2026-12-02', state: 'missing' },
    { place_id: 'a', day: '2026-12-05', state: 'not_working' },
    { place_id: 'a', day: '2026-12-30', state: 'future' },
    { place_id: 'b', day: '2026-12-02', state: 'entered' },
  ]

  it('takes each state from the server rows for that place only', () => {
    const cells = monthCells(rows, 'a', days)
    expect(cells).toHaveLength(31)
    expect(cells[0]).toEqual({ day: '2026-12-01', dayOfMonth: 1, state: 'entered' })
    expect(cells[1].state).toBe('missing')
    expect(cells[4].state).toBe('not_working')
    expect(cells[3].state).toBeNull()
    expect(cells[29].state).toBe('future')
    expect(monthCells(rows, 'b', days)[1].state).toBe('entered')
  })

  it('leaves no-row days empty', () => {
    expect(monthCells([], 'a', days).every((c) => c.state === null)).toBe(true)
  })
})

describe('tally', () => {
  it('counts entered of the working days so far, leaving out off days and days to come', () => {
    const cell = (state: 'entered' | 'missing' | 'not_working' | 'future' | null, n: number) => ({ day: `2026-12-${String(n).padStart(2, '0')}`, dayOfMonth: n, state })
    expect(tally([cell('entered', 1), cell('entered', 2), cell('missing', 3), cell('not_working', 4), cell('future', 5), cell(null, 6)]))
      .toEqual({ done: 2, total: 3 })
  })
})
