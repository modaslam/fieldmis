import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openLocalStore, type LocalStore } from './db'
import { write } from './outbox'
import { readUpdateRequired } from './push'
import { runSync } from './runSync'

let db: LocalStore
let n = 0
beforeEach(async () => {
  db = openLocalStore(`runsync-test-${++n}`)
  await db.open()
})
afterEach(async () => {
  await db.delete()
})

/** Records the order of the server calls; says update required below 2.0.0. */
function fakeServer() {
  const calls: string[] = []
  const server: Parameters<typeof runSync>[1] = {
    async syncPush(mutations) {
      calls.push(`push:${mutations.length}`)
      return {
        results: mutations.map((m) => ({ mutation_id: m.mutation_id, status: 'applied' as const, version: 1 })),
        updateRequired: true,
        minVersion: '2.0.0',
      }
    },
    async uploadBlob() {},
    async syncPull() {
      calls.push('pull')
      return { tables: {}, more: false }
    },
    async myPermissions() {
      return []
    },
    async keyTable(table) {
      calls.push(`key:${table}`)
      return []
    },
    async syncIds() {
      return {}
    },
    async syncRows() {
      return []
    },
  }
  return { server, calls }
}

describe('runSync version check', () => {
  it('with nothing to send, asks for the version check once, after the key tables', async () => {
    const { server, calls } = fakeServer()
    await runSync(db, server)
    const check = calls.indexOf('push:0')
    expect(calls.filter((c) => c.startsWith('push'))).toEqual(['push:0'])
    expect(check).toBeGreaterThan(calls.indexOf('pull'))
    expect(check).toBeGreaterThan(Math.max(...calls.map((c, i) => (c.startsWith('key:') ? i : -1))))
    expect(await readUpdateRequired(db)).toEqual({ minVersion: '2.0.0' })
  })

  it('with rows to send, the push answers the version check and no empty call is made', async () => {
    await write(db, 'place', { name: 'A' })
    const { server, calls } = fakeServer()
    await runSync(db, server)
    expect(calls.filter((c) => c.startsWith('push'))).toEqual(['push:1'])
    expect(calls[0]).toBe('push:1')
    expect(await readUpdateRequired(db)).toEqual({ minVersion: '2.0.0' })
  })
})
