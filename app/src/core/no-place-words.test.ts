import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Words for place levels and roles come from the database, never from app code.
const BANNED = /\b(kitchens?|schools?|head[ _-]?chef|teachers?|class(?:es)?)\b/i

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? files(p) : [p]
  })
}

describe('place and role words', () => {
  it('do not appear in app/src outside test files', () => {
    const src = resolve(import.meta.dirname, '..')
    const hits = files(src)
      .filter((f) => /\.(ts|tsx|json)$/.test(f) && !/\.test\.tsx?$/.test(f))
      .flatMap((f) => readFileSync(f, 'utf8').split('\n')
        .map((line, i) => ({ f, i: i + 1, line }))
        .filter((x) => BANNED.test(x.line)))
    expect(hits).toEqual([])
  })
})
