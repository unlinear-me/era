import { useCallback, useEffect, useRef } from 'react'
import { type Task } from '@shared/types/task'
import { ensureUniqueGroupColors, onGroupSaveFailed, type GroupColorId } from '@/lib/groupTheme'
import { type useToast } from '@/lib/useToast'
import { COLUMNS, type ColumnId, type GoalsPanelProps } from '../types'
import { partitionColumnGroups } from '../groupPartitioning'

export function useAmbiguityInterceptor(
  onOpenAmbiguityGate: GoalsPanelProps['onOpenAmbiguityGate']
): (
  dragged: Task,
  feedback: string | undefined,
  onProceed: (refinedTitle: string) => Promise<void>,
  onCancel: () => void
) => void {
  return useCallback(
    (
      dragged: Task,
      feedback: string | undefined,
      onProceed: (refinedTitle: string) => Promise<void>,
      onCancel: () => void
    ) => {
      onOpenAmbiguityGate?.({
        initialTitle: dragged.title,
        feedback,
        onRefineAndStart: onProceed,
        onKeepInPlanned: onCancel
      })
    },
    [onOpenAmbiguityGate]
  )
}

export function computeVisibleGoalsInOrder(
  processedGoalsByColumn: Record<ColumnId, Task[]>,
  groupByTag: boolean,
  collapsedCols: Record<ColumnId, boolean>
): Task[] {
  const list: Task[] = []
  for (const col of COLUMNS) {
    if (collapsedCols[col.id]) continue
    const goals = processedGoalsByColumn[col.id] || []
    if (groupByTag) {
      for (const g of partitionColumnGroups(goals)) list.push(...g.goals)
    } else {
      list.push(...goals)
    }
  }
  return list
}

export function buildEditGroupModalState(
  dailyGoals: Task[],
  groupTag: string,
  isUntagged: boolean,
  color: GroupColorId
): {
  groupTag: string
  newTag: string
  color: GroupColorId
  taskCount: number
  isUntagged: boolean
  isNewGroup: boolean
  renameOnly: boolean
} {
  const taskCount = isUntagged
    ? dailyGoals.filter(
        (g) => !g.groupTag?.trim() || g.groupTag.trim().toLowerCase() === 'untagged'
      ).length
    : dailyGoals.filter((g) => g.groupTag?.trim().toLowerCase() === groupTag.toLowerCase()).length
  return {
    groupTag,
    newTag: isUntagged ? '' : groupTag,
    color,
    taskCount,
    isUntagged,
    isNewGroup: false,
    renameOnly: !isUntagged
  }
}

export interface UseGoalsPanelEffectsParams {
  isActive: boolean
  dailyGoals: Task[]
  customCreatedGroups: Record<string, GroupColorId>
  triggerAdd?: number
  openAddForm: () => void
  onResetTriggerAdd?: () => void
  setContextMenu: (menu: null) => void
  setActiveGroupColorPicker: (picker: null) => void
  setActiveGroupMenu: (menu: null) => void
  toast: ReturnType<typeof useToast>
}

export function useGoalsPanelEffects({
  isActive,
  dailyGoals,
  customCreatedGroups,
  triggerAdd,
  openAddForm,
  onResetTriggerAdd,
  setContextMenu,
  setActiveGroupColorPicker,
  setActiveGroupMenu,
  toast
}: UseGoalsPanelEffectsParams): void {
  // Ensure every group on the board has a saved color without mutating task rows
  useEffect(() => {
    const taskColors: Record<string, string> = {}
    const activeTags: string[] = []
    for (const g of dailyGoals) {
      const tag = g.groupTag?.trim()
      if (!tag) continue
      activeTags.push(tag)
      if (g.groupColor) taskColors[tag.toLowerCase()] ??= g.groupColor
    }
    ensureUniqueGroupColors(
      [...activeTags, ...Object.keys(customCreatedGroups)],
      customCreatedGroups,
      true,
      taskColors
    )
  }, [dailyGoals, customCreatedGroups])

  useEffect(() => onGroupSaveFailed((message) => toast.error(message, 'Group Not Saved')), [toast])

  useEffect(() => {
    if (!isActive) return
    const handleClose = (): void => {
      setContextMenu(null)
      setActiveGroupColorPicker(null)
      setActiveGroupMenu(null)
    }
    window.addEventListener('click', handleClose)
    window.addEventListener('contextmenu', handleClose)
    window.addEventListener('scroll', handleClose, true)
    return () => {
      window.removeEventListener('click', handleClose)
      window.removeEventListener('contextmenu', handleClose)
      window.removeEventListener('scroll', handleClose, true)
    }
  }, [isActive, setContextMenu, setActiveGroupColorPicker, setActiveGroupMenu])

  const prevTriggerAddRef = useRef(0)
  useEffect(() => {
    if (triggerAdd && triggerAdd > 0 && triggerAdd > prevTriggerAddRef.current) {
      prevTriggerAddRef.current = triggerAdd
      openAddForm()
      onResetTriggerAdd?.()
    } else {
      prevTriggerAddRef.current = triggerAdd || 0
    }
  }, [triggerAdd, openAddForm, onResetTriggerAdd])
}
