import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openLocalStore, type LocalStore } from '../sync/db'
import { reportingPlaces } from './access'
import { readLocalAccess } from './localAccess'

describe('readLocalAccess', () => {
  let db: LocalStore
  beforeEach(() => { db = openLocalStore(crypto.randomUUID()) })
  afterEach(async () => { db.close(); await db.delete() })

  it('is null before the first sync', async () => {
    expect(await readLocalAccess(db)).toBeNull()
  })

  it('gives the reporting places from the store, with no connection', async () => {
    await db.table('my_permissions').bulkPut([{ permission: 'daily.enter', place_id: 'K1' }])
    await db.table('place').bulkPut([
      { id: 'R1', type_key: 'region', parent_id: null, name: 'R1' },
      { id: 'K1', type_key: 'kitchen', parent_id: 'R1', name: 'K1' },
      { id: 'K9', type_key: 'kitchen', parent_id: 'R1', name: 'K9', deleted_at: '2026-01-01T00:00:00Z' },
    ])
    await db.table('place_link').bulkPut([
      { id: 'l1', kind: 'supplies', from_place_id: 'K1', to_place_id: 'S1' },
      { id: 'l2', kind: 'supplies', from_place_id: 'K1', to_place_id: 'S2', deleted_at: '2026-01-01T00:00:00Z' },
    ])
    await db.table('place_type').bulkPut([
      { key: 'kitchen', label: 'Kitchen', reports_daily: true, sort: 3 },
      { key: 'region', label: 'Region', reports_daily: false, sort: 2 },
    ])
    const got = await readLocalAccess(db)
    expect(got!.access.places.map((p) => p.id).sort()).toEqual(['K1', 'R1'])
    expect(got!.access.links).toEqual([{ from_place_id: 'K1', to_place_id: 'S1' }])
    expect(got!.types.map((t) => t.key)).toEqual(['region', 'kitchen'])
    expect(reportingPlaces(got!.access, got!.types).map((p) => p.id)).toEqual(['K1'])
  })
})
