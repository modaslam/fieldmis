import { describe, expect, it } from 'vitest'
import {
  adjustmentRow, balanceRows, withDirection, chainOf, itemLedger, reorderLevel, shiftDay, todayLocal,
  type CategoryRow, type SettingRow,
} from './stockLedger'
import { stockDaily, type StockMovementRow } from '../../core/stockSums'
import type { ItemRow } from './stockDay'

const PLACES = [
  { id: 'country', parent_id: null },
  { id: 'region', parent_id: 'country' },
  { id: 'k1', parent_id: 'region' },
  { id: 'k2', parent_id: 'region' },
]

const CATS: CategoryRow[] = [
  { id: 'c-dry', key: 'dry_stock', label: 'Dry stock', sort: 2 },
  { id: 'c-veg', key: 'veggies', label: 'Veggies', sort: 1 },
]

const item = (id: string, name: string, category_id: string, extra: Partial<ItemRow> = {}): ItemRow => ({
  id, name, category_id, uom_code: 'kg', active: true, ...extra,
})
const ITEMS: ItemRow[] = [
  item('rice', 'Rice', 'c-dry'),
  item('tom', 'Tomatoes', 'c-veg'),
  item('oil', 'Oil', 'c-dry', { uom_code: 'l' }),
  item('salt', 'Salt', 'c-dry'), // never moved
]
const UOMS = [{ code: 'kg', label: 'kg' }, { code: 'l', label: 'litre' }]

const mv = (id: string, item_id: string, movement_date: string, kind: StockMovementRow['kind'], qty: number, extra: Partial<StockMovementRow> = {}): StockMovementRow =>
  ({ id, place_id: 'k1', item_id, movement_date, kind, qty, ...extra })

describe('settings', () => {
  const s = (item_id: string, place_id: string, reorder_level: number | string | null, deleted_at: string | null = null): SettingRow =>
    ({ item_id, place_id, reorder_level, deleted_at })

  it('lists a place then the places above it', () => {
    expect(chainOf('k1', PLACES)).toEqual(['k1', 'region', 'country'])
    expect(chainOf('nowhere', PLACES)).toEqual(['nowhere'])
  })

  it('takes the nearest place with a value, skipping nulls and deleted rows', () => {
    const rows = [s('rice', 'country', 50), s('rice', 'region', '20'), s('rice', 'k1', null), s('oil', 'k1', 5, '2026-01-01')]
    const chain = chainOf('k1', PLACES)
    expect(reorderLevel(rows, 'rice', chain)).toBe(20)
    expect(reorderLevel(rows, 'rice', chainOf('k2', PLACES))).toBe(20)
    expect(reorderLevel([s('rice', 'k1', 8), ...rows], 'rice', chain)).toBe(8)
    expect(reorderLevel(rows, 'oil', chain)).toBeNull()
  })
})

