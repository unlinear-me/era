import { describe, expect, it } from 'vitest'
import { rowOffsets, virtualWindow } from '../../src/renderer/src/lib/virtualList'

describe('virtual list', () => {
  it('finds the rows in view by their real heights', () => {
    // Tall cards first: a fixed row height would think row 5 is in view at 400 px
    const heights = [200, 200, 200, 80, 80, 80, 80, 80]
    const w = virtualWindow(heights, 400, 100, 0)
    expect([w.start, w.end]).toEqual([2, 3])
    expect(w.topSpace).toBe(400)
    expect(
      w.topSpace + heights.slice(w.start, w.end).reduce((a, b) => a + b, 0) + w.bottomSpace
    ).toBe(rowOffsets(heights)[heights.length])
  })

  it('adds overscan within the list', () => {
    const heights = Array(30).fill(50)
    expect(virtualWindow(heights, 0, 100, 6)).toMatchObject({ start: 0, end: 9, topSpace: 0 })
    const end = virtualWindow(heights, 1400, 100, 6)
    expect(end).toMatchObject({ end: 30, bottomSpace: 0 })
  })

  it('handles an empty list', () => {
    expect(virtualWindow([], 0, 100, 6)).toEqual({ start: 0, end: 0, topSpace: 0, bottomSpace: 0 })
  })
})
