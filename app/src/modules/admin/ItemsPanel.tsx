import { useState, type FormEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAccess } from '../../core/AccessContext'
import { canAt } from '../../core/access'
import { supabase } from '../../core/supabase'
import { pushAll, type Mutation } from './places'
import {
  categoryMutations, itemMutations, loadItems, menuMutations, parseSettingValue, planPrice, priceLevels,
  saveAppSetting, settingMutation, vendorCategoryMutations, vendorMutations, type AppSettingRow, type CategoryRow,
  type ItemsData, type ItemRow, type MenuRow, type PlaceRow, type VendorRow,
} from './items'

const field = 'w-full rounded border border-slate-300 p-2'
const button = 'rounded border border-slate-300 px-3 py-2 text-sm'
const section = 'mt-6 border-t border-slate-200 pt-4'

type Message = { kind: 'ok' | 'error'; text: string } | null

/** Items, categories, reorder levels, prices, vendors, menu options and programme settings (needs admin.items). */
export default function ItemsPanel() {
  const { t } = useTranslation()
  const { access } = useAccess()
  const [message, setMessage] = useState<Message>(null)
  const query = useQuery({ queryKey: ['admin', 'items'], queryFn: () => loadItems(supabase), staleTime: 0 })
  const data = query.data

  if (query.isError) return <p role="alert" className="py-4">{t('admin.items.loadFailed')}</p>
  if (!data) return <p className="py-4">{t('layout.loading')}</p>

  const reload = () => query.refetch()
  const errorText = (code: string) => t(`admin.error.${code}`, { defaultValue: '' }) || t('admin.error.refused')
  const done = async (r: { ok: true } | { ok: false; error: string }, okText: string) => {
    setMessage(r.ok ? { kind: 'ok', text: okText } : { kind: 'error', text: errorText(r.error) })
    if (r.ok) await reload()
  }
  const send = async (mutations: Mutation[], okText: string) => done(await pushAll(supabase, mutations), okText)
  const planned = async (p: { ok: true; mutations: Mutation[] } | { ok: false; error: string }, okText: string) =>
    p.ok ? send(p.mutations, okText) : done(p, okText)

  const placeName = (id: string) => data.places.find((p) => p.id === id)?.name ?? ''
  const itemName = (id: string) => data.items.find((i) => i.id === id)?.name ?? ''
  const typeLabel = (key: string) => data.placeTypes.find((x) => x.key === key)?.label ?? ''
  const placeLabel = (p: PlaceRow) => `${typeLabel(p.type_key)} · ${p.name}`
  const levels = priceLevels(data.places, data.placeTypes).filter((p) => canAt(access, 'admin.items', p.id))
  const anyPlace = data.places.filter((p) => canAt(access, 'admin.items', p.id))
  const canSettings = canAt(access, 'admin.places')
  const ctx = { data, placeName, itemName, placeLabel, levels, anyPlace, send, planned, setMessage }

  return (
    <section>
      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={`mt-3 text-sm ${message.kind === 'error' ? 'text-red-700' : 'text-green-700'}`}>
          {message.text}
        </p>
      )}
      <CategoriesPart ctx={ctx} />
      <ItemsPart ctx={ctx} />
      <SettingsPart ctx={ctx} />
      <PricesPart ctx={ctx} />
      <VendorsPart ctx={ctx} />
      <MenusPart ctx={ctx} />
      {canSettings && <AppSettingsPart data={data} onSaved={reload} setMessage={setMessage} />}
    </section>
  )
}

interface Ctx {
  data: ItemsData
  placeName: (id: string) => string
  itemName: (id: string) => string
  placeLabel: (p: PlaceRow) => string
  levels: PlaceRow[]
  anyPlace: PlaceRow[]
  send: (m: Mutation[], okText: string) => Promise<void>
  planned: (p: { ok: true; mutations: Mutation[] } | { ok: false; error: string }, okText: string) => Promise<void>
  setMessage: (m: Message) => void
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm">{label}</span>
      {children}
    </label>
  )
}