describe('balanceRows', () => {
  const movements = [
    mv('1', 'rice', '2026-12-01', 'opening', 30),
    mv('2', 'rice', '2026-12-02', 'consumption', -12),
    mv('3', 'tom', '2026-12-02', 'receipt', 5),
    mv('4', 'tom', '2026-12-03', 'consumption', -9), // goes negative
    mv('5', 'oil', '2026-12-01', 'opening', 10, { deleted_at: '2026-12-02T00:00:00Z' }), // ignored
    mv('6', 'rice', '2026-12-01', 'opening', 99, { place_id: 'k2' }), // another kitchen
  ]
  const settings: SettingRow[] = [
    { item_id: 'rice', place_id: 'region', reorder_level: 20 },
    { item_id: 'tom', place_id: 'country', reorder_level: 2 },
  ]
  const base = { items: ITEMS, categories: CATS, uoms: UOMS, movements, settings, places: PLACES, placeId: 'k1' }

  it('gives the balance, unit and category per item, ordered by category then name', () => {
    const rows = balanceRows(base)
    expect(rows.map((r) => [r.itemId, r.balance, r.unit, r.categoryId])).toEqual([
      ['tom', -4, 'kg', 'c-veg'],
      ['rice', 18, 'kg', 'c-dry'],
    ])
  })

  it('never lists an item nobody has moved at the place, whatever its reorder level', () => {
    const inherited = balanceRows({ ...base, settings: [...settings, { item_id: 'salt', place_id: 'region', reorder_level: 5 }] })
    expect(inherited.map((r) => r.itemId)).toEqual(['tom', 'rice'])
    const ownLevel = balanceRows({ ...base, settings: [...settings, { item_id: 'salt', place_id: 'k1', reorder_level: 5 }] })
    expect(ownLevel.map((r) => r.itemId)).toEqual(['tom', 'rice'])
  })

  it('lists a moved item at zero red when below an inherited reorder level', () => {
    const rows = balanceRows({
      ...base,
      movements: [...movements, mv('7', 'salt', '2026-12-01', 'opening', 4), mv('8', 'salt', '2026-12-02', 'consumption', -4)],
      settings: [...settings, { item_id: 'salt', place_id: 'region', reorder_level: 5 }],
    })
    expect(rows.find((r) => r.itemId === 'salt')).toMatchObject({ balance: 0, reorder: 5, low: true, red: true })
  })

  it('marks an item red when negative or below its reorder level, not at it', () => {
    const rows = balanceRows(base)
    expect(rows.find((r) => r.itemId === 'tom')).toMatchObject({ negative: true, low: true, red: true })
    expect(rows.find((r) => r.itemId === 'rice')).toMatchObject({ negative: false, low: true, red: true, reorder: 20 })
    const atLevel = balanceRows({ ...base, settings: [{ item_id: 'rice', place_id: 'k1', reorder_level: 18 }] })
    expect(atLevel.find((r) => r.itemId === 'rice')).toMatchObject({ low: false, red: false })
  })

  it('has no reorder level to be below when none is set', () => {
    const rows = balanceRows({ ...base, settings: [] })
    expect(rows.every((r) => r.reorder === null && !r.low)).toBe(true)
    expect(rows.find((r) => r.itemId === 'tom')?.red).toBe(true) // still negative
  })

  it('filters by category', () => {
    expect(balanceRows({ ...base, categoryId: 'c-dry' }).map((r) => r.itemId)).toEqual(['rice'])
    expect(balanceRows({ ...base, categoryId: '' })).toHaveLength(2)
  })

  it('adds thousandths without drift', () => {
    const rows = balanceRows({ ...base, movements: [mv('a', 'rice', '2026-12-01', 'opening', 0.1), mv('b', 'rice', '2026-12-01', 'receipt', 0.2)] })
    expect(rows.find((r) => r.itemId === 'rice')?.balance).toBe(0.3)
  })
})

describe('itemLedger', () => {
  const movements = [
    mv('1', 'rice', '2026-11-20', 'opening', 40),
    mv('2', 'rice', '2026-11-25', 'consumption', -10),
    mv('3', 'rice', '2026-12-02', 'receipt', 5),
    mv('4', 'rice', '2026-12-02', 'consumption', -8),
    mv('5', 'rice', '2026-12-04', 'adjustment', -2),
    mv('6', 'rice', '2026-12-05', 'wastage', -1, { deleted_at: '2026-12-06T00:00:00Z' }),
    mv('7', 'tom', '2026-12-02', 'receipt', 99),
    mv('8', 'rice', '2026-12-09', 'receipt', 100), // after the range
  ]

  it('opens with everything before the range and closes with the last movement', () => {
    const l = itemLedger(movements, 'k1', 'rice', '2026-12-01', '2026-12-07')
    expect(l.opening).toBe(30)
    expect(l.entries.map((e) => [e.id, e.balance])).toEqual([['3', 35], ['4', 27], ['5', 25]])
    expect(l.closing).toBe(25)
  })

  it('agrees with stock_daily on the closing balance', () => {
    const l = itemLedger(movements, 'k1', 'rice', '2026-12-01', '2026-12-07')
    const days = stockDaily(movements, 'k1', '2026-12-01', '2026-12-07').filter((d) => d.item_id === 'rice')
    expect(l.opening).toBe(days[0].opening)
    expect(l.closing).toBe(days[days.length - 1].closing)
  })

  it('puts receipts before consumption on one day, whatever order the rows are held in', () => {
    const l = itemLedger([...movements].reverse(), 'k1', 'rice', '2026-12-02', '2026-12-02')
    expect(l.entries.map((e) => e.id)).toEqual(['3', '4'])
  })

  it('shows a correction to an old movement in the opening of a later range', () => {
    const fixed = movements.map((m) => (m.id === '2' ? { ...m, qty: -15 } : m))
    expect(itemLedger(fixed, 'k1', 'rice', '2026-12-01', '2026-12-07').opening).toBe(25)
  })

  it('is empty, at zero, for an item with no movements', () => {
    expect(itemLedger(movements, 'k1', 'salt', '2026-12-01', '2026-12-07')).toEqual({ opening: 0, entries: [], closing: 0 })
  })

  it('ignores another kitchen', () => {
    expect(itemLedger(movements, 'k2', 'rice', '2026-12-01', '2026-12-07').closing).toBe(0)
  })
})

