import type { Bar, Point } from './watchData'
import { chartTheme } from '../../ui/chartTheme'

const W = 600
const H = 180
const PAD = 24

/** A line over time. Plain SVG; the values are also listed for screen readers. */
export function LineChart({ points, label, testId }: { points: Point[]; label: string; testId: string }) {
  if (points.length === 0) return null
  const max = Math.max(...points.map((p) => p.y), 1)
  const step = points.length > 1 ? (W - 2 * PAD) / (points.length - 1) : 0
  const xy = points.map((p, i) => [PAD + i * step, H - PAD - (p.y / max) * (H - 2 * PAD)] as const)
  return (
    <figure data-testid={testId}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="w-full text-sky-700">
        <line x1={PAD} y1={H - PAD} x2={W - PAD} y2={H - PAD} stroke="currentColor" strokeOpacity="0.25" />
        <polyline points={xy.map(([x, y]) => `${x},${y}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="2" />
        {xy.map(([x, y], i) => <circle key={points[i].x} cx={x} cy={y} r="3" fill="currentColor" />)}
        <text x={PAD} y={H - 6} fontSize="11" fill="currentColor">{points[0].x}</text>
        <text x={W - PAD} y={H - 6} fontSize="11" fill="currentColor" textAnchor="end">{points[points.length - 1].x}</text>
        <text x={PAD} y={12} fontSize="11" fill="currentColor">{max}</text>
      </svg>
      <ul className="sr-only">{points.map((p) => <li key={p.x}>{p.x}: {p.y}</li>)}</ul>
    </figure>
  )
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

/** Horizontal bars, largest first. */
export function BarChart({ bars, label, testId }: { bars: Bar[]; label: string; testId: string }) {
  if (bars.length === 0) return null
  const max = Math.max(...bars.map((b) => b.value), 1)
  return (
    <ul aria-label={label} data-testid={testId} className="space-y-1">
      {bars.map((b) => (
        <li key={b.id} className="grid grid-cols-[8rem_1fr_4rem] items-center gap-2 text-sm">
          <span className="truncate">{b.label}</span>
          <span className="h-4 rounded bg-slate-100">
            <span className="block h-4 rounded bg-sky-600" style={{ width: `${(100 * b.value) / max}%` }} />
          </span>
          <span className="text-right tabular-nums">{Math.round(b.value * 100) / 100}</span>
        </li>
      ))}
    </ul>
  )
}