function SubmitButton({ label }: { label: string }) {
  return <button type="submit" className={button}>{label}</button>
}

// ------------------------------------------------------------------ categories

function CategoriesPart({ ctx }: { ctx: Ctx }) {
  const { t } = useTranslation()
  const [label, setLabel] = useState('')
  const [key, setKey] = useState('')
  const [sort, setSort] = useState('0')
  const cats = ctx.data.categories
  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (!key.trim() || !label.trim()) return
    await ctx.send([categoryMutations.add(key, label, Number(sort) || 0)], t('admin.items.done.category'))
    setKey(''); setLabel(''); setSort('0')
  }
  return (
    <section className={section} aria-label={t('admin.items.categories')}>
      <h3 className="text-lg font-semibold">{t('admin.items.categories')}</h3>
      <ul className="mt-2 divide-y divide-slate-200 rounded border border-slate-200">
        {cats.map((c) => <CategoryLine key={c.id} row={c} ctx={ctx} />)}
      </ul>
      <form aria-label={t('admin.items.addCategory')} className="mt-3 grid gap-3 sm:grid-cols-4" onSubmit={add}>
        <Field label={t('admin.items.key')}><input className={field} value={key} onChange={(e) => setKey(e.target.value)} /></Field>
        <Field label={t('admin.items.label')}><input className={field} value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
        <Field label={t('admin.items.order')}><input type="number" className={field} value={sort} onChange={(e) => setSort(e.target.value)} /></Field>
        <div className="flex items-end"><SubmitButton label={t('admin.items.addCategory')} /></div>
      </form>
    </section>
  )
}

function CategoryLine({ row, ctx }: { row: CategoryRow; ctx: Ctx }) {
  const { t } = useTranslation()
  const [label, setLabel] = useState(row.label)
  return (
    <li className="flex flex-wrap items-end gap-2 p-2">
      <span className="w-32 text-sm text-slate-600">{row.key}</span>
      <input aria-label={t('admin.items.label')} className={`${field} max-w-xs`} value={label} onChange={(e) => setLabel(e.target.value)} />
      <button className={button} onClick={() => ctx.send([categoryMutations.edit(row.id, label, row.sort)], t('admin.items.done.category'))}>
        {t('admin.items.save')}
      </button>
    </li>
  )
}

// ------------------------------------------------------------------ items

function ItemsPart({ ctx }: { ctx: Ctx }) {
  const { t } = useTranslation()
  const { data } = ctx
  const [categoryId, setCategoryId] = useState('')
  const [name, setName] = useState('')
  const [uom, setUom] = useState('')
  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (!categoryId || !uom || !name.trim()) return
    await ctx.send([itemMutations.add(categoryId, name, uom)], t('admin.items.done.item'))
    setName('')
  }
  return (
    <section className={section} aria-label={t('admin.items.items')}>
      <h3 className="text-lg font-semibold">{t('admin.items.items')}</h3>
      {data.items.length === 0 ? <p className="mt-2 text-sm">{t('admin.items.noItems')}</p> : (
        <ul className="mt-2 divide-y divide-slate-200 rounded border border-slate-200">
          {data.items.map((i) => <ItemLine key={i.id} row={i} ctx={ctx} />)}
        </ul>
      )}
      <form aria-label={t('admin.items.addItem')} className="mt-3 grid gap-3 sm:grid-cols-4" onSubmit={add}>
        <Field label={t('admin.items.category')}>
          <select className={field} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">{t('admin.items.choose')}</option>
            {data.categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </Field>
        <Field label={t('admin.items.name')}><input className={field} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={t('admin.items.unit')}>
          <select className={field} value={uom} onChange={(e) => setUom(e.target.value)}>
            <option value="">{t('admin.items.choose')}</option>
            {data.uoms.map((u) => <option key={u.code} value={u.code}>{u.label}</option>)}
          </select>
        </Field>
        <div className="flex items-end"><SubmitButton label={t('admin.items.addItem')} /></div>
      </form>
    </section>
  )
}

