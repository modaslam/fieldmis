import { useState, type FormEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { supabase } from '../../core/supabase'
import {
  childTypes, exceptionMutations, figureOn, flattenTree, hasActiveChildren, loadPlaces, moveTargets,
  placeMutations, planEndSupply, planSupply, planTarget, pushAll, suppliedTypeKeys, todayIso,
  type Mutation, type PlaceAdminRow, type PlacesData, type Planned,
} from './places'

const field = 'w-full rounded border border-slate-300 p-2'
const small = 'rounded border border-slate-300 p-1 text-sm'
const button = 'rounded border border-slate-300 px-3 py-2 text-sm'
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]

type Outcome = { ok: true } | { ok: false; error: string }

/** The tree of places and what the admin can change on each (needs admin.places; online only). */
export default function PlacesPanel() {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<string | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const query = useQuery({ queryKey: ['admin', 'places'], queryFn: () => loadPlaces(supabase), staleTime: 0 })

  if (query.isError) return <p role="alert" className="py-4">{t('admin.places.loadFailed')}</p>
  const data = query.data
  if (!data) return <p className="py-4">{t('layout.loading')}</p>

  const errorText = (code: string) => t(`admin.error.${code}`, { defaultValue: '' }) || t('admin.error.failed')
  /** Runs a write; shows the result and reloads so the page matches the server. */
  const run = async (work: Promise<Outcome> | Outcome, okText: string): Promise<boolean> => {
    const r = await work
    setMessage(r.ok ? { kind: 'ok', text: okText } : { kind: 'error', text: errorText(r.error) })
    await query.refetch()
    return r.ok
  }
  const send = (m: Mutation[], okText: string) => run(pushAll(supabase, m), okText)
  const sendPlan = (plan: Planned, okText: string) => run(plan.ok ? pushAll(supabase, plan.mutations) : { ok: false, error: plan.error }, okText)

  const rows = flattenTree(data.places, data.types)
  const place = data.places.find((p) => p.id === selected) ?? null
  const typeLabel = (key: string) => data.types.find((x) => x.key === key)?.label ?? key

  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div>
        {message && <p role={message.kind === 'error' ? 'alert' : 'status'} className={`mb-2 text-sm ${message.kind === 'error' ? 'text-red-700' : 'text-green-700'}`}>{message.text}</p>}
        <ul aria-label={t('admin.places.tree')} className="divide-y divide-slate-100">
          {rows.map(({ place: p, depth }) => (
            <li key={p.id} style={{ paddingLeft: `${depth * 1.25}rem` }}>
              <button type="button" aria-current={p.id === selected ? 'true' : undefined}
                className={`w-full py-2 text-left text-sm ${p.id === selected ? 'font-semibold' : ''} ${p.active ? '' : 'text-slate-500'}`}
                onClick={() => { setSelected(p.id); setMessage(null) }}>
                <span className="text-xs text-slate-500">{typeLabel(p.type_key)} · </span>{p.name}
                {!p.active && <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-xs">{t('admin.inactive')}</span>}
              </button>
            </li>
          ))}
        </ul>
        {!place && <AddPlace data={data} parent={null} onAdd={(m) => send([m], t('admin.places.done.added'))} />}
      </div>
      <div>
        {place
          ? <PlaceDetail key={place.id} data={data} place={place} send={send} sendPlan={sendPlan} typeLabel={typeLabel} onSelect={setSelected} />
          : <p className="text-sm text-slate-600">{t('admin.places.pick')}</p>}
      </div>
    </div>
  )
}

interface DetailProps {
  data: PlacesData
  place: PlaceAdminRow
  send: (m: Mutation[], okText: string) => Promise<boolean>
  sendPlan: (p: Planned, okText: string) => Promise<boolean>
  typeLabel: (key: string) => string
  onSelect: (id: string | null) => void
}

