import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccess, useCan } from '../../core/AccessContext'
import { useAuth } from '../../core/auth'
import type { LocalStore } from '../../sync/db'
import { localSetting } from '../../sync/keyTables'
import { localStoreFor } from '../../sync/localStore'
import {
  buildGroups, formToRows, grandTotal, groupTotal, isValidEntry, todayLocal,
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
import { formatDayTitle } from '../../core/dates'
import { useBelow } from '../../core/useBelow'
import { formatNumber } from '../../core/placeSettings'
import Button from '../../ui/Button'
import Choice from '../../ui/Choice'
import DayNav from '../../ui/DayNav'
import Dialog from '../../ui/Dialog'
import EmptyState from '../../ui/EmptyState'
import FootBar from '../../ui/FootBar'
import Notice from '../../ui/Notice'
import NumberField from '../../ui/NumberField'
import Row from '../../ui/Row'
import Section from '../../ui/Section'
import StatusDot, { type StatusTone } from '../../ui/StatusDot'
import TextArea from '../../ui/TextArea'
import TotalRow from '../../ui/TotalRow'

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
  if (!db || !place) return <p className="py-4">{t('layout.nothing')}</p>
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
  const { t, i18n } = useTranslation()
  const [day, setDay] = useState(initialDay ?? todayLocal())
  const [showDays, setShowDays] = useState(false)
  const today = todayLocal()
  const narrow = useBelow(480)
  const metric = useLive(() => readMetric(db), [db])

  return (
    <section className="mx-auto w-full max-w-2xl">
      <DayNav title={formatDayTitle(day, i18n.language, narrow)} day={day} max={today} onChange={setDay}
        labels={{ previous: t('daily.previousDay'), next: t('daily.nextDay'), date: t('daily.date') }} />
      {metric === undefined ? <p className="py-4 text-16 text-ink-2">{t('layout.loading')}</p>
        : metric === null ? <EmptyState>{t('daily.noMetric')}</EmptyState>
        : <DayBody key={day} db={db} reportPlaceId={reportPlaceId} day={day} metric={metric} renderStock={renderStock}
            onToday={() => setDay(today)}
            pastDays={(
              <div className="pt-4">
                <Button variant="quiet" className="-ml-5" aria-expanded={showDays} onClick={() => setShowDays((v) => !v)}>
                  {t('daily.days.show')}
                </Button>
                {showDays && <DayList db={db} reportPlaceId={reportPlaceId} onOpen={(d) => { setDay(d); setShowDays(false) }} />}
              </div>
            )} />}
    </section>
  )
}