/** One item: name, category and unit can change; the server refuses a unit change once the item has stock movements. */
function ItemLine({ row, ctx }: { row: ItemRow; ctx: Ctx }) {
  const { t } = useTranslation()
  const { data } = ctx
  const [name, setName] = useState(row.name)
  const [categoryId, setCategoryId] = useState(row.category_id)
  const [uom, setUom] = useState(row.uom_code)
  return (
    <li className="grid gap-2 p-2 sm:grid-cols-5">
      <input aria-label={t('admin.items.name')} className={field} value={name} onChange={(e) => setName(e.target.value)} />
      <select aria-label={t('admin.items.category')} className={field} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
        {data.categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      </select>
      <select aria-label={t('admin.items.unit')} className={field} value={uom} onChange={(e) => setUom(e.target.value)}>
        {data.uoms.map((u) => <option key={u.code} value={u.code}>{u.label}</option>)}
      </select>
      <button className={button} onClick={() => ctx.send([itemMutations.edit(row.id, categoryId, name, uom)], t('admin.items.done.itemSaved'))}>
        {t('admin.items.save')}
      </button>
      <button className={button} onClick={() => ctx.send([itemMutations.setActive(row.id, !row.active)], t(row.active ? 'admin.items.done.deactivated' : 'admin.items.done.activated'))}>
        {row.active ? t('admin.items.deactivate') : t('admin.items.activate')}
      </button>
    </li>
  )
}

// ------------------------------------------------------------------ settings per place

function SettingsPart({ ctx }: { ctx: Ctx }) {
  const { t } = useTranslation()
  const { data } = ctx
  const [itemId, setItemId] = useState('')
  const [placeId, setPlaceId] = useState('')
  const [reorder, setReorder] = useState('')
  const [factor, setFactor] = useState('')
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!itemId || !placeId) return
    const existing = data.settings.find((s) => s.item_id === itemId && s.place_id === placeId)
    const num = (v: string) => (v.trim() === '' ? null : Number(v))
    await ctx.planned(settingMutation(existing, itemId, placeId, num(reorder), num(factor)), t('admin.items.done.setting'))
  }
  const rows = data.settings.filter((s) => ctx.anyPlace.some((p) => p.id === s.place_id))
  return (
    <section className={section} aria-label={t('admin.items.settings')}>
      <h3 className="text-lg font-semibold">{t('admin.items.settings')}</h3>
      <p className="mt-1 text-sm text-slate-600">{t('admin.items.settingsHelp')}</p>
      <ul className="mt-2 divide-y divide-slate-200 rounded border border-slate-200">
        {rows.map((s) => (
          <li key={s.id} className="p-2 text-sm">
            {ctx.itemName(s.item_id)} · {ctx.placeName(s.place_id)} · {t('admin.items.reorderShort')} {s.reorder_level ?? '–'} · {t('admin.items.factorShort')} {s.high_usage_factor ?? '–'}
          </li>
        ))}
      </ul>
      <form aria-label={t('admin.items.addSetting')} className="mt-3 grid gap-3 sm:grid-cols-5" onSubmit={save}>
        <Field label={t('admin.items.item')}>
          <select className={field} value={itemId} onChange={(e) => setItemId(e.target.value)}>
            <option value="">{t('admin.items.choose')}</option>
            {data.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        </Field>
        <Field label={t('admin.items.place')}>
          <select className={field} value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
            <option value="">{t('admin.items.choose')}</option>
            {ctx.anyPlace.map((p) => <option key={p.id} value={p.id}>{ctx.placeLabel(p)}</option>)}
          </select>
        </Field>
        <Field label={t('admin.items.reorderLevel')}><input type="number" min="0" className={field} value={reorder} onChange={(e) => setReorder(e.target.value)} /></Field>
        <Field label={t('admin.items.usageFactor')}><input type="number" min="0" step="any" className={field} value={factor} onChange={(e) => setFactor(e.target.value)} /></Field>
        <div className="flex items-end"><SubmitButton label={t('admin.items.saveSetting')} /></div>
      </form>
    </section>
  )
}

