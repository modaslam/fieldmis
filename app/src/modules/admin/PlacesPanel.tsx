import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { formatDayShort } from '../../core/dates'
import { supabase } from '../../core/supabase'
import Button from '../../ui/Button'
import Choice from '../../ui/Choice'
import EmptyState from '../../ui/EmptyState'
import Notice from '../../ui/Notice'
import Row from '../../ui/Row'
import Section from '../../ui/Section'
import Select from '../../ui/Select'
import SplitView from '../../ui/SplitView'
import TextField from '../../ui/TextField'
import Feedback, { type Message } from './Feedback'
import {
  childTypes, exceptionMutations, figureOn, flattenTree, hasActiveChildren, loadPlaces, moveTargets,
  placeMutations, planEndSupply, planSupply, planTarget, pushAll, suppliedTypeKeys, todayIso,
  type Mutation, type PlaceAdminRow, type PlacesData, type Planned,
} from './places'

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]

type Outcome = { ok: true } | { ok: false; error: string }

/** The tree of places and what the admin can change on each (needs admin.places; online only). */
export default function PlacesPanel() {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<string | null>(null)
  const [message, setMessage] = useState<Message>(null)
  const query = useQuery({ queryKey: ['admin', 'places'], queryFn: () => loadPlaces(supabase), staleTime: 0 })

  if (query.isError) return <Notice tone="red" role="alert">{t('admin.places.loadFailed')}</Notice>
  const data = query.data
  if (!data) return <p className="py-4 text-ink-2">{t('layout.loading')}</p>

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
  const parent = place ? data.places.find((p) => p.id === place.parent_id) : undefined

  const list = (
    <div>
      <div role="list" aria-label={t('admin.places.tree')} className="border-t border-ink">
        {rows.map(({ place: p, depth }) => (
          <div role="listitem" key={p.id}>
            <Row onClick={() => { setSelected(p.id); setMessage(null) }} selected={p.id === selected} indent={depth}
              name={p.name} note={typeLabel(p.type_key)}
              trailing={p.active ? undefined : <span className="text-14 text-ink-2">{t('admin.inactive')}</span>} />
          </div>
        ))}
      </div>
      {!place && (
        <Section title={t('admin.places.add')} level={3}>
          <AddPlace data={data} parent={null} onAdd={(m) => send([m], t('admin.places.done.added'))} />
        </Section>
      )}
    </div>
  )

  return (
    <>
      <Feedback message={message} />
      <SplitView list={list} selected={place !== null} backLabel={t('admin.back')} onBack={() => setSelected(null)}
        title={place?.name} subtitle={place ? `${typeLabel(place.type_key)}${parent ? ` · ${parent.name}` : ''}` : undefined}
        empty={<EmptyState>{t('admin.places.pick')}</EmptyState>}>
        {place && <PlaceDetail key={place.id} data={data} place={place} send={send} sendPlan={sendPlan} onSelect={setSelected} />}
      </SplitView>
    </>
  )
}

interface DetailProps {
  data: PlacesData
  place: PlaceAdminRow
  send: (m: Mutation[], okText: string) => Promise<boolean>
  sendPlan: (p: Planned, okText: string) => Promise<boolean>
  onSelect: (id: string | null) => void
}

