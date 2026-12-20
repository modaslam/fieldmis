// The one place dates and times are written for a screen. Screens call these and never
// format a date themselves (dates.test.ts checks `modules/`). A day is a plain calendar
// date (yyyy-mm-dd) and carries no time zone; a moment is a Date and is written in the
// place's time zone. Exports and file names keep ISO dates and do not come through here.
import i18n from './i18n'
import { activeSettings } from './placeSettings'

const at = (day: string) => new Date(`${day.slice(0, 10)}T00:00:00Z`)
const UTC = { timeZone: 'UTC' } as const
const inPlace = (timezone: string | null) => (timezone ? { timeZone: timezone } : {})

/** A day as a title: "Sunday, December 20". */
export function formatDay(day: string, lang: string): string {
  return new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long', ...UTC }).format(at(day))
}

/** A day as a page title: the long form, or "Sun, Dec 20" when `narrow` (phones under 480 wide). */
export function formatDayTitle(day: string, lang: string, narrow: boolean): string {
  return narrow ? formatDayShort(day, lang, { weekday: true }) : formatDay(day, lang)
}

/** A short day: "Dec 20". `year` adds the year ("Dec 20, 2026"), `weekday` the day name ("Sun, Dec 20"). */
export function formatDayShort(day: string, lang: string, o: { year?: boolean; weekday?: boolean } = {}): string {
  return new Intl.DateTimeFormat(lang, {
    ...(o.weekday ? { weekday: 'short' } : {}), day: 'numeric', month: 'short', ...(o.year ? { year: 'numeric' } : {}), ...UTC,
  }).format(at(day))
}

/** A span of days: "Dec 20 to 26", "Dec 28 to Jan 3"; the years show only when the span crosses a year end. */
export function formatRange(from: string, to: string, lang: string): string {
  if (from === to) return formatDayShort(from, lang)
  const crossYear = from.slice(0, 4) !== to.slice(0, 4)
  const word = ` ${i18n.t('dates.to', { lng: lang })} `
  return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', ...(crossYear ? { year: 'numeric' } : {}), ...UTC })
    .formatRangeToParts(at(from), at(to))
    .map((p) => (p.type === 'literal' && p.source === 'shared' && /[–-]/.test(p.value) ? word : p.value))
    .join('')
}

/** A month, from a day or a "yyyy-mm": "December 2026". */
export function formatMonth(day: string, lang: string): string {
  const ym = day.slice(0, 7)
  return new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', ...UTC }).format(at(`${ym}-01`))
}

/** Seven short day names, Monday first, for the head of a calendar. */
export function weekdayNames(lang: string): string[] {
  const f = new Intl.DateTimeFormat(lang, { weekday: 'short', ...UTC })
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 1 + i))))
}

/** One part of a day, for the ticks along a chart: "20", "Dec 20", "Dec" or "2026". */
export function formatTick(day: string, lang: string, part: 'day' | 'dayMonth' | 'month' | 'year'): string {
  const o = {
    day: { day: 'numeric' }, dayMonth: { day: 'numeric', month: 'short' }, month: { month: 'short' }, year: { year: 'numeric' },
  } as const
  return new Intl.DateTimeFormat(lang, { ...o[part], ...UTC }).format(at(day))
}

/** The hour and minute of a moment at a time zone (the active place's when none is given). */
export function formatTime(d: Date, lang: string, timezone: string | null = activeSettings().timezone): string {
  return new Intl.DateTimeFormat(lang, { timeStyle: 'short', ...inPlace(timezone) }).format(d)
}

/** A moment, in the place's time zone and the language's order. */
export function formatDateTime(d: Date, lang: string, timezone: string | null = activeSettings().timezone): string {
  return new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'short', ...inPlace(timezone) }).format(d)
}