// ------------------------------------------------------------------ prices

function PricesPart({ ctx }: { ctx: Ctx }) {
  const { t } = useTranslation()
  const { data } = ctx
  const [itemId, setItemId] = useState('')
  const [placeId, setPlaceId] = useState('')
  const [price, setPrice] = useState('')
  const [currency, setCurrency] = useState('')
  const [from, setFrom] = useState('')
  const chosen = ctx.levels.find((p) => p.id === placeId)
  const pick = (id: string) => {
    setPlaceId(id)
    setCurrency(data.places.find((p) => p.id === id)?.currency_code ?? '')
  }
  const add = async (e: FormEvent) => {
    e.preventDefault()
    await ctx.planned(planPrice(data.prices, itemId, placeId, Number(price), currency, from), t('admin.items.done.price'))
    setPrice('')
  }
  const sorted = [...data.prices].sort((a, b) => ctx.itemName(a.item_id).localeCompare(ctx.itemName(b.item_id)) || a.valid_from.localeCompare(b.valid_from))
  return (
    <section className={section} aria-label={t('admin.items.prices')}>
      <h3 className="text-lg font-semibold">{t('admin.items.prices')}</h3>
      <ul className="mt-2 divide-y divide-slate-200 rounded border border-slate-200">
        {sorted.map((p) => (
          <li key={p.id} className="p-2 text-sm">
            {t('admin.items.priceRow', {
              item: ctx.itemName(p.item_id), place: ctx.placeName(p.place_id), price: p.price, currency: p.currency_code,
              range: t('admin.places.range', { from: p.valid_from, to: p.valid_to ?? t('admin.places.open') }),
            })}
          </li>
        ))}
      </ul>
      <form aria-label={t('admin.items.addPrice')} className="mt-3 grid gap-3 sm:grid-cols-5" onSubmit={add}>
        <Field label={t('admin.items.item')}>
          <select className={field} value={itemId} onChange={(e) => setItemId(e.target.value)}>
            <option value="">{t('admin.items.choose')}</option>
            {data.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        </Field>
        <Field label={t('admin.items.place')}>
          <select className={field} value={placeId} onChange={(e) => pick(e.target.value)}>
            <option value="">{t('admin.items.choose')}</option>
            {ctx.levels.map((p) => <option key={p.id} value={p.id}>{ctx.placeLabel(p)}</option>)}
          </select>
        </Field>
        <Field label={t('admin.items.price')}><input type="number" min="0" step="0.01" className={field} value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
        <Field label={t('admin.items.currency')}><input className={field} maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value)} /></Field>
        <Field label={t('admin.items.from')}><input type="date" className={field} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <div className="flex items-end sm:col-span-5"><SubmitButton label={t('admin.items.addPrice')} /></div>
      </form>
      {chosen && <p className="mt-1 text-xs text-slate-500">{t('admin.items.priceHelp')}</p>}
    </section>
  )
}

// ------------------------------------------------------------------ vendors

