import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { supabase } from '../../core/supabase'
import { useAccess } from '../../core/AccessContext'
import { reaches, type PlaceRow } from '../../core/access'
import { formatDay, formatDayTitle, formatNumber } from '../../core/placeSettings'
import { RankedList, ServedChart } from './Charts'
import { chooseScale } from './chartScale'
import {
  GRAINS, PRESETS, defaultGrain, isoDay, periodStart, presetRange,
  type DateRange, type Grain, type Preset,
} from './dateRange'
import * as api from './watchApi'
import {
  countedPlaces, isLow, missingByPeriod, percentOfTarget, rankByShare, reportedTile, servedPoints, stockLines,
  targetByPeriod, timeSeries, total, workingDays,
  type ServedPoint, type StockLine,
} from './watchData'
import DataTable from '../../ui/DataTable'
import EmptyState from '../../ui/EmptyState'
import Figure, { FigureStrip } from '../../ui/Figure'
import PageHeader from '../../ui/PageHeader'
import Section from '../../ui/Section'
import Select from '../../ui/Select'
import StatusDot from '../../ui/StatusDot'
import TextField from '../../ui/TextField'
import { reportFileName } from '../../ui/tableExport'

const ALL = ''
const ALERTS_SHOWN = 5

const utcDate = (day: string) => new Date(`${day}T00:00:00Z`)

/** The screen's title: the period itself (design section 3), such as "December 2026". */
function periodTitle(preset: Preset, range: DateRange, lang: string): string {
  if (preset === 'month') {
    return new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(utcDate(range.from))
  }
  if (preset === 'year') return range.from.slice(0, 4)
  if (range.from === range.to) return formatDayTitle(range.from, lang)
  const opts: Intl.DateTimeFormatOptions = preset === 'quarter'
    ? { month: 'long', year: 'numeric', timeZone: 'UTC' }
    : { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }
  return new Intl.DateTimeFormat(lang, opts).formatRange(utcDate(range.from), utcDate(range.to))
}

/** Whole days between a moment and now, for "2 days ago". */
function daysAgo(at: string, now: Date): number {
  const then = new Date(at)
  const a = Date.UTC(then.getFullYear(), then.getMonth(), then.getDate())
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.max(0, Math.round((b - a) / 86_400_000))
}

