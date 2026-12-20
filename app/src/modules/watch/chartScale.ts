// Where a chart's value axis starts and ends (docs/05-design.md section 6).
//
// A scale starts at zero unless every value sits in the top half of the range
// from zero to the largest value: then the differences that matter (a missing
// day, a place under its target) would be squashed into a thin band, so the
// axis starts at a round number below the smallest value instead, and the chart's
// note says where it starts.

export interface Scale {
  min: number
  max: number
  step: number
  ticks: number[]
  /** False when the axis starts above zero: the chart must say where it starts. */
  fromZero: boolean
}

const NICE = [1, 2, 2.5, 5, 10]

/** The round step at or above `raw`: 1, 2, 2.5 or 5 times a power of ten. */
export function niceStep(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1
  const power = 10 ** Math.floor(Math.log10(raw))
  const f = raw / power
  return (NICE.find((n) => n >= f - 1e-9) ?? 10) * power
}

function decimals(step: number): number {
  return Math.max(0, Math.ceil(-Math.log10(step)) + 1)
}

function build(min: number, max: number, step: number, fromZero: boolean): Scale {
  const d = decimals(step)
  const ticks: number[] = []
  for (let v = min; v <= max + step / 1000; v += step) ticks.push(Number(v.toFixed(d)))
  return { min: Number(min.toFixed(d)), max: ticks[ticks.length - 1], step, ticks, fromZero }
}

/**
 * The scale for `values` with about `ticks` steps. `whole`: the values are counts,
 * so a step is never less than one.
 */
export function chooseScale(values: number[], opts: { ticks?: number; whole?: boolean } = {}): Scale {
  const count = opts.ticks ?? 4
  const fit = (raw: number) => (opts.whole ? Math.max(1, niceStep(raw)) : niceStep(raw))
  const vs = values.filter((v) => Number.isFinite(v))
  const hi = vs.length > 0 ? Math.max(...vs) : 0
  const lo = vs.length > 0 ? Math.min(...vs) : 0
  if (hi <= 0) return build(0, fit(1), fit(1), true)

  if (lo > hi / 2 && lo < hi) {
    const step = fit((hi - lo) / count)
    const min = Math.floor(lo / step) * step
    if (min > 0) return build(min, Math.ceil(hi / step) * step, step, false)
  }
  const step = fit(hi / count)
  return build(0, Math.ceil(hi / step) * step, step, true)
}