function VendorsPart({ ctx }: { ctx: Ctx }) {
  const { t } = useTranslation()
  const { data } = ctx
  const [placeId, setPlaceId] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [cats, setCats] = useState<string[]>([])
  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (!placeId || !name.trim()) return
    const vendor = vendorMutations.add(placeId, name, email, phone, true)
    const id = vendor.row.id as string
    await ctx.send([vendor, ...vendorCategoryMutations(id, [], cats)], t('admin.items.done.vendor'))
    setName(''); setEmail(''); setPhone(''); setCats([])
  }
  // Not active: awaiting review, or retired. The two cannot be told apart from the row alone (see the report in docs).
  const inactive = data.vendors.filter((v) => !v.active)
  const active = data.vendors.filter((v) => v.active)
  return (
    <section className={section} aria-label={t('admin.items.vendors')}>
      <h3 className="text-lg font-semibold">{t('admin.items.vendors')}</h3>
      {inactive.length > 0 && (
        <>
          <h4 className="mt-3 text-sm font-semibold">{t('admin.items.reviewHeading')}</h4>
          <ul className="mt-2 space-y-2 rounded border border-amber-300 p-2">
            {inactive.map((v) => <VendorLine key={v.id} row={v} ctx={ctx} />)}
          </ul>
        </>
      )}
      <ul className="mt-3 space-y-2 rounded border border-slate-200 p-2">
        {active.length === 0 && <li className="text-sm">{t('admin.items.noVendors')}</li>}
        {active.map((v) => <VendorLine key={v.id} row={v} ctx={ctx} />)}
      </ul>
      <form aria-label={t('admin.items.addVendor')} className="mt-3 grid gap-3 sm:grid-cols-4" onSubmit={add}>
        <Field label={t('admin.items.place')}>
          <select className={field} value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
            <option value="">{t('admin.items.choose')}</option>
            {ctx.levels.map((p) => <option key={p.id} value={p.id}>{ctx.placeLabel(p)}</option>)}
          </select>
        </Field>
        <Field label={t('admin.items.vendorName')}><input className={field} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={t('admin.items.email')}><input type="email" className={field} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label={t('admin.items.phone')}><input type="tel" className={field} value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <CategoryChecks ctx={ctx} chosen={cats} onChange={setCats} />
        <div className="flex items-end"><SubmitButton label={t('admin.items.addVendor')} /></div>
      </form>
    </section>
  )
}

