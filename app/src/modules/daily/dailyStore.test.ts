import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openLocalStore, type LocalStore, type OutboxRecord } from '../../sync/db'
import type { LineRow, ReportRow } from './dailyForm'
import { readDay, saveRows, unsentFor } from './dailyStore'

const K = 'kitchen-1'
const DAY = '2026-01-05'
const report = (status: ReportRow['status'], extra: Partial<ReportRow> = {}): ReportRow => ({
  id: 'r1', place_id: K, report_date: DAY, status, menu_option_ids: [], note: null, ...extra,
})
const line = (id: string, place: string, value: number): LineRow => ({
  id, report_id: 'r1', metric_key: 'meals_served', place_id: place, value,
})
const outbox = async (db: LocalStore) => (await db.table('outbox').toArray()) as OutboxRecord[]

describe('saveRows', () => {
  let db: LocalStore
  beforeEach(() => { db = openLocalStore(crypto.randomUUID()) })
  afterEach(async () => { db.close(); await db.delete() })

  async function seed(status: ReportRow['status']) {
    await saveRows(db, await readDay(db, K, DAY), {
      report: report(status), lines: [line('l1', 'c1', 10), line('l2', 'c2', 20)], removed: [],
    })
    await db.table('outbox').clear()
  }

  it('writes the report before its lines', async () => {
    await saveRows(db, await readDay(db, K, DAY), { report: report('draft'), lines: [line('l1', 'c1', 10)], removed: [] })
    expect((await outbox(db)).map((r) => r.table)).toEqual(['daily_report', 'count_line'])
  })

  it('writes only what changed', async () => {
    await seed('draft')
    await saveRows(db, await readDay(db, K, DAY), {
      report: report('draft'), lines: [line('l1', 'c1', 10), line('l2', 'c2', 21)], removed: [],
    })
    expect((await outbox(db)).map((r) => r.row.id)).toEqual(['l2'])
  })

  it('sends the reason with every changed row and every delete of a correction', async () => {
    await seed('submitted')
    await saveRows(db, await readDay(db, K, DAY), {
      report: report('submitted', { note: 'late' }), lines: [line('l1', 'c1', 11)], removed: ['l2'],
    }, 'Miscounted')
    const sent = await outbox(db)
    expect(sent.map((r) => [r.table, r.op, r.reason])).toEqual([
      ['daily_report', 'upsert', 'Miscounted'],
      ['count_line', 'upsert', 'Miscounted'],
      ['count_line', 'delete', 'Miscounted'],
    ])
  })

  it('a draft save never touches a submitted day', async () => {
    await seed('submitted')
    await saveRows(db, await readDay(db, K, DAY), {
      report: report('draft'), lines: [line('l1', 'c1', 99)], removed: ['l2'],
    })
    expect(await outbox(db)).toEqual([])
    expect((await readDay(db, K, DAY)).report?.status).toBe('submitted')
  })
})

describe('unsentFor', () => {
  let db: LocalStore
  beforeEach(() => { db = openLocalStore(crypto.randomUUID()) })
  afterEach(async () => { db.close(); await db.delete() })

  it('counts a queued delete of a line no longer shown', async () => {
    await saveRows(db, await readDay(db, K, DAY), {
      report: report('draft'), lines: [line('l1', 'c1', 10), line('l2', 'c2', 20)], removed: [],
    })
    await db.table('outbox').clear()
    await saveRows(db, await readDay(db, K, DAY), { report: report('draft'), lines: [line('l1', 'c1', 10)], removed: ['l2'] })

    const day = await readDay(db, K, DAY)
    expect(day.lines.map((l) => l.id)).toEqual(['l1'])
    expect(await unsentFor(db, day)).toEqual({ pending: 1, rejected: 0 })
  })

  it('is zero once the outbox is empty', async () => {
    await saveRows(db, await readDay(db, K, DAY), { report: report('draft'), lines: [line('l1', 'c1', 10)], removed: [] })
    await db.table('outbox').clear()
    expect(await unsentFor(db, await readDay(db, K, DAY))).toEqual({ pending: 0, rejected: 0 })
  })
})
