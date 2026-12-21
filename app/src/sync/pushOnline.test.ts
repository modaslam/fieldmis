import 'fake-indexeddb/auto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openLocalStore, type LocalStore } from './db'
import { readUpdateRequired } from './push'
import { pushOnline } from './pushOnline'

let db: LocalStore
let n = 0
beforeEach(async () => {
  db = openLocalStore(`pushonline-test-${++n}`)
  await db.open()
})
afterEach(async () => {
  await db.delete()
})

/** A client whose sync_push gives `data`; records the calls. */
function fakeClient(data: unknown, error: unknown = null) {
  const calls: { fn: string; args: unknown }[] = []
  const client = {
    rpc: async (fn: string, args: unknown) => {
      calls.push({ fn, args })
      return { data, error }
    },
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
  } as unknown as SupabaseClient
  return { client, calls }
}

const one = [{ mutation_id: 'm1', table: 'place', op: 'upsert' as const, row: { id: 'p1' } }]
const opts = () => ({ appVersion: '1.3.2', storeFor: () => db })

describe('pushOnline', () => {
  it('sends the app version with the mutations to the two-argument sync_push', async () => {
    const { client, calls } = fakeClient({ results: [{ mutation_id: 'm1', status: 'applied' }], update_required: false, min_version: null })
    const results = await pushOnline(client, one, opts())
    expect(calls).toEqual([{ fn: 'sync_push', args: { p_mutations: one, p_app_version: '1.3.2' } }])
    expect(results).toEqual([{ mutation_id: 'm1', status: 'applied' }])
    expect(await readUpdateRequired(db)).toBeNull()
  })

  it('records that the app is out of date, and still gives the results: the write was applied', async () => {
    const { client } = fakeClient({ results: [{ mutation_id: 'm1', status: 'applied' }], update_required: true, min_version: '2.0.0' })
    expect(await pushOnline(client, one, opts())).toEqual([{ mutation_id: 'm1', status: 'applied' }])
    expect(await readUpdateRequired(db)).toEqual({ minVersion: '2.0.0' })
  })

  it('gives null and leaves the block as it was when the server cannot be reached', async () => {
    await pushOnline(fakeClient({ results: [], update_required: true, min_version: '2.0.0' }).client, [], opts())
    expect(await pushOnline(fakeClient(null, { message: 'x' }).client, one, opts())).toBeNull()
    expect(await readUpdateRequired(db)).toEqual({ minVersion: '2.0.0' })
  })
})
