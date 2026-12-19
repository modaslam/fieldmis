import { describe, expect, it } from 'vitest'
import {
  balanceAfter, dayRows, formFromRows, formToPlan, isValidStock, parseQty, searchItems, suggestedItems,
  vendorChoices, type DayMovementRow, type ItemRow, type StockForm, type VendorRow,
} from './stockDay'
import { stockBalance } from '../../core/stockSums'

const K = 'k1'
const R = 'r1'
const items: ItemRow[] = [
  { id: 'tomato', category_id: 'veg', name: 'Tomato', uom_code: 'kg', active: true },
  { id: 'onion', category_id: 'veg', name: 'Onion', uom_code: 'kg', active: true },
  { id: 'rice', category_id: 'dry', name: 'Rice', uom_code: 'bag', active: true },
  { id: 'old', category_id: 'dry', name: 'Old', uom_code: 'bag', active: false },
]
const mv = (id: string, item: string, date: string, kind: DayMovementRow['kind'], qty: number, extra: Partial<DayMovementRow> = {}): DayMovementRow =>
  ({ id, place_id: K, item_id: item, movement_date: date, kind, qty, ...extra })

let n = 0
const ids = () => `new-${++n}`

describe('quantities', () => {
  it('accept up to three decimals and nothing else', () => {
    expect(parseQty('2.5')).toBe(2.5)
    expect(parseQty('0')).toBeNull()
    expect(parseQty('1.2345')).toBeNull()
    expect(parseQty('-1')).toBeNull()
    expect(isValidStock({ used: { tomato: '1.2345' }, receipts: [] })).toBe(false)
    expect(isValidStock({ used: { tomato: '' }, receipts: [] })).toBe(true)
  })

  it('make a receipt valid only with an item, a quantity above zero and a sound cost', () => {
    const r = { id: 'a', itemId: 'tomato', qty: '3', vendor: '', unitCost: '' }
    expect(isValidStock({ used: {}, receipts: [r] })).toBe(true)
    expect(isValidStock({ used: {}, receipts: [{ ...r, itemId: '' }] })).toBe(false)
    expect(isValidStock({ used: {}, receipts: [{ ...r, qty: '' }] })).toBe(false)
    expect(isValidStock({ used: {}, receipts: [{ ...r, unitCost: '1.234' }] })).toBe(false)
    expect(isValidStock({ used: {}, receipts: [{ id: 'b', itemId: '', qty: '', vendor: '', unitCost: '' }] })).toBe(true)
  })
})

describe('the day as a form', () => {
  const vendors: VendorRow[] = [{ id: 'v1', place_id: R, name: 'Corner Shop', active: true }]
  const rows = [
    mv('c1', 'tomato', '2026-12-18', 'consumption', -4, { report_id: 'rep' }),
    mv('r1', 'onion', '2026-12-18', 'receipt', 10, { report_id: 'rep', vendor_id: 'v1', unit_cost: 2.5 }),
    mv('x', 'rice', '2026-12-18', 'consumption', -1, { report_id: 'other' }),
    mv('d', 'rice', '2026-12-18', 'consumption', -1, { report_id: 'rep', deleted_at: 'then' }),
    mv('o', 'rice', '2026-12-18', 'opening', 9, { report_id: null }),
  ]
  it('reads only the live consumption and receipt rows linked to the report', () => {
    const owned = dayRows(rows, K, '2026-12-18', 'rep')
    expect(owned.map((m) => m.id)).toEqual(['c1', 'r1'])
    expect(dayRows(rows, K, '2026-12-18', null)).toEqual([])
    expect(formFromRows(owned, vendors)).toEqual({
      used: { tomato: '4' },
      receipts: [{ id: 'r1', itemId: 'onion', qty: '10', vendor: 'Corner Shop', unitCost: '2.5' }],
    })
  })
})