function PlaceDetail({ data, place, send, sendPlan, typeLabel, onSelect }: DetailProps) {
  const { t } = useTranslation()
  const type = data.types.find((x) => x.key === place.type_key)
  const parent = data.places.find((p) => p.id === place.parent_id)
  const targets = moveTargets(data.places, data.types, place)
  const [name, setName] = useState(place.name)
  const [code, setCode] = useState(place.code ?? '')
  const [moveTo, setMoveTo] = useState('')
  const blocked = place.active && hasActiveChildren(data.places, place.id)

  return (
    <section aria-label={place.name} className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold">{place.name}</h3>
        <p className="text-sm text-slate-600">{typeLabel(place.type_key)}{parent ? ` · ${parent.name}` : ''}</p>
      </div>

      <Block title={t('admin.places.edit')}>
        <form className="flex flex-wrap items-end gap-2" aria-label={t('admin.places.rename')}
          onSubmit={(e) => { e.preventDefault(); if (name.trim()) void send([placeMutations.rename(place.id, name, code)], t('admin.places.done.renamed')) }}>
          <label className="text-sm">{t('admin.places.name')}<input className={small + ' block'} value={name} onChange={(e) => setName(e.target.value)} required /></label>
          <label className="text-sm">{t('admin.places.code')}<input className={small + ' block'} value={code} onChange={(e) => setCode(e.target.value)} /></label>
          <button className={button}>{t('admin.places.rename')}</button>
        </form>
        {targets.length > 0 && (
          <form className="mt-2 flex flex-wrap items-end gap-2" aria-label={t('admin.places.move')}
            onSubmit={(e) => { e.preventDefault(); if (moveTo) void send([placeMutations.move(place.id, moveTo)], t('admin.places.done.moved')).then(() => setMoveTo('')) }}>
            <label className="text-sm">{t('admin.places.moveTo')}
              <select className={small + ' block'} value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                <option value="" />
                {targets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <button className={button} disabled={!moveTo}>{t('admin.places.move')}</button>
          </form>
        )}
        <div className="mt-2">
          {place.active
            ? <button className={button} disabled={blocked} onClick={() => void send([placeMutations.setActive(place.id, false)], t('admin.places.done.deactivated'))}>{t('admin.deactivate')}</button>
            : <button className={button} onClick={() => void send([placeMutations.setActive(place.id, true)], t('admin.places.done.reactivated'))}>{t('admin.reactivate')}</button>}
          {blocked && <span className="ml-2 text-xs text-slate-600">{t('admin.places.hasChildren')}</span>}
        </div>
      </Block>

      <Block title={t('admin.places.add')}>
        <AddPlace data={data} parent={place} onAdd={(m) => send([m], t('admin.places.done.added'))} />
      </Block>

      {place.parent_id === null && <Block title={t('admin.places.settings')}><Settings place={place} send={send} /></Block>}

      {type?.holds_stock && <Block title={t('admin.places.supplies')}><Supplies data={data} place={place} sendPlan={sendPlan} onSelect={onSelect} /></Block>}

      {type?.counted && data.targetKey && <Block title={t('admin.places.target')}><Target data={data} targetKey={data.targetKey} place={place} sendPlan={sendPlan} /></Block>}

      <Block title={t('admin.places.exceptions')}><Exceptions data={data} place={place} send={send} /></Block>
    </section>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return <div><h4 className="mb-2 text-sm font-semibold">{title}</h4>{children}</div>
}

function AddPlace({ data, parent, onAdd }: { data: PlacesData; parent: PlaceAdminRow | null; onAdd: (m: Mutation) => Promise<boolean> }) {
  const { t } = useTranslation()
  const options = childTypes(data.types, parent)
  const [typeKey, setTypeKey] = useState('')
  const [name, setName] = useState('')
  if (options.length === 0) return <p className="text-sm text-slate-600">{t('admin.places.noChildTypes')}</p>
  const chosen = typeKey || (options.length === 1 ? options[0].key : '')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!chosen || !name.trim()) return
    void onAdd(placeMutations.add(parent?.id ?? null, chosen, name)).then((ok) => { if (ok) setName('') })
  }
  return (
    <form className="mt-2 flex flex-wrap items-end gap-2" aria-label={t('admin.places.add')} onSubmit={submit}>
      <label className="text-sm">{t('admin.places.type')}
        <select className={small + ' block'} value={chosen} onChange={(e) => setTypeKey(e.target.value)} required>
          <option value="" />
          {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </label>
      <label className="text-sm">{t('admin.places.name')}
        <input className={small + ' block'} value={name} onChange={(e) => setName(e.target.value)} required />
      </label>
      <button className={button}>{t('admin.places.add')}</button>
    </form>
  )
}

function Settings({ place, send }: { place: PlaceAdminRow; send: DetailProps['send'] }) {
  const { t } = useTranslation()
  const [v, setV] = useState({ timezone: place.timezone ?? '', currency_code: place.currency_code ?? '', locale: place.locale ?? '' })
  const [days, setDays] = useState<number[]>(place.working_weekdays ?? [])
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((c) => ({ ...c, [k]: e.target.value }))
  return (
    <form className="space-y-2" aria-label={t('admin.places.settings')}
      onSubmit={(e) => { e.preventDefault(); void send([placeMutations.settings(place.id, { ...v, working_weekdays: days })], t('admin.places.done.settings')) }}>
      <label className="block text-sm">{t('admin.places.timezone')}<input className={field} value={v.timezone} onChange={set('timezone')} placeholder="Asia/Kolkata" /></label>
      <label className="block text-sm">{t('admin.places.currency')}<input className={field} value={v.currency_code} onChange={set('currency_code')} maxLength={3} placeholder="INR" /></label>
      <label className="block text-sm">{t('admin.places.language')}<input className={field} value={v.locale} onChange={set('locale')} placeholder="en" /></label>
      <fieldset>
        <legend className="text-sm">{t('admin.places.weekdays')}</legend>
        <div className="flex flex-wrap gap-3">
          {WEEKDAYS.map((d) => (
            <label key={d} className="text-sm">
              <input type="checkbox" checked={days.includes(d)} onChange={(e) => setDays((c) => e.target.checked ? [...c, d] : c.filter((x) => x !== d))} /> {t(`admin.places.weekday.${d}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <button className={button}>{t('admin.places.save')}</button>
    </form>
  )
}

function Supplies({ data, place, sendPlan, onSelect }: { data: PlacesData; place: PlaceAdminRow; sendPlan: DetailProps['sendPlan']; onSelect: (id: string) => void }) {
  const { t } = useTranslation()
  const supplied = suppliedTypeKeys(data.types)
  const candidates = data.places.filter((p) => supplied.has(p.type_key) && p.active)
  const mine = data.links.filter((l) => l.from_place_id === place.id).sort((a, b) => b.valid_from.localeCompare(a.valid_from))
  const nameOf = (id: string) => data.places.find((p) => p.id === id)?.name ?? ''
  const [target, setTarget] = useState('')
  const [from, setFrom] = useState(todayIso())
  const [ending, setEnding] = useState<Record<string, string>>({})
  return (
    <div className="space-y-2">
      <ul aria-label={t('admin.places.supplies')} className="space-y-1 text-sm">
        {mine.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-2">
            <button type="button" className="underline" onClick={() => onSelect(l.to_place_id)}>{nameOf(l.to_place_id)}</button>
            <span>{t('admin.places.range', { from: l.valid_from, to: l.valid_to ?? t('admin.places.open') })}</span>
            {l.valid_to === null && (
              <>
                <input type="date" aria-label={t('admin.places.lastDay', { name: nameOf(l.to_place_id) })} className={small} value={ending[l.id] ?? ''} onChange={(e) => setEnding((c) => ({ ...c, [l.id]: e.target.value }))} />
                <button type="button" className="text-xs underline" disabled={!ending[l.id]}
                  onClick={() => void sendPlan(planEndSupply(l, ending[l.id]), t('admin.places.done.linkEnded'))}>{t('admin.places.end')}</button>
              </>
            )}
          </li>
        ))}
        {mine.length === 0 && <li className="text-slate-500">{t('admin.places.none')}</li>}
      </ul>
      <form className="flex flex-wrap items-end gap-2" aria-label={t('admin.places.addSupply')}
        onSubmit={(e) => { e.preventDefault(); if (target) void sendPlan(planSupply(data.links, place.id, target, from), t('admin.places.done.linked')).then(() => setTarget('')) }}>
        <label className="text-sm">{t('admin.places.supplied')}
          <select className={small + ' block'} value={target} onChange={(e) => setTarget(e.target.value)} required>
            <option value="" />
            {candidates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="text-sm">{t('admin.places.from')}<input type="date" className={small + ' block'} value={from} onChange={(e) => setFrom(e.target.value)} required /></label>
        <button className={button}>{t('admin.places.addSupply')}</button>
      </form>
    </div>
  )
}

function Target({ data, targetKey, place, sendPlan }: { data: PlacesData; targetKey: string; place: PlaceAdminRow; sendPlan: DetailProps['sendPlan'] }) {
  const { t } = useTranslation()
  const rows = data.targets.filter((r) => r.place_id === place.id && r.target_key === targetKey).sort((a, b) => b.valid_from.localeCompare(a.valid_from))
  const now = figureOn(rows, todayIso())
  const [value, setValue] = useState('')
  const [from, setFrom] = useState(todayIso())
  return (
    <div className="space-y-2">
      {now && <p className="text-sm" data-testid="target-now">{t('admin.places.targetNow', { value: now.value })}</p>}
      <ul aria-label={t('admin.places.target')} className="space-y-1 text-sm">
        {rows.map((r) => <li key={r.id}>{r.value} · {t('admin.places.range', { from: r.valid_from, to: r.valid_to ?? t('admin.places.open') })}</li>)}
        {rows.length === 0 && <li className="text-slate-500">{t('admin.places.none')}</li>}
      </ul>
      <form className="flex flex-wrap items-end gap-2" aria-label={t('admin.places.addTarget')}
        onSubmit={(e) => { e.preventDefault(); if (value !== '') void sendPlan(planTarget(data.targets, place.id, targetKey, Number(value), from), t('admin.places.done.target')).then(() => setValue('')) }}>
        <label className="text-sm">{t('admin.places.figure')}<input type="number" min={0} step={1} className={small + ' block'} value={value} onChange={(e) => setValue(e.target.value)} required /></label>
        <label className="text-sm">{t('admin.places.from')}<input type="date" className={small + ' block'} value={from} onChange={(e) => setFrom(e.target.value)} required /></label>
        <button className={button}>{t('admin.places.addTarget')}</button>
      </form>
    </div>
  )
}

function Exceptions({ data, place, send }: { data: PlacesData; place: PlaceAdminRow; send: DetailProps['send'] }) {
  const { t } = useTranslation()
  const rows = data.exceptions.filter((x) => x.place_id === place.id)
  const [day, setDay] = useState('')
  const [kind, setKind] = useState<'closed' | 'open'>('closed')
  const [note, setNote] = useState('')
  return (
    <div className="space-y-2">
      <ul aria-label={t('admin.places.exceptions')} className="space-y-1 text-sm">
        {rows.map((x) => (
          <li key={x.id} className="flex items-center gap-2">
            <span>{x.day} · {t(`admin.places.kind.${x.kind}`)}{x.note ? ` · ${x.note}` : ''}</span>
            <button type="button" className="text-xs underline" aria-label={t('admin.places.removeException', { day: x.day })}
              onClick={() => void send([exceptionMutations.remove(x.id)], t('admin.places.done.exceptionRemoved'))}>{t('admin.remove')}</button>
          </li>
        ))}
        {rows.length === 0 && <li className="text-slate-500">{t('admin.places.none')}</li>}
      </ul>
      <form className="flex flex-wrap items-end gap-2" aria-label={t('admin.places.addException')}
        onSubmit={(e) => { e.preventDefault(); if (day) void send([exceptionMutations.add(place.id, day, kind, note)], t('admin.places.done.exception')).then((ok) => { if (ok) { setDay(''); setNote('') } }) }}>
        <label className="text-sm">{t('admin.places.day')}<input type="date" className={small + ' block'} value={day} onChange={(e) => setDay(e.target.value)} required /></label>
        <label className="text-sm">{t('admin.places.kindLabel')}
          <select className={small + ' block'} value={kind} onChange={(e) => setKind(e.target.value as 'closed' | 'open')}>
            <option value="closed">{t('admin.places.kind.closed')}</option>
            <option value="open">{t('admin.places.kind.open')}</option>
          </select>
        </label>
        <label className="text-sm">{t('admin.places.note')}<input className={small + ' block'} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <button className={button}>{t('admin.places.addException')}</button>
      </form>
    </div>
  )
}