function PlaceDetail({ data, place, send, sendPlan, onSelect }: DetailProps) {
  const { t } = useTranslation()
  const type = data.types.find((x) => x.key === place.type_key)
  const targets = moveTargets(data.places, data.types, place)
  const [name, setName] = useState(place.name)
  const [code, setCode] = useState(place.code ?? '')
  const [moveTo, setMoveTo] = useState('')
  const blocked = place.active && hasActiveChildren(data.places, place.id)

  return (
    <div aria-label={place.name} role="region">
      <Section title={t('admin.places.edit')} level={3}>
        <form className="space-y-3 pt-4" aria-label={t('admin.places.rename')}
          onSubmit={(e) => { e.preventDefault(); if (name.trim()) void send([placeMutations.rename(place.id, name, code)], t('admin.places.done.renamed')) }}>
          <TextField label={t('admin.places.name')} value={name} onChange={(e) => setName(e.target.value)} required />
          <TextField label={t('admin.places.code')} value={code} onChange={(e) => setCode(e.target.value)} />
          <Button type="submit">{t('admin.places.rename')}</Button>
        </form>
        {targets.length > 0 && (
          <form className="space-y-3 pt-6" aria-label={t('admin.places.move')}
            onSubmit={(e) => { e.preventDefault(); if (moveTo) void send([placeMutations.move(place.id, moveTo)], t('admin.places.done.moved')).then(() => setMoveTo('')) }}>
            <Select label={t('admin.places.moveTo')} value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
              <option value="" />
              {targets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            <Button type="submit" disabled={!moveTo}>{t('admin.places.move')}</Button>
          </form>
        )}
        <div className="pt-6">
          {place.active
            ? <Button variant="danger" disabled={blocked} onClick={() => void send([placeMutations.setActive(place.id, false)], t('admin.places.done.deactivated'))}>{t('admin.deactivate')}</Button>
            : <Button onClick={() => void send([placeMutations.setActive(place.id, true)], t('admin.places.done.reactivated'))}>{t('admin.reactivate')}</Button>}
          {blocked && <p className="pt-2 text-14 text-ink-2">{t('admin.places.hasChildren')}</p>}
        </div>
      </Section>

      <Section title={t('admin.places.add')} level={3}>
        <AddPlace data={data} parent={place} onAdd={(m) => send([m], t('admin.places.done.added'))} />
      </Section>

      {place.parent_id === null && <Section title={t('admin.places.settings')} level={3}><Settings place={place} send={send} /></Section>}

      {type?.holds_stock && <Section title={t('admin.places.supplies')} level={3}><Supplies data={data} place={place} sendPlan={sendPlan} onSelect={onSelect} /></Section>}

      {type?.counted && data.targetKey && <Section title={t('admin.places.target')} level={3}><Target data={data} targetKey={data.targetKey} place={place} sendPlan={sendPlan} /></Section>}

      <Section title={t('admin.places.exceptions')} level={3}><Exceptions data={data} place={place} send={send} /></Section>
    </div>
  )
}

function AddPlace({ data, parent, onAdd }: { data: PlacesData; parent: PlaceAdminRow | null; onAdd: (m: Mutation) => Promise<boolean> }) {
  const { t } = useTranslation()
  const options = childTypes(data.types, parent)
  const [typeKey, setTypeKey] = useState('')
  const [name, setName] = useState('')
  if (options.length === 0) return <p className="py-3 text-15 text-ink-2">{t('admin.places.noChildTypes')}</p>
  const chosen = typeKey || (options.length === 1 ? options[0].key : '')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!chosen || !name.trim()) return
    void onAdd(placeMutations.add(parent?.id ?? null, chosen, name)).then((ok) => { if (ok) setName('') })
  }
  return (
    <form className="space-y-3 pt-4" aria-label={t('admin.places.add')} onSubmit={submit}>
      <Select label={t('admin.places.type')} value={chosen} onChange={(e) => setTypeKey(e.target.value)} required>
        <option value="" />
        {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </Select>
      <TextField label={t('admin.places.name')} value={name} onChange={(e) => setName(e.target.value)} required />
      <Button type="submit">{t('admin.places.add')}</Button>
    </form>
  )
}

