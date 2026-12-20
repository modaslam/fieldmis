import { describe, expect, it } from 'vitest'
import { chooseScale, niceStep } from './chartScale'

describe('niceStep', () => {
  it('rounds up to 1, 2, 2.5 or 5 times a power of ten', () => {
    expect(niceStep(0.7)).toBe(1)
    expect(niceStep(1.3)).toBe(2)
    expect(niceStep(2.2)).toBe(2.5)
    expect(niceStep(181.25)).toBe(200)
    expect(niceStep(240)).toBe(250)
    expect(niceStep(3100)).toBe(5000)
    expect(niceStep(6000)).toBe(10000)
  })
})

describe('chooseScale (design section 6)', () => {
  it('starts at zero when the values spread over more than the top half', () => {
    const s = chooseScale([120, 300, 410])
    expect(s.fromZero).toBe(true)
    expect(s.min).toBe(0)
    expect(s.max).toBeGreaterThanOrEqual(410)
    expect(s.ticks[0]).toBe(0)
  })

  it('does not start at zero when every value sits high, and says where it starts', () => {
    // The mockup's month: served 1,755 to 2,312 against 2,480 enrolled.
    const s = chooseScale([2120, 2312, 1755, 2480])
    expect(s.fromZero).toBe(false)
    expect(s.min).toBe(1600)
    expect(s.max).toBe(2600)
    expect(s.step).toBe(200)
    expect(s.ticks).toEqual([1600, 1800, 2000, 2200, 2400, 2600])
  })

  it('keeps every value inside the scale', () => {
    for (const vs of [[5, 7, 9], [1001, 1003], [0.4, 0.9], [18, 19, 20, 21]]) {
      const s = chooseScale(vs)
      expect(s.min).toBeLessThanOrEqual(Math.min(...vs))
      expect(s.max).toBeGreaterThanOrEqual(Math.max(...vs))
      expect(s.ticks[0]).toBe(s.min)
      expect(s.ticks[s.ticks.length - 1]).toBe(s.max)
    }
  })

  it('falls back to zero when the floor would reach it', () => {
    // 60 to 100: the top half, but a step of 10 puts the floor at 60, not zero.
    expect(chooseScale([60, 100]).fromZero).toBe(false)
    // 51 to 100 with a step of 20 floors to 40; still above zero.
    expect(chooseScale([51, 100]).min).toBe(40)
    // A value of zero always means zero.
    expect(chooseScale([0, 90, 100]).fromZero).toBe(true)
  })

  it('starts at zero for one value or the same value every day', () => {
    expect(chooseScale([42]).fromZero).toBe(true)
    expect(chooseScale([42, 42, 42]).min).toBe(0)
  })

  it('has a usable scale with no values', () => {
    const s = chooseScale([])
    expect(s).toMatchObject({ min: 0, fromZero: true })
    expect(s.max).toBeGreaterThan(0)
  })

  it('uses whole steps for counts', () => {
    const s = chooseScale([1, 2], { whole: true })
    expect(s.step).toBe(1)
    expect(s.ticks.every(Number.isInteger)).toBe(true)
  })

  it('gives tick values without floating point noise', () => {
    const s = chooseScale([0.1, 0.7])
    for (const t of s.ticks) expect(String(t).length).toBeLessThan(6)
  })
})
