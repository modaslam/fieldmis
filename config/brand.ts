// The client's brand (design §2): the accent colour reaches the app as CSS
// variables at build time. No imports and no import.meta, like project.ts: the
// config loader, the Vite build and the app's tests all load this file.

export const DEFAULT_ACCENT = '#1f5c43'
export const MIN_ACCENT_CONTRAST = 4.5

export interface Brand {
  name: string
  accent?: string
  logo?: string
}

function channels(hex: string): [number, number, number] {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) throw new Error(`"${hex}" is not a colour written as #rrggbb`)
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio of a colour against white, 1 to 21. */
export function contrastOnWhite(hex: string): number {
  return 1.05 / (luminance(hex) + 0.05)
}

/** The accent mixed 10% into white: the selected-choice background. */
export function accentSoft(hex: string): string {
  return '#' + channels(hex).map((c) => Math.round(c * 0.1 + 255 * 0.9).toString(16).padStart(2, '0')).join('')
}

/** Throws if the accent is not #rrggbb or is under 4.5:1 against white. */
export function checkAccent(hex: string): void {
  const ratio = contrastOnWhite(hex)
  if (ratio < MIN_ACCENT_CONTRAST)
    throw new Error(`brand.accent ${hex} has contrast ${ratio.toFixed(2)}:1 against white; at least ${MIN_ACCENT_CONTRAST}:1 is needed. Choose a darker colour.`)
}

/** The CSS custom properties the build writes into the page. */
export function brandCss(accent: string = DEFAULT_ACCENT): string {
  checkAccent(accent)
  return `:root{--brand-accent:${accent};--brand-accent-soft:${accentSoft(accent)}}`
}
