import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { supabase } from '../../core/supabase'
import { useAccess, useCan } from '../../core/AccessContext'
import type { PlaceRow } from '../../core/access'
import { formatDay, formatMonth, weekdayNames } from '../../core/dates'
import { formatNumber, todayHere } from '../../core/placeSettings'
import Button from '../../ui/Button'
import DayMark, { type DayState } from '../../ui/DayMark'
import EmptyState from '../../ui/EmptyState'
import IconButton from '../../ui/IconButton'
import PageHeader from '../../ui/PageHeader'
import Section from '../../ui/Section'
import { focusRing, motion } from '../../ui/styles'
import * as api from './watchApi'
import { monthCells, monthDays, monthRange, shiftMonth, tally, type CalendarState } from './calendarMonth'

// Online only: the server's entry_calendar says which days are entered, missing,
// not working or still to come. One place is a month grid of day marks; admins
// can switch to the register, one row per place and one mark per day.
// Tapping a day opens the entry screen for it.

const MARK: Record<Exclude<CalendarState, 'future'>, DayState> = {
  entered: 'entered', missing: 'missing', not_working: 'off',
}
const LEGEND: Exclude<CalendarState, 'future'>[] = ['entered', 'missing', 'not_working']

/** On wide screens the month is a ruled page: a line under each week, the day's number then its mark. */
const ruled = 'md:min-h-16 md:flex-row md:justify-start md:gap-2 md:border-b md:border-rule'

/** "Wednesday 16 December, missing": what a screen reader says for a mark. */
function markLabel(day: string, lang: string, stateText: string, place?: string): string {
  return [place, `${formatDay(day, lang)}, ${stateText}`].filter(Boolean).join(', ')
}

