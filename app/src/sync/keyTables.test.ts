import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openLocalStore, type LocalStore } from './db'
import { localSetting, pullKeyTables, type KeyTable, type KeyTableServer } from './keyTables'

function fakeServer(tables: Partial<Record<KeyTable, Record<string, unknown>[]>>): KeyTableServer {
  return { async keyTable(table) { return structuredClone(tables[table] ?? []) } }
}

describe('pullKeyTables', () => {
  let db: LocalStore
  beforeEach(() => { db = openLocalStore(crypto.randomUUID()) })
  afterEach(async () => { db.close(); await db.delete() })

  it('copies place_type, metric, uom and app_setting into the store', async () => {
    await pullKeyTables(db, fakeServer({
      place_type: [{ key: 'kitchen', label: 'Kitchen', reports_daily: true, sort: 3 }],
      metric: [{ key: 'meals_served', active: true, sort: 1 }],
      uom: [{ code: 'kg', label: 'kg' }, { code: 'l', label: 'litre' }],
      app_setting: [{ key: 'correction_window_days', value: 3 }],
    }))
    expect(await db.table('metric').count()).toBe(1)
    expect(await db.table('place_type').count()).toBe(1)
    expect(await db.table('uom').get('l')).toEqual({ code: 'l', label: 'litre' })
    expect(await localSetting(db, 'correction_window_days')).toBe(3)
    expect(await localSetting(db, 'missing')).toBeUndefined()
  })

  it('replaces the whole table, so a row gone from the server goes from the store', async () => {
    await pullKeyTables(db, fakeServer({ uom: [{ code: 'kg', label: 'kg' }, { code: 'tin', label: 'tin' }] }))
    await pullKeyTables(db, fakeServer({ uom: [{ code: 'kg', label: 'kilogram' }] }))
    expect(await db.table('uom').toArray()).toEqual([{ code: 'kg', label: 'kilogram' }])
  })

  it('keeps the old copy when the server call fails', async () => {
    await pullKeyTables(db, fakeServer({ uom: [{ code: 'kg', label: 'kg' }] }))
    const failing: KeyTableServer = { async keyTable() { throw new Error('offline') } }
    await expect(pullKeyTables(db, failing)).rejects.toThrow('offline')
    expect(await db.table('uom').count()).toBe(1)
  })
})