describe('adjustmentRow', () => {
  const ok = { itemId: 'rice', kind: 'adjustment' as const, date: '2026-12-10', qty: '-2.5', note: 'Spilled in store' }
  const ctx = { placeId: 'k1', today: '2026-12-18', id: 'new-id' }

  it('makes a signed adjustment row with its note', () => {
    expect(adjustmentRow(ok, ctx)).toEqual({
      ok: true,
      row: { id: 'new-id', place_id: 'k1', item_id: 'rice', movement_date: '2026-12-10', kind: 'adjustment', qty: -2.5, note: 'Spilled in store' },
    })
  })

  it('takes the sign from the direction, so a minus typed with "remove" is not doubled', () => {
    expect(withDirection('5', 'remove')).toBe('-5')
    expect(withDirection(' -5 ', 'remove')).toBe('-5')
    expect(withDirection('+5', 'remove')).toBe('-5')
    expect(withDirection('5', 'add')).toBe('5')
    expect(withDirection('-5', 'add')).toBe('-5')
    expect(adjustmentRow({ ...ok, qty: withDirection('-2.5', 'remove') }, ctx)).toMatchObject({ ok: true, row: { qty: -2.5 } })
  })

  it('needs a note for an adjustment but not for opening stock', () => {
    expect(adjustmentRow({ ...ok, note: '  ' }, ctx)).toEqual({ ok: false, error: 'note' })
    expect(adjustmentRow({ ...ok, kind: 'opening', qty: '12', note: '' }, ctx)).toMatchObject({
      ok: true, row: { kind: 'opening', qty: 12, note: null },
    })
  })

  it('refuses opening stock below zero, a zero adjustment, and malformed numbers', () => {
    expect(adjustmentRow({ ...ok, kind: 'opening', qty: '-1' }, ctx)).toEqual({ ok: false, error: 'qty' })
    expect(adjustmentRow({ ...ok, qty: '0' }, ctx)).toEqual({ ok: false, error: 'qty' })
    expect(adjustmentRow({ ...ok, qty: '1.2345' }, ctx)).toEqual({ ok: false, error: 'qty' })
    expect(adjustmentRow({ ...ok, qty: 'abc' }, ctx)).toEqual({ ok: false, error: 'qty' })
    expect(adjustmentRow({ ...ok, qty: '' }, ctx)).toEqual({ ok: false, error: 'qty' })
  })

  it('needs an item and a date that is not in the future', () => {
    expect(adjustmentRow({ ...ok, itemId: '' }, ctx)).toEqual({ ok: false, error: 'item' })
    expect(adjustmentRow({ ...ok, date: '2026-12-19' }, ctx)).toEqual({ ok: false, error: 'date' })
    expect(adjustmentRow({ ...ok, date: '' }, ctx)).toEqual({ ok: false, error: 'date' })
  })
})

describe('days', () => {
  it('moves a day across a month end and gives the local date', () => {
    expect(shiftDay('2026-12-01', -1)).toBe('2026-11-30')
    expect(shiftDay('2026-12-18', -30)).toBe('2026-11-18')
    expect(todayLocal(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
})
