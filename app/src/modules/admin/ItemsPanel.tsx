import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAccess } from '../../core/AccessContext'
import { canAt } from '../../core/access'
import { formatDayShort } from '../../core/dates'
import { supabase } from '../../core/supabase'
import Button from '../../ui/Button'
import Choice from '../../ui/Choice'
import EmptyState from '../../ui/EmptyState'
import Notice from '../../ui/Notice'
import Row from '../../ui/Row'
import Select from '../../ui/Select'
import SplitView from '../../ui/SplitView'
import TextField from '../../ui/TextField'
import Feedback, { type Message } from './Feedback'
import { pushAll, type Mutation } from './places'
import {
  categoryMutations, itemMutations, loadItems, menuMutations, parseSettingValue, planPrice, priceLevels,
  saveAppSetting, settingMutation, vendorCategoryMutations, vendorMutations, type AppSettingRow, type CategoryRow,
  type ItemsData, type ItemRow, type MenuRow, type PlaceRow, type VendorRow,
} from './items'

/** Each part of the item set-up, in the order they are listed. */
type Area = 'items' | 'categories' | 'prices' | 'vendors' | 'menus' | 'settings' | 'programme'

/** Items, categories, reorder levels, prices, vendors, menu options and programme settings (needs admin.items). */
export default function ItemsPanel() {
  const { t } = useTranslation()
  const { access } = useAccess()
  const [message, setMessage] = useState<Message>(null)
  const [area, setArea] = useState<Area | null>(null)
  const query = useQuery({ queryKey: ['admin', 'items'], queryFn: () => loadItems(supabase), staleTime: 0 })
  const data = query.data

  if (query.isError) return <Notice tone="red" role="alert">{t('admin.items.loadFailed')}</Notice>
  if (!data) return <p className="py-4 text-ink-2">{t('layout.loading')}</p>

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

  const areas: { key: Area; label: string; count?: number }[] = [
    { key: 'items', label: t('admin.items.items'), count: data.items.length },
    { key: 'categories', label: t('admin.items.categories'), count: data.categories.length },
    { key: 'prices', label: t('admin.items.prices'), count: data.prices.length },
    { key: 'vendors', label: t('admin.items.vendors'), count: data.vendors.length },
    { key: 'menus', label: t('admin.items.menus'), count: data.menus.length },
    { key: 'settings', label: t('admin.items.settings') },
    ...(canSettings ? [{ key: 'programme' as const, label: t('admin.items.programme') }] : []),
  ]
  const current = areas.find((a) => a.key === area) ?? null

  const list = (
    <div role="list" aria-label={t('admin.items.parts')} className="border-t border-ink">
      {areas.map((a) => (
        <div role="listitem" key={a.key}>
          <Row onClick={() => { setArea(a.key); setMessage(null) }} selected={a.key === area} name={a.label}
            trailing={a.count === undefined ? undefined : <span className="text-15 text-ink-2">{a.count}</span>} />
        </div>
      ))}
    </div>
  )

  return (
    <>
      <Feedback message={message} />
      <SplitView list={list} selected={current !== null} backLabel={t('admin.back')} onBack={() => setArea(null)}
        title={current?.label} empty={<EmptyState>{t('admin.items.pick')}</EmptyState>}>
        {current?.key === 'categories' && <CategoriesPart ctx={ctx} />}
        {current?.key === 'items' && <ItemsPart ctx={ctx} />}
        {current?.key === 'settings' && <SettingsPart ctx={ctx} />}
        {current?.key === 'prices' && <PricesPart ctx={ctx} />}
        {current?.key === 'vendors' && <VendorsPart ctx={ctx} />}
        {current?.key === 'menus' && <MenusPart ctx={ctx} />}
        {current?.key === 'programme' && <AppSettingsPart data={data} onSaved={reload} setMessage={setMessage} />}
      </SplitView>
    </>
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

/** A rule between the lines of a part that has one editable block for each line. */
const lineClass = 'space-y-3 border-b border-rule py-4'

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
    <section aria-label={t('admin.items.categories')}>
      <ul>
        {cats.map((c) => <CategoryLine key={c.id} row={c} ctx={ctx} />)}
      </ul>
      <form aria-label={t('admin.items.addCategory')} className="space-y-3 pt-6" onSubmit={add}>
        <TextField label={t('admin.items.key')} value={key} onChange={(e) => setKey(e.target.value)} />
        <TextField label={t('admin.items.label')} value={label} onChange={(e) => setLabel(e.target.value)} />
        <TextField label={t('admin.items.order')} type="number" value={sort} onChange={(e) => setSort(e.target.value)} />
        <Button type="submit">{t('admin.items.addCategory')}</Button>
      </form>
    </section>
  )
}

