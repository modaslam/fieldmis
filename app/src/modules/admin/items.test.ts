import { describe, expect, it } from 'vitest'
import {
  parseSettingValue, planPrice, priceLevels, settingMutation, vendorCategoryMutations,
  type PlaceRow, type PlaceTypeRow, type PriceRow, type SettingRow, type VendorCategoryRow,
} from './items'

const price = (over: Partial<PriceRow>): PriceRow => ({
  id: 'p1', item_id: 'i1', place_id: 'c1', price: 10, currency_code: 'INR', valid_from: '2026-01-01', valid_to: null, ...over,
})

describe('planPrice', () => {
  it('a new price from a later date closes the one in force the day before', () => {
    const r = planPrice([price({})], 'i1', 'c1', 12.5, 'inr', '2026-06-01')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.mutations).toHaveLength(2)
    expect(r.mutations[0].row).toEqual({ id: 'p1', valid_to: '2026-05-31' })
    expect(r.mutations[1]).toMatchObject({
      table: 'item_price', op: 'upsert',
      row: { item_id: 'i1', place_id: 'c1', price: 12.5, currency_code: 'INR', valid_from: '2026-06-01', valid_to: null },
    })
  })

  it('a price starting the same day as one that exists replaces its amount', () => {
    const r = planPrice([price({})], 'i1', 'c1', 11, 'INR', '2026-01-01')
    expect(r.ok && r.mutations).toEqual([expect.objectContaining({ table: 'item_price', row: { id: 'p1', price: 11, currency_code: 'INR' } })])
  })

  it('refuses a start before a price that already exists', () => {
    expect(planPrice([price({ valid_from: '2026-03-01' })], 'i1', 'c1', 9, 'INR', '2026-02-01')).toEqual({ ok: false, error: 'later_exists' })
  })

  it('only looks at the same item and place', () => {
    const r = planPrice([price({ item_id: 'other' })], 'i1', 'c1', 9, 'INR', '2026-02-01')
    expect(r.ok && r.mutations).toHaveLength(1)
  })

  it('refuses a negative price and a currency that is not three letters', () => {
    expect(planPrice([], 'i1', 'c1', -1, 'INR', '2026-01-01')).toEqual({ ok: false, error: 'bad_value' })
    expect(planPrice([], 'i1', 'c1', 1, 'RUPEE', '2026-01-01')).toEqual({ ok: false, error: 'bad_value' })
  })
})

describe('settingMutation', () => {
  it('inserts a setting for an item and place with no row yet', () => {
    const r = settingMutation(undefined, 'i1', 'k1', 4, null)
    expect(r.ok && r.mutations[0]).toMatchObject({ table: 'item_place_setting', op: 'upsert', row: { item_id: 'i1', place_id: 'k1', reorder_level: 4, high_usage_factor: null } })
  })

  it('edits the existing row in place', () => {
    const existing: SettingRow = { id: 's1', item_id: 'i1', place_id: 'k1', reorder_level: 1, high_usage_factor: 2 }
    const r = settingMutation(existing, 'i1', 'k1', 3, 1.5)
    expect(r.ok && r.mutations[0].row).toEqual({ id: 's1', reorder_level: 3, high_usage_factor: 1.5 })
  })

  it('refuses a negative reorder level and a usage factor of zero', () => {
    expect(settingMutation(undefined, 'i1', 'k1', -1, null)).toEqual({ ok: false, error: 'bad_value' })
    expect(settingMutation(undefined, 'i1', 'k1', null, 0)).toEqual({ ok: false, error: 'bad_value' })
  })
})

describe('vendorCategoryMutations', () => {
  const current: VendorCategoryRow[] = [
    { id: 'vc1', vendor_id: 'v1', category_id: 'veg' },
    { id: 'vc2', vendor_id: 'v1', category_id: 'dry' },
  ]

  it('inserts the newly chosen categories and soft-deletes the dropped ones', () => {
    const out = vendorCategoryMutations('v1', current, ['veg', 'charcoal'])
    const inserts = out.filter((m) => m.op === 'upsert')
    const deletes = out.filter((m) => m.op === 'delete')
    expect(inserts).toHaveLength(1)
    expect(inserts[0].row).toMatchObject({ vendor_id: 'v1', category_id: 'charcoal' })
    expect(deletes).toEqual([expect.objectContaining({ table: 'vendor_category', row: { id: 'vc2' } })])
  })

  it('does nothing when the choice has not changed', () => {
    expect(vendorCategoryMutations('v1', current, ['dry', 'veg'])).toEqual([])
  })
})

describe('parseSettingValue', () => {
  it('reads JSON values and refuses text that is not JSON', () => {
    expect(parseSettingValue('2')).toEqual({ ok: true, value: 2 })
    expect(parseSettingValue('"07:00"')).toEqual({ ok: true, value: '07:00' })
    expect(parseSettingValue('["en","fr"]')).toEqual({ ok: true, value: ['en', 'fr'] })
    expect(parseSettingValue('07:00')).toEqual({ ok: false, error: 'bad_value' })
  })
})

describe('priceLevels', () => {
  const types: PlaceTypeRow[] = [
    { key: 'country', label: 'Country', holds_stock: false },
    { key: 'region', label: 'Region', holds_stock: false },
    { key: 'kitchen', label: 'Kitchen', holds_stock: true },
  ]
  const places: PlaceRow[] = [
    { id: 'c', type_key: 'country', parent_id: null, name: 'Land', currency_code: 'INR' },
    { id: 'r', type_key: 'region', parent_id: 'c', name: 'Area', currency_code: null },
    { id: 'k', type_key: 'kitchen', parent_id: 'r', name: 'Kitchen 1', currency_code: null },
  ]

  it('offers the places that do not hold stock: countries and regions', () => {
    expect(priceLevels(places, types).map((p) => p.id)).toEqual(['c', 'r'])
  })
})
