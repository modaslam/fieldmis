// The admin's side of items, prices, vendors and menus (data model sections 3 and 4)
// and of the programme settings in app_setting. Online only: everything is read
// from the server and synced tables are written through sync_push, so the
// server's can() and triggers stay the authority. The planners here only build
// the mutations in the right order, as places.ts does.
import type { SupabaseClient } from '@supabase/supabase-js'
import { planDated, type DatedRow, type Mutation, type Planned } from './places'

export interface CategoryRow { id: string; key: string; label: string; sort: number }
export interface ItemRow { id: string; category_id: string; name: string; uom_code: string; active: boolean }
export interface UomRow { code: string; label: string }
export interface SettingRow { id: string; item_id: string; place_id: string; reorder_level: number | null; high_usage_factor: number | null }
export interface PriceRow extends DatedRow { id: string; item_id: string; place_id: string; price: number; currency_code: string }
export interface VendorRow { id: string; place_id: string; name: string; email: string | null; phone: string | null; active: boolean }
export interface VendorCategoryRow { id: string; vendor_id: string; category_id: string }
export interface MenuRow { id: string; place_id: string; name: string; active: boolean }
export interface PlaceTypeRow { key: string; label: string; holds_stock: boolean }
export interface PlaceRow { id: string; type_key: string; parent_id: string | null; name: string; currency_code: string | null }
export interface AppSettingRow { key: string; value: unknown }

export interface ItemsData {
  categories: CategoryRow[]
  items: ItemRow[]
  uoms: UomRow[]
  settings: SettingRow[]
  prices: PriceRow[]
  vendors: VendorRow[]
  vendorCategories: VendorCategoryRow[]
  menus: MenuRow[]
  places: PlaceRow[]
  placeTypes: PlaceTypeRow[]
  appSettings: AppSettingRow[]
}

const live = <T extends { is: (c: string, v: null) => T }>(q: T) => q.is('deleted_at', null)

export async function loadItems(db: SupabaseClient): Promise<ItemsData> {
  const [cat, item, uom, set, pr, ven, vc, menu, place, ptype, app] = await Promise.all([
    live(db.from('item_category').select('id, key, label, sort')).order('sort'),
    live(db.from('item').select('id, category_id, name, uom_code, active')).order('name'),
    db.from('uom').select('code, label').order('code'),
    live(db.from('item_place_setting').select('id, item_id, place_id, reorder_level, high_usage_factor')),
    live(db.from('item_price').select('id, item_id, place_id, price, currency_code, valid_from, valid_to')).order('valid_from'),
    live(db.from('vendor').select('id, place_id, name, email, phone, active')).order('name'),
    live(db.from('vendor_category').select('id, vendor_id, category_id')),
    live(db.from('menu_option').select('id, place_id, name, active')).order('name'),
    live(db.from('place').select('id, type_key, parent_id, name, currency_code')).order('name'),
    db.from('place_type').select('key, label, holds_stock').order('sort'),
    db.from('app_setting').select('key, value').order('key'),
  ])
  const error = cat.error ?? item.error ?? uom.error ?? set.error ?? pr.error ?? ven.error ?? vc.error ?? menu.error ?? place.error ?? ptype.error ?? app.error
  if (error) throw new Error(error.message)
  return {
    categories: (cat.data ?? []) as CategoryRow[],
    items: (item.data ?? []) as ItemRow[],
    uoms: (uom.data ?? []) as UomRow[],
    settings: ((set.data ?? []) as SettingRow[]).map((s) => ({ ...s, reorder_level: numOrNull(s.reorder_level), high_usage_factor: numOrNull(s.high_usage_factor) })),
    prices: ((pr.data ?? []) as PriceRow[]).map((p) => ({ ...p, price: Number(p.price) })),
    vendors: (ven.data ?? []) as VendorRow[],
    vendorCategories: (vc.data ?? []) as VendorCategoryRow[],
    menus: (menu.data ?? []) as MenuRow[],
    places: (place.data ?? []) as PlaceRow[],
    placeTypes: (ptype.data ?? []) as PlaceTypeRow[],
    appSettings: (app.data ?? []) as AppSettingRow[],
  }
}

const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))

/** Places where a price, a vendor or a menu is set: levels that do not hold stock (country, region). */
export function priceLevels(places: PlaceRow[], types: PlaceTypeRow[]): PlaceRow[] {
  const holds = new Set(types.filter((t) => t.holds_stock).map((t) => t.key))
  return places.filter((p) => !holds.has(p.type_key))
}

const mut = (table: string, op: 'upsert' | 'delete', row: Record<string, unknown>): Mutation =>
  ({ mutation_id: crypto.randomUUID(), table, op, row })

export const itemMutations = {
  add: (categoryId: string, name: string, uom: string, active = true): Mutation =>
    mut('item', 'upsert', { id: crypto.randomUUID(), category_id: categoryId, name: name.trim(), uom_code: uom, active }),
  /** The unit is sent too: the server refuses a change once the item has any stock movement. */
  edit: (id: string, categoryId: string, name: string, uom: string): Mutation =>
    mut('item', 'upsert', { id, category_id: categoryId, name: name.trim(), uom_code: uom }),
  setActive: (id: string, active: boolean): Mutation => mut('item', 'upsert', { id, active }),
}

