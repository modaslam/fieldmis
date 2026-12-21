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

/** Records the order of the server calls. app_setting holds the minimum
 *  version given; a push answers update required below 2.0.0. */
function fakeServer(minVersion: string | null = '2.0.0') {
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
      return table === 'app_setting' && minVersion !== null ? [{ key: 'min_app_version', value: minVersion }] : []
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
  it('with nothing to send, makes no push call: the minimum comes from the settings just pulled', async () => {
    const { server, calls } = fakeServer()
    await runSync(db, server, '1.9.9')
    expect(calls.filter((c) => c.startsWith('push'))).toEqual([])
    expect(calls).toContain('key:app_setting')
    expect(await readUpdateRequired(db)).toEqual({ minVersion: '2.0.0' })
  })

  it('with nothing to send, an app at or above the minimum is not blocked', async () => {
    await runSync(db, fakeServer().server, '2.0.0')
    expect(await readUpdateRequired(db)).toBeNull()
  })

  it('clears the block once the minimum is lowered or taken away', async () => {
    await runSync(db, fakeServer().server, '1.9.9')
    await runSync(db, fakeServer('1.5').server, '1.9.9')
    expect(await readUpdateRequired(db)).toBeNull()
    await runSync(db, fakeServer().server, '1.9.9')
    await runSync(db, fakeServer(null).server, '1.9.9')
    expect(await readUpdateRequired(db)).toBeNull()
  })

  it('with rows to send, the push answers the version check and no empty call is made', async () => {
    await write(db, 'place', { name: 'A' })
    const { server, calls } = fakeServer()
    await runSync(db, server, '1.9.9')
    expect(calls.filter((c) => c.startsWith('push'))).toEqual(['push:1'])
    expect(calls[0]).toBe('push:1')
    expect(await readUpdateRequired(db)).toEqual({ minVersion: '2.0.0' })
  })
})
