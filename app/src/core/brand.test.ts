import { describe, expect, it } from 'vitest'
import { accentSoft, brandCss, checkAccent, contrastOnWhite, DEFAULT_ACCENT } from '../../../config/brand'

describe('brand accent', () => {
  it('measures contrast against white', () => {
    expect(contrastOnWhite('#000000')).toBeCloseTo(21, 1)
    expect(contrastOnWhite('#ffffff')).toBeCloseTo(1, 1)
    expect(contrastOnWhite(DEFAULT_ACCENT)).toBeGreaterThan(4.5)
  })
  it('accepts a dark enough accent', () => {
    expect(() => checkAccent('#1d4f91')).not.toThrow()
    expect(brandCss('#1d4f91')).toContain('--brand-accent:#1d4f91')
  })
  it('refuses a pale accent', () => {
    expect(() => checkAccent('#7fb8a0')).toThrow(/contrast .* against white/)
    expect(() => brandCss('#7fb8a0')).toThrow()
  })
  it('mixes 10% of the accent into white', () => {
    expect(accentSoft('#000000')).toBe('#e6e6e6')
    expect(accentSoft('#ffffff')).toBe('#ffffff')
  })
})
