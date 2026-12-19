import { useTranslation } from 'react-i18next'
import type { LocalStore } from '../../sync/db'
import { readDayList } from './dailyDays'
import { useLive } from '../../core/useLive'
import { todayLocal } from './dailyForm'

/** The last 60 days at the reporting place, from the local store. Tap a day to open it. */
export default function DayList({ db, reportPlaceId, onOpen }: { db: LocalStore; reportPlaceId: string; onOpen: (day: string) => void }) {
  const { t, i18n } = useTranslation()
  const rows = useLive(() => readDayList(db, reportPlaceId, todayLocal()), [db, reportPlaceId])
  const label = (day: string) => {
    const [y, m, d] = day.split('-').map(Number)
    return new Intl.DateTimeFormat(i18n.language, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
      .format(new Date(y, m - 1, d))
  }
  if (!rows) return <p className="mt-2">{t('layout.loading')}</p>
  return (
    <ul aria-label={t('daily.days.title')} className="divide-y divide-slate-100 rounded border border-slate-200">
      {rows.map((r) => (
        <li key={r.day}>
          <button type="button" onClick={() => onOpen(r.day)}
            className="flex min-h-12 w-full items-center justify-between gap-3 px-3 text-left">
            <span className="flex-1">{label(r.day)}</span>
            <span data-testid="day-state-row" className="text-sm text-slate-600">{t(`daily.status.${r.status ?? 'none'}`)}</span>
            <span className="w-20 text-right font-semibold">{r.total === null ? '' : r.total}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
