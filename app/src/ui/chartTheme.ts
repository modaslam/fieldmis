// The chart look (docs/05-design.md section 6) as SVG attributes and Tailwind utilities,
// for modules/watch/Charts.tsx and any later chart. Spread the attribute sets
// onto SVG elements: <polyline {...chartTheme.series} points=... />.
// Colours are the tokens' CSS variables, so a client's accent follows.

const v = (token: string) => `var(--color-${token})`

export const chartTheme = {
  /** The tracked series: the accent, a solid 2px line, no area fill. */
  series: { stroke: v('accent'), strokeWidth: 2, fill: 'none', strokeLinejoin: 'round', strokeLinecap: 'round' },
  /** A point on the tracked series. */
  seriesPoint: { r: 3, fill: v('accent') },
  /** What the series is compared with (enrolment, a target): dashed ink-3. */
  comparison: { stroke: v('ink-3'), strokeWidth: 1.5, strokeDasharray: '4 4', fill: 'none' },
  /** A problem point (a missing day, a low value): a hollow red circle. */
  problemPoint: { r: 5, fill: v('paper'), stroke: v('red'), strokeWidth: 1.5 },
  /** The short red label beside a problem point. */
  problemLabel: { fill: v('red'), fontSize: 12 },
  /** Horizontal grid lines. */
  grid: { stroke: v('rule'), strokeWidth: 1 },
  /** The solid baseline under the plot. */
  baseline: { stroke: v('ink'), strokeWidth: 1 },
  /** Axis labels: 12px ink-3. */
  axisText: { fill: v('ink-3'), fontSize: 12 },
  /** Ranked list bars (Tailwind utilities): a thin track, the bar in ink-2, red when low. Square ends. */
  bar: { track: 'h-[3px] bg-rule', fill: 'block h-[3px] bg-ink-2', low: 'block h-[3px] bg-red' },
  /** The legend: line swatches in text, never a box. */
  legend: { series: 'inline-block w-4 border-t-2 border-accent align-middle', comparison: 'inline-block w-4 border-t-[1.5px] border-dashed border-ink-3 align-middle' },
} as const
