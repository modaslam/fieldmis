import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { supabase } from '../../core/supabase'
import { useAccess } from '../../core/AccessContext'
import { canAt, type PlaceRow } from '../../core/access'
import DataTable from '../../ui/DataTable'
import { reportFileName } from '../../ui/tableExport'
import PageHeader from '../../ui/PageHeader'
import Section from '../../ui/Section'
import Figure, { FigureStrip } from '../../ui/Figure'
import TotalRow from '../../ui/TotalRow'
import { TrendChart } from './Charts'
import { isoDay, type DateRange } from './dateRange'
import * as api from './watchApi'
import { timeSeries } from './watchData'

// A read-only page for a user who only reads daily data at their own place:
// today's figure, the served trend over the last 30 days, and the total per lower-level place.
// It has no inputs and no edit controls. Level names come from place_type.

const DAYS = 30

function lastDays(now: Date): DateRange {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (DAYS - 1))
  return { from: isoDay(start), to: isoDay(now) }
}

interface LowerTotal { id: string; name: string; served: number }

export default function MyPlacePage() {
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

  if (metric.isError || levels.isError) return <p className="py-4" role="alert">{t('watch.failed')}</p>
  if (metric.isPending || levels.isPending) return <p className="py-4">…</p>
  if (!metric.data || !child || places.length === 0) return <p className="py-4">{t('mine.none', { type: top?.label ?? '' })}</p>

  return (
    <>
      <PageHeader title={t('nav.myplace', { type: top?.label ?? '' })} subtitle={t('mine.period', { from: range.from, to: range.to })} />
      <div className="space-y-10 pb-8">
        {places.map((p) => (
          <PlaceSection key={p.id} place={p} metric={metric.data!} lower={child} range={range} />
        ))}
      </div>
    </>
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
  const data = useMemo(() => rows.data ?? [], [rows.data])
  const points = useMemo(() => timeSeries(data), [data])
  const todayIso = isoDay(new Date())
  const todayServed = points.find((p) => p.x === todayIso)?.y ?? 0
  const average = points.length > 0 ? Math.round(points.reduce((s, p) => s + p.y, 0) / points.length) : 0

  const lowerTotals = useMemo<LowerTotal[]>(() => {
    const sums = new Map<string, number>()
    for (const r of data) if (r.group_id !== null) sums.set(r.group_id, (sums.get(r.group_id) ?? 0) + Number(r.value))
    return [...sums.entries()]
      .map(([id, served]) => ({ id, name: names.get(id) ?? '', served }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [data, names])
  const servedTotal = lowerTotals.reduce((s, c) => s + c.served, 0)

  return (
    <Section title={place.name}>
      {rows.isError ? <p role="alert">{t('watch.failed')}</p> : null}
      {rows.data && lowerTotals.length === 0 ? <p className="text-ink-2">{t('watch.empty')}</p> : null}
      <FigureStrip>
        <Figure large label={t('mine.today')} value={todayServed} compare={t('mine.average', { n: average })} />
      </FigureStrip>
      <div className="mt-6">
        <TrendChart points={points} label={t('mine.trend', { place: place.name })} testId={`mine-trend-${place.id}`} />
      </div>
      <div className="mt-6">
        <DataTable<LowerTotal>
          testId={`mine-table-${place.id}`}
          fileName={reportFileName(`${t('mine.report')} ${place.name}`, range.from, range.to)}
          rows={lowerTotals}
          rowKey={(r) => r.id}
          columns={[
            { key: 'name', header: lower.label, kind: 'text', value: (r) => r.name },
            { key: 'served', header: t('mine.served'), kind: 'number', right: true, value: (r) => r.served },
          ]}
        />
        <TotalRow label={t('daily.groupTotal')} figure={servedTotal} data-testid={`mine-total-${place.id}`} />
      </div>
    </Section>
  )
}
