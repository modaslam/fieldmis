import { describe, expect, it } from 'vitest'
import { versionBelow } from './version'

// The same cases as the server's version_below (supabase/tests/030_app_version_check.test.sql):
// the two must agree, since the device compares when it has nothing to send.
describe('versionBelow', () => {
  it.each([
    ['1.0.0', '1.0.1', true],
    ['0.9', '1', true],
    ['1.9.9', '1.10.0', true],
    ['1.10.0', '1.9.9', false],
    ['1.2', '1.2.0', false],
    ['1.2.0', '1.2.0', false],
    ['2.0.0-beta', '2.0.0', false],
    ['1.x.5', '1.0.6', true],
    ['', '0.0.1', true],
  ])('%s below %s: %s', (a, b, below) => {
    expect(versionBelow(a, b)).toBe(below)
  })
})
