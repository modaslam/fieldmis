import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { StockMovementRow } from '../../core/stockSums'
import { openLocalStore, type LocalStore, type OutboxRecord } from '../../sync/db'
import {
  draftProblem, formLines, parseQty, saveDraft, submitRequisition, type FormItem, type RequisitionDraft,
} from './requisitions'

const K = 'kitchen-1'
const CAT = 'veg'
const items: FormItem[] = [
  { id: 'rice', category_id: 'dry', name: 'Rice', uom_code: 'kg' },
  { id: 'onion', category_id: CAT, name: 'Onion', uom_code: 'kg' },
  { id: 'carrot', category_id: CAT, name: 'Carrot', uom_code: 'kg' },
  { id: 'old', category_id: CAT, name: 'Old', uom_code: 'kg', active: false },
  { id: 'gone', category_id: CAT, name: 'Gone', uom_code: 'kg', deleted_at: '2026-01-01T00:00:00Z' },
]
let n = 0
const mv = (item: string, kind: StockMovementRow['kind'], qty: number, day: string, place = K): StockMovementRow =>
  ({ id: `m${n++}`, place_id: place, item_id: item, movement_date: day, kind, qty })

describe('formLines', () => {
  const today = '2026-02-28'
  const movements = [
    mv('onion', 'opening', 100, '2026-01-01'),
    mv('onion', 'consumption', -28, '2026-02-10'),
    mv('onion', 'consumption', -56, '2026-02-28'),
    mv('onion', 'consumption', -500, '2026-01-30'), // before the 28 days
    mv('onion', 'receipt', 10, '2026-02-20', 'kitchen-2'), // another place
    mv('rice', 'opening', 9, '2026-01-01'),
  ]

  it('lists only the category\'s live, active items with balance and 28-day daily use', () => {
    const lines = formLines(items, movements, K, CAT, today)
    expect(lines.map((l) => l.name)).toEqual(['Carrot', 'Onion'])
    const onion = lines.find((l) => l.itemId === 'onion')!
    expect(onion.balance).toBe(100 - 28 - 56 - 500)
    expect(onion.dailyUse).toBe(3) // (28 + 56) / 28
    expect(lines.find((l) => l.itemId === 'carrot')).toMatchObject({ balance: 0, dailyUse: 0 })
  })

  it('counts the 28 days ending today, both ends included', () => {
    const edge = [mv('onion', 'consumption', -28, '2026-02-01'), mv('onion', 'consumption', -28, '2026-01-31')]
    expect(formLines(items, edge, K, CAT, today).find((l) => l.itemId === 'onion')!.dailyUse).toBe(1)
  })

  it('ignores deleted movements', () => {
    const gone = { ...mv('onion', 'consumption', -28, '2026-02-10'), deleted_at: '2026-02-11T00:00:00Z' }
    expect(formLines(items, [gone], K, CAT, today).find((l) => l.itemId === 'onion')).toMatchObject({ balance: 0, dailyUse: 0 })
  })
})

describe('parseQty and draftProblem', () => {
  const lines = formLines(items, [], K, CAT, '2026-02-28')
  const draft = (quantities: Record<string, string>, over: Partial<RequisitionDraft> = {}): RequisitionDraft => ({
    placeId: K, categoryId: CAT, periodStart: '2026-03-01', periodEnd: '2026-03-07', quantities, lines, ...over,
  })

  it('reads blank as none and refuses negatives and words', () => {
    expect(parseQty('')).toBeNull()
    expect(parseQty(' 2.5 ')).toBe(2.5)
    expect(parseQty('-1')).toBeNull()
    expect(parseQty('abc')).toBeNull()
    expect(parseQty('0')).toBe(0)
  })

  it('refuses a bad period, a bad quantity, and an empty submit', () => {
    expect(draftProblem(draft({ onion: '1' }, { periodEnd: '2026-02-01' }), false)).toBe('period')
    expect(draftProblem(draft({ onion: 'x' }), false)).toBe('quantity')
    expect(draftProblem(draft({}), false)).toBeNull()
    expect(draftProblem(draft({ onion: '0' }), true)).toBe('empty')
    expect(draftProblem(draft({ onion: '4' }), true)).toBeNull()
  })
})

describe('saving', () => {
  let db: LocalStore
  beforeEach(() => { db = openLocalStore(crypto.randomUUID()) })
  afterEach(async () => { db.close(); await db.delete() })
  const outbox = async () => (await db.table('outbox').toArray()) as OutboxRecord[]
  const lines = formLines(items, [mv('onion', 'opening', 12.5, '2026-01-01')], K, CAT, '2026-02-28')
  const draft = (quantities: Record<string, string>, id?: string): RequisitionDraft => ({
    id, placeId: K, categoryId: CAT, periodStart: '2026-03-01', periodEnd: '2026-03-07', quantities, lines,
  })

  it('queues the request, then a line per quantity with the balance copied in', async () => {
    const id = await saveDraft(db, draft({ onion: '5', carrot: '' }))
    const out = await outbox()
    expect(out.map((o) => o.table)).toEqual(['requisition', 'requisition_line'])
    expect(out[0].row).toMatchObject({ id, status: 'draft', place_id: K, category_id: CAT })
    expect(out[1].row).toMatchObject({ requisition_id: id, item_id: 'onion', stock_on_hand: 12.5, qty_requested: 5 })
  })

  it('saving again changes the lines instead of adding them, and clearing one deletes it', async () => {
    const id = await saveDraft(db, draft({ onion: '5', carrot: '2' }))
    await db.table('outbox').clear()
    await saveDraft(db, draft({ onion: '6', carrot: '' }, id))
    const out = await outbox()
    const lineWrites = out.filter((o) => o.table === 'requisition_line')
    expect(lineWrites.map((o) => [o.op, o.row.qty_requested])).toEqual([['delete', undefined], ['upsert', 6]])
    expect(await db.table('requisition').count()).toBe(1)
  })

  it('submit saves, then moves the status last', async () => {
    const id = await submitRequisition(db, draft({ onion: '5' }))
    const out = await outbox()
    expect(out.map((o) => o.table)).toEqual(['requisition', 'requisition_line', 'requisition'])
    expect(out[2].row).toEqual({ id, status: 'submitted' })
  })

  it('refuses to submit with no quantity', async () => {
    await expect(submitRequisition(db, draft({}))).rejects.toThrow('empty')
    expect(await outbox()).toEqual([])
  })
})
