import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { supabase } from '../../core/supabase'
import { useAccess, useCan } from '../../core/AccessContext'
import type { PlaceRow } from '../../core/access'
import * as api from './watchApi'
import { monthCells, monthDays, monthRange, shiftMonth, type CalendarState, type MonthCell } from './calendarMonth'

// Online only: the server's entry_calendar says which days are entered, missing,
// not working or still to come. Tapping a day opens the entry screen for it.

const CELL: Record<CalendarState, string> = {
  entered: 'bg-green-200 text-slate-900 hover:bg-green-300',
  missing: 'bg-red-200 text-slate-900 hover:bg-red-300',
  not_working: 'bg-slate-200 text-slate-600 hover:bg-slate-300',
  future: '',
}
const SWATCH: Record<Exclude<CalendarState, 'future'>, string> = {
  entered: 'bg-green-200',
  missing: 'bg-red-200',
  not_working: 'bg-slate-200',
}
const LEGEND: Exclude<CalendarState, 'future'>[] = ['entered', 'missing', 'not_working']

interface DayCellProps {
  cell: MonthCell
  testId: string
  label: string
  compact?: boolean
  onOpen: (day: string) => void
}

function DayCell({ cell, testId, label, compact, onOpen }: DayCellProps) {
  const { t } = useTranslation()
  const size = compact ? 'h-7 w-7 text-xs' : 'h-12 w-full text-sm'
  const state = cell.state ?? 'future'
  // A future day, or a day the server gave no row for, is blank and cannot be opened.
  if (state === 'future') {
    return (
      <span data-testid={testId} data-state="future" className={`flex items-center justify-center rounded border border-slate-100 text-slate-400 ${size}`}>
        {cell.dayOfMonth}
      </span>
    )
  }
  return (
    <button type="button" data-testid={testId} data-state={state}
      aria-label={`${label} ${cell.day}: ${t(`calendar.states.${state}`)}`}
      className={`flex items-center justify-center rounded tabular-nums ${size} ${CELL[state]}`}
      onClick={() => onOpen(cell.day)}>
      {cell.dayOfMonth}
    </button>
  )
}

export default function CalendarPage({ onOpenDay }: { onOpenDay: (placeId: string, day: string) => void }) {
  const { t, i18n } = useTranslation()
  const { reporting, place, types } = useAccess()
  const canSeeAll = useCan('admin.places')
  const [ym, setYm] = useState(() => {
    const d = new Date()
    return { year: d.getFullYear(), month: d.getMonth() + 1 }
  })
  const [chosen, setChosen] = useState<string | null>(null)
  const [allView, setAllView] = useState(false)

  const reportPlaces = useMemo<PlaceRow[]>(() => [...reporting].sort((a, b) => a.name.localeCompare(b.name)), [reporting])
  const typeLabel = (key: string) => types.find((x) => x.key === key)?.label ?? ''
  const selected = chosen ?? place?.id ?? reportPlaces[0]?.id ?? null
  const showAll = canSeeAll && allView && reportPlaces.length > 1
  const placeIds = showAll ? reportPlaces.map((p) => p.id) : selected ? [selected] : []
  const { from, to } = monthRange(ym.year, ym.month)
  const days = useMemo(() => monthDays(ym.year, ym.month), [ym.year, ym.month])

  const cal = useQuery({
    queryKey: ['calendar', placeIds.join(','), from, to],
    enabled: placeIds.length > 0,
    staleTime: 60_000,
    queryFn: () => api.entryCalendar(supabase, { places: placeIds, from, to }),
  })

  if (reportPlaces.length === 0) return <p className="py-4">{t('layout.nothing')}</p>

  const rows = cal.data ?? []
  const month = new Intl.DateTimeFormat(i18n.language, { year: 'numeric', month: 'long' }).format(new Date(ym.year, ym.month - 1, 1))
  // Weeks start on Monday; 1 January 2024 was a Monday.
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(i18n.language, { weekday: 'short' }).format(new Date(2024, 0, 1 + i)))
  const leading = (new Date(ym.year, ym.month - 1, 1).getDay() + 6) % 7
  const step = (delta: number) => setYm((cur) => shiftMonth(cur.year, cur.month, delta))
  const nameOf = (id: string) => reportPlaces.find((p) => p.id === id)?.name ?? ''

  return (
    <div className="space-y-4 py-4">
      <h1 className="text-xl font-semibold">{t('calendar.title')}</h1>
      <div className="flex flex-wrap items-end gap-3">
        {!showAll && (
          <label className="block text-sm">
            <span className="block">{t('calendar.place')}</span>
            <select className="rounded border border-slate-300 p-2" value={selected ?? ''} onChange={(e) => setChosen(e.target.value)}>
              {reportPlaces.map((p) => (
                <option key={p.id} value={p.id}>{typeLabel(p.type_key)} · {p.name}</option>
              ))}
            </select>
          </label>
        )}
        {canSeeAll && reportPlaces.length > 1 && (
          <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm" aria-pressed={showAll}
            onClick={() => setAllView((v) => !v)}>
            {showAll ? t('calendar.oneView') : t('calendar.allView')}
          </button>
        )}
        <div className="flex items-center gap-2">
          <button type="button" aria-label={t('calendar.previous')} className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={() => step(-1)}>‹</button>
          <span className="min-w-40 text-center font-semibold">{month}</span>
          <button type="button" aria-label={t('calendar.next')} className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={() => step(1)}>›</button>
        </div>
      </div>

      <ul className="flex flex-wrap gap-3 text-sm text-slate-700">
        {LEGEND.map((s) => (
          <li key={s} className="flex items-center gap-1">
            <span aria-hidden="true" className={`inline-block h-3 w-3 rounded ${SWATCH[s]}`} />
            {t(`calendar.states.${s}`)}
          </li>
        ))}
      </ul>

      {cal.isError ? <p role="alert">{t('calendar.failed')}</p> : null}
      {cal.isPending && placeIds.length > 0 ? <p>…</p> : null}
      {cal.data && rows.length === 0 ? <p className="text-slate-600">{t('calendar.empty')}</p> : null}

      {!showAll && selected ? (
        <div data-testid="calendar-month">
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-slate-600">
            {weekdays.map((w) => <span key={w}>{w}</span>)}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {Array.from({ length: leading }, (_, i) => <span key={`pad-${i}`} />)}
            {monthCells(rows, selected, days).map((cell) => (
              <DayCell key={cell.day} cell={cell} testId={`cal-day-${cell.day}`} label={nameOf(selected)}
                onOpen={(day) => onOpenDay(selected, day)} />
            ))}
          </div>
        </div>
      ) : null}

      {showAll ? (
        <div className="overflow-x-auto" data-testid="calendar-all">
          <table className="border-separate border-spacing-1 text-sm">
            <thead>
              <tr>
                <th scope="col" className="text-left font-normal text-slate-600">{t('calendar.place')}</th>
                {days.map((d) => <th key={d} scope="col" className="w-7 text-center font-normal text-slate-600">{Number(d.slice(8, 10))}</th>)}
              </tr>
            </thead>
            <tbody>
              {reportPlaces.map((p) => (
                <tr key={p.id}>
                  <th scope="row" className="whitespace-nowrap pr-2 text-left font-normal">{p.name}</th>
                  {monthCells(rows, p.id, days).map((cell) => (
                    <td key={cell.day}>
                      <DayCell cell={cell} compact testId={`cal-all-${p.id}-${cell.day}`} label={p.name}
                        onOpen={(day) => onOpenDay(p.id, day)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  )
}
