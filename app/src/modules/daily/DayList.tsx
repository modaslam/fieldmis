import { useTranslation } from 'react-i18next'
import type { LocalStore } from '../../sync/db'
import { readDayList, type DayListRow } from './dailyDays'
import { useLive } from '../../core/useLive'
import { todayLocal } from './dailyForm'
import PageHeader from '../../ui/PageHeader'
import Row, { type RowTone } from '../../ui/Row'
import StatusDot, { type StatusTone } from '../../ui/StatusDot'

// The state at the right of a day: what still needs doing comes first.
// Missing is a past working day with no report; waiting is submitted but not yet on the server.
function stateOf(r: DayListRow, today: string): { key: string; tone: RowTone; dot?: StatusTone } {
  if (r.status === 'draft') return { key: 'daily.status.draft', tone: 'faint' }
  if (r.status === 'submitted') {
    return r.waiting ? { key: 'daily.days.waiting', tone: 'amber', dot: 'amber' } : { key: 'daily.status.submitted', tone: 'faint', dot: 'accent' }
  }
  if (!r.working) return { key: 'daily.days.notWorking', tone: 'faint' }
  if (r.day < today) return { key: 'daily.days.missing', tone: 'red', dot: 'red' }
  return { key: 'daily.status.none', tone: 'faint' }
}

const toneText: Record<RowTone, string> = { faint: 'text-ink-2', amber: 'text-amber', red: 'text-red' }

/** The last 60 days at the reporting place, from the local store. Tap a day to open it. */
export default function DayList({ db, reportPlaceId, onOpen }: { db: LocalStore; reportPlaceId: string; onOpen: (day: string) => void }) {
  const { t, i18n } = useTranslation()
  const today = todayLocal()
  const rows = useLive(() => readDayList(db, reportPlaceId, today), [db, reportPlaceId])
  const label = (day: string) => {
    const [y, m, d] = day.split('-').map(Number)
    // The year shows only for days in an earlier year, so the date fits on one line at 360 wide.
    const year = y === new Date().getFullYear() ? undefined : 'numeric'
    return new Intl.DateTimeFormat(i18n.language, { weekday: 'short', day: 'numeric', month: 'short', year })
      .format(new Date(y, m - 1, d))
  }
  if (!rows) return <p className="mt-2">{t('layout.loading')}</p>
  return (
    <>
      <PageHeader title={t('daily.days.title')} />
      <ul aria-label={t('daily.days.title')} className="border-t border-ink">
        {rows.map((r) => {
          const s = stateOf(r, today)
          return (
            <li key={r.day}>
              <Row
                name={label(r.day)}
                onClick={() => onOpen(r.day)}
                trailing={
                  <span className="flex items-center justify-end gap-4">
                    <span data-testid="day-total" className="w-10 text-right font-semibold tabular-nums text-ink">{r.total === null ? '' : r.total}</span>
                    <span data-testid="day-state-row" className={`flex items-center justify-end gap-2 whitespace-nowrap text-14 ${toneText[s.tone]}`}>
                      {s.dot && <StatusDot tone={s.dot} />}
                      <span>{t(s.key)}</span>
                    </span>
                  </span>
                }
              />
            </li>
          )
        })}
      </ul>
    </>
  )
}
