import { useLayoutEffect, useRef, useState } from 'react'
import type { Point, RankLine, ServedPoint } from './watchData'
import type { Scale } from './chartScale'
import { labelWidth, placeLabel, segmentsOf, type Box, type Spot } from './labelSpot'
import { chartTheme } from '../../ui/chartTheme'
import TotalRow from '../../ui/TotalRow'

/** The width the chart has on screen, so its 12px labels stay 12px on a phone. */
function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(fallback)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => { if (el.clientWidth > 0) setWidth(el.clientWidth) }
    read()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width] as const
}

const TW = 600
const TH = 220
const LEFT = 40
const RIGHT = 8
const TOP = 12
const BOTTOM = 28

/**
 * A line over time in the chart theme (design section 6): the accent series, grid lines in
 * rule, a solid ink baseline, 12px ink-3 axis labels. The scale starts at zero, so there is no note.
 */
export function TrendChart({ points, label, testId }: { points: Point[]; label: string; testId: string }) {
  if (points.length === 0) return null
  const max = Math.max(...points.map((p) => p.y), 1)
  const plotH = TH - TOP - BOTTOM
  const y = (v: number) => TOP + (1 - v / max) * plotH
  const step = points.length > 1 ? (TW - LEFT - RIGHT) / (points.length - 1) : 0
  const xy = points.map((p, i) => [LEFT + i * step, y(p.y)] as const)
  const ticks = [0, max / 2, max]
  return (
    <figure data-testid={testId} className="m-0">
      <svg viewBox={`0 0 ${TW} ${TH}`} role="img" aria-label={label} className="w-full">
        {ticks.map((v) => (
          <g key={v}>
            <line x1={LEFT} x2={TW - RIGHT} y1={y(v)} y2={y(v)} {...(v === 0 ? chartTheme.baseline : chartTheme.grid)} />
            <text x={LEFT - 6} y={y(v) + 4} textAnchor="end" {...chartTheme.axisText}>{Math.round(v)}</text>
          </g>
        ))}
        <polyline points={xy.map(([x, yy]) => `${x},${yy}`).join(' ')} {...chartTheme.series} />
        {xy.map(([x, yy], i) => <circle key={points[i].x} cx={x} cy={yy} {...chartTheme.seriesPoint} />)}
        <text x={LEFT} y={TH - 6} {...chartTheme.axisText}>{points[0].x}</text>
        {points.length > 1 && <text x={TW - RIGHT} y={TH - 6} textAnchor="end" {...chartTheme.axisText}>{points[points.length - 1].x}</text>}
      </svg>
      <ul className="sr-only">{points.map((p) => <li key={p.x}>{p.x}: {p.y}</li>)}</ul>
    </figure>
  )
}

/**
 * The dashboard's one chart (design section 6): served in the accent against its target as a
 * dashed ink-3 line, a period with missing reports as a hollow red circle with a short red label,
 * the latest value written beside its point. The caller picks the scale (chooseScale) and says in
 * the section note where it starts when that is not zero.
 */