function CategoryChecks({ ctx, chosen, onChange }: { ctx: Ctx; chosen: string[]; onChange: (ids: string[]) => void }) {
  const { t } = useTranslation()
  return (
    <fieldset className="sm:col-span-4">
      <legend className="mb-1 text-sm">{t('admin.items.categoriesSupplied')}</legend>
      <div className="flex flex-wrap gap-3">
        {ctx.data.categories.map((c) => (
          <label key={c.id} className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={chosen.includes(c.id)}
              onChange={(e) => onChange(e.target.checked ? [...chosen, c.id] : chosen.filter((x) => x !== c.id))} />
            {c.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function VendorLine({ row, ctx }: { row: VendorRow; ctx: Ctx }) {
  const { t } = useTranslation()
  const current = ctx.data.vendorCategories.filter((c) => c.vendor_id === row.id)
  const [name, setName] = useState(row.name)
  const [email, setEmail] = useState(row.email ?? '')
  const [phone, setPhone] = useState(row.phone ?? '')
  const [cats, setCats] = useState<string[]>(current.map((c) => c.category_id))
  const saveAll = (active: boolean, okText: string) =>
    ctx.send([vendorMutations.edit(row.id, name, email, phone), ...(active ? [vendorMutations.setActive(row.id, true)] : []),
      ...vendorCategoryMutations(row.id, current, cats)], okText)
  return (
    <li className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-4">
        <span className="text-sm text-slate-600 sm:col-span-4">{ctx.placeName(row.place_id)}</span>
        <input aria-label={t('admin.items.vendorName')} className={field} value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label={t('admin.items.email')} className={field} value={email} onChange={(e) => setEmail(e.target.value)} />
        <input aria-label={t('admin.items.phone')} className={field} value={phone} onChange={(e) => setPhone(e.target.value)} />
        <div className="flex flex-wrap items-center gap-2">
          {!row.active && <button className={button} onClick={() => saveAll(true, t('admin.items.done.vendorApproved'))}>{t('admin.items.approve')}</button>}
          <button className={button} onClick={() => saveAll(false, t('admin.items.done.vendor'))}>{t('admin.items.save')}</button>
          <button className={button} onClick={() => ctx.send([vendorMutations.remove(row.id)], t('admin.items.done.vendorRemoved'))}>
            {row.active ? t('admin.items.remove') : t('admin.items.reject')}
          </button>
        </div>
      </div>
      <CategoryChecks ctx={ctx} chosen={cats} onChange={setCats} />
    </li>
  )
}

// ------------------------------------------------------------------ menu options

function MenusPart({ ctx }: { ctx: Ctx }) {
  const { t } = useTranslation()
  const [placeId, setPlaceId] = useState('')
  const [name, setName] = useState('')
  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (!placeId || !name.trim()) return
    await ctx.send([menuMutations.add(placeId, name)], t('admin.items.done.menu'))
    setName('')
  }
  return (
    <section className={section} aria-label={t('admin.items.menus')}>
      <h3 className="text-lg font-semibold">{t('admin.items.menus')}</h3>
      <ul className="mt-2 divide-y divide-slate-200 rounded border border-slate-200">
        {ctx.data.menus.map((m) => <MenuLine key={m.id} row={m} ctx={ctx} />)}
      </ul>
      <form aria-label={t('admin.items.addMenu')} className="mt-3 grid gap-3 sm:grid-cols-3" onSubmit={add}>
        <Field label={t('admin.items.place')}>
          <select className={field} value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
            <option value="">{t('admin.items.choose')}</option>
            {ctx.levels.map((p) => <option key={p.id} value={p.id}>{ctx.placeLabel(p)}</option>)}
          </select>
        </Field>
        <Field label={t('admin.items.name')}><input className={field} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="flex items-end"><SubmitButton label={t('admin.items.addMenu')} /></div>
      </form>
    </section>
  )
}

function MenuLine({ row, ctx }: { row: MenuRow; ctx: Ctx }) {
  const { t } = useTranslation()
  const [name, setName] = useState(row.name)
  return (
    <li className="flex flex-wrap items-center gap-2 p-2">
      <span className="text-xs text-slate-500">{ctx.placeName(row.place_id)}</span>
      <input aria-label={t('admin.items.name')} className={`${field} max-w-xs`} value={name} onChange={(e) => setName(e.target.value)} />
      <button className={button} onClick={() => ctx.send([menuMutations.rename(row.id, name)], t('admin.items.done.menu'))}>{t('admin.items.save')}</button>
      <button className={button} onClick={() => ctx.send([menuMutations.setActive(row.id, !row.active)], t('admin.items.done.menu'))}>
        {row.active ? t('admin.items.deactivate') : t('admin.items.activate')}
      </button>
    </li>
  )
}

// ------------------------------------------------------------------ programme settings

/** The rows of app_setting, each a JSON value. Writes go straight to the table (not synced). */
function AppSettingsPart({ data, onSaved, setMessage }: { data: ItemsData; onSaved: () => Promise<unknown>; setMessage: (m: Message) => void }) {
  const { t } = useTranslation()
  return (
    <section className={section} aria-label={t('admin.items.programme')}>
      <h3 className="text-lg font-semibold">{t('admin.items.programme')}</h3>
      <p className="mt-1 text-sm text-slate-600">{t('admin.items.programmeHelp')}</p>
      <ul className="mt-2 space-y-2">
        {data.appSettings.map((s) => <AppSettingLine key={s.key} row={s} onSaved={onSaved} setMessage={setMessage} />)}
      </ul>
    </section>
  )
}

function AppSettingLine({ row, onSaved, setMessage }: { row: AppSettingRow; onSaved: () => Promise<unknown>; setMessage: (m: Message) => void }) {
  const { t } = useTranslation()
  const [text, setText] = useState(JSON.stringify(row.value))
  const save = async () => {
    const parsed = parseSettingValue(text)
    if (!parsed.ok) { setMessage({ kind: 'error', text: t('admin.error.bad_value') }); return }
    const r = await saveAppSetting(supabase, row.key, parsed.value)
    setMessage(r.ok ? { kind: 'ok', text: t('admin.items.done.programme') } : { kind: 'error', text: t('admin.error.failed') })
    if (r.ok) await onSaved()
  }
  return (
    <li className="grid gap-2 sm:grid-cols-4">
      <span className="text-sm">{t(`admin.items.setting.${row.key}`, { defaultValue: row.key })}</span>
      <input aria-label={row.key} className={`${field} sm:col-span-2`} value={text} onChange={(e) => setText(e.target.value)} />
      <button className={button} onClick={save}>{t('admin.items.save')}</button>
    </li>
  )
}