describe('balance after', () => {
  const movements = [
    mv('a', 'tomato', '2026-12-10', 'opening', 20),
    mv('b', 'tomato', '2026-12-17', 'consumption', -5),
    mv('c', 'tomato', '2026-12-18', 'consumption', -4, { report_id: 'rep' }),
    mv('d', 'tomato', '2026-12-18', 'receipt', 3, { report_id: 'rep' }),
    mv('e', 'tomato', '2026-12-19', 'consumption', -2),
    mv('f', 'tomato', '2026-12-18', 'consumption', -1, { deleted_at: 'x' }),
  ]
  const owned = dayRows(movements, K, '2026-12-18', 'rep')

  it('equals the stored balance up to the day when the form is as stored', () => {
    const form = formFromRows(owned, [])
    const upToDay = movements.filter((m) => m.movement_date <= '2026-12-18')
    expect(balanceAfter(movements, K, 'tomato', '2026-12-18', owned, form)).toBe(stockBalance(upToDay)[0].qty)
    expect(balanceAfter(movements, K, 'tomato', '2026-12-18', owned, form)).toBe(14)
  })

  it('follows the form as it changes, to the thousandth', () => {
    const form: StockForm = { used: { tomato: '0.3' }, receipts: [{ id: 'z', itemId: 'tomato', qty: '0.1', vendor: '', unitCost: '' }] }
    // 20 - 5 = 15, minus 0.3 used, plus 0.1 received
    expect(balanceAfter(movements, K, 'tomato', '2026-12-18', owned, form)).toBe(14.8)
  })
})

describe('which items to list', () => {
  const movements = [
    mv('a', 'tomato', '2026-12-01', 'opening', 5),
    mv('b', 'onion', '2026-12-10', 'consumption', -1),
    mv('c', 'rice', '2026-11-01', 'consumption', -1),
    mv('d', 'rice', '2026-11-20', 'opening', 1),
    mv('e', 'rice', '2026-11-25', 'consumption', -1),
  ]
  it('lists items in stock or used in the last 14 days, by name, and not inactive ones', () => {
    expect(suggestedItems(items, movements, K, '2026-12-18').map((i) => i.id)).toEqual(['onion', 'tomato'])
  })
  it('lists the rest by search, without those already listed', () => {
    expect(searchItems(items, 'o', new Set(['tomato'])).map((i) => i.id)).toEqual(['onion'])
    expect(searchItems(items, '', new Set())).toEqual([])
    expect(searchItems(items, 'old', new Set())).toEqual([])
  })
})

describe('vendors to choose from', () => {
  const vendors: VendorRow[] = [
    { id: 'a', place_id: R, name: 'Greens', active: true },
    { id: 'b', place_id: R, name: 'Dry Goods', active: true },
    { id: 'c', place_id: R, name: 'Bare', active: true },
    { id: 'p', place_id: R, name: 'Pending', active: false },
  ]
  const links = [{ vendor_id: 'a', category_id: 'veg' }, { vendor_id: 'b', category_id: 'dry' }]
  it('filters by the item category and always keeps vendors awaiting review', () => {
    expect(vendorChoices(vendors, links, 'veg').map((v) => v.id)).toEqual(['c', 'a', 'p'].sort((x, y) => vendors.find((v) => v.id === x)!.name.localeCompare(vendors.find((v) => v.id === y)!.name)))
    expect(vendorChoices(vendors, links, null)).toHaveLength(4)
  })
})