export default function WatchPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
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

  const scopePlaces = useMemo(() => (placeId ? [placeId] : roots.map((p) => p.id)), [placeId, roots])
  const scopeIds = useMemo(() => {
    const out = new Set<string>()
    for (const p of visible) if (scopePlaces.some((s) => reaches(s, p.id, { ...access, links: [] }))) out.add(p.id)
    return [...out]
  }, [visible, scopePlaces, access])
  const today = isoDay(new Date())
  const enabled = scopePlaces.length > 0 && range.from <= range.to
  const rangeKey = [range.from, range.to]

  const name = (id: string) => byId.get(id)?.name ?? ''

  const metric = useQuery({ queryKey: ['watch', 'metric'], queryFn: () => api.readServedMetric(supabase), staleTime: 10 * 60_000 })
  const groups = useQuery({ queryKey: ['watch', 'groups'], queryFn: () => api.readGroupKeys(supabase), staleTime: 10 * 60_000 })
  const topLabel = typeLabel(groups.data?.top ?? '')
  const m = metric.data ?? null
  const on = enabled && m !== null

  const todayScope = { places: scopePlaces, from: today, to: today }
  const rangeScope = { places: scopePlaces, from: range.from, to: range.to }
  const placeKey = scopePlaces.join(',')
  const alertPlaces = placeId ? scopeIds : null

  const servedToday = useQuery({ queryKey: ['watch', 'served-today', m, placeKey, today], enabled: on, staleTime: 60_000,
    queryFn: async () => total(await api.countSummary(supabase, m!, todayScope, 'day', 'none')) })
  const targetToday = useQuery({ queryKey: ['watch', 'target-today', m, placeKey, today], enabled: on, staleTime: 60_000,
    queryFn: async () => rankByShare(await api.countVsTarget(supabase, m!, todayScope), name).total })
  const reported = useQuery({ queryKey: ['watch', 'reported', placeKey, today], enabled, staleTime: 60_000,
    queryFn: async () => reportedTile(await api.entryCalendar(supabase, todayScope), today) })
  const alertCount = useQuery({ queryKey: ['watch', 'alerts', placeId], enabled, staleTime: 30_000,
    queryFn: () => api.openAlertCount(supabase, alertPlaces) })
  const missingAlerts = useQuery({ queryKey: ['watch', 'alerts-missing', placeId], enabled, staleTime: 30_000,
    queryFn: () => api.openAlertCount(supabase, alertPlaces, 'missing_entry') })
  const alertList = useQuery({ queryKey: ['watch', 'alert-list', placeId], enabled, staleTime: 30_000,
    queryFn: () => api.openAlerts(supabase, alertPlaces, ALERTS_SHOWN) })

  const over = useQuery({ queryKey: ['watch', 'over', m, placeKey, ...rangeKey, grain], enabled: on, staleTime: 5 * 60_000,
    queryFn: async () => timeSeries(await api.countSummary(supabase, m!, rangeScope, grain, 'none')) })
  const calendar = useQuery({ queryKey: ['watch', 'calendar', placeKey, ...rangeKey], enabled, staleTime: 5 * 60_000,
    queryFn: () => api.entryCalendar(supabase, rangeScope) })
  const rangeTarget = useQuery({ queryKey: ['watch', 'target', m, placeKey, ...rangeKey], enabled: on, staleTime: 5 * 60_000,
    queryFn: () => api.countVsTarget(supabase, m!, rangeScope) })

  // Missing reports per period, for the red points on the chart.
  const missing = useMemo(() => missingByPeriod(calendar.data ?? [], (d) => periodStart(d, grain)), [calendar.data, grain])
  // The targets of the places counted in the range, for the dashed comparison line.
  const counted = useMemo(() => countedPlaces(rangeTarget.data ?? []).sort(), [rangeTarget.data])
  const spans = useQuery({ queryKey: ['watch', 'target-spans', m, counted.join(',')], enabled: on && rangeTarget.isSuccess,
    staleTime: 5 * 60_000, queryFn: () => api.readTargets(supabase, m!, counted) })
  const targets = useMemo(
    () => targetByPeriod(spans.data ?? [], workingDays(calendar.data ?? []), (d) => periodStart(d, grain)),
    [spans.data, calendar.data, grain],
  )

  const balances = useQuery({ queryKey: ['watch', 'balances', placeId], enabled, staleTime: 60_000,
    queryFn: () => api.readBalances(supabase, placeId ? scopeIds : null) })
  const usage = useQuery({ queryKey: ['watch', 'usage', placeKey, ...rangeKey], enabled, staleTime: 5 * 60_000,
    queryFn: () => api.stockUsage(supabase, rangeScope) })
  const items = useQuery({ queryKey: ['watch', 'items'], queryFn: () => api.readItemNames(supabase), staleTime: 10 * 60_000 })
  const units = useQuery({ queryKey: ['watch', 'units'], queryFn: () => api.readUnits(supabase), staleTime: 10 * 60_000 })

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

  if (visible.length === 0) return <p className="px-4 py-4 text-16 text-ink-2 md:px-8">{t('layout.nothing')}</p>

  const num = (n: number) => formatNumber(n, lang)
  const pct = (n: number) => formatNumber(n / 100, lang, { style: 'percent', maximumFractionDigits: 0 })
  const dash = (v: ReactNode, q: { isPending: boolean; isError: boolean }) => (q.isError ? t('watch.failed') : q.isPending ? '…' : v)

  const itemInfo = new Map((items.data ?? []).map((i) => [i.id, i]))
  const unitLabel = new Map((units.data ?? []).map((u) => [u.code, u.label]))
  const stock = stockLines(balances.data ?? [], usage.data ?? [], name, (id) => itemInfo.get(id)?.name ?? '',
    (id) => { const code = itemInfo.get(id)?.uom_code ?? ''; return unitLabel.get(code) ?? code })

  const ranked = rankByShare(rangeTarget.data ?? [], name)
  const periodShare = rangeTarget.data ? percentOfTarget(rangeTarget.data) : null
  const points = servedPoints(over.data ?? [], targets, missing)
  const scale = chooseScale(points.flatMap((p) => (p.target === null ? [p.served] : [p.served, p.target])), { whole: true })
  const loaded = over.isSuccess && calendar.isSuccess
  // Nothing served at all: the calendar alone marks every working day missing (also before the
  // places existed), which would draw a line of zeros, so the range counts as empty.
  const empty = over.isSuccess && (over.data ?? []).length === 0

  const dayFmt = new Intl.DateTimeFormat(lang, {
    ...(grain === 'month' ? { month: 'short' } : grain === 'year' ? { year: 'numeric' } : { day: 'numeric' }),
    ...((grain === 'week' || (grain === 'day' && range.from.slice(0, 7) !== range.to.slice(0, 7))) ? { month: 'short' } : {}),
    timeZone: 'UTC',
  })
  const xLabel = (x: string) => (grain === 'quarter'
    ? t('watch.quarter', { n: Math.floor(Number(x.slice(5, 7)) / 3) + 1, year: x.slice(0, 4) })
    : dayFmt.format(utcDate(x)))
  const pointText = (p: ServedPoint) => [
    `${xLabel(p.x)}: ${num(p.served)}`,
    p.target === null ? '' : t('watch.chart.ofTarget', { n: num(p.target) }),
    p.missing > 0 ? t('watch.chart.missing', { count: p.missing }) : '',
  ].filter(Boolean).join(', ')

  const reportedText = reported.data ? t('watch.fig.ofCount', { n: reported.data.entered, of: reported.data.expected }) : ''
  const missingToday = reported.data ? reported.data.expected - reported.data.entered : 0
  const chartNote = [
    t('watch.chart.range', { from: formatDay(range.from, lang), to: formatDay(range.to, lang) }),
    scale.fromZero ? '' : t('watch.chart.startsAt', { n: num(scale.min) }),
  ].filter(Boolean).join(', ')

  const filters = (
    <form aria-label={t('watch.filters')} onSubmit={(e) => e.preventDefault()}
      className="grid w-full grid-cols-2 gap-2 md:flex md:w-auto md:flex-wrap md:justify-end">
      <Select label={t('watch.place')} hideLabel dense className="col-span-2 md:min-w-44" value={placeId}
        onChange={(e) => setPlaceId(e.target.value)}>
        <option value={ALL}>{t('watch.allPlaces')}</option>
        {tree.map(({ place, depth }) => (
          <option key={place.id} value={place.id}>
            {'\u00a0\u00a0'.repeat(depth)}{typeLabel(place.type_key)} · {place.name}
          </option>
        ))}
      </Select>
      <Select label={t('watch.period')} hideLabel dense value={preset} onChange={(e) => pickPreset(e.target.value as Preset)}>
        {PRESETS.map((p) => <option key={p} value={p}>{t(`watch.preset.${p}`)}</option>)}
      </Select>
      <Select label={t('watch.grain')} hideLabel dense value={grain} onChange={(e) => setGrain(e.target.value as Grain)}>
        {GRAINS.map((g) => <option key={g} value={g}>{t(`watch.grains.${g}`)}</option>)}
      </Select>
      {preset === 'custom' && (
        <>
          <TextField label={t('watch.from')} hideLabel dense type="date" value={range.from} max={range.to}
            onChange={(e) => e.target.value && custom({ from: e.target.value })} />
          <TextField label={t('watch.to')} hideLabel dense type="date" value={range.to} min={range.from}
            onChange={(e) => e.target.value && custom({ to: e.target.value })} />
        </>
      )}
    </form>
  )

  // How many reporting and top counted places the scope holds, as "<type label>: 4"; the words are data.
  const counts = [groups.data?.reporter, groups.data?.top].flatMap((key) => {
    if (!key) return []
    const n = scopeIds.filter((id) => byId.get(id)?.type_key === key).length
    return n > 0 ? [t('watch.count', { type: typeLabel(key), n: num(n) })] : []
  })

  const failed = <p role="alert" className="py-4 text-15 text-red">{t('watch.failed')}</p>

  return (
    <div className="px-4 pb-10 md:px-8">
      <PageHeader title={periodTitle(preset, range, lang)}
        subtitle={[placeId ? name(placeId) : t('watch.allPlaces'), ...counts].join(' · ')}
        actions={filters} />

      <FigureStrip>
        <div data-testid="tile-served">
          <Figure large label={t('watch.tiles.served')} value={dash(servedToday.data === undefined ? '' : num(servedToday.data), servedToday)}
            compare={reported.data?.expected === 0 ? t('watch.fig.notWorking')
              : targetToday.data && targetToday.data.target > 0 ? t('watch.fig.ofTarget', { n: num(targetToday.data.target) }) : undefined} />
        </div>
        <div data-testid="tile-percent">
          <Figure label={t('watch.tiles.percent')}
            value={dash(targetToday.data?.share == null ? <span aria-label={t('watch.noTarget')}>–</span> : pct(targetToday.data.share), targetToday)}
            compare={periodShare === null ? t('watch.noTarget') : t('watch.fig.periodShare', { p: pct(periodShare) })} />
        </div>
        <div data-testid="tile-reported">
          <Figure label={t('watch.tiles.reported')} value={dash(reportedText, reported)}
            compare={missingToday > 0 ? t('watch.chart.missing', { count: missingToday }) : undefined} bad={missingToday > 0} />
        </div>
        <div data-testid="tile-alerts">
          <Figure label={t('watch.tiles.alerts')} value={dash(alertCount.data === undefined ? '' : num(alertCount.data), alertCount)}
            compare={missingAlerts.data ? t('watch.fig.missingDays', { count: missingAlerts.data }) : undefined} bad={Boolean(missingAlerts.data)} />
        </div>
      </FigureStrip>

      {empty ? (
        <Section title={t('watch.charts.over')} className="mt-8">
          <EmptyState action={preset === 'month' ? undefined : { label: t('watch.showMonth'), onClick: () => pickPreset('month') }}>
            {t('watch.empty')}
          </EmptyState>
        </Section>
      ) : (
        <div className="mt-8 grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Section title={t('watch.charts.over')} note={chartNote} className="min-w-0">
            {over.isError || calendar.isError ? failed : null}
            {loaded ? (
              <ServedChart points={points} scale={scale} label={t('watch.charts.over')} testId="chart-over"
                seriesLabel={t('watch.legend.served')} targetLabel={t('watch.legend.target')}
                xLabel={xLabel} value={num} pointText={pointText}
                missingLabel={(p) => t('watch.chart.problem', { n: num(p.served), count: p.missing })} />
            ) : <p className="py-4 text-15 text-ink-2">…</p>}
          </Section>
          <Section title={t('watch.rank.title', { type: topLabel.toLocaleLowerCase(lang) })}
            note={ranked.total.share === null ? t('watch.rank.servedOnly') : t('watch.rank.note')}>
            {rangeTarget.isError ? failed : null}
            {rangeTarget.isSuccess ? (
              ranked.lines.length === 0 ? <EmptyState>{t('watch.empty')}</EmptyState> : (
                <RankedList lines={ranked.lines} total={ranked.total} testId="chart-top"
                  label={t('watch.rank.title', { type: topLabel.toLocaleLowerCase(lang) })}
                  totalLabel={t('watch.rank.total')} value={num} percent={pct}
                  low={(l) => isLow(l, ranked.total.share)} />
              )
            ) : <p className="py-4 text-15 text-ink-2">…</p>}
          </Section>
        </div>
      )}

      <div className="mt-9 grid gap-x-10 gap-y-8 lg:grid-cols-2">
        <Section title={t('watch.alerts.title')} note={alertCount.data === undefined ? undefined : num(alertCount.data)}
          className="lg:order-2">
          {alertList.isError ? failed : null}
          {alertList.data && alertList.data.length === 0 ? <p className="py-4 text-15 text-ink-2">{t('watch.alerts.none')}</p> : null}
          <ul data-testid="dashboard-alerts">
            {(alertList.data ?? []).map((a) => (
              <li key={a.id} className="grid min-h-12 grid-cols-[8px_1fr_auto] items-baseline gap-3 border-b border-rule py-3 text-15">
                <span className="self-center"><StatusDot tone={a.kind === 'missing_entry' ? 'red' : 'amber'} /></span>
                <div className="min-w-0">
                  <p className="text-ink">{t(`alert.${a.kind}`)}</p>
                  <p className="text-13 text-ink-2">{[name(a.place_id), a.day ? formatDayTitle(a.day, lang) : ''].filter(Boolean).join(', ')}</p>
                </div>
                <time dateTime={a.created_at} className="text-13 text-ink-3">
                  {new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-daysAgo(a.created_at, new Date()), 'day')}
                </time>
              </li>
            ))}
          </ul>
        </Section>

        <Section title={t('watch.balances.title')} className="min-w-0 lg:order-1">
          {balances.isError || usage.isError ? failed : null}
          {balances.isSuccess && usage.isSuccess && stock.length === 0 ? <p className="py-4 text-15 text-ink-2">{t('watch.empty')}</p> : null}
          {stock.length > 0 && (
            <div className="pt-3">
              <DataTable<StockLine>
                testId="table-balances"
                fileName={reportFileName(t('watch.balances.title'), range.from, range.to)}
                rows={stock}
                rowKey={(r) => r.key}
                columns={[
                  { key: 'place', header: t('watch.balances.place'), kind: 'text', value: (r) => r.place },
                  { key: 'item', header: t('watch.balances.item'), kind: 'text', value: (r) => r.item },
                  { key: 'qty', header: t('watch.balances.qty'), kind: 'number', right: true, value: (r) => r.qty,
                    render: (r) => <span className={r.qty < 0 ? 'text-red' : undefined}>{num(r.qty)}</span> },
                  { key: 'unit', header: t('watch.balances.unit'), kind: 'text', unit: true, value: (r) => r.unit },
                  { key: 'used', header: t('watch.balances.used'), kind: 'number', right: true, value: (r) => r.used, render: (r) => num(r.used) },
                ]}
              />
            </div>
          )}
        </Section>
      </div>
    </div>
  )
}