function Settings({ place, send }: { place: PlaceAdminRow; send: DetailProps['send'] }) {
  const { t } = useTranslation()
  const [v, setV] = useState({ timezone: place.timezone ?? '', currency_code: place.currency_code ?? '', locale: place.locale ?? '' })
  const [days, setDays] = useState<number[]>(place.working_weekdays ?? [])
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((c) => ({ ...c, [k]: e.target.value }))
  return (
    <form className="space-y-3 pt-4" aria-label={t('admin.places.settings')}
      onSubmit={(e) => { e.preventDefault(); void send([placeMutations.settings(place.id, { ...v, working_weekdays: days })], t('admin.places.done.settings')) }}>
      <TextField label={t('admin.places.timezone')} value={v.timezone} onChange={set('timezone')} placeholder="Asia/Kolkata" />
      <TextField label={t('admin.places.currency')} value={v.currency_code} onChange={set('currency_code')} maxLength={3} placeholder="INR" />
      <TextField label={t('admin.places.language')} value={v.locale} onChange={set('locale')} placeholder="en" />
      <fieldset>
        <legend className="mb-1 text-14 text-ink-2">{t('admin.places.weekdays')}</legend>
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((d) => (
            <Choice key={d} label={t(`admin.places.weekday.${d}`)} on={days.includes(d)}
              onChange={(on) => setDays((c) => on ? [...c, d] : c.filter((x) => x !== d))} />
          ))}
        </div>
      </fieldset>
      <Button type="submit">{t('admin.places.save')}</Button>
    </form>
  )
}

