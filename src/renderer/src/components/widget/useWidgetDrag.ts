import { useEffect, useRef } from 'react'
import type React from 'react'

export interface UseWidgetDragResult {
  hasMovedRef: React.MutableRefObject<boolean>
  handlePointerDown: (e: React.PointerEvent<HTMLDivElement>) => void
  handlePointerMove: (e: React.PointerEvent<HTMLDivElement>) => void
  handlePointerUp: (e: React.PointerEvent<HTMLDivElement>) => void
}

/**
 * Pointer-based dragging with requestAnimationFrame throttling and bounds synchronization
 * for the floating taskbar pill widget.
 */
export function useWidgetDrag(): UseWidgetDragResult {
  const isDraggingRef = useRef(false)
  const hasMovedRef = useRef(false)
  const dragOriginRef = useRef<{ mouseX: number; mouseY: number; winX: number; winY: number }>({
    mouseX: 0,
    mouseY: 0,
    winX: 0,
    winY: 0
  })
  const pendingPosRef = useRef<{ x: number; y: number } | null>(null)
  const rafIdRef = useRef<number | null>(null)
  const posRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 })

  useEffect(() => {
    window.api.widget
      .getBounds()
      .then((bounds) => {
        if (bounds && typeof bounds.x === 'number' && typeof bounds.y === 'number') {
          posRef.current = { x: bounds.x, y: bounds.y }
        }
      })
      .catch((err) => console.warn('TaskbarWidget: getBounds failed on mount:', err))
  }, [])

  useEffect(() => {
    const cleanup = window.api.widget.onPositionUpdated((pos) => {
      if (!isDraggingRef.current && pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
        posRef.current = pos
      }
    })
    return () => {
      if (typeof cleanup === 'function') cleanup()
    }
  }, [])

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    if ((e.target as HTMLElement)?.closest('button')) return

    isDraggingRef.current = true
    hasMovedRef.current = false
    dragOriginRef.current = {
      mouseX: e.screenX,
      mouseY: e.screenY,
      winX: posRef.current.x,
      winY: posRef.current.y
    }

    window.api.widget
      .getBounds()
      .then((bounds) => {
        if (bounds && typeof bounds.x === 'number' && typeof bounds.y === 'number') {
          if (!isDraggingRef.current) {
            posRef.current = { x: bounds.x, y: bounds.y }
          } else if (!hasMovedRef.current) {
            posRef.current = { x: bounds.x, y: bounds.y }
            dragOriginRef.current.winX = bounds.x
            dragOriginRef.current.winY = bounds.y
          }
        }
      })
      .catch((err) => console.warn('TaskbarWidget: getBounds failed on pointer down:', err))

    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch (err) {
      console.warn('TaskbarWidget: Failed to capture pointer:', err)
    }
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!isDraggingRef.current) return

    const deltaX = e.screenX - dragOriginRef.current.mouseX
    const deltaY = e.screenY - dragOriginRef.current.mouseY

    if (Math.hypot(deltaX, deltaY) > 2) {
      hasMovedRef.current = true
    }

    if (hasMovedRef.current) {
      const targetX = Math.round(dragOriginRef.current.winX + deltaX)
      const targetY = Math.round(dragOriginRef.current.winY + deltaY)
      pendingPosRef.current = { x: targetX, y: targetY }

      if (rafIdRef.current === null) {
        rafIdRef.current = requestAnimationFrame(() => {
          rafIdRef.current = null
          if (pendingPosRef.current) {
            posRef.current = pendingPosRef.current
            window.api.widget.setPosition(pendingPosRef.current)
          }
        })
      }
    }
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!isDraggingRef.current) return
    isDraggingRef.current = false

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }

    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch (err) {
      console.warn('TaskbarWidget: Failed to release pointer capture:', err)
    }

    if (hasMovedRef.current) {
      window.api.widget
        .savePosition()
        .then((saved) => {
          if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
            posRef.current = saved
          }
        })
        .catch((err) => console.warn('TaskbarWidget: savePosition failed:', err))
    }
  }

  return { hasMovedRef, handlePointerDown, handlePointerMove, handlePointerUp }
}
