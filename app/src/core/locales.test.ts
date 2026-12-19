import { describe, expect, it } from 'vitest'
import { defaultLanguage, resources } from './i18n'

/** Every dotted key path that holds a string. */
function keysOf(node: unknown, prefix = ''): string[] {
  if (typeof node === 'string') return [prefix]
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([k, v]) => keysOf(v, prefix ? `${prefix}.${k}` : k))
  }
  return []
}
function valueAt(node: unknown, path: string): string {
  return path.split('.').reduce<unknown>((n, k) => (n as Record<string, unknown>)[k], node) as string
}
const placeholders = (s: string) => [...s.matchAll(/\{\{\s*(\w+)\s*[,}]/g)].map((m) => m[1]).sort().join(',')

const base = (resources as Record<string, { translation: unknown }>)[defaultLanguage].translation
const baseKeys = keysOf(base).sort()
// i18next plural suffixes: a language may need other forms than English.
const stem = (k: string) => k.replace(/_(zero|one|two|few|many|other)$/, '')
const stems = (keys: string[]) => new Set(keys.map(stem))

describe('language files', () => {
  it('has more than one language', () => {
    expect(Object.keys(resources).length).toBeGreaterThan(1)
  })

  for (const [lang, { translation }] of Object.entries(resources as Record<string, { translation: unknown }>)) {
    if (lang === defaultLanguage) continue
    describe(lang, () => {
      const keys = keysOf(translation)
      it('has every key the default language has', () => {
        const have = stems(keys)
        expect(baseKeys.filter((k) => !have.has(stem(k)))).toEqual([])
      })
      it('has no key the default language lacks', () => {
        const want = stems(baseKeys)
        expect(keys.filter((k) => !want.has(stem(k)))).toEqual([])
      })
      it('has no empty text', () => {
        expect(keys.filter((k) => valueAt(translation, k).trim() === '')).toEqual([])
      })
      it('keeps the same {{placeholders}} as the default language', () => {
        const bad = keys.filter((k) => baseKeys.includes(k) && placeholders(valueAt(translation, k)) !== placeholders(valueAt(base, k)))
        expect(bad).toEqual([])
      })
    })
  }
})