export default function CalendarPage({ onOpenDay }: { onOpenDay: (placeId: string, day: string) => void }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const { reporting, place } = useAccess()
  const canSeeAll = useCan('admin.places')
  const [ym, setYm] = useState(() => {
    const d = new Date()
    return { year: d.getFullYear(), month: d.getMonth() + 1 }
  })
  const [allView, setAllView] = useState(false)

  const reportPlaces = useMemo<PlaceRow[]>(() => [...reporting].sort((a, b) => a.name.localeCompare(b.name)), [reporting])
  // The place is the top bar's: the page has no picker of its own for it.
  const selected = place?.id ?? reportPlaces[0]?.id ?? null
  const showAll = canSeeAll && allView && reportPlaces.length > 1
  const placeIds = showAll ? reportPlaces.map((p) => p.id) : selected ? [selected] : []
  const { from, to } = monthRange(ym.year, ym.month)
  const days = useMemo(() => monthDays(ym.year, ym.month), [ym.year, ym.month])
  const today = todayHere()

  const cal = useQuery({
    queryKey: ['calendar', placeIds.join(','), from, to],
    enabled: placeIds.length > 0,
    staleTime: 60_000,
    queryFn: () => api.entryCalendar(supabase, { places: placeIds, from, to }),
  })

  if (reportPlaces.length === 0) return <EmptyState>{t('layout.nothing')}</EmptyState>

  const rows = cal.data ?? []
  const month = formatMonth(`${ym.year}-${String(ym.month).padStart(2, '0')}`, lang)
  // Weeks start on Monday; 1 January 2024 was a Monday.
  const weekdays = weekdayNames(lang)
  const leading = (new Date(ym.year, ym.month - 1, 1).getDay() + 6) % 7
  const step = (delta: number) => setYm((cur) => shiftMonth(cur.year, cur.month, delta))
  const nameOf = (id: string) => reportPlaces.find((p) => p.id === id)?.name ?? ''
  const stateText = (s: CalendarState) => t(`calendar.states.${s}`)

  const actions = (
    <>
      {canSeeAll && reportPlaces.length > 1 && (
        <Button size="small" aria-pressed={showAll} onClick={() => setAllView((v) => !v)}>
          {showAll ? t('calendar.oneView') : t('calendar.allView')}
        </Button>
      )}
    </>
  )

  return (
    <div>
      <PageHeader title={t('calendar.title')} actions={actions} />

      <div className="md:flex md:flex-wrap md:items-center md:justify-between md:gap-x-8 md:pb-5">
      <div className="flex items-center justify-between gap-3 pb-3 md:-ml-3 md:justify-start md:gap-1 md:pb-0">
        <IconButton icon={ChevronLeft} label={t('calendar.previous')} onClick={() => step(-1)} />
        <span className="text-17 font-semibold text-ink md:min-w-40 md:text-center">{month}</span>
        <IconButton icon={ChevronRight} label={t('calendar.next')} onClick={() => step(1)} />
      </div>

      <ul className="flex flex-wrap gap-x-5 gap-y-1 pb-4 text-14 text-ink-2 md:pb-0">
        {LEGEND.map((s) => (
          <li key={s} className="flex items-center gap-1">
            <DayMark state={MARK[s]} label={stateText(s)} />
            {stateText(s)}
          </li>
        ))}
      </ul>
      </div>

      {cal.isError ? <p role="alert" className="py-4 text-15 text-red">{t('calendar.failed')}</p> : null}
      {cal.data && rows.length === 0 ? <EmptyState>{t('calendar.empty')}</EmptyState> : null}

      {!showAll && selected && rows.length > 0 ? (
        <Section title={nameOf(selected)} note={(() => {
          const { done, total } = tally(monthCells(rows, selected, days))
          return t('calendar.entered', { done: formatNumber(done, lang), total: formatNumber(total, lang) })
        })()}>
          <div data-testid="calendar-month" className="pt-3">
            <div className="grid grid-cols-7 text-center text-13 text-ink-3 md:border-b md:border-rule md:pb-2 md:text-left">
              {weekdays.map((w) => <span key={w}>{w}</span>)}
            </div>
            <div className="mt-1 grid grid-cols-7 md:mt-0">
              {Array.from({ length: leading }, (_, i) => <span key={`pad-${i}`} className={ruled} />)}
              {monthCells(rows, selected, days).map((cell) => {
                const state = cell.state ?? 'future'
                const faint = <span className="text-12 text-ink-3 md:order-first md:w-5 md:text-right md:text-15 md:text-ink-2">{cell.dayOfMonth}</span>
                // A future day, or a day the server gave no row for, is blank and cannot be opened.
                if (state === 'future') {
                  return (
                    <span key={cell.day} data-testid={`cal-day-${cell.day}`} data-state="future"
                      className={`flex min-h-14 flex-col items-center justify-center gap-0.5 ${ruled}`}>
                      <span className="size-7" />{faint}
                    </span>
                  )
                }
                const label = markLabel(cell.day, lang, stateText(state))
                return (
                  <button key={cell.day} type="button" data-testid={`cal-day-${cell.day}`} data-state={state}
                    aria-label={label} title={label} onClick={() => onOpenDay(selected, cell.day)}
                    className={`flex min-h-14 cursor-pointer flex-col items-center justify-center gap-0.5 active:bg-rule max-md:rounded-sm ${ruled} ${motion} ${focusRing}`}>
                    <DayMark state={MARK[state]} today={cell.day === today} label={label} />
                    {faint}
                  </button>
                )
              })}
              {Array.from({ length: (7 - ((leading + days.length) % 7)) % 7 }, (_, i) => <span key={`end-${i}`} className={ruled} />)}
            </div>
          </div>
        </Section>
      ) : null}

      {showAll && rows.length > 0 ? (
        <Section title={t('calendar.registerTitle')} note={t('calendar.registerNote')}>
          <div className="overflow-x-auto" data-testid="calendar-all">
            <table className="w-full border-collapse text-14">
              <thead>
                <tr>
                  <th scope="col" className="py-2 pr-3 text-left text-13 font-normal text-ink-3">{t('calendar.place')}</th>
                  {days.map((d) => <th key={d} scope="col" className="w-7 min-w-7 px-0 text-center text-12 font-normal text-ink-3">{Number(d.slice(8, 10))}</th>)}
                  <th scope="col" className="sticky right-0 bg-paper py-2 pl-3 text-right text-13 font-normal text-ink-3">{t('calendar.enteredHead')}</th>
                </tr>
              </thead>
              <tbody>
                {reportPlaces.map((p) => {
                  const cells = monthCells(rows, p.id, days)
                  const { done, total } = tally(cells)
                  return (
                    <tr key={p.id} className="border-b border-rule">
                      <th scope="row" className="whitespace-nowrap py-1 pr-3 text-left text-15 font-normal text-ink">{p.name}</th>
                      {cells.map((cell) => {
                        const state = cell.state ?? 'future'
                        return (
                          <td key={cell.day} className="p-0 text-center">
                            {state === 'future' ? <span data-testid={`cal-all-${p.id}-${cell.day}`} data-state="future" className="inline-block size-7" /> : (
                              <span data-testid={`cal-all-${p.id}-${cell.day}`} data-state={state}>
                                <DayMark state={MARK[state]} today={cell.day === today}
                                  label={markLabel(cell.day, lang, stateText(state), p.name)}
                                  onClick={() => onOpenDay(p.id, cell.day)} />
                              </span>
                            )}
                          </td>
                        )
                      })}
                      <td className={`sticky right-0 bg-paper whitespace-nowrap py-1 pl-3 text-right text-14 ${done < total ? 'text-red' : 'text-ink-2'}`}>
                        {t('calendar.entered', { done: formatNumber(done, lang), total: formatNumber(total, lang) })}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Section>
      ) : null}
    </div>
  )
}
