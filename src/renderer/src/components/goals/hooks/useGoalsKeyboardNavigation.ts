import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type Task, DEFAULT_SORT_ORDER } from '@shared/types/task'
import { type ColumnId, COLUMNS } from '../types'
import { useToast } from '@/lib/useToast'
import {
  classifyKeyTarget,
  isSelectAllShortcut,
  isShortcutsHelpShortcut,
  matchNavigationDirection,
  matchReorderDirection,
  matchShiftBoardShortcut,
  STATUS_KEY_MAP
} from './keyboard/keymap'
import {
  blurCardButtonIfFocused,
  handleBoardNavigation,
  scrollCardIntoView
} from './keyboard/navigation'
import {
  cycleSelectedOrActive,
  deleteSelectedOrActive,
  moveSelectedOrActive,
  reorderCardInColumn
} from './keyboard/actions'

export interface UseGoalsKeyboardNavigationProps {
  isActive?: boolean
  isDragging?: boolean
  hasOpenModal?: boolean
  onCloseOverlays: () => boolean
  visibleGoals: Task[]
  dailyGoals: Task[]
  selectedGoalIds: Set<string>
  setSelectedGoalIds: React.Dispatch<React.SetStateAction<Set<string>>>
  setLastSelectedGoalId?: React.Dispatch<React.SetStateAction<string | null>>
  editingId: string | null
  setEditingId: React.Dispatch<React.SetStateAction<string | null>>
  showAddForm: boolean
  setShowAddForm: React.Dispatch<React.SetStateAction<boolean>>
  toggleFocusMode: () => void
  toggleCollapse: (colId: ColumnId) => void
  toggleSelectGoal: (goalId: string, isShift: boolean, isSpace: boolean) => void
  startEdit: (goal: Task) => void
  deleteGoal: (goal: Task) => void
  moveGoal: (goal: Task, newStatus: Task['status']) => void
  onReorderGoal?: (goalsToUpdate: Task[]) => Promise<void> | void
  /** Resolves to the number of tasks moved. */
  handleBulkMoveStatus: (status: ColumnId) => Promise<number>
  setBulkDeleteModalOpen: (open: boolean) => void
  onAnnounce?: (message: string) => void
  onOpenShortcuts?: () => void
}

export interface UseGoalsKeyboardNavigationReturn {
  activeGoalId: string | null
  setActiveGoalId: React.Dispatch<React.SetStateAction<string | null>>
  showShortcutsHelp: boolean
  setShowShortcutsHelp: React.Dispatch<React.SetStateAction<boolean>>
  scrollCardIntoView: (goalId: string) => void
}