export function ServedChart({ points, scale, label, testId, seriesLabel, targetLabel, xLabel, value, missingLabel, pointText }: {
  points: ServedPoint[]
  scale: Scale
  label: string
  testId: string
  seriesLabel: string
  targetLabel: string
  /** The axis label under a period ("16", "14 Dec"). */
  xLabel: (x: string) => string
  /** A number as the place's locale writes it. */
  value: (n: number) => string
  /** The red label by a problem point: "1,755, 1 missing". */
  missingLabel: (p: ServedPoint) => string
  /** One line per period for screen readers. */
  pointText: (p: ServedPoint) => string
}) {
  const [ref, width] = useWidth(760)
  const narrow = width < 560
  const W = Math.max(width, 280)
  const H = narrow ? 220 : 280
  const left = 52
  const right = 16
  const top = 28
  const bottom = 32
  const plotW = W - left - right
  const plotH = H - top - bottom
  const span = scale.max - scale.min || 1
  const y = (v: number) => top + (1 - (v - scale.min) / span) * plotH
  const n = points.length
  const x = (i: number) => (n > 1 ? left + 8 + (i * (plotW - 16)) / (n - 1) : left + plotW / 2)

  // As many axis labels as fit, counting back from the latest so it always shows.
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotW / 44))))
  const showX = (i: number) => (n - 1 - i) % every === 0

  // The dashed comparison, broken where a period has no target.
  const targetRuns: string[] = []
  const runs: (readonly [number, number])[][] = [[]]
  for (let i = 0; i < n; i++) {
    const tv = points[i].target
    if (tv === null) runs.push([])
    else runs[runs.length - 1].push([x(i), y(tv)])
  }
  for (const r of runs) if (r.length > 0) targetRuns.push(r.map((p) => p.join(',')).join(' '))

  // Labels stand where no line, target or other label runs through them.
  const segments = [
    ...segmentsOf(points.map((p, i) => [x(i), y(p.served)] as const)),
    ...runs.flatMap((r) => segmentsOf(r)),
  ]
  const bounds = { x1: left, y1: 4, x2: W, y2: top + plotH - 2 }
  const taken: Box[] = []
  const place = (px: number, py: number, text: string, prefer: 'above' | 'below') => {
    const spot = placeLabel({ px, py, width: labelWidth(text), prefer, segments, taken, bounds })
    taken.push(spot.box)
    return spot
  }
  const last = n > 0 ? points[n - 1] : null
  const lastSpot = last && last.missing === 0 ? place(x(n - 1), y(last.served), value(last.served), 'above') : null

  // A red label for each problem point that has room for one.
  const problems: { key: string; px: number; py: number; text: string | null; spot: Spot | null }[] = []
  for (let i = 0; i < n; i++) {
    const p = points[i]
    if (p.missing === 0) continue
    const px = x(i)
    const py = y(p.served)
    const prev = problems.filter((q) => q.text !== null).at(-1)
    const text = !prev || px - prev.px > 140 ? missingLabel(p) : null
    problems.push({ key: p.x, px, py, text, spot: text ? place(px, py, text, 'below') : null })
  }

  return (
    <figure data-testid={testId} className="m-0">
      <p className="flex gap-5 pt-3 text-13 text-ink-2" aria-hidden="true">
        <span className="flex items-center gap-1.5"><span className={chartTheme.legend.series} />{seriesLabel}</span>
        {targetRuns.length > 0 && <span className="flex items-center gap-1.5"><span className={chartTheme.legend.comparison} />{targetLabel}</span>}
      </p>
      <div ref={ref} className="w-full">
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={label} className="block">
          {scale.ticks.map((v, i) => (
            <g key={v}>
              <line x1={left} x2={W - right} y1={y(v)} y2={y(v)} {...(i === 0 ? chartTheme.baseline : chartTheme.grid)} />
              <text x={left - 8} y={y(v) + 4} textAnchor="end" {...chartTheme.axisText}>{value(v)}</text>
            </g>
          ))}
          {targetRuns.map((pts) => <polyline key={pts} points={pts} {...chartTheme.comparison} />)}
          {n > 1 && <polyline points={points.map((p, i) => `${x(i)},${y(p.served)}`).join(' ')} {...chartTheme.series} strokeWidth={2.5} />}
          {last && lastSpot && (
            <>
              <circle cx={x(n - 1)} cy={y(last.served)} r={4} fill={chartTheme.seriesPoint.fill} />
              <text x={lastSpot.x} y={lastSpot.y} textAnchor={lastSpot.anchor} fontSize={12} fontWeight={600} className="fill-ink">
                {value(last.served)}
              </text>
            </>
          )}
          {problems.map((p) => (
            <g key={p.key} data-testid="chart-missing">
              <circle cx={p.px} cy={p.py} {...chartTheme.problemPoint} r={4} strokeWidth={2} />
              {p.spot && <text x={p.spot.x} y={p.spot.y} textAnchor={p.spot.anchor} {...chartTheme.problemLabel}>{p.text}</text>}
            </g>
          ))}
          {points.map((p, i) => showX(i) && (
            <text key={p.x} x={x(i)} y={H - 10} textAnchor="middle" {...chartTheme.axisText}>{xLabel(p.x)}</text>
          ))}
        </svg>
      </div>
      <ul className="sr-only">{points.map((p) => <li key={p.x}>{pointText(p)}</li>)}</ul>
    </figure>
  )
}

/**
 * Places ranked by their share of the target (design section 6): name, served, share, and a thin
 * bar under each; a place well under the total share in red. Without targets the list ranks by
 * served. The total sits under the double rule.
 */
export function RankedList({ lines, total, label, testId, totalLabel, value, percent, low }: {
  lines: RankLine[]
  total: { served: number; target: number; share: number | null }
  label: string
  testId: string
  totalLabel: string
  value: (n: number) => string
  percent: (n: number) => string
  low: (line: RankLine) => boolean
}) {
  const shares = total.share !== null
  const maxServed = Math.max(1, ...lines.map((l) => l.served))
  return (
    <div>
      <ul aria-label={label} data-testid={testId}>
        {lines.map((l) => {
          const isLow = low(l)
          const width = shares ? Math.min(100, l.share ?? 0) : (100 * l.served) / maxServed
          return (
            <li key={l.id} data-testid="rank-line"
              className="grid grid-cols-[1fr_auto_3rem] items-baseline gap-x-3 gap-y-2 border-b border-rule pt-2.5 pb-3 text-15 text-ink">
              <span className="min-w-0 break-words">{l.label}</span>
              <span data-testid="rank-served" className="text-right text-14 text-ink-2">{value(l.served)}</span>
              <span className={`text-right font-semibold ${isLow ? 'text-red' : 'text-ink'}`}>
                {shares ? (l.share === null ? '' : percent(l.share)) : ''}
              </span>
              <span aria-hidden="true" className={`col-span-full ${chartTheme.bar.track}`}>
                <span className={isLow ? chartTheme.bar.low : chartTheme.bar.fill} style={{ width: `${width}%` }} />
              </span>
            </li>
          )
        })}
      </ul>
      <TotalRow label={totalLabel} note={shares ? value(total.served) : undefined}
        figure={shares ? percent(total.share!) : value(total.served)} data-testid={`${testId}-total`} />
    </div>
  )
}
