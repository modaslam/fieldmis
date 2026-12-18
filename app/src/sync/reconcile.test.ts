import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openLocalStore, SYNCED_TABLES, type LocalStore } from './db'
import { write } from './outbox'
import { reconcile, type ReconcileServer } from './reconcile'

interface Row { id: string; version: number; [k: string]: unknown }

// What the caller may see on the server, per table.
function fakeServer(visible: Record<string, Row[]>) {
  const fetched: { table: string; ids: string[] }[] = []
  const server: ReconcileServer = {
    async syncIds(table) {
      return Object.fromEntries((visible[table] ?? []).map((r) => [r.id, r.version]))
    },
    async syncRows(table, ids) {
      fetched.push({ table, ids: [...ids] })
      return (visible[table] ?? []).filter((r) => ids.includes(r.id))
    },
  }
  return { server, fetched }
}

let db: LocalStore
let n = 0
beforeEach(async () => {
  db = openLocalStore(`reconcile-${++n}`)
  await db.open()
})
afterEach(async () => {
  await db.delete()
})

describe('reconcile', () => {
  it('drops rows that left reach and fetches rows that came into reach', async () => {
    await db.table('place').bulkPut([{ id: 'k1', name: 'K1', version: 1 }, { id: 's1', name: 'S1', version: 1 }])
    const { server, fetched } = fakeServer({
      place: [{ id: 'k1', name: 'K1', version: 1 }, { id: 's3', name: 'S3', version: 1 }],
    })

    await reconcile(db, server)

    expect((await db.table('place').toArray()).map((r) => r.id).sort()).toEqual(['k1', 's3'])
    expect(await db.table('place').get('s3')).toMatchObject({ name: 'S3' })
    expect(fetched).toEqual([{ table: 'place', ids: ['s3'] }]) // k1 is current, not fetched again
  })

  it('refetches a row whose server version differs from the local one', async () => {
    await db.table('place').bulkPut([{ id: 's1', name: 'Old', version: 1 }])
    const { server, fetched } = fakeServer({ place: [{ id: 's1', name: 'New', version: 2 }] })
    await reconcile(db, server)
    expect(await db.table('place').get('s1')).toMatchObject({ name: 'New', version: 2 })
    expect(fetched).toEqual([{ table: 'place', ids: ['s1'] }])
  })

  it('checks every synced table', async () => {
    const seen: string[] = []
    await reconcile(db, { async syncIds(t) { seen.push(t); return {} }, async syncRows() { return [] } })
    expect(seen.sort()).toEqual([...SYNCED_TABLES].sort())
  })

  it('keeps rows the caller asks to keep, such as ones waiting to be sent', async () => {
    await db.table('place').bulkPut([
      { id: 'new', name: 'made offline' },
      { id: 'edited', name: 'edited offline', version: 1 },
    ])
    const { server, fetched } = fakeServer({ place: [{ id: 'edited', name: 'server', version: 2 }] })
    await reconcile(db, server, { keep: (table) => new Set(table === 'place' ? ['new', 'edited'] : []) })
    expect(await db.table('place').get('new')).toBeDefined()
    expect(await db.table('place').get('edited')).toMatchObject({ name: 'edited offline' })
    expect(fetched).toEqual([])
  })

  it('does not overwrite a row written locally while it was fetching', async () => {
    await db.table('place').bulkPut([{ id: 's1', name: 'Old', version: 1 }])
    const server: ReconcileServer = {
      async syncIds() { return { s1: 3 } },
      async syncRows() {
        await db.table('place').put({ id: 's1', name: 'Pulled meanwhile', version: 4 })
        return [{ id: 's1', name: 'Fetched', version: 3 }]
      },
    }
    await reconcile(db, server)
    expect(await db.table('place').get('s1')).toMatchObject({ name: 'Pulled meanwhile', version: 4 })
  })

  it('fetches in chunks', async () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, version: 1 }))
    const { server, fetched } = fakeServer({ place: rows })
    await reconcile(db, server, { chunkSize: 2 })
    expect(fetched.map((f) => f.ids.length)).toEqual([2, 2, 1])
    expect(await db.table('place').count()).toBe(5)
  })
})

describe('reconcile with unsent writes', () => {
  it('keeps a row created on the device and not yet sent, without being told', async () => {
    const row = await write(db, 'place', { name: 'New' })
    const { server } = fakeServer({ place: [] })

    await reconcile(db, server)

    expect(await db.table('place').get(row.id as string)).toMatchObject({ name: 'New' })
  })

  it('does not replace a row the user edits while reconcile runs', async () => {
    await db.table('place').put({ id: 's1', name: 'Old', version: 1 })
    const { server } = fakeServer({ place: [{ id: 's1', name: 'Server', version: 2 }] })
    const slow: ReconcileServer = {
      syncIds: server.syncIds,
      async syncRows(table, ids) {
        // the user saves an edit while the rows are on their way
        if (table === 'place') await write(db, 'place', { id: 's1', name: 'Mine' })
        return server.syncRows(table, ids)
      },
    }

    await reconcile(db, slow)

    expect(await db.table('place').get('s1')).toMatchObject({ name: 'Mine' })
  })
})
