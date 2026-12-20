export type Preset = 'today' | 'week' | 'month' | 'quarter' | 'year' | 'custom'
export type Grain = 'day' | 'week' | 'month' | 'quarter' | 'year'

export const PRESETS: Preset[] = ['today', 'week', 'month', 'quarter', 'year', 'custom']
export const GRAINS: Grain[] = ['day', 'week', 'month', 'quarter', 'year']

export interface DateRange { from: string; to: string }

/** A date as yyyy-mm-dd in the device's own calendar. */
export function isoDay(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

/** The range a preset stands for, ending today. Weeks start on Monday. */
export function presetRange(preset: Exclude<Preset, 'custom'>, now: Date = new Date()): DateRange {
  const to = isoDay(now)
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  switch (preset) {
    case 'today':
      break
    case 'week':
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
      break
    case 'month':
      start.setDate(1)
      break
    case 'quarter':
      start.setMonth(Math.floor(start.getMonth() / 3) * 3, 1)
      break
    case 'year':
      start.setMonth(0, 1)
      break
  }
  return { from: isoDay(start), to }
}

/** A grain that suits the length of a range, used when a preset is picked. */
export function defaultGrain(preset: Preset): Grain {
  if (preset === 'year') return 'month'
  if (preset === 'quarter') return 'week'
  return 'day'
}

const utc = (day: string) => new Date(`${day}T00:00:00Z`)
const ymd = (d: Date) => d.toISOString().slice(0, 10)

/**
 * The first day of the period `day` falls in, as count_summary names periods:
 * ISO weeks from Monday, calendar months, quarters and years.
 */
export function periodStart(day: string, grain: Grain): string {
  const d = utc(day)
  switch (grain) {
    case 'day':
      return day
    case 'week':
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
      return ymd(d)
    case 'month':
      return `${day.slice(0, 7)}-01`
    case 'quarter':
      return `${day.slice(0, 4)}-${String(Math.floor(d.getUTCMonth() / 3) * 3 + 1).padStart(2, '0')}-01`
    case 'year':
      return `${day.slice(0, 4)}-01-01`
  }
}

/** The last day of the period that starts on `start`. */
export function periodEnd(start: string, grain: Grain): string {
  const d = utc(start)
  switch (grain) {
    case 'day':
      return start
    case 'week':
      d.setUTCDate(d.getUTCDate() + 6)
      return ymd(d)
    case 'month':
      return ymd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)))
    case 'quarter':
      return ymd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 3, 0)))
    case 'year':
      return `${start.slice(0, 4)}-12-31`
  }
}
