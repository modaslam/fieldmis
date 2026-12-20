import 'fake-indexeddb/auto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openLocalStore, type LocalStore } from './db'
import { watchQuery } from './store'

// The contract every LocalStore implementation keeps. Run against IndexedDB,
// the only implementation; a second one (SQLite in the wrapper) runs the same.

let db: LocalStore
let n = 0

beforeEach(async () => {
  db = openLocalStore(`store-test-${++n}`)
  await db.open()
})
afterEach(async () => {
  db.close()
  await db.delete()
})

const r = (id: string, report_id: string, extra: Record<string, unknown> = {}) => ({ id, report_id, ...extra })

describe('LocalStore contract', () => {
  it('puts, gets, updates and deletes by primary key', async () => {
    await db.table('count_line').put(r('a', 'R1', { value: 1 }))
    expect(await db.table('count_line').get('a')).toEqual(r('a', 'R1', { value: 1 }))
    expect(await db.table('count_line').update('a', { value: 2 })).toBe(1)
    expect(await db.table('count_line').update('missing', { value: 2 })).toBe(0)
    expect((await db.table('count_line').get('a')).value).toBe(2)
    await db.table('count_line').delete('a')
    expect(await db.table('count_line').get('a')).toBeUndefined()
  })

  it('finds rows by index: equals, anyOf, between', async () => {
    await db.table('count_line').bulkPut([r('a', 'R1'), r('b', 'R1'), r('c', 'R2'), r('d', 'R3')])
    const ids = (rows: { id: string }[]) => rows.map((x) => x.id).sort()
    expect(ids(await db.table('count_line').where('report_id').equals('R1').toArray())).toEqual(['a', 'b'])
    expect(ids(await db.table('count_line').where('report_id').anyOf(['R2', 'R3']).toArray())).toEqual(['c', 'd'])
    expect(await db.table('count_line').where('report_id').equals('R1').count()).toBe(2)

    await db.table('daily_report').bulkPut([
      { id: '1', place_id: 'P', report_date: '2026-01-01' },
      { id: '2', place_id: 'P', report_date: '2026-01-02' },
      { id: '3', place_id: 'Q', report_date: '2026-01-02' },
    ])
    const idx = db.table('daily_report').where('[place_id+report_date]')
    expect(ids(await idx.between(['P', '2026-01-01'], ['P', '2026-01-02']).toArray())).toEqual(['1'])
    expect(ids(await idx.between(['P', '2026-01-01'], ['P', '2026-01-02'], true, true).toArray())).toEqual(['1', '2'])
    expect(ids(await idx.between(['P', ''], ['P', '\uffff']).toArray())).toEqual(['1', '2'])
  })

  it('sorts and reverses', async () => {
    await db.table('notification').bulkPut([
      { id: 'x', created_at: '2026-01-02' },
      { id: 'y', created_at: '2026-01-03' },
      { id: 'z', created_at: '2026-01-01' },
    ])
    expect((await db.table('notification').orderBy('created_at').reverse().toArray()).map((x) => x.id)).toEqual(['y', 'x', 'z'])
    expect((await db.table('notification').orderBy('created_at').sortBy('id')).map((x) => x.id)).toEqual(['x', 'y', 'z'])
  })

  it('a failure inside a transaction undoes every write in it', async () => {
    await expect(db.transaction('rw', ['count_line', 'outbox'], async () => {
      await db.table('count_line').put(r('a', 'R1'))
      await db.table('outbox').add({ mutation_id: 'm1', table: 'count_line', status: 'pending' })
      throw new Error('stop')
    })).rejects.toThrow('stop')
    expect(await db.table('count_line').count()).toBe(0)
    expect(await db.table('outbox').count()).toBe(0)
  })

  it('add refuses a key that exists', async () => {
    await db.table('outbox').add({ mutation_id: 'm1', status: 'pending' })
    await expect(db.table('outbox').add({ mutation_id: 'm1', status: 'pending' })).rejects.toThrow()
  })

  it('watchQuery answers again after a write to a store it read', async () => {
    const seen: number[] = []
    const stop = watchQuery(() => db.table('count_line').count(), (v) => seen.push(v), (e) => { throw e })
    await until(() => seen.length >= 1)
    await db.table('count_line').put(r('a', 'R1'))
    await until(() => seen.at(-1) === 1)
    stop()
    expect(seen[0]).toBe(0)
  })
})

describe('only the store implementation uses Dexie', () => {
  it('no other file under src imports dexie', () => {
    const src = resolve(import.meta.dirname, '..')
    const allowed = new Set(['sync/store.ts', 'sync/db.ts'])
    const offenders = walk(src)
      .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f))
      .map((f) => relative(src, f).replaceAll('\\', '/'))
      .filter((f) => !allowed.has(f) && /from 'dexie'/.test(readFileSync(join(src, f), 'utf8')))
    expect(offenders).toEqual([])
  })
})

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((res) => setTimeout(res, 10))
  expect(ok()).toBe(true)
}
