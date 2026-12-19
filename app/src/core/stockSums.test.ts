import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { stockBalance, stockDaily, stockUsage, type Grain, type StockMovementRow } from './stockSums'

// The same fixture as supabase/tests/014_stock_ledger.test.sql: both sides
// must give the same answers.
interface FixtureMovement {
  id: string
  place: string
  item: string
  movement_date: string
  kind: StockMovementRow['kind']
  qty: number
  deleted: boolean
}
interface Expect {
  balance: { place: string; item: string; qty: number }[]
  daily: {
    place: string
    from: string
    to: string
    rows: { item: string; day: string; opening: number; received: number; consumed: number; other: number; closing: number }[]
  }
  usage: {
    places: string[]
    from: string
    to: string
    grain: Grain
    rows: { place: string; item: string; period: string; qty: number }[]
  }[]
}
interface Fixture {
  places: Record<string, string>
  items: Record<string, string>
  movements: FixtureMovement[]
  expect: Expect
  correction: { id: string; qty: number; expect: Expect }
}

const fixture: Fixture = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../supabase/tests/fixtures/stock-ledger.json'), 'utf8'),
)
const placeName = Object.fromEntries(Object.entries(fixture.places).map(([k, v]) => [v, k]))
const itemName = Object.fromEntries(Object.entries(fixture.items).map(([k, v]) => [v, k]))

function rows(movements: FixtureMovement[]): StockMovementRow[] {
  return movements.map((m) => ({
    id: m.id,
    place_id: fixture.places[m.place],
    item_id: fixture.items[m.item],
    movement_date: m.movement_date,
    kind: m.kind,
    qty: m.qty,
    deleted_at: m.deleted ? '2026-01-20T00:00:00Z' : null,
  }))
}

function byKey<T>(list: T[], key: (t: T) => string): T[] {
  return [...list].sort((a, b) => key(a).localeCompare(key(b)))
}

function check(movements: StockMovementRow[], want: Expect) {
  const balance = stockBalance(movements).map((b) => ({ place: placeName[b.place_id], item: itemName[b.item_id], qty: b.qty }))
  const bk = (b: { place: string; item: string }) => `${b.place}/${b.item}`
  expect(byKey(balance, bk)).toEqual(byKey(want.balance, bk))

  const d = want.daily
  const daily = stockDaily(movements, fixture.places[d.place], d.from, d.to).map(({ item_id, ...r }) => ({
    item: itemName[item_id],
    ...r,
  }))
  const dk = (r: { item: string; day: string }) => `${r.item}/${r.day}`
  expect(byKey(daily, dk)).toEqual(byKey(d.rows, dk))

  for (const u of want.usage) {
    const usage = stockUsage(movements, u.places.map((p) => fixture.places[p]), u.from, u.to, u.grain).map((r) => ({
      place: placeName[r.place_id],
      item: itemName[r.item_id],
      period: r.period,
      qty: r.qty,
    }))
    const uk = (r: { place: string; item: string; period: string }) => `${r.place}/${r.item}/${r.period}`
    expect(byKey(usage, uk)).toEqual(byKey(u.rows, uk))
  }
}

describe('stock sums on the shared fixture', () => {
  it('gives the expected balance, daily ledger and usage', () => {
    check(rows(fixture.movements), fixture.expect)
  })

  it('ignores soft-deleted movements', () => {
    const live = fixture.movements.filter((m) => !m.deleted)
    expect(live.length).toBeLessThan(fixture.movements.length)
    expect(stockBalance(rows(live))).toEqual(stockBalance(rows(fixture.movements)))
  })

  it('a correction to an old movement changes every later closing balance', () => {
    const before = stockDaily(rows(fixture.movements), fixture.places.K1, '2026-01-01', '2026-01-05')
    const corrected = fixture.movements.map((m) =>
      m.id === fixture.correction.id ? { ...m, qty: fixture.correction.qty } : m,
    )
    check(rows(corrected), fixture.correction.expect)

    const corrDay = fixture.movements.find((m) => m.id === fixture.correction.id)!.movement_date
    const after = stockDaily(rows(corrected), fixture.places.K1, '2026-01-01', '2026-01-05')
    const rice = fixture.items.rice
    for (const a of after.filter((r) => r.item_id === rice && r.day >= corrDay)) {
      const b = before.find((r) => r.item_id === rice && r.day === a.day)!
      expect(a.closing).not.toEqual(b.closing)
    }
  })

  it("a day's opening equals the day before's closing", () => {
    const daily = stockDaily(rows(fixture.movements), fixture.places.K1, '2025-12-25', '2026-01-12')
    for (const r of daily) {
      const prev = daily.find((p) => p.item_id === r.item_id && p.day === addDays(r.day, -1))
      if (prev) expect(r.opening).toEqual(prev.closing)
    }
    expect(daily.length).toBe(3 * 19)
  })

  it('sums decimals without float drift', () => {
    const m = (qty: number, kind: StockMovementRow['kind'] = 'adjustment'): StockMovementRow => ({
      id: crypto.randomUUID(),
      place_id: 'p',
      item_id: 'i',
      movement_date: '2026-01-01',
      kind,
      qty,
      deleted_at: null,
    })
    expect(stockBalance([m(0.1), m(0.2)])[0].qty).toBe(0.3)
    expect(stockBalance([m(0.1), m(0.2), m(-0.3)])[0].qty).toBe(0)
  })

  it('names a week by its Monday and refuses an unknown grain', () => {
    const one: StockMovementRow = {
      id: 'x', place_id: 'p', item_id: 'i', movement_date: '2026-01-04', kind: 'consumption', qty: -1, deleted_at: null,
    }
    expect(stockUsage([one], ['p'], '2026-01-01', '2026-01-31', 'week')[0].period).toBe('2025-12-29')
    expect(stockUsage([one], ['p'], '2026-01-01', '2026-01-31', 'quarter')[0].period).toBe('2026-01-01')
    expect(stockUsage([one], ['p'], '2026-01-01', '2026-01-31', 'year')[0].period).toBe('2026-01-01')
    expect(() => stockUsage([one], ['p'], '2026-01-01', '2026-01-31', 'fortnight' as Grain)).toThrow()
  })
})

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
