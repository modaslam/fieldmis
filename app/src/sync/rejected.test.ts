import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openLocalStore, type LocalStore, type OutboxRecord } from './db'
import { onLocalWrite, write } from './outbox'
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

const reject = async () => {
  const [r] = (await db.table('outbox').toArray()) as OutboxRecord[]
  await db.table('outbox').update(r.seq!, { status: 'rejected', result: { mutation_id: r.mutation_id, status: 'rejected', reason: 'no_permission' } })
  return r.seq!
}

describe('rejected records', () => {
  it('lists them and discarding a new row removes it locally too', async () => {
    const row = await write(db, 'place', { name: 'new' })
    const seq = await reject()
    expect((await listRejected(db)).map((r) => r.seq)).toEqual([seq])
    await discardRejected(db, seq)
    expect(await listRejected(db)).toEqual([])
    expect(await db.table('place').get(row.id as string)).toBeUndefined()
  })

  it('discarding a change to a known row clears the table cursor so a pull restores it', async () => {
    await db.table('place').put({ id: 'p1', name: 'old', version: 3 })
    await db.table('sync_state').put({ table: 'place', cursor: 'c1' })
    await write(db, 'place', { id: 'p1', name: 'edited' })
    const seq = await reject()
    await discardRejected(db, seq)
    expect(await db.table('sync_state').get('place')).toBeUndefined()
    expect(await db.table('outbox').count()).toBe(0)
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
