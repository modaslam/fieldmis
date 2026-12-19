import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { supabase } from '../../core/supabase'
import { useAccess } from '../../core/AccessContext'
import { reaches, type PlaceRow } from '../../core/access'
import { BarChart, LineChart } from './Charts'
import { GRAINS, PRESETS, defaultGrain, isoDay, presetRange, type DateRange, type Grain, type Preset } from './dateRange'
import * as api from './watchApi'
import {
  balanceLines, barsByGroup, percentOfEnrolment, reportedTile, timeSeries, total, usageByItem,
  type BalanceLine,
} from './watchData'
import DataTable from '../../ui/DataTable'
import { reportFileName } from '../../ui/tableExport'

const ALL = ''

function Tile({ id, title, value, hint }: { id: string; title: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded border border-slate-200 p-3" data-testid={`tile-${id}`}>
      <p className="text-sm text-slate-600">{title}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      {hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
    </div>
  )
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded border border-slate-200 p-3">
      <h3 className="mb-2 font-semibold">{title}</h3>
      {children}
    </section>
  )
}

export default function WatchPage() {
  const { t } = useTranslation()
  const { access, types } = useAccess()

  // What the user may look at: places beneath a watch.view assignment.
  const visible = useMemo<PlaceRow[]>(() => {
    const grants = access.grants.filter((g) => g.permission === 'watch.view')
    return access.places.filter((p) => grants.some((g) => reaches(g.place_id, p.id, access)))
  }, [access])
  const roots = useMemo(() => {
    const ids = new Set(visible.map((p) => p.id))
    return visible.filter((p) => !p.parent_id || !ids.has(p.parent_id))
  }, [visible])
  const byId = useMemo(() => new Map(access.places.map((p) => [p.id, p])), [access.places])
  const typeLabel = (key: string) => types.find((x) => x.key === key)?.label ?? ''
  const reportingKeys = useMemo(() => new Set(types.filter((x) => x.reports_daily).map((x) => x.key)), [types])

  // The place tree, depth first, for the picker.
  const tree = useMemo(() => {
    const children = new Map<string | null, PlaceRow[]>()
    const ids = new Set(visible.map((p) => p.id))
    for (const p of visible) {
      const key = p.parent_id && ids.has(p.parent_id) ? p.parent_id : null
      children.set(key, [...(children.get(key) ?? []), p])
    }
    const out: { place: PlaceRow; depth: number }[] = []
    const walk = (parent: string | null, depth: number) => {
      for (const p of (children.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name))) {
        out.push({ place: p, depth })
        walk(p.id, depth + 1)
      }
    }
    walk(null, 0)
    return out
  }, [visible])

  const [placeId, setPlaceId] = useState(ALL)
  const [preset, setPreset] = useState<Preset>('month')
  const [range, setRange] = useState<DateRange>(() => presetRange('month'))
  const [grain, setGrain] = useState<Grain>('day')
  const [reporterId, setReporterId] = useState(ALL)

  const scopePlaces = useMemo(() => (placeId ? [placeId] : roots.map((p) => p.id)), [placeId, roots])
  const scopeIds = useMemo(() => {
    const out = new Set<string>()
    for (const p of visible) if (scopePlaces.some((s) => reaches(s, p.id, { ...access, links: [] }))) out.add(p.id)
    return [...out]
  }, [visible, scopePlaces, access])
  const reporters = useMemo(
    () => visible.filter((p) => reportingKeys.has(p.type_key) && scopeIds.includes(p.id))
      .sort((a, b) => a.name.localeCompare(b.name)),
    [visible, reportingKeys, scopeIds],
  )
  const stockPlaces = reporterId && scopeIds.includes(reporterId) ? [reporterId] : scopePlaces
  const today = isoDay(new Date())
  const enabled = scopePlaces.length > 0 && range.from <= range.to
  const rangeKey = [range.from, range.to]

  const name = (id: string) => byId.get(id)?.name ?? ''

  const metric = useQuery({ queryKey: ['watch', 'metric'], queryFn: () => api.readServedMetric(supabase), staleTime: 10 * 60_000 })
  const groups = useQuery({ queryKey: ['watch', 'groups'], queryFn: () => api.readGroupKeys(supabase), staleTime: 10 * 60_000 })
  const topLabel = typeLabel(groups.data?.top ?? '')
  const reporterLabel = typeLabel(groups.data?.reporter ?? '')
  const m = metric.data ?? null
  const on = enabled && m !== null

  const todayScope = { places: scopePlaces, from: today, to: today }
  const rangeScope = { places: scopePlaces, from: range.from, to: range.to }
  const placeKey = scopePlaces.join(',')

  const servedToday = useQuery({ queryKey: ['watch', 'served-today', m, placeKey, today], enabled: on, staleTime: 60_000,
    queryFn: async () => total(await api.countSummary(supabase, m!, todayScope, 'day', 'none')) })
  const pct = useQuery({ queryKey: ['watch', 'pct', m, placeKey, today], enabled: on, staleTime: 60_000,
    queryFn: async () => percentOfEnrolment(await api.countVsTarget(supabase, m!, todayScope)) })
  const reported = useQuery({ queryKey: ['watch', 'reported', placeKey, today], enabled, staleTime: 60_000,
    queryFn: async () => reportedTile(await api.entryCalendar(supabase, todayScope), today) })
  const alerts = useQuery({ queryKey: ['watch', 'alerts', placeId], enabled, staleTime: 30_000,
    queryFn: () => api.openAlertCount(supabase, placeId ? scopeIds : null) })

  const over = useQuery({ queryKey: ['watch', 'over', m, placeKey, ...rangeKey, grain], enabled: on, staleTime: 5 * 60_000,
    queryFn: async () => timeSeries(await api.countSummary(supabase, m!, rangeScope, grain, 'none')) })
  const byTop = useQuery({ queryKey: ['watch', 'top', m, placeKey, ...rangeKey], enabled: on && Boolean(groups.data?.top), staleTime: 5 * 60_000,
    queryFn: async () => barsByGroup(await api.countSummary(supabase, m!, rangeScope, 'year', groups.data!.top!), name) })
  const byReporter = useQuery({ queryKey: ['watch', 'reporter', m, placeKey, ...rangeKey], enabled: on && Boolean(groups.data?.reporter), staleTime: 5 * 60_000,
    queryFn: async () => barsByGroup(await api.countSummary(supabase, m!, rangeScope, 'year', groups.data!.reporter!), name) })
  const items = useQuery({ queryKey: ['watch', 'items'], queryFn: () => api.readItemNames(supabase), staleTime: 10 * 60_000 })
  const itemName = useMemo(() => {
    const names = new Map((items.data ?? []).map((i) => [i.id, i.name]))
    return (id: string) => names.get(id) ?? ''
  }, [items.data])
  const usage = useQuery({ queryKey: ['watch', 'usage', stockPlaces.join(','), ...rangeKey], enabled, staleTime: 5 * 60_000,
    queryFn: () => api.stockUsage(supabase, { places: stockPlaces, from: range.from, to: range.to }) })
  const balances = useQuery({ queryKey: ['watch', 'balances', placeId, reporterId], enabled, staleTime: 60_000,
    queryFn: () => api.readBalances(supabase, reporterId ? [reporterId] : placeId ? scopeIds : null) })

  const pickPreset = (p: Preset) => {
    setPreset(p)
    if (p !== 'custom') {
      setRange(presetRange(p))
      setGrain(defaultGrain(p))
    }
  }
  const custom = (patch: Partial<DateRange>) => {
    setPreset('custom')
    setRange((r) => ({ ...r, ...patch }))
  }

  if (visible.length === 0) return <p className="p-4">{t('layout.nothing')}</p>

  const usageBars = usageByItem(usage.data ?? [], itemName)
  const balanceTable = balanceLines(balances.data ?? [], name, itemName)
  const field = 'rounded border border-slate-300 p-2'
  const dash = (v: ReactNode, q: { isPending: boolean; isError: boolean }) => (q.isError ? t('watch.failed') : q.isPending ? '…' : v)

  return (
    <div className="space-y-4 p-4">
      <h1 className="text-2xl font-semibold">{t('nav.watch')}</h1>

      <form aria-label={t('watch.filters')} className="flex flex-wrap items-end gap-3" onSubmit={(e) => e.preventDefault()}>
        <label className="text-sm">
          <span className="block">{t('watch.place')}</span>
          <select className={field} value={placeId} onChange={(e) => { setPlaceId(e.target.value); setReporterId(ALL) }}>
            <option value={ALL}>{t('watch.allPlaces')}</option>
            {tree.map(({ place, depth }) => (
              <option key={place.id} value={place.id}>
                {'\u00a0\u00a0'.repeat(depth)}{typeLabel(place.type_key)} · {place.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block">{t('watch.period')}</span>
          <select className={field} value={preset} onChange={(e) => pickPreset(e.target.value as Preset)}>
            {PRESETS.map((p) => <option key={p} value={p}>{t(`watch.preset.${p}`)}</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="block">{t('watch.from')}</span>
          <input type="date" className={field} value={range.from} max={range.to} onChange={(e) => e.target.value && custom({ from: e.target.value })} />
        </label>
        <label className="text-sm">
          <span className="block">{t('watch.to')}</span>
          <input type="date" className={field} value={range.to} min={range.from} onChange={(e) => e.target.value && custom({ to: e.target.value })} />
        </label>
        <label className="text-sm">
          <span className="block">{t('watch.grain')}</span>
          <select className={field} value={grain} onChange={(e) => setGrain(e.target.value as Grain)}>
            {GRAINS.map((g) => <option key={g} value={g}>{t(`watch.grains.${g}`)}</option>)}
          </select>
        </label>
      </form>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile id="served" title={t('watch.tiles.served')} value={dash(servedToday.data?.toLocaleString(), servedToday)} />
        <Tile id="percent" title={t('watch.tiles.percent')}
          value={dash(pct.data == null ? t('watch.noTarget') : `${pct.data}%`, pct)} />
        <Tile id="reported" title={t('watch.tiles.reported')}
          value={dash(reported.data ? `${reported.data.entered} / ${reported.data.expected}` : '', reported)} />
        <Tile id="alerts" title={t('watch.tiles.alerts')} value={dash(alerts.data, alerts)} />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title={t('watch.charts.over')}>
          {over.isError ? <p role="alert">{t('watch.failed')}</p> : null}
          {over.data?.length === 0 ? <p className="text-slate-600">{t('watch.empty')}</p> : null}
          <LineChart points={over.data ?? []} label={t('watch.charts.over')} testId="chart-over" />
        </Panel>
        <Panel title={t('watch.charts.byType', { type: topLabel })}>
          {byTop.data?.length === 0 ? <p className="text-slate-600">{t('watch.empty')}</p> : null}
          <BarChart bars={byTop.data ?? []} label={t('watch.charts.byType', { type: topLabel })} testId="chart-top" />
        </Panel>
        <Panel title={t('watch.charts.byType', { type: reporterLabel })}>
          {byReporter.data?.length === 0 ? <p className="text-slate-600">{t('watch.empty')}</p> : null}
          <BarChart bars={byReporter.data ?? []} label={t('watch.charts.byType', { type: reporterLabel })} testId="chart-reporter" />
        </Panel>
        <Panel title={t('watch.charts.usage')}>
          <label className="mb-2 block text-sm">
            <span className="block">{reporterLabel}</span>
            <select className={field} value={reporterId} onChange={(e) => setReporterId(e.target.value)}>
              <option value={ALL}>{t('watch.all')}</option>
              {reporters.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
            </select>
          </label>
          {usage.data && usageBars.length === 0 ? <p className="text-slate-600">{t('watch.empty')}</p> : null}
          <BarChart bars={usageBars} label={t('watch.charts.usage')} testId="chart-usage" />
        </Panel>
      </div>

      <Panel title={t('watch.balances.title')}>
        {balanceTable.length === 0 ? <p className="text-slate-600">{t('watch.empty')}</p> : (
          <DataTable<BalanceLine>
            testId="table-balances"
            fileName={reportFileName(t('watch.balances.title'), today, today)}
            rows={balanceTable}
            rowKey={(r) => `${r.place}|${r.item}`}
            columns={[
              { key: 'place', header: t('watch.balances.place'), kind: 'text', value: (r) => r.place },
              { key: 'item', header: t('watch.balances.item'), kind: 'text', value: (r) => r.item },
              { key: 'qty', header: t('watch.balances.qty'), kind: 'number', right: true, value: (r) => r.qty },
            ]}
          />
        )}
      </Panel>
    </div>
  )
}