export function useGoalsKeyboardNavigation({
  isActive = true,
  isDragging = false,
  hasOpenModal = false,
  onCloseOverlays,
  visibleGoals,
  dailyGoals,
  selectedGoalIds,
  setSelectedGoalIds,
  setLastSelectedGoalId,
  editingId,
  setEditingId,
  showAddForm,
  setShowAddForm,
  toggleFocusMode,
  toggleCollapse,
  toggleSelectGoal,
  startEdit,
  deleteGoal,
  moveGoal,
  onReorderGoal,
  handleBulkMoveStatus,
  setBulkDeleteModalOpen,
  onAnnounce,
  onOpenShortcuts
}: UseGoalsKeyboardNavigationProps): UseGoalsKeyboardNavigationReturn {
  const toast = useToast()
  const [activeGoalId, setActiveGoalId] = useState<string | null>(null)
  const [showShortcutsHelp, setShowShortcutsHelp] = useState<boolean>(false)

  const onAnnounceRef = useRef(onAnnounce)
  const onReorderGoalRef = useRef(onReorderGoal)
  const visibleGoalsRef = useRef<Task[]>(visibleGoals)
  const dailyGoalsRef = useRef<Task[]>(dailyGoals)
  const activeGoalIdRef = useRef<string | null>(activeGoalId)
  const selectedGoalIdsRef = useRef<Set<string>>(selectedGoalIds)
  const editingIdRef = useRef<string | null>(editingId)
  const showAddFormRef = useRef<boolean>(showAddForm)
  const showShortcutsHelpRef = useRef<boolean>(showShortcutsHelp)

  const effectiveActiveGoalId =
    activeGoalId && dailyGoals.some((g) => g.id === activeGoalId) ? activeGoalId : null

  useLayoutEffect(() => {
    onAnnounceRef.current = onAnnounce
    onReorderGoalRef.current = onReorderGoal
    visibleGoalsRef.current = visibleGoals
    dailyGoalsRef.current = dailyGoals
    activeGoalIdRef.current = effectiveActiveGoalId
    selectedGoalIdsRef.current = selectedGoalIds
    editingIdRef.current = editingId
    showAddFormRef.current = showAddForm
    showShortcutsHelpRef.current = showShortcutsHelp
  })

  const getFullGoalsForColumn = useCallback((col: ColumnId): Task[] => {
    const targetStatus = COLUMNS.find((c) => c.id === col)?.status || col
    const goals = dailyGoalsRef.current.filter((g) => g.status === targetStatus)
    goals.sort((a, b) => {
      const orderA = typeof a.sortOrder === 'number' ? a.sortOrder : DEFAULT_SORT_ORDER
      const orderB = typeof b.sortOrder === 'number' ? b.sortOrder : DEFAULT_SORT_ORDER
      if (orderA !== orderB) return orderA - orderB
      return a.createdAt.localeCompare(b.createdAt)
    })
    return goals
  }, [])

  const scrollCard = useCallback((goalId: string) => scrollCardIntoView(goalId), [])

  const callbacksRef = useRef({
    isActive,
    isDragging,
    hasOpenModal,
    onCloseOverlays,
    getFullGoalsForColumn,
    toggleFocusMode,
    toggleCollapse,
    toggleSelectGoal,
    startEdit,
    deleteGoal,
    moveGoal,
    handleBulkMoveStatus,
    setBulkDeleteModalOpen,
    scrollCard,
    setEditingId,
    setShowAddForm,
    setSelectedGoalIds,
    setLastSelectedGoalId,
    toast,
    onOpenShortcuts
  })

  useLayoutEffect(() => {
    callbacksRef.current = {
      isActive,
      isDragging,
      hasOpenModal,
      onCloseOverlays,
      getFullGoalsForColumn,
      toggleFocusMode,
      toggleCollapse,
      toggleSelectGoal,
      startEdit,
      deleteGoal,
      moveGoal,
      handleBulkMoveStatus,
      setBulkDeleteModalOpen,
      scrollCard,
      setEditingId,
      setShowAddForm,
      setSelectedGoalIds,
      setLastSelectedGoalId,
      toast,
      onOpenShortcuts
    }
  })

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      const cb = callbacksRef.current
      if (!cb.isActive) return

      /** Reports a bulk move only once it happened: the vague-task dialog may stop it. */
      const announceBulkMove = (moving: Promise<number>, label: string): void => {
        moving
          .then((count) => {
            if (count === 0) return
            const message = `Moved ${count} ${count === 1 ? 'task' : 'tasks'} to ${label}`
            cb.toast.success(message, 'Tasks Moved')
            onAnnounceRef.current?.(message)
          })
          .catch(() => undefined)
      }

      if (e.key === 'Escape') {
        if (showShortcutsHelpRef.current) {
          setShowShortcutsHelp(false)
          return
        }
        if (!cb.onCloseOverlays()) {
          if (editingIdRef.current) cb.setEditingId(null)
          else if (showAddFormRef.current) cb.setShowAddForm(false)
          else if (selectedGoalIdsRef.current.size > 0) {
            cb.setSelectedGoalIds(new Set())
            cb.setLastSelectedGoalId?.(null)
          } else if (activeGoalIdRef.current) {
            setActiveGoalId(null)
          }
        }
        return
      }

      const info = classifyKeyTarget(e)
      if (info.isEditable) return
      if (!info.isCardElement && info.isInteractiveControl) return
      if (
        cb.isDragging ||
        cb.hasOpenModal ||
        Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'))
      ) {
        return
      }

      if (isSelectAllShortcut(e)) {
        e.preventDefault()
        cb.setSelectedGoalIds(new Set(visibleGoalsRef.current.map((g) => g.id)))
        return
      }

      if (isShortcutsHelpShortcut(e)) {
        e.preventDefault()
        e.stopPropagation()
        if (cb.onOpenShortcuts) cb.onOpenShortcuts()
        else setShowShortcutsHelp((prev) => !prev)
        return
      }

      if (showShortcutsHelpRef.current) return

      const shiftAction = matchShiftBoardShortcut(e)
      if (shiftAction) {
        e.preventDefault()
        if (shiftAction === 'focus') cb.toggleFocusMode()
        else if (shiftAction === 'collapse_planned') cb.toggleCollapse('planned')
        else if (shiftAction === 'collapse_in_progress') cb.toggleCollapse('in_progress')
        else cb.toggleCollapse('done')
        return
      }

      const currId = activeGoalIdRef.current || info.cardGoalId

      const reorderDir = matchReorderDirection(e)
      if (reorderDir) {
        blurCardButtonIfFocused(info)
        e.preventDefault()
        reorderCardInColumn({
          direction: reorderDir,
          currId,
          dailyGoals: dailyGoalsRef.current,
          visibleGoals: visibleGoalsRef.current,
          getFullGoalsForColumn: cb.getFullGoalsForColumn,
          onReorderGoal: onReorderGoalRef.current,
          onAnnounce: onAnnounceRef.current,
          scrollIntoView: cb.scrollCard
        })
        return
      }

      const navDir = matchNavigationDirection(e)
      if (navDir) {
        blurCardButtonIfFocused(info)
        e.preventDefault()
        handleBoardNavigation(navDir, {
          list: visibleGoalsRef.current,
          currId,
          shiftKey: e.shiftKey,
          setActiveGoalId,
          toggleSelectGoal: cb.toggleSelectGoal,
          scrollIntoView: cb.scrollCard
        })
        return
      }

      if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (info.isInteractiveControl) return
        e.preventDefault()
        if (currId) {
          cb.toggleSelectGoal(currId, e.shiftKey, true)
        } else if (visibleGoalsRef.current.length > 0) {
          const first = visibleGoalsRef.current[0]
          setActiveGoalId(first.id)
          cb.toggleSelectGoal(first.id, false, true)
        }
        return
      }

      const keyLower = e.key.toLowerCase()
      if (
        (keyLower === 'b' || (e.altKey && keyLower === 'b')) &&
        !e.ctrlKey &&
        !e.metaKey &&
        selectedGoalIdsRef.current.size > 0
      ) {
        e.preventDefault()
        document
          .getElementById('goals-bulk-actions-toolbar')
          ?.querySelector<HTMLElement>('button, [role="button"], input')
          ?.focus()
        return
      }

      const moveCtx = {
        selected: selectedGoalIdsRef.current,
        currId,
        dailyGoals: dailyGoalsRef.current,
        moveGoal: cb.moveGoal,
        handleBulkMoveStatus: cb.handleBulkMoveStatus,
        announceBulkMove,
        onAnnounce: onAnnounceRef.current
      }

      const targetStatus = STATUS_KEY_MAP[keyLower] || STATUS_KEY_MAP[e.key]
      if (targetStatus && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        moveSelectedOrActive(targetStatus, moveCtx)
        return
      }

      if (keyLower === 'm' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        cycleSelectedOrActive(moveCtx)
        return
      }

      if (
        (keyLower === 'e' || keyLower === 'i' || e.key === 'Enter') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey
      ) {
        if (e.key === 'Enter' && info.isInteractiveControl) return
        if (editingIdRef.current) return
        e.preventDefault()
        const targetId =
          currId ||
          (selectedGoalIdsRef.current.size === 1 ? Array.from(selectedGoalIdsRef.current)[0] : null)
        const goal = targetId ? dailyGoalsRef.current.find((g) => g.id === targetId) : undefined
        if (goal) cb.startEdit(goal)
        return
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (info.isInteractiveControl || editingIdRef.current) return
        e.preventDefault()
        deleteSelectedOrActive({
          selected: selectedGoalIdsRef.current,
          currId,
          dailyGoals: dailyGoalsRef.current,
          visibleGoals: visibleGoalsRef.current,
          setActiveGoalId,
          setSelectedGoalIds: cb.setSelectedGoalIds,
          setBulkDeleteModalOpen: cb.setBulkDeleteModalOpen,
          deleteGoal: cb.deleteGoal,
          onAnnounce: onAnnounceRef.current
        })
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  return {
    activeGoalId: effectiveActiveGoalId,
    setActiveGoalId,
    showShortcutsHelp,
    setShowShortcutsHelp,
    scrollCardIntoView: scrollCard
  }
}