function Supplies({ data, place, sendPlan, onSelect }: { data: PlacesData; place: PlaceAdminRow; sendPlan: DetailProps['sendPlan']; onSelect: (id: string) => void }) {
  const { t, i18n } = useTranslation()
  const supplied = suppliedTypeKeys(data.types)
  const candidates = data.places.filter((p) => supplied.has(p.type_key) && p.active)
  const mine = data.links.filter((l) => l.from_place_id === place.id).sort((a, b) => b.valid_from.localeCompare(a.valid_from))
  const nameOf = (id: string) => data.places.find((p) => p.id === id)?.name ?? ''
  const [target, setTarget] = useState('')
  const [from, setFrom] = useState(todayIso())
  const [ending, setEnding] = useState<Record<string, string>>({})
  return (
    <div>
      <div role="list" aria-label={t('admin.places.supplies')}>
        {mine.map((l) => (
          <div role="listitem" key={l.id} className="border-b border-rule pb-3">
            <Row name={<Button variant="quiet" size="small" className="-ml-3 text-17" onClick={() => onSelect(l.to_place_id)}>{nameOf(l.to_place_id)}</Button>}
              sub={t('admin.places.range', { from: formatDayShort(l.valid_from, i18n.language, { year: true }), to: l.valid_to ? formatDayShort(l.valid_to, i18n.language, { year: true }) : t('admin.places.open') })} />
            {l.valid_to === null && (
              <div className="flex items-end gap-3">
                <TextField dense hideLabel type="date" className="min-w-0 flex-1" label={t('admin.places.lastDay', { name: nameOf(l.to_place_id) })}
                  value={ending[l.id] ?? ''} onChange={(e) => setEnding((c) => ({ ...c, [l.id]: e.target.value }))} />
                <Button size="small" disabled={!ending[l.id]}
                  onClick={() => void sendPlan(planEndSupply(l, ending[l.id]), t('admin.places.done.linkEnded'))}>{t('admin.places.end')}</Button>
              </div>
            )}
          </div>
        ))}
        {mine.length === 0 && <p className="py-3 text-15 text-ink-2">{t('admin.places.none')}</p>}
      </div>
      <form className="space-y-3 pt-4" aria-label={t('admin.places.addSupply')}
        onSubmit={(e) => { e.preventDefault(); if (target) void sendPlan(planSupply(data.links, place.id, target, from), t('admin.places.done.linked')).then(() => setTarget('')) }}>
        <Select label={t('admin.places.supplied')} value={target} onChange={(e) => setTarget(e.target.value)} required>
          <option value="" />
          {candidates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <TextField label={t('admin.places.from')} type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
        <Button type="submit">{t('admin.places.addSupply')}</Button>
      </form>
    </div>
  )
}

function Target({ data, targetKey, place, sendPlan }: { data: PlacesData; targetKey: string; place: PlaceAdminRow; sendPlan: DetailProps['sendPlan'] }) {
  const { t, i18n } = useTranslation()
  const rows = data.targets.filter((r) => r.place_id === place.id && r.target_key === targetKey).sort((a, b) => b.valid_from.localeCompare(a.valid_from))
  const now = figureOn(rows, todayIso())
  const [value, setValue] = useState('')
  const [from, setFrom] = useState(todayIso())
  return (
    <div>
      {now && <p className="pt-3 text-15 text-ink" data-testid="target-now">{t('admin.places.targetNow', { value: now.value })}</p>}
      <div role="list" aria-label={t('admin.places.target')}>
        {rows.map((r) => (
          <div role="listitem" key={r.id}>
            <Row name={`${r.value} · ${t('admin.places.range', { from: formatDayShort(r.valid_from, i18n.language, { year: true }), to: r.valid_to ? formatDayShort(r.valid_to, i18n.language, { year: true }) : t('admin.places.open') })}`} />
          </div>
        ))}
        {rows.length === 0 && <p className="py-3 text-15 text-ink-2">{t('admin.places.none')}</p>}
      </div>
      <form className="space-y-3 pt-4" aria-label={t('admin.places.addTarget')}
        onSubmit={(e) => { e.preventDefault(); if (value !== '') void sendPlan(planTarget(data.targets, place.id, targetKey, Number(value), from), t('admin.places.done.target')).then(() => setValue('')) }}>
        <TextField label={t('admin.places.figure')} type="number" min={0} step={1} value={value} onChange={(e) => setValue(e.target.value)} required />
        <TextField label={t('admin.places.from')} type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
        <Button type="submit">{t('admin.places.addTarget')}</Button>
      </form>
    </div>
  )
}

function Exceptions({ data, place, send }: { data: PlacesData; place: PlaceAdminRow; send: DetailProps['send'] }) {
  const { t, i18n } = useTranslation()
  const rows = data.exceptions.filter((x) => x.place_id === place.id)
  const [day, setDay] = useState('')
  const [kind, setKind] = useState<'closed' | 'open'>('closed')
  const [note, setNote] = useState('')
  return (
    <div>
      <div role="list" aria-label={t('admin.places.exceptions')}>
        {rows.map((x) => (
          <div role="listitem" key={x.id}>
            <Row name={`${formatDayShort(x.day, i18n.language, { year: true })} · ${t(`admin.places.kind.${x.kind}`)}${x.note ? ` · ${x.note}` : ''}`}
              trailing={
                <Button variant="quiet" size="small" aria-label={t('admin.places.removeException', { day: formatDayShort(x.day, i18n.language, { year: true }) })}
                  onClick={() => void send([exceptionMutations.remove(x.id)], t('admin.places.done.exceptionRemoved'))}>{t('admin.remove')}</Button>
              } />
          </div>
        ))}
        {rows.length === 0 && <p className="py-3 text-15 text-ink-2">{t('admin.places.none')}</p>}
      </div>
      <form className="space-y-3 pt-4" aria-label={t('admin.places.addException')}
        onSubmit={(e) => { e.preventDefault(); if (day) void send([exceptionMutations.add(place.id, day, kind, note)], t('admin.places.done.exception')).then((ok) => { if (ok) { setDay(''); setNote('') } }) }}>
        <TextField label={t('admin.places.day')} type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
        <Select label={t('admin.places.kindLabel')} value={kind} onChange={(e) => setKind(e.target.value as 'closed' | 'open')}>
          <option value="closed">{t('admin.places.kind.closed')}</option>
          <option value="open">{t('admin.places.kind.open')}</option>
        </Select>
        <TextField label={t('admin.places.note')} value={note} onChange={(e) => setNote(e.target.value)} />
        <Button type="submit">{t('admin.places.addException')}</Button>
      </form>
    </div>
  )
}