describe('the form as writes', () => {
  const vendors: VendorRow[] = [{ id: 'v1', place_id: R, name: 'Corner Shop', active: true }]

  it('makes a consumption row with a negative quantity linked to the report', () => {
    const plan = formToPlan(K, '2026-12-18', 'rep', { used: { tomato: '4.5' }, receipts: [] }, [], vendors, R, ids)
    expect(plan.vendors).toEqual([])
    expect(plan.movements).toEqual([{
      id: 'new-1', place_id: K, item_id: 'tomato', movement_date: '2026-12-18', kind: 'consumption',
      qty: -4.5, report_id: 'rep', vendor_id: null, unit_cost: null,
    }])
  })

  it('uses a vendor typed in any case and makes a pending one for a new name, once', () => {
    const form: StockForm = {
      used: {},
      receipts: [
        { id: 'r1', itemId: 'tomato', qty: '10', vendor: 'corner shop', unitCost: '2.5' },
        { id: 'r2', itemId: 'onion', qty: '5', vendor: ' Fresh Farm ', unitCost: '' },
        { id: 'r3', itemId: 'rice', qty: '2', vendor: 'FRESH FARM', unitCost: '' },
      ],
    }
    const plan = formToPlan(K, '2026-12-18', 'rep', form, [], vendors, R, ids)
    expect(plan.vendors).toHaveLength(1)
    expect(plan.vendors[0]).toMatchObject({ place_id: R, name: 'Fresh Farm', active: false })
    const byId = Object.fromEntries(plan.movements.map((m) => [m.id, m]))
    expect(byId.r1).toMatchObject({ kind: 'receipt', qty: 10, vendor_id: 'v1', unit_cost: 2.5 })
    expect(byId.r2.vendor_id).toBe(plan.vendors[0].id)
    expect(byId.r3.vendor_id).toBe(plan.vendors[0].id)
  })

  it('leaves unchanged rows alone, changes edited ones and removes the dropped', () => {
    const stored = [
      mv('c1', 'tomato', '2026-12-18', 'consumption', -4, { report_id: 'rep' }),
      mv('c2', 'onion', '2026-12-18', 'consumption', -1, { report_id: 'rep' }),
      mv('r1', 'rice', '2026-12-18', 'receipt', 2, { report_id: 'rep', vendor_id: 'v1', unit_cost: 3 }),
      mv('r2', 'rice', '2026-12-18', 'receipt', 1, { report_id: 'rep' }),
    ]
    const form: StockForm = {
      used: { tomato: '4', onion: '2' },
      receipts: [{ id: 'r1', itemId: 'rice', qty: '2', vendor: 'Corner Shop', unitCost: '3' }],
    }
    const plan = formToPlan(K, '2026-12-18', 'rep', form, stored, vendors, R, ids)
    expect(plan.movements.map((m) => [m.id, m.qty])).toEqual([['c2', -2]])
    expect(plan.removed).toEqual(['r2'])
  })

  it('keeps a receipt on a vendor an admin has since rejected while its name is untouched', () => {
    const withRejected: VendorRow[] = [...vendors, { id: 'gone', place_id: R, name: 'Pop Up', active: false, deleted_at: 'then' }]
    const stored = [
      mv('c1', 'tomato', '2026-12-18', 'consumption', -4, { report_id: 'rep' }),
      mv('r1', 'rice', '2026-12-18', 'receipt', 2, { report_id: 'rep', vendor_id: 'gone' }),
    ]
    const form = formFromRows(stored, withRejected)
    expect(form.receipts[0].vendor).toBe('Pop Up')
    // the chef changes only what was used
    const plan = formToPlan(K, '2026-12-18', 'rep', { ...form, used: { tomato: '5' } }, stored, withRejected, R, ids)
    expect(plan.vendors).toEqual([])
    expect(plan.movements.map((m) => m.id)).toEqual(['c1'])
  })

  it('keeps a receipt on a vendor the device no longer has, shown blank', () => {
    const stored = [mv('r1', 'rice', '2026-12-18', 'receipt', 2, { report_id: 'rep', vendor_id: 'unknown' })]
    const form = formFromRows(stored, vendors)
    expect(form.receipts[0].vendor).toBe('')
    const plan = formToPlan(K, '2026-12-18', 'rep', form, stored, vendors, R, ids)
    expect(plan).toEqual({ vendors: [], movements: [], removed: [] })
  })

  it('moves a receipt off a rejected vendor once the chef types another name', () => {
    const withRejected: VendorRow[] = [...vendors, { id: 'gone', place_id: R, name: 'Pop Up', active: false, deleted_at: 'then' }]
    const stored = [mv('r1', 'rice', '2026-12-18', 'receipt', 2, { report_id: 'rep', vendor_id: 'gone' })]
    const form: StockForm = { used: {}, receipts: [{ id: 'r1', itemId: 'rice', qty: '2', vendor: 'Corner Shop', unitCost: '' }] }
    const plan = formToPlan(K, '2026-12-18', 'rep', form, stored, withRejected, R, ids)
    expect(plan.movements).toMatchObject([{ id: 'r1', vendor_id: 'v1' }])
  })

  it('removes the consumption row when the box is emptied', () => {
    const stored = [mv('c1', 'tomato', '2026-12-18', 'consumption', -4, { report_id: 'rep' })]
    const plan = formToPlan(K, '2026-12-18', 'rep', { used: { tomato: '' }, receipts: [] }, stored, vendors, R, ids)
    expect(plan).toEqual({ vendors: [], movements: [], removed: ['c1'] })
  })
})
