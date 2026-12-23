// Where a chart label can stand beside its point without a line running through it.

export type Anchor = 'start' | 'middle' | 'end'
export interface Box { x1: number; y1: number; x2: number; y2: number }
export type Segment = readonly [x1: number, y1: number, x2: number, y2: number]
/** `x` and `y` are the SVG text position: the anchor point on the baseline. */
export interface Spot { x: number; y: number; anchor: Anchor; box: Box }

const PAD = 2

/** The width a 12px label takes, a little generous. */
export const labelWidth = (text: string) => text.length * 6.8

/** The lines between consecutive points. */
export function segmentsOf(points: readonly (readonly [number, number])[]): Segment[] {
  return points.slice(1).map(([x, y], i) => [points[i][0], points[i][1], x, y] as const)
}

/** Whether any part of the segment lies inside the box (Liang-Barsky clipping). */
export function crosses([x1, y1, x2, y2]: Segment, b: Box): boolean {
  const dx = x2 - x1
  const dy = y2 - y1
  let from = 0
  let to = 1
  for (const [p, q] of [[-dx, x1 - b.x1], [dx, b.x2 - x1], [-dy, y1 - b.y1], [dy, b.y2 - y1]]) {
    if (p === 0) {
      if (q < 0) return false
    } else if (p < 0) from = Math.max(from, q / p)
    else to = Math.min(to, q / p)
  }
  return from <= to
}

const overlaps = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2

function spot(x: number, y: number, anchor: Anchor, width: number): Spot {
  const x1 = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2
  return { x, y, anchor, box: { x1: x1 - PAD, y1: y - 10 - PAD, x2: x1 + width + PAD, y2: y + 2 + PAD } }
}

/**
 * The first clear place for a label by the point (px, py), inside `bounds`: under or over the
 * point as `prefer` says, then the other, then beside it. When no place is clear, the one with
 * the fewest lines through it.
 */
export function placeLabel({ px, py, width, prefer, segments, taken, bounds }: {
  px: number
  py: number
  width: number
  prefer: 'above' | 'below'
  segments: readonly Segment[]
  taken: readonly Box[]
  bounds: Box
}): Spot {
  const row = (y: number) => [spot(px, y, 'middle', width), spot(px + 4, y, 'end', width), spot(px - 4, y, 'start', width)]
  const above = row(py - 12)
  const below = row(py + 20)
  const beside = [spot(px + 10, py + 4, 'start', width), spot(px - 10, py + 4, 'end', width)]
  const spots = [...(prefer === 'above' ? [...above, ...below] : [...below, ...above]), ...beside]
  const inside = spots.filter(({ box }) =>
    box.x1 >= bounds.x1 && box.x2 <= bounds.x2 && box.y1 >= bounds.y1 && box.y2 <= bounds.y2)
  const hits = ({ box }: Spot) =>
    segments.filter((s) => crosses(s, box)).length + 10 * taken.filter((b) => overlaps(b, box)).length
  const from = inside.length > 0 ? inside : spots
  return from.reduce((best, s) => (hits(s) < hits(best) ? s : best))
}
