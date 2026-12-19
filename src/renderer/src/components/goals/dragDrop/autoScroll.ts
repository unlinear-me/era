const EDGE_THRESHOLD = 55
const MAX_SPEED = 14

/** Scrolls one step when the pointer is near the top or bottom edge. Returns whether it moved. */
function scrollNearEdge(el: HTMLElement, x: number, y: number): boolean {
  const rect = el.getBoundingClientRect()
  if (x < rect.left - 40 || x > rect.right + 40) return false

  const speedFor = (depth: number): number =>
    Math.max(2, Math.round(Math.min(1, Math.max(0, depth / EDGE_THRESHOLD)) * MAX_SPEED))

  if (y <= rect.top + EDGE_THRESHOLD && y >= rect.top - 100) {
    if (el.scrollTop <= 0) return false
    el.scrollTop = Math.max(0, el.scrollTop - speedFor(rect.top + EDGE_THRESHOLD - y))
    return true
  }
  if (y >= rect.bottom - EDGE_THRESHOLD && y <= rect.bottom + 100) {
    const maxScroll = el.scrollHeight - el.clientHeight
    if (el.scrollTop >= maxScroll) return false
    el.scrollTop = Math.min(maxScroll, el.scrollTop + speedFor(y - (rect.bottom - EDGE_THRESHOLD)))
    return true
  }
  return false
}

interface AutoScrollerOptions {
  isActive: () => boolean
  getPointer: () => { x: number; y: number }
  getScrollElement: (x: number, y: number) => HTMLElement | null | undefined
  onScrolled: (x: number, y: number) => void
}

/** Runs an animation-frame loop that scrolls columns while a drag nears their edges. */
export function createAutoScroller({
  isActive,
  getPointer,
  getScrollElement,
  onScrolled
}: AutoScrollerOptions): { start: () => void; stop: () => void } {
  let rafId: number | null = null

  const step = (): void => {
    if (!isActive()) {
      rafId = null
      return
    }
    const { x, y } = getPointer()
    const el = getScrollElement(x, y)
    if (el && scrollNearEdge(el, x, y)) onScrolled(x, y)
    rafId = requestAnimationFrame(step)
  }

  return {
    start: () => {
      if (rafId === null) rafId = requestAnimationFrame(step)
    },
    stop: () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
    }
  }
}
