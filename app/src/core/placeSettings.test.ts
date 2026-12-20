import { afterEach, describe, expect, it } from 'vitest'
import {
  formatDateTime, formatMoney, formatTime, formatNumber, languageFor, setActiveSettings, settingsFor, todayAt, todayHere,
  type SettingsPlace,
} from './placeSettings'

const places: SettingsPlace[] = [
  { id: 'c1', parent_id: null, timezone: 'Africa/Nairobi', currency_code: 'KES', locale: 'en' },
  { id: 'r1', parent_id: 'c1' },
  { id: 'k1', parent_id: 'r1' },
  { id: 'c2', parent_id: null, timezone: 'Pacific/Tahiti', currency_code: 'XPF', locale: 'fr' },
  { id: 'k2', parent_id: 'c2' },
  // A region that overrides only the currency.
  { id: 'r3', parent_id: 'c2', currency_code: 'EUR' },
  { id: 'k3', parent_id: 'r3' },
]

afterEach(() => setActiveSettings({ timezone: null, currency: null, locale: null }))

describe('settingsFor', () => {
  it('takes each setting from the nearest place at or above that has it', () => {
    expect(settingsFor('k1', places)).toEqual({ timezone: 'Africa/Nairobi', currency: 'KES', locale: 'en' })
    expect(settingsFor('k2', places)).toEqual({ timezone: 'Pacific/Tahiti', currency: 'XPF', locale: 'fr' })
    expect(settingsFor('k3', places)).toEqual({ timezone: 'Pacific/Tahiti', currency: 'EUR', locale: 'fr' })
  })
  it('gives nothing for an unknown place or a place with no settings above it', () => {
    expect(settingsFor('nope', places)).toEqual({ timezone: null, currency: null, locale: null })
    expect(settingsFor(null, places)).toEqual({ timezone: null, currency: null, locale: null })
  })
  it('stops on a loop in the tree', () => {
    const loop: SettingsPlace[] = [{ id: 'a', parent_id: 'b' }, { id: 'b', parent_id: 'a' }]
    expect(settingsFor('a', loop)).toEqual({ timezone: null, currency: null, locale: null })
  })
})

describe('todayAt', () => {
  // 05:30 UTC on the 20th: already the 20th in Nairobi (UTC+3), still the 19th in Tahiti (UTC-10).
  const now = new Date('2026-12-20T05:30:00Z')
  it('is the date at the place, not at the device', () => {
    expect(todayAt('Africa/Nairobi', now)).toBe('2026-12-20')
    expect(todayAt('Pacific/Tahiti', now)).toBe('2026-12-19')
  })
  it('changes day at the place\'s midnight', () => {
    expect(todayAt('Pacific/Tahiti', new Date('2026-12-20T09:59:00Z'))).toBe('2026-12-19')
    expect(todayAt('Pacific/Tahiti', new Date('2026-12-20T10:00:00Z'))).toBe('2026-12-20')
  })
  it('todayHere follows the active place', () => {
    setActiveSettings({ timezone: 'Pacific/Tahiti', currency: 'XPF', locale: 'fr' })
    expect(todayHere(now)).toBe('2026-12-19')
    setActiveSettings({ timezone: 'Africa/Nairobi', currency: 'KES', locale: 'en' })
    expect(todayHere(now)).toBe('2026-12-20')
  })
  it('uses the device calendar when the place has no time zone', () => {
    setActiveSettings({ timezone: null, currency: null, locale: null })
    expect(todayHere(new Date(2026, 11, 5, 23, 59))).toBe('2026-12-05')
  })
})

describe('formatMoney', () => {
  const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ')
  it('shows the place\'s currency in the language\'s own style', () => {
    setActiveSettings({ timezone: null, currency: 'KES', locale: 'en' })
    expect(plain(formatMoney(1234.5, 'en'))).toBe('KES 1,234.50')
    setActiveSettings({ timezone: null, currency: 'XPF', locale: 'fr' })
    // The franc has no minor unit: no decimals.
    expect(plain(formatMoney(1234.5, 'fr'))).toMatch(/^1 23[45] (F ?CFP|XPF)$/)
  })
  it('shows a plain number when the place has no currency', () => {
    setActiveSettings({ timezone: null, currency: null, locale: null })
    expect(formatMoney(12.5, 'en')).toBe('12.50')
  })
  it('an explicit currency wins over the place\'s', () => {
    setActiveSettings({ timezone: null, currency: 'XPF', locale: 'fr' })
    expect(plain(formatMoney(5, 'en', 'USD'))).toBe('$5.00')
  })
})

describe('formatNumber and formatDateTime', () => {
  it('uses the locale\'s separators', () => {
    expect(formatNumber(1234.5, 'en')).toBe('1,234.5')
    expect(formatNumber(1234.5, 'fr').replace(/[\u00a0\u202f]/g, ' ')).toBe('1 234,5')
  })
  it('writes a moment in the place\'s time zone and the language\'s order', () => {
    setActiveSettings({ timezone: 'Pacific/Tahiti', currency: null, locale: 'fr' })
    const s = formatDateTime(new Date('2026-12-20T05:30:00Z'), 'fr')
    expect(s).toContain('19/12/2026')
    expect(s).toContain('19:30')
  })
})

describe('languageFor', () => {
  const have = ['en', 'fr']
  it('prefers the person\'s own choice, then the place, then the default', () => {
    expect(languageFor({ chosen: 'en', place: 'fr', have, fallback: 'en' })).toBe('en')
    expect(languageFor({ chosen: null, place: 'fr', have, fallback: 'en' })).toBe('fr')
    expect(languageFor({ chosen: null, place: 'fr-PF', have, fallback: 'en' })).toBe('fr')
    expect(languageFor({ chosen: null, place: 'de', have, fallback: 'en' })).toBe('en')
    expect(languageFor({ chosen: 'xx', place: null, have, fallback: 'en' })).toBe('en')
  })
})

describe('formatTime', () => {
  it('gives the hour and minute in the place\'s time zone, like formatDateTime', () => {
    const at = new Date('2026-12-20T09:44:00Z')
    setActiveSettings({ timezone: 'Africa/Nairobi', currency: null, locale: 'en' })
    expect(formatTime(at, 'en-GB')).toBe('12:44')
    expect(formatDateTime(at, 'en-GB')).toContain('12:44')
    setActiveSettings({ timezone: 'Europe/London', currency: null, locale: 'en' })
    expect(formatTime(at, 'en-GB')).toBe('09:44')
  })
})