function CategoryLine({ row, ctx }: { row: CategoryRow; ctx: Ctx }) {
  const { t } = useTranslation()
  const [label, setLabel] = useState(row.label)
  return (
    <li className={lineClass}>
      <TextField label={t('admin.items.label')} hint={row.key} value={label} onChange={(e) => setLabel(e.target.value)} />
      <Button size="small" onClick={() => ctx.send([categoryMutations.edit(row.id, label, row.sort)], t('admin.items.done.category'))}>
        {t('admin.items.save')}
      </Button>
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
    <section aria-label={t('admin.items.items')}>
      {data.items.length === 0 ? <EmptyState>{t('admin.items.noItems')}</EmptyState> : (
        <ul>
          {data.items.map((i) => <ItemLine key={i.id} row={i} ctx={ctx} />)}
        </ul>
      )}
      <form aria-label={t('admin.items.addItem')} className="space-y-3 pt-6" onSubmit={add}>
        <Select label={t('admin.items.category')} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">{t('admin.items.choose')}</option>
          {data.categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </Select>
        <TextField label={t('admin.items.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <Select label={t('admin.items.unit')} value={uom} onChange={(e) => setUom(e.target.value)}>
          <option value="">{t('admin.items.choose')}</option>
          {data.uoms.map((u) => <option key={u.code} value={u.code}>{u.label}</option>)}
        </Select>
        <Button type="submit">{t('admin.items.addItem')}</Button>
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
    <li className={lineClass}>
      <TextField label={t('admin.items.name')} value={name} onChange={(e) => setName(e.target.value)} />
      <Select label={t('admin.items.category')} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
        {data.categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      </Select>
      <Select label={t('admin.items.unit')} value={uom} onChange={(e) => setUom(e.target.value)}>
        {data.uoms.map((u) => <option key={u.code} value={u.code}>{u.label}</option>)}
      </Select>
      <div className="flex flex-wrap gap-3">
        <Button size="small" onClick={() => ctx.send([itemMutations.edit(row.id, categoryId, name, uom)], t('admin.items.done.itemSaved'))}>
          {t('admin.items.save')}
        </Button>
        <Button size="small" variant={row.active ? 'danger' : 'plain'}
          onClick={() => ctx.send([itemMutations.setActive(row.id, !row.active)], t(row.active ? 'admin.items.done.deactivated' : 'admin.items.done.activated'))}>
          {row.active ? t('admin.items.deactivate') : t('admin.items.activate')}
        </Button>
      </div>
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
    <section aria-label={t('admin.items.settings')}>
      <p className="pt-3 text-15 text-ink-2">{t('admin.items.settingsHelp')}</p>
      <div role="list" aria-label={t('admin.items.settings')} className="pt-2">
        {rows.map((s) => (
          <div role="listitem" key={s.id}>
            <Row name={ctx.itemName(s.item_id)} sub={ctx.placeName(s.place_id)}
              trailing={<span className="text-15 text-ink-2">{t('admin.items.reorderShort')} {s.reorder_level ?? '–'} · {t('admin.items.factorShort')} {s.high_usage_factor ?? '–'}</span>} />
          </div>
        ))}
      </div>
      <form aria-label={t('admin.items.addSetting')} className="space-y-3 pt-6" onSubmit={save}>
        <Select label={t('admin.items.item')} value={itemId} onChange={(e) => setItemId(e.target.value)}>
          <option value="">{t('admin.items.choose')}</option>
          {data.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </Select>
        <Select label={t('admin.items.place')} value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
          <option value="">{t('admin.items.choose')}</option>
          {ctx.anyPlace.map((p) => <option key={p.id} value={p.id}>{ctx.placeLabel(p)}</option>)}
        </Select>
        <TextField label={t('admin.items.reorderLevel')} type="number" min="0" value={reorder} onChange={(e) => setReorder(e.target.value)} />
        <TextField label={t('admin.items.usageFactor')} type="number" min="0" step="any" value={factor} onChange={(e) => setFactor(e.target.value)} />
        <Button type="submit">{t('admin.items.saveSetting')}</Button>
      </form>
    </section>
  )
}

// ------------------------------------------------------------------ prices

function PricesPart({ ctx }: { ctx: Ctx }) {
  const { t, i18n } = useTranslation()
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
    <section aria-label={t('admin.items.prices')}>
      <div role="list" aria-label={t('admin.items.prices')}>
        {sorted.map((p) => (
          <div role="listitem" key={p.id}>
            <Row name={ctx.itemName(p.item_id)}
              sub={`${ctx.placeName(p.place_id)} · ${t('admin.places.range', { from: formatDayShort(p.valid_from, i18n.language, { year: true }), to: p.valid_to ? formatDayShort(p.valid_to, i18n.language, { year: true }) : t('admin.places.open') })}`}
              trailing={`${p.price} ${p.currency_code}`} />
          </div>
        ))}
      </div>
      <form aria-label={t('admin.items.addPrice')} className="space-y-3 pt-6" onSubmit={add}>
        <Select label={t('admin.items.item')} value={itemId} onChange={(e) => setItemId(e.target.value)}>
          <option value="">{t('admin.items.choose')}</option>
          {data.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </Select>
        <Select label={t('admin.items.place')} value={placeId} onChange={(e) => pick(e.target.value)}>
          <option value="">{t('admin.items.choose')}</option>
          {ctx.levels.map((p) => <option key={p.id} value={p.id}>{ctx.placeLabel(p)}</option>)}
        </Select>
        <TextField label={t('admin.items.price')} type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
        <TextField label={t('admin.items.currency')} maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value)} />
        <TextField label={t('admin.items.from')} type="date" value={from} onChange={(e) => setFrom(e.target.value)}
          hint={chosen ? t('admin.items.priceHelp') : undefined} />
        <Button type="submit">{t('admin.items.addPrice')}</Button>
      </form>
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
    <section aria-label={t('admin.items.vendors')}>
      {inactive.length > 0 && (
        <>
          <div className="pt-3"><Notice tone="amber">{t('admin.items.reviewHeading')}</Notice></div>
          <ul>
            {inactive.map((v) => <VendorLine key={v.id} row={v} ctx={ctx} />)}
          </ul>
        </>
      )}
      <ul>
        {active.length === 0 && <li className="py-3 text-15 text-ink-2">{t('admin.items.noVendors')}</li>}
        {active.map((v) => <VendorLine key={v.id} row={v} ctx={ctx} />)}
      </ul>
      <form aria-label={t('admin.items.addVendor')} className="space-y-3 pt-6" onSubmit={add}>
        <Select label={t('admin.items.place')} value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
          <option value="">{t('admin.items.choose')}</option>
          {ctx.levels.map((p) => <option key={p.id} value={p.id}>{ctx.placeLabel(p)}</option>)}
        </Select>
        <TextField label={t('admin.items.vendorName')} value={name} onChange={(e) => setName(e.target.value)} />
        <TextField label={t('admin.items.email')} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField label={t('admin.items.phone')} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <CategoryChecks ctx={ctx} chosen={cats} onChange={setCats} />
        <Button type="submit">{t('admin.items.addVendor')}</Button>
      </form>
    </section>
  )
}

function CategoryChecks({ ctx, chosen, onChange }: { ctx: Ctx; chosen: string[]; onChange: (ids: string[]) => void }) {
  const { t } = useTranslation()
  return (
    <fieldset>
      <legend className="mb-1 text-14 text-ink-2">{t('admin.items.categoriesSupplied')}</legend>
      <div className="flex flex-wrap gap-2">
        {ctx.data.categories.map((c) => (
          <Choice key={c.id} label={c.label} on={chosen.includes(c.id)}
            onChange={(on) => onChange(on ? [...chosen, c.id] : chosen.filter((x) => x !== c.id))} />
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
    <li className={lineClass}>
      <p className="text-15 text-ink-2">{ctx.placeName(row.place_id)}</p>
      <TextField label={t('admin.items.vendorName')} value={name} onChange={(e) => setName(e.target.value)} />
      <TextField label={t('admin.items.email')} value={email} onChange={(e) => setEmail(e.target.value)} />
      <TextField label={t('admin.items.phone')} value={phone} onChange={(e) => setPhone(e.target.value)} />
      <CategoryChecks ctx={ctx} chosen={cats} onChange={setCats} />
      <div className="flex flex-wrap gap-3">
        {!row.active && <Button size="small" onClick={() => saveAll(true, t('admin.items.done.vendorApproved'))}>{t('admin.items.approve')}</Button>}
        <Button size="small" onClick={() => saveAll(false, t('admin.items.done.vendor'))}>{t('admin.items.save')}</Button>
        <Button size="small" variant="danger" onClick={() => ctx.send([vendorMutations.remove(row.id)], t('admin.items.done.vendorRemoved'))}>
          {row.active ? t('admin.items.remove') : t('admin.items.reject')}
        </Button>
      </div>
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
    <section aria-label={t('admin.items.menus')}>
      <ul>
        {ctx.data.menus.map((m) => <MenuLine key={m.id} row={m} ctx={ctx} />)}
      </ul>
      <form aria-label={t('admin.items.addMenu')} className="space-y-3 pt-6" onSubmit={add}>
        <Select label={t('admin.items.place')} value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
          <option value="">{t('admin.items.choose')}</option>
          {ctx.levels.map((p) => <option key={p.id} value={p.id}>{ctx.placeLabel(p)}</option>)}
        </Select>
        <TextField label={t('admin.items.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit">{t('admin.items.addMenu')}</Button>
      </form>
    </section>
  )
}

function MenuLine({ row, ctx }: { row: MenuRow; ctx: Ctx }) {
  const { t } = useTranslation()
  const [name, setName] = useState(row.name)
  return (
    <li className={lineClass}>
      <TextField label={t('admin.items.name')} hint={ctx.placeName(row.place_id)} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="flex flex-wrap gap-3">
        <Button size="small" onClick={() => ctx.send([menuMutations.rename(row.id, name)], t('admin.items.done.menu'))}>{t('admin.items.save')}</Button>
        <Button size="small" variant={row.active ? 'danger' : 'plain'}
          onClick={() => ctx.send([menuMutations.setActive(row.id, !row.active)], t('admin.items.done.menu'))}>
          {row.active ? t('admin.items.deactivate') : t('admin.items.activate')}
        </Button>
      </div>
    </li>
  )
}

// ------------------------------------------------------------------ programme settings

/** The rows of app_setting, each a JSON value. Writes go straight to the table (not synced). */
function AppSettingsPart({ data, onSaved, setMessage }: { data: ItemsData; onSaved: () => Promise<unknown>; setMessage: (m: Message) => void }) {
  const { t } = useTranslation()
  return (
    <section aria-label={t('admin.items.programme')}>
      <p className="pt-3 text-15 text-ink-2">{t('admin.items.programmeHelp')}</p>
      <ul>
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
    <li className={lineClass}>
      <TextField label={t(`admin.items.setting.${row.key}`, { defaultValue: row.key })} value={text} onChange={(e) => setText(e.target.value)} />
      <Button size="small" onClick={save}>{t('admin.items.save')}</Button>
    </li>
  )
}
