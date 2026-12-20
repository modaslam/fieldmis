import { describe, expect, it } from 'vitest'
import { timeAgo } from './timeAgo'

const now = new Date('2026-12-20T12:00:00Z')

describe('timeAgo', () => {
  it('uses minutes, hours and days', () => {
    expect(timeAgo('2026-12-20T11:55:00Z', now, 'en')).toBe('5 minutes ago')
    expect(timeAgo('2026-12-20T09:00:00Z', now, 'en')).toBe('3 hours ago')
    expect(timeAgo('2026-12-18T12:00:00Z', now, 'en')).toBe('2 days ago')
  })
  it('says this minute for the last minute, and never the future', () => {
    expect(timeAgo('2026-12-20T11:59:30Z', now, 'en')).toBe('this minute')
    expect(timeAgo('2026-12-20T12:30:00Z', now, 'en')).toBe('this minute')
  })
  it('follows the language', () => {
    expect(timeAgo('2026-12-18T12:00:00Z', now, 'fr')).toBe('avant-hier')
  })
})
