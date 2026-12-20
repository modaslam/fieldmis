import { describe, expect, it } from 'vitest'
import { needsInstallExplainer } from './pwa'

const iphoneSafari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
const ipadDesktopUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'
const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'

describe('needsInstallExplainer', () => {
  it('is true on iPhone Safari when not installed', () => {
    expect(needsInstallExplainer({ userAgent: iphoneSafari, maxTouchPoints: 5, standalone: false })).toBe(true)
  })
  it('is false once installed', () => {
    expect(needsInstallExplainer({ userAgent: iphoneSafari, maxTouchPoints: 5, standalone: true })).toBe(false)
  })
  it('is true on an iPad that reports a desktop user agent', () => {
    expect(needsInstallExplainer({ userAgent: ipadDesktopUa, maxTouchPoints: 5, standalone: false })).toBe(true)
  })
  it('is false on a Mac and on Android', () => {
    expect(needsInstallExplainer({ userAgent: ipadDesktopUa, maxTouchPoints: 0, standalone: false })).toBe(false)
    expect(needsInstallExplainer({ userAgent: android, maxTouchPoints: 5, standalone: false })).toBe(false)
  })
  it('is false inside the store app, which is installed already', () => {
    expect(needsInstallExplainer({ userAgent: iphoneSafari, maxTouchPoints: 5, standalone: false, native: true })).toBe(false)
  })
})
