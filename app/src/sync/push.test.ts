import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openLocalStore, type LocalStore, type OutboxRecord, type PushResult } from './db'
import { write } from './outbox'
import { LAST_PUSH, push, type PushMutation, type PushServer } from './push'

let db: LocalStore
let n = 0

beforeEach(async () => {
  db = openLocalStore(`push-test-${++n}`)
  await db.open()
})

afterEach(async () => {
  await db.delete()
})

/** A stand-in for sync_push: rejects rows whose name is 'bad', applies the rest. */
function fakeServer(opts: { fail?: boolean; drop?: Set<string> } = {}) {
  const calls: PushMutation[][] = []
  const server: PushServer = {
    async syncPush(mutations) {
      calls.push(structuredClone(mutations))
      if (opts.fail) throw new Error('offline')
      return mutations
        .filter((m) => !opts.drop?.has(m.row.name as string))
        .map((m): PushResult => m.row.name === 'bad'
          ? { mutation_id: m.mutation_id, status: 'rejected', reason: 'refused', detail: 'bad name' }
          : { mutation_id: m.mutation_id, status: 'applied', version: 1 })
    },
  }
  return { server, calls }
}

const outbox = async () => (await db.table('outbox').orderBy('seq').toArray()) as OutboxRecord[]

async function writeMany(count: number) {
  for (let i = 0; i < count; i++) await write(db, 'place', { name: `p${i}` })
}

describe('push', () => {
  it('sends batches of 50, oldest first, and clears acknowledged records', async () => {
    await writeMany(120)
    const { server, calls } = fakeServer()

    const summary = await push(db, server)

    expect(calls.map((c) => c.length)).toEqual([50, 50, 20])
    expect(calls.flat().map((m) => m.row.name)).toEqual(Array.from({ length: 120 }, (_, i) => `p${i}`))
    expect(summary).toEqual({ sent: 120, rejected: 0 })
    expect(await outbox()).toEqual([])
    expect(await db.table('sync_state').get(LAST_PUSH)).toMatchObject({ pushed_at: expect.any(String) })
  })

  it('sends what the outbox recorded', async () => {
    await write(db, 'place', { id: 'p1', name: 'A' }, { reason: 'typo' })
    const [rec] = await outbox()
    const { server, calls } = fakeServer()

    await push(db, server)

    expect(calls[0]).toEqual([{ mutation_id: rec.mutation_id, table: 'place', op: 'upsert',
      row: { id: 'p1', name: 'A' }, base_version: null, reason: 'typo' }])
  })

  it('keeps a rejected record with the server answer and does not send it again', async () => {
    await write(db, 'place', { name: 'good' })
    await write(db, 'place', { name: 'bad' })
    await write(db, 'place', { name: 'after' })
    const { server, calls } = fakeServer()

    const summary = await push(db, server)
    await push(db, server)

    expect(summary).toEqual({ sent: 2, rejected: 1 })
    const left = await outbox()
    expect(left).toHaveLength(1)
    expect(left[0]).toMatchObject({ status: 'rejected', row: { name: 'bad' }, result: { reason: 'refused', detail: 'bad name' } })
    expect(calls).toHaveLength(1)
  })

  it('leaves the outbox as it was when the server cannot be reached', async () => {
    await writeMany(3)
    const before = await outbox()

    await expect(push(db, fakeServer({ fail: true }).server)).rejects.toThrow('offline')

    expect(await outbox()).toEqual(before)
  })

  it('keeps a record the server gave no answer for, without looping on it', async () => {
    await write(db, 'place', { name: 'lost' })
    await write(db, 'place', { name: 'ok' })
    const { server, calls } = fakeServer({ drop: new Set(['lost']) })

    await push(db, server)

    expect(calls).toHaveLength(1)
    expect((await outbox()).map((r) => [r.row.name, r.status])).toEqual([['lost', 'pending']])
  })

  it('does nothing with an empty outbox', async () => {
    const { server, calls } = fakeServer()
    expect(await push(db, server)).toEqual({ sent: 0, rejected: 0 })
    expect(calls).toEqual([])
  })
})
