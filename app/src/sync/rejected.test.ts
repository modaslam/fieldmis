import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openLocalStore, type LocalStore, type OutboxRecord } from './db'
import { onLocalWrite, write } from './outbox'
import { reconcile, type ReconcileServer } from './reconcile'
import { discardRejected, listRejected } from './rejected'

let db: LocalStore
let n = 0
beforeEach(async () => {
  db = openLocalStore(`rejected-test-${++n}`)
  await db.open()
})
afterEach(async () => {
  await db.delete()
})

/** Marks the outbox record with this seq (default: the oldest) as refused. */
const reject = async (seq?: number) => {
  const all = (await db.table('outbox').orderBy('seq').toArray()) as OutboxRecord[]
  const r = seq === undefined ? all[0] : all.find((x) => x.seq === seq)!
  await db.table('outbox').update(r.seq!, { status: 'rejected', result: { mutation_id: r.mutation_id, status: 'rejected', reason: 'not_permitted' } })
  return r.seq!
}

/** A server holding these place rows and nothing else. */
const serverWith = (places: Record<string, unknown>[]): ReconcileServer & { fetched: string[] } => {
  const fetched: string[] = []
  return {
    fetched,
    async syncIds(table) {
      return table === 'place' ? Object.fromEntries(places.map((p) => [p.id as string, p.version as number])) : {}
    },
    async syncRows(table, ids) {
      fetched.push(...ids)
      return table === 'place' ? places.filter((p) => ids.includes(p.id as string)) : []
    },
  }
}

describe('rejected records', () => {
  it('lists them, and a discarded new row the server never had is gone after the next sync', async () => {
    const row = await write(db, 'place', { name: 'new' })
    const seq = await reject()
    expect((await listRejected(db)).map((r) => r.seq)).toEqual([seq])
    await discardRejected(db, seq)
    expect(await listRejected(db)).toEqual([])
    await reconcile(db, serverWith([]))
    expect(await db.table('place').get(row.id as string)).toBeUndefined()
  })

  it('keeps a row created offline when only a later edit of it was refused', async () => {
    const row = await write(db, 'place', { name: 'created offline' })
    await write(db, 'place', { id: row.id, name: 'edited' })
    const [create, edit] = (await db.table('outbox').orderBy('seq').toArray()) as OutboxRecord[]
    // the create was applied and acknowledged, the edit refused
    await db.table('outbox').delete(create.seq!)
    const editSeq = await reject(edit.seq)
    await discardRejected(db, editSeq)
    await reconcile(db, serverWith([{ id: row.id, name: 'created offline', version: 1 }]))
    expect(await db.table('place').get(row.id as string)).toMatchObject({ name: 'created offline', version: 1 })
  })

  it('restores a known row from the server without clearing the table cursor', async () => {
    await db.table('place').bulkPut([
      { id: 'p1', name: 'old', version: 3 },
      { id: 'p2', name: 'other', version: 1 },
    ])
    await db.table('sync_state').put({ table: 'place', cursor: 'c1' })
    await write(db, 'place', { id: 'p1', name: 'edited' })
    const seq = await reject()
    await discardRejected(db, seq)
    expect(await db.table('outbox').count()).toBe(0)
    expect(await db.table('sync_state').get('place')).toMatchObject({ cursor: 'c1' })

    const server = serverWith([{ id: 'p1', name: 'old', version: 3 }, { id: 'p2', name: 'other', version: 1 }])
    await reconcile(db, server)
    expect(await db.table('place').get('p1')).toMatchObject({ name: 'old', version: 3 })
    expect(server.fetched).toEqual(['p1'])
  })

  it('leaves the row alone while another write of it is still queued', async () => {
    await db.table('place').put({ id: 'p1', name: 'old', version: 3 })
    await write(db, 'place', { id: 'p1', name: 'first' })
    await write(db, 'place', { id: 'p1', name: 'second' })
    const seq = await reject()
    await discardRejected(db, seq)
    expect(await db.table('place').get('p1')).toMatchObject({ name: 'second', version: 3 })
  })

  it('tells listeners about every local write', async () => {
    let calls = 0
    const off = onLocalWrite(() => calls++)
    await write(db, 'place', { name: 'a' })
    await write(db, 'place', { name: 'b' })
    off()
    await write(db, 'place', { name: 'c' })
    expect(calls).toBe(2)
  })
})
