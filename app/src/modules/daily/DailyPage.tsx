import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccess, useCan } from '../../core/AccessContext'
import { useAuth } from '../../core/auth'
import type { LocalStore } from '../../sync/db'
import { localSetting } from '../../sync/keyTables'
import { localStoreFor } from '../../sync/localStore'
import {
  buildGroups, formToRows, grandTotal, groupTotal, isValidEntry, shiftDay, todayLocal,
  type DayForm, type Metric,
} from './dailyForm'
import {
  existingOf, readDay, readLayout, readMetric, saveRows, unsentFor,
  type DayRows, type StoredReport,
} from './dailyStore'
import { DEFAULT_CORRECTION_WINDOW_DAYS, editRefusal } from './dailyHistory'
import HistoryPanel from './HistoryPanel'
import DayList from './DayList'
import { useLive } from '../../core/useLive'

/** The correction window, from the local copy of app_setting. */
function useCorrectionWindow(db: LocalStore): number {
  const kept = useLive(() => localSetting(db, 'correction_window_days'), [db])
  const n = Number(kept)
  return kept !== undefined && Number.isInteger(n) && n >= 0 ? n : DEFAULT_CORRECTION_WINDOW_DAYS
}

/** What the day's screen hands to a section that adds to the day (stock). */
export interface DaySlotProps {
  db: LocalStore
  placeId: string
  day: string
  reportId: string | null
  /** Makes the day's report as a draft if there is none, and gives its id. */
  ensureReport(): Promise<string>
  /** The day cannot be changed now. */
  lock: boolean
  /** Changes wait for flush(): a submitted day being corrected. */
  held: boolean
  onHandle(handle: DaySlotHandle | null): void
  onState(state: { dirty: boolean; invalid: boolean }): void
}
export interface DaySlotHandle {
  flush(reason?: string): Promise<void>
  cancel(): void
}
export type RenderSlot = (props: DaySlotProps) => ReactNode

/** initialDay: the day to open first (the calendar hands one over); today when absent. */
export default function DailyPage({ renderStock, initialDay }: { renderStock?: RenderSlot; initialDay?: string } = {}) {
  const { t } = useTranslation()
  const { session } = useAuth()
  const { place } = useAccess()
  const db = session ? localStoreFor(session.user.id) : null
  if (!db || !place) return <p className="p-4">{t('layout.nothing')}</p>
  return <DailyEntry key={place.id} db={db} reportPlaceId={place.id} renderStock={renderStock} initialDay={initialDay} />
}

function emptyForm(): DayForm {
  return { menuOptionIds: [], note: '', values: {} }
}

function formFromRows(rows: DayRows | undefined, metric: Metric | null | undefined): DayForm {
  if (!rows?.report) return emptyForm()
  const values: Record<string, string> = {}
  for (const l of rows.lines) if (l.metric_key === metric?.key) values[l.place_id] = String(Number(l.value))
  return { menuOptionIds: rows.report.menu_option_ids ?? [], note: rows.report.note ?? '', values }
}

function DailyEntry({ db, reportPlaceId, renderStock, initialDay }: { db: LocalStore; reportPlaceId: string; renderStock?: RenderSlot; initialDay?: string }) {
  const { t } = useTranslation()
  const [day, setDay] = useState(initialDay ?? todayLocal())
  const [showDays, setShowDays] = useState(false)
  const today = todayLocal()
  const metric = useLive(() => readMetric(db), [db])

  return (
    <section className="mx-auto max-w-2xl p-3">
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="min-h-12 min-w-12 rounded border border-slate-300 text-xl"
          aria-label={t('daily.previousDay')} onClick={() => setDay(shiftDay(day, -1))}>‹</button>
        <input type="date" aria-label={t('daily.date')} value={day} max={today}
          className="min-h-12 flex-1 rounded border border-slate-300 px-2 text-center text-lg"
          onChange={(e) => { if (e.target.value && e.target.value <= today) setDay(e.target.value) }} />
        <button type="button" className="min-h-12 min-w-12 rounded border border-slate-300 text-xl disabled:opacity-40"
          aria-label={t('daily.nextDay')} disabled={day >= today} onClick={() => setDay(shiftDay(day, 1))}>›</button>
      </div>
      <button type="button" aria-expanded={showDays} onClick={() => setShowDays((v) => !v)}
        className="mt-2 min-h-12 w-full rounded border border-slate-300">
        {t('daily.days.show')}
      </button>
      {showDays && (
        <div className="mt-2">
          <DayList db={db} reportPlaceId={reportPlaceId} onOpen={(d) => { setDay(d); setShowDays(false) }} />
        </div>
      )}
      {metric === undefined ? <p className="mt-4">{t('layout.loading')}</p>
        : metric === null ? <p className="mt-4">{t('daily.noMetric')}</p>
        : <DayBody key={day} db={db} reportPlaceId={reportPlaceId} day={day} metric={metric} renderStock={renderStock} />}
    </section>
  )
}

