import { useCallback, useEffect, useRef, useState } from 'react'
import { type Task, DEFAULT_SORT_ORDER } from '@shared/types/task'
import type { ColumnId, DragState, HoverTarget, GroupHoverTarget, SortOption } from '../types'
import { COLUMNS, DRAG_THRESHOLD } from '../types'
import { createAutoScroller } from '../dragDrop/autoScroll'
import { commitDrop, type DropContext } from '../dragDrop/commitDrop'
import {
  ColumnCardCache,
  isSameGroupHoverTarget,
  isSameHoverTarget,
  resolveCardHover,
  resolveGroupHover
} from '../dragDrop/hoverTargets'

export interface UseGoalsDragDropProps {
  dailyGoals: Task[]
  processedGoalsByColumn: Record<ColumnId, Task[]>
  groupByTag: boolean
  selectedGoalIds: Set<string>
  setSelectedGoalIds: React.Dispatch<React.SetStateAction<Set<string>>>
  toggleSelectGoal: (goalId: string, isShift: boolean, isSpace: boolean) => void
  updateMultipleGoals: (goals: Task[]) => Promise<void>
  moveWholeGroup: (goals: Task[], newStatus: Task['status']) => Promise<void>
  setSortOption: (opt: SortOption) => void
  interceptAmbiguity?: DropContext['interceptAmbiguity']
}

export interface UseGoalsDragDropReturn {
  drag: DragState | null
  hoverColumn: ColumnId | null
  hoverTarget: HoverTarget | null
  hoverGroupTarget: GroupHoverTarget | null
  registerColumn: (column: ColumnId) => (el: HTMLElement | null) => void
  isValidTarget: (col: ColumnId) => boolean
  isHovering: (col: ColumnId) => boolean
  onPointerDownCard: (e: React.PointerEvent, goal: Task, sourceCol: ColumnId) => void
  onPointerDownGroup: (
    e: React.PointerEvent,
    groupTag: string,
    groupGoals: Task[],
    sourceCol: ColumnId,
    color?: string,
    isUntagged?: boolean
  ) => void
  longPressTriggeredRef: React.MutableRefObject<boolean>
  didDragOccurRef: React.MutableRefObject<boolean>
  announcement: string | null
}