function DayBody({ db, reportPlaceId, day, metric, renderStock, onToday, pastDays }: {
  db: LocalStore; reportPlaceId: string; day: string; metric: Metric; renderStock?: RenderSlot
  onToday(): void
  /** The list of past days, at the foot of the page. */
  pastDays: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const mayEnter = useCan('daily.enter', reportPlaceId)
  const mayCorrect = useCan('daily.correct', reportPlaceId)
  const windowDays = useCorrectionWindow(db)
  const refusal = editRefusal({ day, today: todayLocal(), windowDays, mayEnter, mayCorrect })
  const canEdit = refusal === null
  const [editing, setEditing] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [asking, setAsking] = useState(false)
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
    setAsking(false)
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

  if (!layout || !rows) return <p className="py-4 text-16 text-ink-2">{t('layout.loading')}</p>
  const today = todayLocal()
  if (day > today) {
    return <><EmptyState action={{ label: t('daily.toToday'), onClick: onToday }}>{t('daily.future')}</EmptyState>{pastDays}</>
  }
  const lock = !canEdit || (submitted && !editing)
  const num = (n: number) => formatNumber(n, i18n.language)
  const targetOf = (rs: { target: number | null }[]) => {
    const known = rs.filter((r) => r.target !== null)
    return known.length === 0 ? null : known.reduce((sum, r) => sum + (r.target ?? 0), 0)
  }
  const allRows = groups.flatMap((g) => g.rows)
  const allTarget = targetOf(allRows)
  const missing = allRows.filter((r) => (form.values[r.placeId] ?? '').trim() === '').length

  return (
    <div>
      <DayState status={stored?.status ?? null} pending={sent?.pending ?? 0} rejected={sent?.rejected ?? 0} />
      {refusal && (
        <div data-testid="edit-refusal" className="pt-3">
          <Notice tone="amber">{refusal === 'window' ? t('daily.outsideWindow', { days: windowDays }) : t('daily.noPermission')}</Notice>
        </div>
      )}

      {groups.length === 0 && <EmptyState>{t('daily.nothingSupplied')}</EmptyState>}
      {groups.map((g) => {
        const target = targetOf(g.rows)
        return (
          <div key={g.id} role="group" aria-label={g.name}>
            <Section title={g.name}>
              {g.rows.map((r) => {
                const text = form.values[r.placeId] ?? ''
                const bad = !isValidEntry(text, metric.value_kind)
                return (
                  <Row key={r.placeId} tall inputId={`c-${r.placeId}`} name={r.name}
                    note={r.target !== null ? t('daily.of', { n: num(r.target) }) : undefined}
                    trailing={<NumberField id={`c-${r.placeId}`} label={`${g.name} ${r.name}`} kind={metric.value_kind === 'int' ? 'int' : 'decimal'}
                      value={text} disabled={lock} invalid={bad} expected={!lock} onChange={(v) => setValue(r.placeId, v)} />} />
                )
              })}
              <TotalRow alignWithField label={t('daily.groupTotal')}
                note={target !== null ? t('daily.of', { n: num(target) }) : undefined}
                figure={groupTotal(g, form.values, metric.value_kind)} />
            </Section>
          </div>
        )
      })}
      {invalid && <p role="alert" className="pt-3 text-14 text-red">{t(metric.value_kind === 'int' ? 'daily.badNumber' : 'daily.badDecimal')}</p>}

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
        <div className="pt-6">
          <h2 className="pb-2 text-16 font-semibold text-ink">{t('daily.menu')}</h2>
          <div className="flex flex-wrap gap-2">
            {options.map((o) => (
              <Choice key={o.id} label={o.name} on={form.menuOptionIds.includes(o.id)} disabled={lock}
                onChange={() => toggleOption(o.id)} />
            ))}
          </div>
        </div>
      )}

      <TextArea className="pt-6" label={t('daily.note')} value={form.note} disabled={lock} rows={2}
        onChange={(e) => change({ ...form, note: e.target.value })} />

      {stored && submitted && (
        <div className="pt-4">
          <Button variant="quiet" className="-ml-5" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
            {t('daily.history.show')}
          </Button>
          {showHistory && (
            <HistoryPanel reportId={stored.id} places={layout.places} options={layout.options}
              refreshKey={String(sent?.pending ?? 0)} />
          )}
        </div>
      )}
      {pastDays}

      <FootBar
        figure={<><span data-testid="grand-total" className="text-22 font-semibold">{grandTotal(groups, form.values, metric.value_kind)}</span>
          {allTarget !== null && <span className="text-ink-2"> {t('daily.of', { n: num(allTarget) })}</span>}</>}
        sub={missing > 0 && !lock ? `${metric.label} · ${t('daily.notEntered', { count: missing })}` : metric.label}>
        {!lock && !submitted && (
          <Button variant="primary" disabled={invalid || groups.length === 0} onClick={() => void submit()}>{t('daily.submit')}</Button>
        )}
        {canEdit && submitted && !editing && <Button onClick={() => setEditing(true)}>{t('daily.edit')}</Button>}
        {canEdit && submitted && editing && (
          <>
            <Button onClick={cancelEdit}>{t('daily.cancelEdit')}</Button>
            <Button variant="primary" disabled={invalid || !(edits || stockState.dirty)} onClick={() => setAsking(true)}>
              {t('daily.saveChanges')}
            </Button>
          </>
        )}
      </FootBar>

      <Dialog open={asking} onClose={() => setAsking(false)} title={t('daily.correctTitle')}
        actions={(
          <>
            <Button onClick={() => setAsking(false)}>{t('daily.back')}</Button>
            <Button variant="primary" disabled={invalid || reason.trim() === ''} onClick={() => void correct()}>
              {t('daily.saveCorrection')}
            </Button>
          </>
        )}>
        <p className="pb-4 text-15 text-ink-2">{t('daily.correctHelp')}</p>
        <TextArea label={t('daily.reason')} value={reason} rows={2} onChange={(e) => setReason(e.target.value)} />
      </Dialog>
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
  const tone: StatusTone | null = status === null ? null : rejected > 0 ? 'red' : pending > 0 ? 'amber' : 'accent'
  return (
    <p data-testid="day-state" className="flex flex-wrap items-center justify-center gap-x-1.5 pb-1 text-14 text-ink-2">
      {tone && <StatusDot tone={tone} />}
      <span>{t(`daily.status.${status ?? 'none'}`)}</span>
      {sentText && <><span aria-hidden="true">·</span><span>{sentText}</span></>}
    </p>
  )
}