function DayBody({ db, reportPlaceId, day, metric, renderStock }: { db: LocalStore; reportPlaceId: string; day: string; metric: Metric; renderStock?: RenderSlot }) {
  const { t } = useTranslation()
  const mayEnter = useCan('daily.enter', reportPlaceId)
  const mayCorrect = useCan('daily.correct', reportPlaceId)
  const windowDays = useCorrectionWindow(db)
  const refusal = editRefusal({ day, today: todayLocal(), windowDays, mayEnter, mayCorrect })
  const canEdit = refusal === null
  const [editing, setEditing] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const layout = useLive(() => readLayout(db), [db])
  const rows = useLive(() => readDay(db, reportPlaceId, day), [db, reportPlaceId, day])
  const sent = useLive(async () => unsentFor(db, await readDay(db, reportPlaceId, day)), [db, reportPlaceId, day])

  // What the person has changed on this screen sits over what is stored; until
  // the first change the screen shows the store, so a pull that brings the day
  // in from another phone appears on its own.
  const [edits, setEdits] = useState<DayForm | null>(null)
  const [reason, setReason] = useState('')
  // The stock section: its own edits, and a way to make it write.
  const stock = useRef<DaySlotHandle | null>(null)
  const [stockState, setStockState] = useState({ dirty: false, invalid: false })
  const [stockKey, setStockKey] = useState(0)
  const onHandle = useCallback((h: DaySlotHandle | null) => { stock.current = h }, [])
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const form = edits ?? formFromRows(rows, metric)
  const stored: StoredReport | null = rows?.report ?? null
  const submitted = stored?.status === 'submitted'

  const groups = layout ? buildGroups(reportPlaceId, day, metric, layout.places, layout.links, layout.targets) : []
  const options = (layout?.options ?? []).filter((o) => layout?.places && isAncestorOrSelf(o.place_id, reportPlaceId, layout.places))
  const invalid = stockState.invalid || groups.some((g) => g.rows.some((r) => !isValidEntry(form.values[r.placeId] ?? '', metric.value_kind)))

  // Saves go one after another, each reading the store afresh, so two quick
  // saves cannot make two reports for one day.
  const chain = useRef<Promise<void>>(Promise.resolve())
  const latest = useRef({ form, groups, metric, hold: false })
  const unsaved = useRef(false)
  // The draft save waiting for a pause in typing. Submit and Save correction
  // cancel it, so it cannot run after them and write the day back as a draft.
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancelDraft = () => {
    if (draftTimer.current) clearTimeout(draftTimer.current)
    draftTimer.current = null
  }
  useEffect(() => { latest.current = { form, groups, metric, hold: submitted || !canEdit || invalid } })

  function save(status: 'draft' | 'submitted', why?: string): Promise<void> {
    unsaved.current = false
    const { form: f, groups: g, metric: m } = latest.current
    chain.current = chain.current.then(async () => {
      const current = await readDay(db, reportPlaceId, day)
      const rowsOut = formToRows(reportPlaceId, day, m, g, f, existingOf(current, m.key), status)
      const empty = f.note.trim() === '' && f.menuOptionIds.length === 0 && rowsOut.lines.length === 0
      if (!current.report && empty && status === 'draft') return
      await saveRows(db, current, rowsOut, why)
    }).catch((e) => console.warn('daily save', e))
    return chain.current
  }

  // The day's report, made as a draft when stock is entered before any count.
  function ensureReport(): Promise<string> {
    const made = chain.current.then(async () => {
      const current = await readDay(db, reportPlaceId, day)
      if (current.report) return current.report.id
      const { form: f, groups: g, metric: m } = latest.current
      const rowsOut = formToRows(reportPlaceId, day, m, g, f, existingOf(current, m.key), 'draft')
      await saveRows(db, current, rowsOut)
      return rowsOut.report.id
    })
    chain.current = made.then(() => undefined, () => undefined)
    return made
  }

  function change(next: DayForm) {
    setEdits(next)
    unsaved.current = true
  }

  // Draft is saved on every change, after a short pause for typing.
  useEffect(() => {
    if (!edits || submitted || !canEdit || invalid) return
    cancelDraft()
    draftTimer.current = setTimeout(() => { draftTimer.current = null; void save('draft') }, 300)
    return cancelDraft
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edits])

  // Leaving the day (another date, another page) must not lose a change still waiting.
  useEffect(() => () => { if (unsaved.current && !latest.current.hold) void save('draft') },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [])

  const submit = async () => {
    cancelDraft()
    // Stock first, while the day is still a draft, so it needs no reason.
    await stock.current?.flush()
    await save('submitted')
    setEdits(null)
  }
  const correct = async () => {
    cancelDraft()
    await save('submitted', reason.trim())
    await stock.current?.flush(reason.trim())
    setReason('')
    setEdits(null)
    setStockKey((k) => k + 1)
    setEditing(false)
  }
  const cancelEdit = () => {
    cancelDraft()
    stock.current?.cancel()
    setStockKey((k) => k + 1)
    unsaved.current = false
    setReason('')
    setEdits(null)
    setEditing(false)
  }

  const setValue = (placeId: string, v: string) => change({ ...form, values: { ...form.values, [placeId]: v } })
  const toggleOption = (id: string) => change({
    ...form,
    menuOptionIds: form.menuOptionIds.includes(id) ? form.menuOptionIds.filter((x) => x !== id) : [...form.menuOptionIds, id],
  })
  const toggleGroup = (id: string) => setCollapsed((s) => {
    const n = new Set(s)
    if (n.has(id)) n.delete(id); else n.add(id)
    return n
  })

  if (!layout || !rows) return <p className="mt-4">{t('layout.loading')}</p>
  const lock = !canEdit || (submitted && !editing)

  return (
    <div className="mt-3 space-y-4">
      <DayState status={stored?.status ?? null} pending={sent?.pending ?? 0} rejected={sent?.rejected ?? 0} />

      {groups.length === 0 && <p>{t('daily.nothingSupplied')}</p>}
      {groups.map((g) => {
        const open = !collapsed.has(g.id)
        return (
          <div key={g.id} role="group" aria-label={g.name} className="rounded border border-slate-200">
            <button type="button" aria-expanded={open} onClick={() => toggleGroup(g.id)}
              className="flex min-h-12 w-full items-center justify-between px-3 text-left font-semibold">
              <span>{g.name}</span>
              <span className="text-slate-600">{groupTotal(g, form.values, metric.value_kind)}</span>
            </button>
            {open && (
              <ul className="divide-y divide-slate-100 px-3">
                {g.rows.map((r) => {
                  const text = form.values[r.placeId] ?? ''
                  const bad = !isValidEntry(text, metric.value_kind)
                  return (
                    <li key={r.placeId} className="flex items-center justify-between gap-3 py-2">
                      <label htmlFor={`c-${r.placeId}`} className="flex-1 text-lg">{r.name}</label>
                      {r.target !== null && <span className="text-slate-400" title={t('daily.target')}>{r.target}</span>}
                      <input id={`c-${r.placeId}`} type="text" inputMode={metric.value_kind === 'int' ? 'numeric' : 'decimal'}
                        value={text} disabled={lock} aria-invalid={bad} aria-label={`${g.name} ${r.name}`}
                        className={`h-14 w-28 rounded border px-2 text-right text-2xl ${bad ? 'border-red-500' : 'border-slate-300'}`}
                        onChange={(e) => setValue(r.placeId, e.target.value)} />
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )
      })}

      <p className="flex items-center justify-between text-xl font-semibold">
        <span>{t('daily.total', { label: metric.label })}</span>
        <span data-testid="grand-total">{grandTotal(groups, form.values, metric.value_kind)}</span>
      </p>
      {invalid && <p role="alert" className="text-red-700">{t(metric.value_kind === 'int' ? 'daily.badNumber' : 'daily.badDecimal')}</p>}

      {renderStock && (
        <div key={stockKey}>
          {/* ensureReport touches refs only when called, never while rendering */}
          {/* eslint-disable-next-line react-hooks/refs */}
          {renderStock({
            db, placeId: reportPlaceId, day, reportId: stored?.id ?? null, ensureReport, lock,
            held: submitted && editing, onHandle, onState: setStockState,
          })}
        </div>
      )}

      {options.length > 0 && (
        <div>
          <p className="mb-1 font-medium">{t('daily.menu')}</p>
          <div className="flex flex-wrap gap-2">
            {options.map((o) => {
              const on = form.menuOptionIds.includes(o.id)
              return (
                <button key={o.id} type="button" aria-pressed={on} disabled={lock} onClick={() => toggleOption(o.id)}
                  className={`min-h-12 rounded-full border px-4 ${on ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300'}`}>
                  {o.name}
                </button>
              )
            })}
          </div>
        </div>
      )}

      <label className="block">
        <span className="mb-1 block font-medium">{t('daily.note')}</span>
        <textarea value={form.note} disabled={lock} rows={2} className="w-full rounded border border-slate-300 p-2"
          onChange={(e) => change({ ...form, note: e.target.value })} />
      </label>

      {!lock && !submitted && (
        <button type="button" disabled={invalid || groups.length === 0} onClick={() => void submit()}
          className="min-h-14 w-full rounded bg-teal-700 text-lg font-semibold text-white disabled:opacity-40">
          {t('daily.submit')}
        </button>
      )}
      {refusal && (
        <p role="note" data-testid="edit-refusal" className="rounded bg-amber-50 p-2 text-amber-900">
          {refusal === 'window' ? t('daily.outsideWindow', { days: windowDays }) : t('daily.noPermission')}
        </p>
      )}
      {canEdit && submitted && !editing && (
        <button type="button" onClick={() => setEditing(true)}
          className="min-h-14 w-full rounded border border-teal-700 text-lg font-semibold text-teal-800">
          {t('daily.edit')}
        </button>
      )}
      {canEdit && submitted && editing && (
        <div className="space-y-2">
          <label className="block">
            <span className="mb-1 block font-medium">{t('daily.reason')}</span>
            <input type="text" value={reason} onChange={(e) => setReason(e.target.value)}
              className="min-h-12 w-full rounded border border-slate-300 px-2" />
          </label>
          <button type="button" disabled={invalid || !(edits || stockState.dirty) || reason.trim() === ''} onClick={() => void correct()}
            className="min-h-14 w-full rounded bg-teal-700 text-lg font-semibold text-white disabled:opacity-40">
            {t('daily.saveCorrection')}
          </button>
          <button type="button" onClick={cancelEdit} className="min-h-12 w-full rounded border border-slate-300">
            {t('daily.cancelEdit')}
          </button>
        </div>
      )}

      {stored && submitted && (
        <div>
          <button type="button" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}
            className="min-h-12 w-full rounded border border-slate-300">
            {t('daily.history.show')}
          </button>
          {showHistory && (
            <div className="mt-2">
              <HistoryPanel reportId={stored.id} places={layout.places} options={layout.options}
                refreshKey={String(sent?.pending ?? 0)} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function isAncestorOrSelf(ancestor: string, id: string, places: { id: string; parent_id: string | null }[]): boolean {
  const byId = new Map(places.map((p) => [p.id, p]))
  for (let cur: string | null = id, n = 0; cur && n < 20; n++) {
    if (cur === ancestor) return true
    cur = byId.get(cur)?.parent_id ?? null
  }
  return false
}

function DayState({ status, pending, rejected }: { status: 'draft' | 'submitted' | null; pending: number; rejected: number }) {
  const { t } = useTranslation()
  const sentText = status === null ? null
    : rejected > 0 ? t('daily.refused')
    : pending > 0 ? t('daily.notSent')
    : t('daily.sent')
  return (
    <p data-testid="day-state" className="flex flex-wrap gap-x-3 text-sm text-slate-700">
      <span>{t(`daily.status.${status ?? 'none'}`)}</span>
      {sentText && <span>{sentText}</span>}
    </p>
  )
}
