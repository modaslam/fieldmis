import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openLocalStore, type LocalStore, type OutboxRecord } from './db'
import { unsentIds, write } from './outbox'
import type { IndexedDbStore } from './store'

const K1 = 'b0000000-0000-0000-0000-000000000001'

let db: LocalStore
let n = 0

beforeEach(async () => {
  db = openLocalStore(`outbox-test-${++n}`)
  await db.open()
})

afterEach(async () => {
  vi.restoreAllMocks()
  await db.delete()
})

const outbox = async () => (await db.table('outbox').orderBy('seq').toArray()) as OutboxRecord[]

describe('write', () => {
  it('puts the row in the store and one record in the outbox', async () => {
    const row = await write(db, 'calendar_exception', { place_id: K1, day: '2027-01-04', kind: 'closed' }, { reason: 'holiday' })

    expect(row.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(await db.table('calendar_exception').get(row.id as string)).toEqual(row)
    const [rec, ...rest] = await outbox()
    expect(rest).toEqual([])
    expect(rec).toMatchObject({
      table: 'calendar_exception',
      op: 'upsert',
      row: { id: row.id, place_id: K1, day: '2027-01-04', kind: 'closed' },
      base_version: null,
      reason: 'holiday',
      status: 'pending',
    })
  })

  it('sends only the columns set, with the local version as base_version', async () => {
    await db.table('place').put({ id: K1, name: 'K1', type_key: 'kitchen', version: 4, updated_at: 'x' })

    const row = await write(db, 'place', { id: K1, name: 'Kitchen one', version: 99, updated_at: 'device' })

    expect(row).toMatchObject({ id: K1, name: 'Kitchen one', type_key: 'kitchen', version: 4, updated_at: 'x' })
    const [rec] = await outbox()
    expect(rec.row).toEqual({ id: K1, name: 'Kitchen one' })
    expect(rec.base_version).toBe(4)
  })

  it('delete marks the row deleted and sends only its id', async () => {
    await db.table('place').put({ id: K1, name: 'K1', version: 2, deleted_at: null })

    const row = await write(db, 'place', { id: K1 }, { op: 'delete' })

    expect(row.deleted_at).toEqual(expect.any(String))
    const [rec] = await outbox()
    expect(rec).toMatchObject({ op: 'delete', row: { id: K1 }, base_version: 2 })
  })

  it('a failed outbox append leaves the store unchanged', async () => {
    await db.table('place').put({ id: K1, name: 'K1', version: 1 })
    const taken = 'aaaaaaaa-0000-4000-8000-000000000001'
    await db.table('outbox').add({ mutation_id: taken, table: 'place', op: 'upsert', row: { id: 'other' },
      base_version: null, reason: null, created_at: '', status: 'pending' } satisfies OutboxRecord)
    // the outbox record gets a mutation id already in the outbox: the unique index refuses it
    vi.spyOn(crypto, 'randomUUID').mockReturnValue(taken)

    await expect(write(db, 'place', { id: K1, name: 'renamed' })).rejects.toThrow()

    expect(await db.table('place').get(K1)).toEqual({ id: K1, name: 'K1', version: 1 })
    expect(await outbox()).toHaveLength(1)
  })

  it('a failed store write leaves the outbox unchanged', async () => {
    ;(db as IndexedDbStore).dexie.table('place').hook('creating', () => {
      throw new Error('disk full')
    })

    await expect(write(db, 'place', { name: 'new' })).rejects.toThrow('disk full')

    expect(await db.table('place').count()).toBe(0)
    expect(await outbox()).toEqual([])
  })

  it('refuses to delete a row the store does not have, writing nothing', async () => {
    await expect(write(db, 'place', { id: K1 }, { op: 'delete' })).rejects.toThrow()
    expect(await outbox()).toEqual([])
  })
})

describe('unsentIds', () => {
  it('lists the ids with an outbox record, per table', async () => {
    const a = await write(db, 'place', { name: 'A' })
    const b = await write(db, 'calendar_exception', { place_id: K1, day: '2027-01-04', kind: 'closed' })

    const ids = await unsentIds(db)

    expect(ids.get('place')).toEqual(new Set([a.id]))
    expect(ids.get('calendar_exception')).toEqual(new Set([b.id]))
  })
})
