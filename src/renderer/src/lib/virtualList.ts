/** The rows of a list to render, and the space the rows left out take above and below them. */
export interface VirtualWindow {
  start: number
  end: number
  topSpace: number
  bottomSpace: number
}

/** Where each row starts, from the rows' heights; the last value is the list's whole height. */
export function rowOffsets(heights: number[]): number[] {
  const offsets = [0]
  for (const h of heights) offsets.push(offsets[offsets.length - 1] + h)
  return offsets
}

/** The first row whose bottom lies below `y`. */
function rowAt(offsets: number[], y: number): number {
  let lo = 0
  let hi = offsets.length - 2
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (offsets[mid + 1] <= y) lo = mid + 1
    else hi = mid
  }
  return Math.max(0, lo)
}

/** The rows that show in a viewport of this height scrolled to `scrollTop`, plus `overscan`. */
export function virtualWindow(
  heights: number[],
  scrollTop: number,
  viewportHeight: number,
  overscan: number
): VirtualWindow {
  const count = heights.length
  if (count === 0) return { start: 0, end: 0, topSpace: 0, bottomSpace: 0 }
  const offsets = rowOffsets(heights)
  const first = rowAt(offsets, Math.max(0, scrollTop))
  const last = rowAt(offsets, Math.max(0, scrollTop + viewportHeight))
  const start = Math.max(0, first - overscan)
  const end = Math.min(count, last + 1 + overscan)
  return {
    start,
    end,
    topSpace: offsets[start],
    bottomSpace: offsets[count] - offsets[end]
  }
}
