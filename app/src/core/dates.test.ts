import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  formatDateTime, formatDay, formatDayShort, formatDayTitle, formatMonth, formatRange, formatTick, formatTime, weekdayNames,
} from './dates'
import { setActiveSettings } from './placeSettings'

const nb = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ')

afterEach(() => setActiveSettings({ timezone: null, currency: null, locale: null }))

describe('formatDay', () => {
  it('writes the weekday, month and day', () => {
    expect(formatDay('2026-12-20', 'en')).toBe('Sunday, December 20')
    expect(formatDay('2026-12-20', 'fr')).toBe('dimanche 20 décembre')
  })
})

describe('formatDayTitle', () => {
  it('is the long day, or the short weekday and month on a narrow screen', () => {
    expect(formatDayTitle('2026-12-16', 'en', false)).toBe('Wednesday, December 16')
    expect(formatDayTitle('2026-12-16', 'en', true)).toBe('Wed, Dec 16')
    expect(formatDayTitle('2026-12-16', 'fr', false)).toBe('mercredi 16 décembre')
    expect(formatDayTitle('2026-12-16', 'fr', true)).toBe('mer. 16 déc.')
  })
})

describe('formatDayShort', () => {
  it('writes the month and day, with the year or weekday when asked', () => {
    expect(formatDayShort('2026-12-20', 'en')).toBe('Dec 20')
    expect(formatDayShort('2026-12-20', 'fr')).toBe('20 déc.')
    expect(formatDayShort('2026-12-20', 'en', { year: true })).toBe('Dec 20, 2026')
    expect(formatDayShort('2026-12-20', 'en', { weekday: true })).toBe('Sun, Dec 20')
  })
})

describe('formatRange', () => {
  it('shares the month when both days are in it', () => {
    expect(formatRange('2026-12-20', '2026-12-26', 'en')).toBe('Dec 20 to 26')
    expect(nb(formatRange('2026-12-20', '2026-12-26', 'fr'))).toBe('20 au 26 déc.')
  })
  it('names both months across a month end', () => {
    expect(formatRange('2026-11-28', '2026-12-03', 'en')).toBe('Nov 28 to Dec 3')
    expect(nb(formatRange('2026-11-28', '2026-12-03', 'fr'))).toBe('28 nov. au 3 déc.')
  })
  it('adds the years across a year end', () => {
    expect(formatRange('2026-12-28', '2027-01-03', 'en')).toBe('Dec 28, 2026 to Jan 3, 2027')
    expect(nb(formatRange('2026-12-28', '2027-01-03', 'fr'))).toBe('28 déc. 2026 au 3 janv. 2027')
  })
  it('is one day when both ends are the same', () => {
    expect(formatRange('2026-12-20', '2026-12-20', 'en')).toBe('Dec 20')
  })
})

describe('formatMonth', () => {
  it('takes a day or a year and month', () => {
    expect(formatMonth('2026-12-20', 'en')).toBe('December 2026')
    expect(formatMonth('2026-12', 'fr')).toBe('décembre 2026')
  })
})

describe('weekdayNames and formatTick', () => {
  it('lists the week from Monday', () => {
    expect(weekdayNames('en')[0]).toBe('Mon')
    expect(weekdayNames('en')).toHaveLength(7)
    expect(weekdayNames('fr')[6]).toBe('dim.')
  })
  it('writes one part of a day', () => {
    expect(formatTick('2026-12-20', 'en', 'day')).toBe('20')
    expect(formatTick('2026-12-20', 'en', 'dayMonth')).toBe('Dec 20')
    expect(formatTick('2026-12-20', 'en', 'month')).toBe('Dec')
    expect(formatTick('2026-12-20', 'en', 'year')).toBe('2026')
  })
})

describe('formatTime and formatDateTime', () => {
  const at = new Date('2026-12-20T09:44:00Z')
  it('write a moment in the place\'s time zone', () => {
    setActiveSettings({ timezone: 'Africa/Nairobi', currency: null, locale: 'en' })
    expect(formatTime(at, 'en-GB')).toBe('12:44')
    expect(formatDateTime(at, 'en-GB')).toContain('12:44')
    setActiveSettings({ timezone: 'Europe/London', currency: null, locale: 'en' })
    expect(formatTime(at, 'en-GB')).toBe('09:44')
  })
  it('takes a time zone of its own and the language\'s order', () => {
    const s = formatDateTime(new Date('2026-12-20T05:30:00Z'), 'fr', 'Pacific/Tahiti')
    expect(s).toContain('19/12/2026')
    expect(s).toContain('19:30')
    expect(formatTime(at, 'en-GB', 'Asia/Tokyo')).toBe('18:44')
  })
})

/** Ways a screen writes a date itself instead of calling these helpers, as "what". */
export function dateViolations(source: string, path = 'x.tsx'): string[] {
  const found: string[] = []
  if (/toLocale(Date|Time)?String\s*\(/.test(source)) found.push('toLocale…String')
  if (/Intl\.DateTimeFormat/.test(source)) found.push('Intl.DateTimeFormat')
  // A stored date shown as it is: {x.period_start}, `${x.invoice_date}`, {r.day}.
  // Attributes that carry a date for the code (keys, test ids, input values) are not text on a screen.
  const shown = source.replace(/\b(key|data-[\w-]+|value|min|max)=\{(`[^`]*`|[^}]*)\}/g, '')
  if (path.endsWith('.tsx') && /[{$]\{?\s*[\w.?]*\.(day|\w+_(date|start|end|from|to|on))\s*\}/.test(shown)) found.push('ISO date printed directly')
  return found
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return files(p)
    return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : []
  })
}

describe('screens write dates through the helpers', () => {
  it('no file in modules/ formats or prints a date itself', () => {
    const root = join(__dirname, '..', 'modules')
    const bad = files(root).flatMap((f) => dateViolations(readFileSync(f, 'utf8'), f).map((w) => `${relative(root, f).split(sep).join('/')}: ${w}`))
    expect(bad).toEqual([])
  })
  it('catches the usual ways', () => {
    expect(dateViolations('d.toLocaleDateString()')).toEqual(['toLocale…String'])
    expect(dateViolations('new Intl.DateTimeFormat(l)')).toEqual(['Intl.DateTimeFormat'])
    expect(dateViolations('<p>{r.period_start}</p>')).toEqual(['ISO date printed directly'])
    expect(dateViolations('`${x.day} · ${y}`')).toEqual(['ISO date printed directly'])
    expect(dateViolations('<p>{formatDay(r.day, l)}</p>')).toEqual([])
  })
})
