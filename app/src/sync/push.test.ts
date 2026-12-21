import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openLocalStore, type LocalStore, type OutboxRecord, type PushResult } from './db'
import { write } from './outbox'
import { checkVersion, LAST_PUSH, push, readUpdateRequired, type PushMutation, type PushServer } from './push'
import { supabaseSyncServer, toPushAnswer } from './supabaseServer'
import type { SupabaseClient } from '@supabase/supabase-js'

let db: LocalStore
let n = 0

beforeEach(async () => {
  db = openLocalStore(`push-test-${++n}`)
  await db.open()
})

afterEach(async () => {
  await db.delete()
})

/** A stand-in for sync_push: rejects rows whose name is 'bad', applies the
 *  rest; says update required while opts.minVersion is set. */
function fakeServer(opts: { fail?: boolean; drop?: Set<string>; minVersion?: string } = {}) {
  const calls: PushMutation[][] = []
  const server: PushServer = {
    async syncPush(mutations) {
      calls.push(structuredClone(mutations))
      if (opts.fail) throw new Error('offline')
      const results = mutations
        .filter((m) => !opts.drop?.has(m.row.name as string))
        .map((m): PushResult => m.row.name === 'bad'
          ? { mutation_id: m.mutation_id, status: 'rejected', reason: 'refused', detail: 'bad name' }
          : { mutation_id: m.mutation_id, status: 'applied', version: 1 })
      return { results, updateRequired: Boolean(opts.minVersion), minVersion: opts.minVersion ?? null }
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
    expect(summary).toEqual({ sent: 120, rejected: 0, checked: true })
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

    expect(summary).toEqual({ sent: 2, rejected: 1, checked: true })
    const left = await outbox()
    expect(left).toHaveLength(1)
    expect(left[0]).toMatchObject({ status: 'rejected', row: { name: 'bad' }, result: { reason: 'refused', detail: 'bad name' } })
    // the second run has nothing to send and does not call the server
    expect(calls.map((c) => c.length)).toEqual([3])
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

  it('with an empty outbox does not call the server, and says it did not check the version', async () => {
    const { server, calls } = fakeServer()
    expect(await push(db, server)).toEqual({ sent: 0, rejected: 0, checked: false })
    expect(calls).toEqual([])
  })
})

describe('version check', () => {
  it('records update required with the minimum, and still sends and clears the outbox', async () => {
    await writeMany(3)
    const { server, calls } = fakeServer({ minVersion: '2.0.0' })

    const summary = await push(db, server)

    expect(summary).toEqual({ sent: 3, rejected: 0, checked: true })
    expect(calls.map((c) => c.length)).toEqual([3])
    expect(await outbox()).toEqual([])
    expect(await readUpdateRequired(db)).toEqual({ minVersion: '2.0.0' })
  })

  const setMinimum = (value: unknown) => db.table('app_setting').put({ key: 'min_app_version', value })

  it('learns it is out of date with nothing to send, from the local copy of the settings', async () => {
    await setMinimum('2.0.0')
    await checkVersion(db, '1.9.9')
    expect(await readUpdateRequired(db)).toEqual({ minVersion: '2.0.0' })
  })

  it('clears the block once the minimum no longer asks for an update', async () => {
    await setMinimum('2.0.0')
    await checkVersion(db, '1.9.9')
    await checkVersion(db, '2.0.0')
    expect(await readUpdateRequired(db)).toBeNull()
    await checkVersion(db, '1.9.9')
    await db.table('app_setting').delete('min_app_version')
    await checkVersion(db, '1.9.9')
    expect(await readUpdateRequired(db)).toBeNull()
  })

  it('reads a minimum stored as a number as the server does, and no minimum from null', async () => {
    await setMinimum(2)
    await checkVersion(db, '1.9.9')
    expect(await readUpdateRequired(db)).toEqual({ minVersion: '2' })
    await setMinimum(null)
    await checkVersion(db, '1.9.9')
    expect(await readUpdateRequired(db)).toBeNull()
  })

  it('keeps the block as it was when the server cannot be reached', async () => {
    await setMinimum('2.0.0')
    await checkVersion(db, '1.9.9')
    await writeMany(1)
    await expect(push(db, fakeServer({ fail: true }).server)).rejects.toThrow('offline')
    expect(await readUpdateRequired(db)).toEqual({ minVersion: '2.0.0' })
  })

  it('sends the app version with the mutations to the two-argument sync_push', async () => {
    const rpc: { fn: string; args: unknown }[] = []
    const client = {
      rpc: async (fn: string, args: unknown) => {
        rpc.push({ fn, args })
        return { data: { results: [], update_required: true, min_version: '1.4.0' }, error: null }
      },
    } as unknown as SupabaseClient

    const answer = await supabaseSyncServer(client, '1.3.2').syncPush([])

    expect(rpc).toEqual([{ fn: 'sync_push', args: { p_mutations: [], p_app_version: '1.3.2' } }])
    expect(answer).toEqual({ results: [], updateRequired: true, minVersion: '1.4.0' })
  })

  it('reads an answer with no minimum as no update required', () => {
    expect(toPushAnswer({ results: [{ mutation_id: 'm', status: 'applied' }], update_required: false, min_version: null }))
      .toEqual({ results: [{ mutation_id: 'm', status: 'applied' }], updateRequired: false, minVersion: null })
    expect(toPushAnswer(null)).toEqual({ results: [], updateRequired: false, minVersion: null })
  })
})
