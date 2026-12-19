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
