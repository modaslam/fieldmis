import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { openLocalStore, type LocalStore } from '../../sync/db'
import { lastDays, readDayList } from './dailyDays'

const TODAY = '2026-12-18'
const dbs: LocalStore[] = []

// A fresh local store per test, so each one starts empty.
let seq = 0
function store(): LocalStore {
  const db = openLocalStore(`days-test-${++seq}`)
  dbs.push(db)
  return db
}

afterEach(async () => {
  for (const db of dbs.splice(0)) {
    db.close()
    await db.delete()
  }
})

describe('lastDays', () => {
  it('lists 60 days, today first, going back', () => {
    const days = lastDays(TODAY)
    expect(days).toHaveLength(60)
    expect(days[0]).toBe('2026-12-18')
    expect(days[1]).toBe('2026-12-17')
    expect(days[59]).toBe('2026-10-20')
  })
})

const metric = { key: 'meals_served', label: 'Meals served', value_kind: 'int', counted_type_key: 'class', target_key: 'enrolment', sort: 1, active: true }

async function seed(db: LocalStore) {
  await db.table('metric').bulkPut([metric, { ...metric, key: 'other', sort: 2 }])
  // K1 supplies S1 (classes c1, c2) throughout, and supplied S2 (class c3) until the 17th.
  await db.table('place').bulkPut([
    { id: 'S1', parent_id: 'R1', type_key: 'school', name: 'S1' },
    { id: 'S2', parent_id: 'R1', type_key: 'school', name: 'S2' },
    { id: 'c1', parent_id: 'S1', type_key: 'class', name: 'c1' },
    { id: 'c2', parent_id: 'S1', type_key: 'class', name: 'c2' },
    { id: 'c3', parent_id: 'S2', type_key: 'class', name: 'c3' },
  ])
  await db.table('place_link').bulkPut([
    { id: 'k1s1', kind: 'supplies', from_place_id: 'K1', to_place_id: 'S1', valid_from: '2026-01-01', valid_to: null },
    { id: 'k1s2', kind: 'supplies', from_place_id: 'K1', to_place_id: 'S2', valid_from: '2026-01-01', valid_to: '2026-12-17' },
  ])
  await db.table('daily_report').bulkPut([
    // Kitchen K1: a draft today, a submitted report yesterday, one removed on the 16th.
    { id: 'r-draft', place_id: 'K1', report_date: '2026-12-18', status: 'draft', menu_option_ids: [], note: null, deleted_at: null },
    { id: 'r-sub', place_id: 'K1', report_date: '2026-12-17', status: 'submitted', menu_option_ids: [], note: null, deleted_at: null },
    { id: 'r-gone', place_id: 'K1', report_date: '2026-12-16', status: 'submitted', menu_option_ids: [], note: null, deleted_at: '2026-12-16T10:00:00Z' },
    // Another kitchen on the same day must not count.
    { id: 'r-other', place_id: 'K2', report_date: '2026-12-18', status: 'submitted', menu_option_ids: [], note: null, deleted_at: null },
  ])
  await db.table('count_line').bulkPut([
    { id: 'l1', report_id: 'r-draft', metric_key: 'meals_served', place_id: 'c1', value: 3 },
    { id: 'l2', report_id: 'r-draft', metric_key: 'meals_served', place_id: 'c2', value: 4 },
    { id: 'l3', report_id: 'r-sub', metric_key: 'meals_served', place_id: 'c1', value: 5 },
    { id: 'l4', report_id: 'r-sub', metric_key: 'meals_served', place_id: 'c2', value: 9, deleted_at: '2026-12-17T12:00:00Z' },
    { id: 'l5', report_id: 'r-sub', metric_key: 'other', place_id: 'c1', value: 100 },
    { id: 'l6', report_id: 'r-gone', metric_key: 'meals_served', place_id: 'c1', value: 7 },
    { id: 'l7', report_id: 'r-other', metric_key: 'meals_served', place_id: 'c9', value: 50 },
    // c3 was supplied on the 17th but not on the 18th: the entry screen does not show it then.
    { id: 'l8', report_id: 'r-sub', metric_key: 'meals_served', place_id: 'c3', value: 2 },
    { id: 'l9', report_id: 'r-draft', metric_key: 'meals_served', place_id: 'c3', value: 100 },
  ])
}

describe('readDayList', () => {
  it('gives one row per day for the last 60 days, with state and total from the store', async () => {
    const db = store()
    await seed(db)
    const rows = await readDayList(db, 'K1', TODAY)
    expect(rows).toHaveLength(60)
    // Same total as the entry screen: only places supplied that day (l9 is left out).
    expect(rows[0]).toEqual({ day: '2026-12-18', status: 'draft', total: 7, waiting: false, working: true })
    expect(rows[1]).toEqual({ day: '2026-12-17', status: 'submitted', total: 7, waiting: false, working: true })
    // A removed report counts as no report.
    expect(rows[2]).toEqual({ day: '2026-12-16', status: null, total: null, waiting: false, working: true })
    expect(rows[3]).toEqual({ day: '2026-12-15', status: null, total: null, waiting: false, working: true })
  })

  it('gives no total when there is no metric to count', async () => {
    const db = store()
    await seed(db)
    await db.table('metric').clear()
    const rows = await readDayList(db, 'K1', TODAY)
    expect(rows[0]).toEqual({ day: '2026-12-18', status: 'draft', total: null, waiting: false, working: true })
  })

  it('marks a submitted report still in the outbox as waiting', async () => {
    const db = store()
    await seed(db)
    await db.table('outbox').add({ table: 'daily_report', row: { id: 'r-sub' }, status: 'pending' })
    const rows = await readDayList(db, 'K1', TODAY)
    expect(rows[1]).toMatchObject({ day: '2026-12-17', status: 'submitted', waiting: true })
    // A draft is shown as a draft, not as waiting.
    expect(rows[0]).toMatchObject({ status: 'draft', waiting: false })
  })

  it('treats a day outside the place working weekdays as not working', async () => {
    const db = store()
    await seed(db)
    await db.table('place').put({ id: 'K1', parent_id: null, type_key: 'kitchen', name: 'K1', working_weekdays: [1, 2, 3, 4, 5] })
    const rows = await readDayList(db, 'K1', TODAY)
    // 2026-12-18 is a Friday and 2026-12-12 a Saturday.
    expect(rows[0]).toMatchObject({ day: '2026-12-18', working: true })
    expect(rows.find((r) => r.day === '2026-12-12')).toMatchObject({ working: false })
  })

  it('reads an empty store as sixty days with no state', async () => {
    const rows = await readDayList(store(), 'K1', TODAY)
    expect(rows).toHaveLength(60)
    expect(rows.every((r) => r.status === null && r.total === null && !r.waiting)).toBe(true)
  })
})