export const categoryMutations = {
  add: (key: string, label: string, sort: number): Mutation =>
    mut('item_category', 'upsert', { id: crypto.randomUUID(), key: key.trim(), label: label.trim(), sort }),
  edit: (id: string, label: string, sort: number): Mutation =>
    mut('item_category', 'upsert', { id, label: label.trim(), sort }),
}

/** An item's reorder level and usage factor at a place: one row per item and place, edited in place. */
export function settingMutation(existing: SettingRow | undefined, itemId: string, placeId: string,
  reorder: number | null, factor: number | null): Planned {
  if (reorder !== null && (!Number.isFinite(reorder) || reorder < 0)) return { ok: false, error: 'bad_value' }
  if (factor !== null && (!Number.isFinite(factor) || factor <= 0)) return { ok: false, error: 'bad_value' }
  const row = { reorder_level: reorder, high_usage_factor: factor }
  return {
    ok: true,
    mutations: [existing
      ? mut('item_place_setting', 'upsert', { id: existing.id, ...row })
      : mut('item_place_setting', 'upsert', { id: crypto.randomUUID(), item_id: itemId, place_id: placeId, ...row })],
  }
}

/** A new price from `from` closes the one in force the day before (same rule as enrolment and supply). */
export function planPrice(prices: PriceRow[], itemId: string, placeId: string, price: number, currency: string, from: string): Planned {
  if (!Number.isFinite(price) || price < 0) return { ok: false, error: 'bad_value' }
  if (!/^[A-Za-z]{3}$/.test(currency.trim())) return { ok: false, error: 'bad_value' }
  const own = prices.filter((p) => p.item_id === itemId && p.place_id === placeId)
  const plan = planDated(own, from)
  if (plan.kind === 'error') return { ok: false, error: plan.error }
  const cur = currency.trim().toUpperCase()
  if (plan.kind === 'replace') return { ok: true, mutations: [mut('item_price', 'upsert', { id: plan.id, price, currency_code: cur })] }
  return {
    ok: true,
    mutations: [
      ...(plan.close ? [mut('item_price', 'upsert', { id: plan.close.id, valid_to: plan.close.valid_to })] : []),
      mut('item_price', 'upsert', { id: crypto.randomUUID(), item_id: itemId, place_id: placeId, price, currency_code: cur, valid_from: from, valid_to: null }),
    ],
  }
}

export const vendorMutations = {
  add: (placeId: string, name: string, email: string, phone: string, active: boolean): Mutation =>
    mut('vendor', 'upsert', { id: crypto.randomUUID(), place_id: placeId, name: name.trim(), email: email.trim() || null, phone: phone.trim() || null, active }),
  edit: (id: string, name: string, email: string, phone: string): Mutation =>
    mut('vendor', 'upsert', { id, name: name.trim(), email: email.trim() || null, phone: phone.trim() || null }),
  setActive: (id: string, active: boolean): Mutation => mut('vendor', 'upsert', { id, active }),
  /** Reject, or retire: a soft delete. */
  remove: (id: string): Mutation => mut('vendor', 'delete', { id }),
}

/** The categories a vendor supplies: new links are inserted, dropped ones soft-deleted. */
export function vendorCategoryMutations(vendorId: string, current: VendorCategoryRow[], wanted: string[]): Mutation[] {
  const have = new Set(current.map((c) => c.category_id))
  const want = new Set(wanted)
  return [
    ...[...want].filter((c) => !have.has(c)).map((category_id) =>
      mut('vendor_category', 'upsert', { id: crypto.randomUUID(), vendor_id: vendorId, category_id })),
    ...current.filter((c) => !want.has(c.category_id)).map((c) => mut('vendor_category', 'delete', { id: c.id })),
  ]
}

export const menuMutations = {
  add: (placeId: string, name: string): Mutation =>
    mut('menu_option', 'upsert', { id: crypto.randomUUID(), place_id: placeId, name: name.trim(), active: true }),
  rename: (id: string, name: string): Mutation => mut('menu_option', 'upsert', { id, name: name.trim() }),
  setActive: (id: string, active: boolean): Mutation => mut('menu_option', 'upsert', { id, active }),
}

/** Parses a setting typed as JSON; anything that is not valid JSON is refused. */
export function parseSettingValue(text: string): { ok: true; value: unknown } | { ok: false; error: 'bad_value' } {
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch {
    return { ok: false, error: 'bad_value' }
  }
}

/** Writes one programme setting. app_setting is not a synced table: the admin's policy writes it directly. */
export async function saveAppSetting(db: SupabaseClient, key: string, value: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await db.from('app_setting').upsert({ key, value })
  return error ? { ok: false, error: 'refused' } : { ok: true }
}
