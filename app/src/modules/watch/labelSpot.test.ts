import { describe, expect, it } from 'vitest'
import { crosses, labelWidth, placeLabel, segmentsOf } from './labelSpot'

const bounds = { x1: 50, y1: 10, x2: 600, y2: 248 }

describe('labelSpot', () => {
  it('knows a line through a box from one beside it', () => {
    const box = { x1: 10, y1: 10, x2: 20, y2: 20 }
    expect(crosses([0, 15, 30, 15], box)).toBe(true)
    expect(crosses([0, 25, 30, 25], box)).toBe(false)
    expect(crosses([0, 0, 5, 30], box)).toBe(false)
  })

  it('keeps the label of a low day just over the axis off the line that drops to it', () => {
    // The dashboard on 16 December 2026: 584, then 430 with a report missing, then 589.
    const segments = segmentsOf([[444, 113], [492, 226], [540, 109], [588, 117]])
    const s = placeLabel({ px: 492, py: 226, width: labelWidth('430, 1 missing'), prefer: 'below', segments, taken: [], bounds })
    expect(segments.some((l) => crosses(l, s.box))).toBe(false)
    expect(s.box.y2).toBeLessThanOrEqual(bounds.y2)
  })

  it('writes the latest value under its point when the target runs just over it', () => {
    const segments = [...segmentsOf([[540, 58], [588, 62]]), ...segmentsOf([[60, 46], [588, 46]])]
    const s = placeLabel({ px: 588, py: 62, width: labelWidth('253'), prefer: 'above', segments, taken: [], bounds })
    expect(s.y).toBeGreaterThan(62)
  })

  it('does not write one label over another', () => {
    const first = placeLabel({ px: 300, py: 100, width: 40, prefer: 'above', segments: [], taken: [], bounds })
    const second = placeLabel({ px: 310, py: 100, width: 40, prefer: 'above', segments: [], taken: [first.box], bounds })
    expect(second.y).not.toBe(first.y)
  })
})
