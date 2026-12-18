import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openLocalStore, type LocalStore } from './db'
import { write } from './outbox'
import { pull, type PullResponse, type PullServer } from './pull'

interface Row { id: string; updated_at: string; [k: string]: unknown }

// A stand-in for sync_pull: rows in (updated_at, id) order after the cursor,
// at most `limit` per table per call.
function fakeServer(tables: Record<string, Row[]>, permissions: { permission: string; place_id: string }[] = []) {
  const calls: Record<string, unknown>[] = []
  const server: PullServer = {
    async syncPull(cursors, limit) {
      calls.push(structuredClone(cursors))
      const out: PullResponse = { tables: {}, more: false }
      for (const [name, rows] of Object.entries(tables)) {
        const c = cursors[name] as { updated_at: string; id: string } | undefined
        const sorted = [...rows].sort((a, b) => (a.updated_at + a.id).localeCompare(b.updated_at + b.id))
        const after = c ? sorted.filter((r) => r.updated_at > c.updated_at || (r.updated_at === c.updated_at && r.id > c.id)) : sorted
        const page = after.slice(0, limit)
        const more = after.length > limit
        const last = page.at(-1)
        out.tables[name] = { rows: structuredClone(page), cursor: last ? { updated_at: last.updated_at, id: last.id } : (c ?? null), more }
        if (more) out.more = true
      }
      return out
    },
    async myPermissions() { return permissions },
  }
  return { server, calls }
}

const T1 = '2026-12-18T08:00:00.000001+00:00'
const T2 = '2026-12-18T09:00:00.000001+00:00'

function place(id: string, name: string, updated_at = T1): Row {
  return { id, name, type_key: 'kitchen', parent_id: null, updated_at, version: 1, deleted_at: null }
}

let db: LocalStore
let n = 0

beforeEach(async () => {
  db = openLocalStore(`user-${++n}`)
  await db.open()
})
afterEach(async () => {
  await db.delete()
})

describe('pull', () => {
  it('pages until done and stores each row once over two pulls in a row', async () => {
    const tables = {
      place: [place('p1', 'A'), place('p2', 'B'), place('p3', 'C')],
      assignment: [{ id: 'a1', user_id: 'u', role_key: 'head_chef', place_id: 'p1', updated_at: T1, version: 1, deleted_at: null }],
    }
    const { server, calls } = fakeServer(tables, [{ permission: 'daily.view', place_id: 'p1' }])

    await pull(db, server, { pageSize: 2 })
    expect(calls.length).toBe(2) // 2 + 1 place rows
    await pull(db, server, { pageSize: 2 })

    expect(await db.table('place').count()).toBe(3)
    expect(await db.table('assignment').count()).toBe(1)
    // the second pull started from the stored cursors
    expect(calls[2]).toEqual({
      place: { updated_at: T1, id: 'p3' },
      assignment: { updated_at: T1, id: 'a1' },
    })
    expect(await db.table('my_permissions').toArray()).toEqual([{ permission: 'daily.view', place_id: 'p1' }])
  })

  it('updates a row changed on the server', async () => {
    const tables = { place: [place('p1', 'Old'), place('p2', 'Other')] }
    const { server } = fakeServer(tables)
    await pull(db, server)

    tables.place[0] = { ...place('p1', 'New', T2), version: 2 }
    await pull(db, server)

    const row = await db.table('place').get('p1')
    expect(row).toMatchObject({ name: 'New', version: 2, updated_at: T2 })
    expect(await db.table('place').count()).toBe(2)
  })

  it('keeps soft-deleted rows with their deleted_at', async () => {
    const { server } = fakeServer({ place: [{ ...place('p1', 'Gone'), deleted_at: T1 }] })
    await pull(db, server)
    expect(await db.table('place').get('p1')).toMatchObject({ deleted_at: T1 })
  })

  it('skips tables this app version has no store for, without storing a cursor', async () => {
    const { server } = fakeServer({ place: [place('p1', 'A')], future_table: [place('x', 'X')] })
    await pull(db, server)
    expect(await db.table('sync_state').get('future_table')).toBeUndefined()
    expect(await db.table('sync_state').get('place')).toMatchObject({ cursor: { id: 'p1' } })
  })

  it('finishes when only an unknown table has more pages', async () => {
    const future = Array.from({ length: 5 }, (_, i) => place(`x${i}`, 'X'))
    const { server, calls } = fakeServer({ place: [place('p1', 'A')], future_table: future })
    await pull(db, server, { pageSize: 2, maxPages: 10 })
    expect(calls.length).toBe(1)
    expect(await db.table('sync_state').get('_last_pull')).toBeDefined()
  })

  it('replaces my_permissions on each pull', async () => {
    const perms = [{ permission: 'daily.view', place_id: 'p1' }]
    const { server } = fakeServer({}, perms)
    await pull(db, server)
    perms.splice(0, 1, { permission: 'stock.view', place_id: 'p2' })
    await pull(db, server)
    expect(await db.table('my_permissions').toArray()).toEqual([{ permission: 'stock.view', place_id: 'p2' }])
  })
})

describe('pull with unsent writes', () => {
  it('keeps an unsent local change on top of the pulled row', async () => {
    await db.table('place').put(place('p1', 'Old'))
    await write(db, 'place', { id: 'p1', name: 'Mine' })
    // meanwhile someone else changed another column on the server
    const { server } = fakeServer({ place: [{ ...place('p1', 'Old', T2), code: 'X9', version: 2 }] })

    await pull(db, server)

    expect(await db.table('place').get('p1')).toMatchObject({ name: 'Mine', code: 'X9', version: 2 })
  })

  it('keeps an unsent delete on top of the pulled row', async () => {
    await db.table('place').put(place('p1', 'Old'))
    await write(db, 'place', { id: 'p1' }, { op: 'delete' })
    const { server } = fakeServer({ place: [place('p1', 'Old', T2)] })

    await pull(db, server)

    expect((await db.table('place').get('p1'))?.deleted_at).toEqual(expect.any(String))
  })

  it('takes the server row as it is once the outbox is clear', async () => {
    await db.table('place').put(place('p1', 'Old'))
    await write(db, 'place', { id: 'p1', name: 'Mine' })
    await db.table('outbox').clear()
    const { server } = fakeServer({ place: [place('p1', 'Server', T2)] })

    await pull(db, server)

    expect(await db.table('place').get('p1')).toMatchObject({ name: 'Server' })
  })
})
