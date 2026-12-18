import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openLocalStore, SYNCED_TABLES, type LocalStore } from './db'
import { reconcile, type ReconcileServer } from './reconcile'

interface Row { id: string; [k: string]: unknown }

// What the caller may see on the server, per table.
function fakeServer(visible: Record<string, Row[]>) {
  const fetched: { table: string; ids: string[] }[] = []
  const server: ReconcileServer = {
    async syncIds(table) { return (visible[table] ?? []).map((r) => r.id) },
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
    await db.table('place').bulkPut([{ id: 'k1', name: 'K1' }, { id: 's1', name: 'S1' }])
    const { server, fetched } = fakeServer({ place: [{ id: 'k1', name: 'K1' }, { id: 's3', name: 'S3' }] })

    await reconcile(db, server)

    expect((await db.table('place').toArray()).map((r) => r.id).sort()).toEqual(['k1', 's3'])
    expect(await db.table('place').get('s3')).toMatchObject({ name: 'S3' })
    expect(fetched).toEqual([{ table: 'place', ids: ['s3'] }]) // k1 is not fetched again
  })

  it('checks every synced table', async () => {
    const seen: string[] = []
    await reconcile(db, { async syncIds(t) { seen.push(t); return [] }, async syncRows() { return [] } })
    expect(seen.sort()).toEqual([...SYNCED_TABLES].sort())
  })

  it('keeps rows the caller asks to keep, such as ones waiting to be sent', async () => {
    await db.table('place').bulkPut([{ id: 'new', name: 'made offline' }])
    const { server } = fakeServer({})
    await reconcile(db, server, { keep: (table) => new Set(table === 'place' ? ['new'] : []) })
    expect(await db.table('place').get('new')).toBeDefined()
  })

  it('fetches in chunks', async () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}` }))
    const { server, fetched } = fakeServer({ place: rows })
    await reconcile(db, server, { chunkSize: 2 })
    expect(fetched.map((f) => f.ids.length)).toEqual([2, 2, 1])
    expect(await db.table('place').count()).toBe(5)
  })
})
