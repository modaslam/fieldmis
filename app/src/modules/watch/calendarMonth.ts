import { isoDay } from './dateRange'
import type { CalendarRow } from './watchData'

// The month grid's data: the server's entry_calendar states laid over the days
// of a month. Pure, so the grid's colours and dates can be checked without a page.

export type CalendarState = 'entered' | 'missing' | 'not_working' | 'future'

export interface MonthCell {
  day: string
  dayOfMonth: number
  /** The server's state for that place and day; null when the server gave no row. */
  state: CalendarState | null
}

/** The first and last day of a month, as yyyy-mm-dd. month is 1 to 12. */
export function monthRange(year: number, month: number): { from: string; to: string } {
  const last = new Date(year, month, 0).getDate()
  return { from: isoDay(new Date(year, month - 1, 1)), to: isoDay(new Date(year, month - 1, last)) }
}

/** Every day of a month, as yyyy-mm-dd, in order. */
export function monthDays(year: number, month: number): string[] {
  const count = new Date(year, month, 0).getDate()
  return Array.from({ length: count }, (_, i) => isoDay(new Date(year, month - 1, i + 1)))
}

/** The month `delta` months from the given one. */
export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const d = new Date(year, month - 1 + delta, 1)
  return { year: d.getFullYear(), month: d.getMonth() + 1 }
}

/** One cell per day of the month for one place, from the rows the server gave. */
export function monthCells(rows: CalendarRow[], placeId: string, days: string[]): MonthCell[] {
  const states = new Map<string, CalendarState>(
    rows.filter((r) => r.place_id === placeId).map((r) => [r.day, r.state as CalendarState]),
  )
  return days.map((day) => ({ day, dayOfMonth: Number(day.slice(8, 10)), state: states.get(day) ?? null }))
}

/** The working days up to today that a place has entered, and how many of them there are. */
export function tally(cells: MonthCell[]): { done: number; total: number } {
  const counted = cells.filter((c) => c.state === 'entered' || c.state === 'missing')
  return { done: counted.filter((c) => c.state === 'entered').length, total: counted.length }
}