export function useGoalsDragDrop({
  dailyGoals,
  processedGoalsByColumn,
  groupByTag,
  selectedGoalIds,
  setSelectedGoalIds,
  toggleSelectGoal,
  updateMultipleGoals,
  moveWholeGroup,
  setSortOption,
  interceptAmbiguity
}: UseGoalsDragDropProps): UseGoalsDragDropReturn {
  const [drag, setDrag] = useState<DragState | null>(null)
  const [hoverColumn, setHoverColumn] = useState<ColumnId | null>(null)
  const [hoverTarget, setHoverTarget] = useState<HoverTarget | null>(null)
  const [hoverGroupTarget, setHoverGroupTarget] = useState<GroupHoverTarget | null>(null)
  const [announcement, setAnnouncement] = useState<string | null>(null)

  const dragRef = useRef<DragState | null>(null)
  const hoverColumnRef = useRef<ColumnId | null>(null)
  const hoverTargetRef = useRef<HoverTarget | null>(null)
  const hoverGroupTargetRef = useRef<GroupHoverTarget | null>(null)
  const columnRefs = useRef<Map<ColumnId, HTMLElement>>(new Map())

  const updateHoverTarget = useCallback((target: HoverTarget | null): void => {
    if (!isSameHoverTarget(hoverTargetRef.current, target)) {
      hoverTargetRef.current = target
      setHoverTarget(target)
    }
  }, [])

  const updateHoverColumn = useCallback((col: ColumnId | null): void => {
    if (hoverColumnRef.current !== col) {
      hoverColumnRef.current = col
      setHoverColumn(col)
      if (col) {
        const colTitle = COLUMNS.find((c) => c.id === col)?.label || col
        setAnnouncement(`Hovering over ${colTitle} column`)
      }
    }
  }, [])

  const updateHoverGroupTarget = useCallback((target: GroupHoverTarget | null): void => {
    if (!isSameGroupHoverTarget(hoverGroupTargetRef.current, target)) {
      hoverGroupTargetRef.current = target
      setHoverGroupTarget(target)
    }
  }, [])

  const dailyGoalsRef = useRef(dailyGoals)
  useEffect(() => {
    dailyGoalsRef.current = dailyGoals
  }, [dailyGoals])

  const processedGoalsRef = useRef(processedGoalsByColumn)
  useEffect(() => {
    processedGoalsRef.current = processedGoalsByColumn
  }, [processedGoalsByColumn])

  const getFullGoalsForColumn = useCallback((col: ColumnId, excludeIds?: string[]): Task[] => {
    const targetStatus = COLUMNS.find((c) => c.id === col)?.status || 'planned'
    const goals = dailyGoalsRef.current.filter(
      (g) => g.status === targetStatus && (!excludeIds || !excludeIds.includes(g.id))
    )
    goals.sort((a, b) => {
      const orderA = typeof a.sortOrder === 'number' ? a.sortOrder : DEFAULT_SORT_ORDER
      const orderB = typeof b.sortOrder === 'number' ? b.sortOrder : DEFAULT_SORT_ORDER
      if (orderA !== orderB) return orderA - orderB
      return a.createdAt.localeCompare(b.createdAt)
    })
    return goals
  }, [])

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressTriggeredRef = useRef<boolean>(false)
  const didDragOccurRef = useRef<boolean>(false)
  const cachedColumnRectsRef = useRef<Map<ColumnId, DOMRect>>(new Map())
  const isRebalancingRef = useRef<boolean>(false)
  const isDropProcessingRef = useRef<boolean>(false)

  const applyLocalUpdates = useCallback((updatedGoals: Task[]): void => {
    if (!updatedGoals || updatedGoals.length === 0) return
    const updatedMap = new Map(updatedGoals.map((g) => [g.id, g]))
    dailyGoalsRef.current = dailyGoalsRef.current.map((g) => updatedMap.get(g.id) || g)
  }, [])

  const updateCachedColumnRects = useCallback((): void => {
    const map = new Map<ColumnId, DOMRect>()
    for (const [id, el] of columnRefs.current) {
      if (el) {
        map.set(id, el.getBoundingClientRect())
      }
    }
    cachedColumnRectsRef.current = map
  }, [])

  const detectColumn = useCallback(
    (x: number, y: number): ColumnId | null => {
      if (cachedColumnRectsRef.current.size === 0) {
        updateCachedColumnRects()
      }
      const rects = cachedColumnRectsRef.current
      for (const [id, rect] of rects) {
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
          return id
        }
      }
      for (const [id, rect] of rects) {
        if (x >= rect.left && x <= rect.right && y >= rect.top - 120 && y <= rect.bottom + 120) {
          return id
        }
      }
      return null
    },
    [updateCachedColumnRects]
  )

  const registerColumn = useCallback((column: ColumnId) => {
    return (el: HTMLElement | null): void => {
      if (el) columnRefs.current.set(column, el)
      else columnRefs.current.delete(column)
    }
  }, [])

  const isValidTarget = (col: ColumnId): boolean => Boolean(drag?.active && col !== drag.sourceCol)
  const isHovering = (col: ColumnId): boolean => hoverColumn === col && isValidTarget(col)

  const onPointerDownCard = useCallback(
    (e: React.PointerEvent, goal: Task, sourceCol: ColumnId) => {
      if (isRebalancingRef.current || isDropProcessingRef.current) return
      if (e.button !== 0) return
      if (
        (e.target as HTMLElement).closest('button') ||
        (e.target as HTMLElement).closest('input') ||
        (e.target as HTMLElement).closest('.select-text')
      )
        return

      if (e.shiftKey) {
        e.preventDefault()
        toggleSelectGoal(goal.id, true, true)
        return
      }

      try {
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      } catch (err) {
        console.warn('useGoalsDragDrop: Failed to set pointer capture on goal:', err)
      }

      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current)
        longPressTimerRef.current = null
      }
      longPressTriggeredRef.current = false
      if (selectedGoalIds.size === 0 && e.pointerType === 'touch') {
        longPressTimerRef.current = setTimeout(() => {
          longPressTriggeredRef.current = true
          toggleSelectGoal(goal.id, false, true)
        }, 500)
      }

      const isMulti = selectedGoalIds.has(goal.id) && selectedGoalIds.size > 1

      const state: DragState = {
        type: isMulti ? 'multi' : 'card',
        payload: {
          id: goal.id,
          title: goal.title,
          groupTag: goal.groupTag,
          groupColor: goal.groupColor,
          count: isMulti ? selectedGoalIds.size : 1,
          sourceGoalIds: isMulti ? Array.from(selectedGoalIds) : [goal.id]
        },
        sourceCol,
        originX: e.clientX,
        originY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        active: false
      }
      dragRef.current = state
      setDrag(state)
    },
    [selectedGoalIds, toggleSelectGoal]
  )

  const onPointerDownGroup = useCallback(
    (
      e: React.PointerEvent,
      groupTag: string,
      groupGoals: Task[],
      sourceCol: ColumnId,
      color?: string,
      isUntagged = false
    ) => {
      if (isRebalancingRef.current || isDropProcessingRef.current) return
      if (e.button !== 0) return
      if (
        (e.target as HTMLElement).closest('button') ||
        (e.target as HTMLElement).closest('input') ||
        (e.target as HTMLElement).closest('.select-text')
      )
        return
      try {
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      } catch (err) {
        console.warn('useGoalsDragDrop: Failed to set pointer capture on group:', err)
      }

      const state: DragState = {
        type: 'group',
        payload: {
          id: groupTag,
          title: groupTag,
          groupTag,
          groupColor: color,
          count: groupGoals.length,
          sourceGoalIds: groupGoals.map((g) => g.id),
          isUntagged
        },
        sourceCol,
        originX: e.clientX,
        originY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        active: false
      }
      dragRef.current = state
      setDrag(state)
    },
    []
  )

  const isDragging = Boolean(drag)

  useEffect(() => {
    if (!isDragging || !drag) return

    let rafId: number | null = null
    let latestMoveEvent: PointerEvent | null = null
    const lastPointerPos = { x: drag.x, y: drag.y }
    const cardCache = new ColumnCardCache()

    const autoScroller = createAutoScroller({
      isActive: () => Boolean(dragRef.current?.active),
      getPointer: () => lastPointerPos,
      getScrollElement: (x, y) => {
        const col = hoverColumnRef.current || detectColumn(x, y)
        const colEl = col ? columnRefs.current.get(col) : null
        return colEl?.querySelector<HTMLElement>('.overflow-y-auto') || colEl
      },
      onScrolled: (x, y) => {
        cardCache.clear()
        processMove({ clientX: x, clientY: y } as PointerEvent)
      }
    })

    const processMove = (e: PointerEvent): void => {
      const d = dragRef.current
      if (!d) return

      const moveDist = Math.abs(e.clientX - d.originX) + Math.abs(e.clientY - d.originY)
      if (moveDist > 3 && longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current)
        longPressTimerRef.current = null
      }

      if (!d.active && moveDist < DRAG_THRESHOLD) return

      const wasActive = d.active
      if (!wasActive) {
        const title =
          d.payload.title ||
          (d.payload.sourceGoalIds?.length ? `${d.payload.sourceGoalIds.length} tasks` : 'task')
        setAnnouncement(`Picked up ${title}. Drag to reorder or move between columns.`)
      }

      const next: DragState = { ...d, x: e.clientX, y: e.clientY, active: true }
      dragRef.current = next
      if (!wasActive) {
        setDrag(next)
      }

      const hover = { drag: d, x: e.clientX, y: e.clientY, detectColumn }
      if (d.type === 'group') {
        const { col, target } = resolveGroupHover(hover)
        updateHoverGroupTarget(target)
        updateHoverColumn(col)
      } else {
        const { col, target } = resolveCardHover(hover, cardCache)
        updateHoverTarget(target)
        updateHoverColumn(col)
      }
    }

    const flushMove = (): void => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
      if (latestMoveEvent) {
        processMove(latestMoveEvent)
        latestMoveEvent = null
      }
    }

    const onMove = (e: PointerEvent): void => {
      const d = dragRef.current
      if (!d) return

      lastPointerPos.x = e.clientX
      lastPointerPos.y = e.clientY

      const moveDist = Math.abs(e.clientX - d.originX) + Math.abs(e.clientY - d.originY)
      if (moveDist > 3 && longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current)
        longPressTimerRef.current = null
      }

      if (!d.active && moveDist < DRAG_THRESHOLD) return

      // Transition to active immediately so drag begins without jitter
      if (!d.active) {
        processMove(e)
        autoScroller.start()
        return
      }

      autoScroller.start()

      // Subsequent moves throttled to animation frame rate
      latestMoveEvent = e
      if (rafId === null) {
        rafId = requestAnimationFrame(() => {
          rafId = null
          if (latestMoveEvent) {
            processMove(latestMoveEvent)
            latestMoveEvent = null
          }
        })
      }
    }

    const onUp = async (e: PointerEvent): Promise<void> => {
      autoScroller.stop()
      flushMove()
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current)
        longPressTimerRef.current = null
      }
      try {
        if (e.target && (e.target as HTMLElement).hasPointerCapture?.(e.pointerId)) {
          ;(e.target as HTMLElement).releasePointerCapture(e.pointerId)
        }
      } catch (err) {
        console.warn('useGoalsDragDrop: Failed to release pointer capture:', err)
      }

      const d = dragRef.current
      const ht = hoverTargetRef.current
      const hgt = hoverGroupTargetRef.current

      if (d && d.active) {
        didDragOccurRef.current = true
        setTimeout(() => {
          didDragOccurRef.current = false
        }, 120)
      }

      cardCache.clear()
      cachedColumnRectsRef.current.clear()
      dragRef.current = null
      hoverTargetRef.current = null
      hoverGroupTargetRef.current = null
      setDrag(null)
      setHoverColumn(null)
      setHoverTarget(null)
      setHoverGroupTarget(null)

      if (!d || !d.active) {
        if (longPressTriggeredRef.current) {
          setTimeout(() => {
            longPressTriggeredRef.current = false
          }, 80)
        }
        return
      }

      isDropProcessingRef.current = true
      try {
        await commitDrop({
          drag: d,
          hoverTarget: ht,
          hoverGroupTarget: hgt,
          detectDropColumn: () => detectColumn(e.clientX, e.clientY),
          groupByTag,
          getGoals: () => dailyGoalsRef.current,
          getFullGoalsForColumn,
          applyLocalUpdates,
          updateMultipleGoals,
          moveWholeGroup,
          onRebalanceStart: () => {
            isRebalancingRef.current = true
          },
          setManualSort: () => setSortOption('manual'),
          clearSelection: () => setSelectedGoalIds(new Set()),
          announce: setAnnouncement,
          interceptAmbiguity
        })
      } finally {
        isDropProcessingRef.current = false
        isRebalancingRef.current = false
      }
    }

    const onCancel = (e: PointerEvent): void => {
      autoScroller.stop()
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current)
        longPressTimerRef.current = null
      }
      try {
        if (e.target && (e.target as HTMLElement).hasPointerCapture?.(e.pointerId)) {
          ;(e.target as HTMLElement).releasePointerCapture(e.pointerId)
        }
      } catch (err) {
        console.warn('useGoalsDragDrop: Failed to release pointer capture on cancel:', err)
      }
      dragRef.current = null
      hoverTargetRef.current = null
      hoverGroupTargetRef.current = null
      setDrag(null)
      setHoverColumn(null)
      setHoverTarget(null)
      setHoverGroupTarget(null)
      longPressTriggeredRef.current = false
      didDragOccurRef.current = false
      setAnnouncement('Drag cancelled.')
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    return () => {
      autoScroller.stop()
      cardCache.clear()
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- drag movement is tracked via dragRef to prevent re-binding listeners on each pixel moved
  }, [
    isDragging,
    detectColumn,
    moveWholeGroup,
    updateMultipleGoals,
    groupByTag,
    setSortOption,
    setSelectedGoalIds,
    updateHoverColumn,
    updateHoverGroupTarget,
    updateHoverTarget
  ])

  return {
    drag,
    hoverColumn,
    hoverTarget,
    hoverGroupTarget,
    registerColumn,
    isValidTarget,
    isHovering,
    onPointerDownCard,
    onPointerDownGroup,
    longPressTriggeredRef,
    didDragOccurRef,
    announcement
  }
}
