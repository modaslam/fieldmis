import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { supabase } from '../../core/supabase'
import { useAccess } from '../../core/AccessContext'
import { canAt, type PlaceRow } from '../../core/access'
import DataTable from '../../ui/DataTable'
import { reportFileName } from '../../ui/tableExport'
import { LineChart } from './Charts'
import { isoDay, type DateRange } from './dateRange'
import * as api from './watchApi'
import { timeSeries } from './watchData'

// A read-only page for a user who only reads daily data at their own place:
// served per day and per lower-level place over the last 30 days, with a trend.
// It has no inputs and no edit controls. Level names come from place_type.

const DAYS = 30

function lastDays(now: Date): DateRange {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (DAYS - 1))
  return { from: isoDay(start), to: isoDay(now) }
}

interface Line { day: string; placeId: string; place: string; served: number }

export default function MySchoolPage() {
  const { t } = useTranslation()
  const { access } = useAccess()
  const range = useMemo(() => lastDays(new Date()), [])

  const metric = useQuery({ queryKey: ['watch', 'metric'], queryFn: () => api.readServedMetric(supabase), staleTime: 10 * 60_000 })
  const levels = useQuery({ queryKey: ['watch', 'levels'], queryFn: () => api.readCountedLevels(supabase), staleTime: 10 * 60_000 })
  const top = levels.data?.top ?? null
  const child = levels.data?.child ?? null

  const places = useMemo<PlaceRow[]>(() => {
    if (!top) return []
    return access.places
      .filter((p) => p.type_key === top.key && canAt(access, 'daily.view', p.id))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [access, top])

  if (metric.isError || levels.isError) return <p className="p-4" role="alert">{t('watch.failed')}</p>
  if (metric.isPending || levels.isPending) return <p className="p-4">…</p>
  if (!metric.data || !child || places.length === 0) return <p className="p-4">{t('mine.none', { type: top?.label ?? '' })}</p>

  return (
    <div className="space-y-4 p-4">
      <h1 className="text-2xl font-semibold">{t('nav.myschool', { type: top?.label ?? '' })}</h1>
      <p className="text-sm text-slate-600">{t('mine.period', { from: range.from, to: range.to })}</p>
      {places.map((p) => (
        <PlaceSection key={p.id} place={p} metric={metric.data!} lower={child} range={range} />
      ))}
    </div>
  )
}

function PlaceSection({ place, metric, lower, range }: {
  place: PlaceRow; metric: string; lower: { key: string; label: string }; range: DateRange
}) {
  const { t } = useTranslation()
  const { access } = useAccess()
  const names = useMemo(() => new Map(access.places.map((p) => [p.id, p.name])), [access.places])

  const rows = useQuery({
    queryKey: ['mine', 'daily', metric, place.id, lower.key, range.from, range.to],
    queryFn: () => api.countSummary(supabase, metric, { places: [place.id], from: range.from, to: range.to }, 'day', lower.key),
    staleTime: 60_000,
  })
  const lines = useMemo<Line[]>(() => (rows.data ?? [])
    .filter((r) => r.group_id !== null)
    .map((r) => ({ day: r.period, placeId: r.group_id!, place: names.get(r.group_id!) ?? '', served: Number(r.value) }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.place.localeCompare(b.place)), [rows.data, names])

  return (
    <section className="rounded border border-slate-200 p-3">
      <h2 className="mb-2 font-semibold">{place.name}</h2>
      {rows.isError ? <p role="alert">{t('watch.failed')}</p> : null}
      {rows.data && lines.length === 0 ? <p className="text-slate-600">{t('watch.empty')}</p> : null}
      <LineChart points={timeSeries(rows.data ?? [])} label={t('mine.trend', { place: place.name })} testId={`mine-trend-${place.id}`} />
      <div className="mt-3">
        <DataTable<Line>
          testId={`mine-table-${place.id}`}
          fileName={reportFileName(`${t('mine.report')} ${place.name}`, range.from, range.to)}
          rows={lines}
          rowKey={(r) => `${r.day}|${r.placeId}`}
          columns={[
            { key: 'day', header: t('mine.day'), kind: 'date', value: (r) => r.day },
            { key: 'place', header: lower.label, kind: 'text', value: (r) => r.place },
            { key: 'served', header: t('mine.served'), kind: 'number', right: true, value: (r) => r.served },
          ]}
        />
      </div>
    </section>
  )
}
