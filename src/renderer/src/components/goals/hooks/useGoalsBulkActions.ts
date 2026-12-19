import { useState, useCallback, useMemo } from 'react'
import { type Task } from '@shared/types/task'

export interface UseGoalsBulkActionsReturn {
  selectedGoalIds: Set<string>
  setSelectedGoalIds: React.Dispatch<React.SetStateAction<Set<string>>>
  lastSelectedGoalId: string | null
  setLastSelectedGoalId: React.Dispatch<React.SetStateAction<string | null>>
  toggleSelectGoal: (
    goalId: string,
    isShift?: boolean,
    isToggleOrList?: boolean | Task[],
    customList?: Task[]
  ) => void
  selectSingle: (goalId: string) => void
  selectAll: (goals: Task[]) => void
  clearSelection: () => void
  isSelected: (goalId: string) => boolean
  selectedGoals: Task[]
}

export function useGoalsBulkActions(visibleGoals: Task[]): UseGoalsBulkActionsReturn {
  const [selectedGoalIds, setSelectedGoalIds] = useState<Set<string>>(new Set())
  const [lastSelectedGoalId, setLastSelectedGoalId] = useState<string | null>(null)

  // A task that is not shown, such as by a filter, must not be changed along with the others
  const [prevVisibleGoals, setPrevVisibleGoals] = useState(visibleGoals)
  if (visibleGoals !== prevVisibleGoals) {
    setPrevVisibleGoals(visibleGoals)
    const visibleIds = new Set(visibleGoals.map((g) => g.id))
    if (selectedGoalIds.size > 0) {
      let hasRemoved = false
      const next = new Set<string>()
      for (const id of selectedGoalIds) {
        if (visibleIds.has(id)) {
          next.add(id)
        } else {
          hasRemoved = true
        }
      }
      if (hasRemoved) setSelectedGoalIds(next)
    }
    if (lastSelectedGoalId && !visibleIds.has(lastSelectedGoalId)) {
      setLastSelectedGoalId(null)
    }
  }

  const isSelected = useCallback(
    (goalId: string): boolean => {
      return selectedGoalIds.has(goalId)
    },
    [selectedGoalIds]
  )

  const clearSelection = useCallback(() => {
    setSelectedGoalIds(new Set())
    setLastSelectedGoalId(null)
  }, [])

  const selectSingle = useCallback((goalId: string) => {
    setSelectedGoalIds(new Set([goalId]))
    setLastSelectedGoalId(goalId)
  }, [])

  const selectAll = useCallback((goals: Task[]) => {
    setSelectedGoalIds(new Set(goals.map((g) => g.id)))
  }, [])

  const toggleSelectGoal = useCallback(
    (
      goalId: string,
      isShift = false,
      isToggleOrList: boolean | Task[] = true,
      customList?: Task[]
    ) => {
      const isToggle = typeof isToggleOrList === 'boolean' ? isToggleOrList : true
      const targetList = Array.isArray(isToggleOrList)
        ? isToggleOrList
        : Array.isArray(customList)
          ? customList
          : visibleGoals

      setSelectedGoalIds((prev) => {
        const next = new Set(prev)

        if (isShift && lastSelectedGoalId && targetList.length > 0) {
          const fromIndex = targetList.findIndex((g) => g.id === lastSelectedGoalId)
          const toIndex = targetList.findIndex((g) => g.id === goalId)

          if (fromIndex !== -1 && toIndex !== -1) {
            const start = Math.min(fromIndex, toIndex)
            const end = Math.max(fromIndex, toIndex)
            for (let i = start; i <= end; i++) {
              next.add(targetList[i].id)
            }
            return next
          }
        }

        if (isToggle) {
          if (next.has(goalId)) {
            next.delete(goalId)
          } else {
            next.add(goalId)
          }
        } else {
          next.add(goalId)
        }
        return next
      })
      setLastSelectedGoalId(goalId)
    },
    [visibleGoals, lastSelectedGoalId]
  )

  const selectedGoals = useMemo(() => {
    if (selectedGoalIds.size === 0) return []
    return visibleGoals.filter((g) => selectedGoalIds.has(g.id))
  }, [visibleGoals, selectedGoalIds])

  return {
    selectedGoalIds,
    setSelectedGoalIds,
    lastSelectedGoalId,
    setLastSelectedGoalId,
    toggleSelectGoal,
    selectSingle,
    selectAll,
    clearSelection,
    isSelected,
    selectedGoals
  }
}
