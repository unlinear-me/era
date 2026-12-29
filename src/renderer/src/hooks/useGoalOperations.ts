import { useCallback, useState } from 'react'
import { type AppTab } from '@shared/types/navigation'
import { type Task, DEFAULT_SORT_ORDER, type GoalType } from '@shared/types/task'
import { type useToast } from '../lib/useToast'
import { cancelStart, requestStart } from '../context/startRequests'
import { toUpdatePayload } from '../lib/taskEdit'
import { formatDeadlineBadge } from '../lib/utils'
import { calculateFractionalSortOrders, rebalanceGoals } from '../components/goals/fractionalIndex'
import { evaluateAmbiguity, needsAmbiguityCheck } from '../lib/ambiguityClassifier'

export interface AmbiguityGateConfig {
  isOpen: boolean
  initialTitle: string
  feedback?: string
  onRefineAndStart: (refinedTitle: string) => Promise<void>
  onKeepInPlanned: () => void
  keepLabel?: string
}

export interface UseGoalOperationsParams {
  getTodayStr: () => string
  todayGoals: Task[]
  setTodayGoals: React.Dispatch<React.SetStateAction<Task[]>>
  loadTodayData: () => Promise<void>
  toast: ReturnType<typeof useToast>
  setTab: (tab: AppTab) => void
  setTriggerAddGoal: React.Dispatch<React.SetStateAction<number>>
  loadHeatmap: () => Promise<void>
  loadDayReview: (date: string) => Promise<void>
  selectedDayDateRef: React.MutableRefObject<string>
  tabRef: React.MutableRefObject<string>
}

export interface UseGoalOperationsResult {
  handleAddGoal: (
    title: string,
    deadline?: string,
    note?: string,
    groupTag?: string,
    groupColor?: string,
    status?: Task['status'],
    goalType?: GoalType,
    fallbacks?: { badVersion?: string; worstVersion?: string }
  ) => Promise<void>
  handleFocusOnly: (keepGoal: Task) => Promise<void>
  handleUpdateGoal: (goal: Task) => Promise<void>
  handleUpdateGoals: (goals: Task[]) => Promise<void>
  handlePromoteGoal: (goal: Task) => Promise<void>
  handleDeleteGoal: (goal: Task) => Promise<void>
  handleDeleteGoals: (goals: Task[]) => Promise<void>
  handleGoalRestored: (restoredGoal: Task) => void
  handleCarryGoal: (goal: Task) => Promise<void>
  handleCarryAllGoals: (goals: Task[]) => Promise<void>
  handleReopenGoal: (goal: Task) => Promise<void>
  handleResetTriggerAdd: () => void
  handleNavigateToToday: () => void
  handleOpenPlanner: () => void
  ambiguityGate: AmbiguityGateConfig | null
  openAmbiguityGate: (config: Omit<AmbiguityGateConfig, 'isOpen'>) => void
  closeAmbiguityGate: () => void
}

export function useGoalOperations({
  getTodayStr,
  todayGoals,
  setTodayGoals,
  loadTodayData,
  toast,
  setTab,
  setTriggerAddGoal,
  loadHeatmap,
  loadDayReview,
  selectedDayDateRef,
  tabRef
}: UseGoalOperationsParams): UseGoalOperationsResult {
  const [ambiguityGate, setAmbiguityGate] = useState<AmbiguityGateConfig | null>(null)

  const openAmbiguityGate = useCallback((config: Omit<AmbiguityGateConfig, 'isOpen'>) => {
    setAmbiguityGate({
      isOpen: true,
      initialTitle: config.initialTitle,
      feedback: config.feedback,
      keepLabel: config.keepLabel,
      onRefineAndStart: async (refinedTitle: string) => {
        setAmbiguityGate(null)
        await config.onRefineAndStart(refinedTitle)
      },
      onKeepInPlanned: () => {
        setAmbiguityGate(null)
        config.onKeepInPlanned()
      }
    })
  }, [])

  const closeAmbiguityGate = useCallback(() => {
    setAmbiguityGate(null)
  }, [])

  const proceedAddGoal = useCallback(
    async (
      title: string,
      deadline?: string,
      note?: string,
      groupTag?: string,
      groupColor?: string,
      status: Task['status'] = 'planned',
      goalType?: GoalType,
      fallbacks?: { badVersion?: string; worstVersion?: string }
    ): Promise<void> => {
      const today = getTodayStr()
      const cleanTag = groupTag?.trim()
      const isLearning = cleanTag?.toLowerCase() === 'learning'
      const resolvedGoalType: GoalType = isLearning
        ? 'learning'
        : goalType === 'learning'
          ? 'learning'
          : 'work'
      const addedGoal = await window.api.goals.add({
        date: today,
        title,
        deadline,
        note,
        groupTag: cleanTag,
        groupColor,
        status,
        goalType: resolvedGoalType,
        badVersion: fallbacks?.badVersion,
        worstVersion: fallbacks?.worstVersion
      })
      if (addedGoal) {
        if (addedGoal.status === 'in_progress') requestStart(addedGoal.id)
        const deadlineDate = addedGoal.deadline
          ? addedGoal.deadline.includes('T')
            ? addedGoal.deadline.split('T')[0]
            : addedGoal.deadline
          : null
        setTodayGoals((prev) => [...prev.filter((g) => g.id !== addedGoal.id), addedGoal])
        if (addedGoal.status === 'planned' && deadlineDate && deadlineDate > today) {
          toast.success(
            `"${title}" is scheduled for ${formatDeadlineBadge(addedGoal.deadline)}.`,
            'Task added'
          )
        }
      }
    },
    [getTodayStr, setTodayGoals, toast]
  )

  const handleAddGoal = useCallback(
    async (
      title: string,
      deadline?: string,
      note?: string,
      groupTag?: string,
      groupColor?: string,
      status: Task['status'] = 'planned',
      goalType?: GoalType,
      fallbacks?: { badVersion?: string; worstVersion?: string }
    ): Promise<void> => {
      if (status === 'in_progress') {
        const evalResult = evaluateAmbiguity(title)
        if (evalResult.isVague) {
          openAmbiguityGate({
            initialTitle: title,
            feedback: evalResult.feedback,
            onRefineAndStart: async (refinedTitle: string) => {
              await proceedAddGoal(
                refinedTitle,
                deadline,
                note,
                groupTag,
                groupColor,
                'in_progress',
                goalType,
                fallbacks
              )
            },
            onKeepInPlanned: async () => {
              await proceedAddGoal(
                title,
                deadline,
                note,
                groupTag,
                groupColor,
                'planned',
                goalType,
                fallbacks
              )
            }
          })
          return
        }
      }

      await proceedAddGoal(title, deadline, note, groupTag, groupColor, status, goalType, fallbacks)
    },
    [proceedAddGoal, openAmbiguityGate]
  )

  const handleUpdateGoal = useCallback(
    async (goal: Task): Promise<void> => {
      if (goal.status === 'in_progress') requestStart(goal.id)
      let previousSingleGoal: Task | undefined
      let goalExisted = false
      setTodayGoals((prev) => {
        const existing = prev.find((g) => g.id === goal.id)
        goalExisted = Boolean(existing)
        previousSingleGoal = existing
        return existing ? prev.map((g) => (g.id === goal.id ? goal : g)) : [...prev, goal]
      })
      try {
        const today = getTodayStr()
        const saved = await window.api.goals.update(today, toUpdatePayload(goal))
        if (saved) {
          setTodayGoals((prev) => prev.map((g) => (g.id === saved.id ? saved : g)))
        }
      } catch (err) {
        console.error('Failed to update goal:', err)
        cancelStart(goal.id)
        // Roll back ONLY the targeted goal to avoid obliterating concurrent edits to other goals
        setTodayGoals((prev) => {
          if (!goalExisted) {
            return prev.filter((g) => g.id !== goal.id)
          }
          if (previousSingleGoal) {
            return prev.map((g) => (g.id === goal.id ? previousSingleGoal! : g))
          }
          return prev
        })
        await loadTodayData().catch(() => {})
        toast.error('Could not update task.', 'Update Failed')
        throw err
      }
    },
    [getTodayStr, setTodayGoals, loadTodayData, toast]
  )

  const handleUpdateGoals = useCallback(
    async (goals: Task[]): Promise<void> => {
      if (goals.length === 0) return
      for (const g of goals) if (g.status === 'in_progress') requestStart(g.id)
      const previousItemsMap = new Map<string, Task>()
      const existingUpdatedIds = new Set<string>()
      setTodayGoals((prev) => {
        const incomingMap = new Map(goals.map((g) => [g.id, g]))
        for (const g of prev) {
          if (incomingMap.has(g.id)) {
            previousItemsMap.set(g.id, g)
            existingUpdatedIds.add(g.id)
          }
        }
        const updated = prev.map((g) => incomingMap.get(g.id) || g)
        const existingIds = new Set(prev.map((g) => g.id))
        const newItems = goals.filter((g) => !existingIds.has(g.id))
        return newItems.length > 0 ? [...updated, ...newItems] : updated
      })
      try {
        const savedGoals = await window.api.goals.updateBatch(goals.map(toUpdatePayload))
        if (Array.isArray(savedGoals) && savedGoals.length > 0) {
          const savedMap = new Map(savedGoals.map((g) => [g.id, g]))
          setTodayGoals((prev) => prev.map((g) => savedMap.get(g.id) || g))
        }
      } catch (err) {
        console.error('Failed to update tasks in batch:', err)
        goals.forEach((g) => cancelStart(g.id))
        // Roll back ONLY the affected goals, preserving concurrent edits to other goals
        const targetedIds = new Set(goals.map((g) => g.id))
        setTodayGoals((prev) =>
          prev
            .filter((g) => existingUpdatedIds.has(g.id) || !targetedIds.has(g.id))
            .map((g) => previousItemsMap.get(g.id) || g)
        )
        await loadTodayData().catch(() => {})
        toast.error('Could not save task changes.', 'Update Failed')
        throw err
      }
    },
    [setTodayGoals, loadTodayData, toast]
  )

  const proceedPromoteGoal = useCallback(
    async (goal: Task): Promise<void> => {
      const inProgressGoals = todayGoals.filter(
        (g) => g.status === 'in_progress' && g.id !== goal.id
      )
      inProgressGoals.sort((a, b) => {
        const orderA = typeof a.sortOrder === 'number' ? a.sortOrder : DEFAULT_SORT_ORDER
        const orderB = typeof b.sortOrder === 'number' ? b.sortOrder : DEFAULT_SORT_ORDER
        if (orderA !== orderB) return orderA - orderB
        return a.createdAt.localeCompare(b.createdAt)
      })
      const orders = calculateFractionalSortOrders(inProgressGoals, 0, 1)
      const updatedGoal: Task = {
        ...goal,
        status: 'in_progress',
        updatedAt: new Date().toISOString()
      }
      if (orders && orders.length > 0) {
        updatedGoal.sortOrder = orders[0]
        await handleUpdateGoal(updatedGoal)
      } else {
        const { changedGoals } = rebalanceGoals(inProgressGoals, 0, [updatedGoal])
        await handleUpdateGoals(changedGoals)
      }
    },
    [todayGoals, handleUpdateGoal, handleUpdateGoals]
  )

  const handlePromoteGoal = useCallback(
    async (goal: Task): Promise<void> => {
      if (needsAmbiguityCheck(goal)) {
        const evalResult = evaluateAmbiguity(goal.title)
        if (evalResult.isVague) {
          openAmbiguityGate({
            initialTitle: goal.title,
            feedback: evalResult.feedback,
            onRefineAndStart: async (refinedTitle: string) => {
              const refinedGoal: Task = { ...goal, title: refinedTitle }
              await proceedPromoteGoal(refinedGoal)
            },
            onKeepInPlanned: () => {
              // Retains task in planned column without penalty
            }
          })
          return
        }
      }

      await proceedPromoteGoal(goal)
    },
    [proceedPromoteGoal, openAmbiguityGate]
  )

  const handleDeleteGoal = useCallback(
    async (goal: Task): Promise<void> => {
      setTodayGoals((prev) => prev.filter((g) => g.id !== goal.id))

      try {
        await window.api.goals.delete(goal.id)
        toast.success(`Task "${goal.title}" deleted.`, 'Task Deleted', {
          label: 'Undo',
          onClick: async () => {
            try {
              setTodayGoals((prev) => {
                if (prev.some((g) => g.id === goal.id)) return prev
                return [...prev, { ...goal, deletedAt: undefined }]
              })
              await window.api.goals.restore(goal.id)
            } catch (err) {
              console.error('useGoalOperations: Failed to restore goal on undo:', err)
              await loadTodayData()
              toast.error('Could not undo delete.', 'Undo Failed')
            }
          }
        })
      } catch (e) {
        console.error('Failed to delete goal:', e)
        await loadTodayData()
        toast.error('Could not delete task.', 'Action Failed')
      }
    },
    [setTodayGoals, loadTodayData, toast]
  )

  const handleDeleteGoals = useCallback(
    async (goals: Task[]): Promise<void> => {
      if (goals.length === 0) return
      const idsToDelete = new Set(goals.map((g) => g.id))
      setTodayGoals((prev) => prev.filter((g) => !idsToDelete.has(g.id)))

      try {
        await window.api.goals.deleteBatch(goals.map((g) => g.id))
        const deletedGoals = [...goals]
        toast.success(
          `${goals.length} ${goals.length === 1 ? 'task' : 'tasks'} deleted.`,
          'Tasks Deleted',
          {
            label: 'Undo',
            onClick: async () => {
              try {
                setTodayGoals((prev) => {
                  const existingIds = new Set(prev.map((g) => g.id))
                  const toAdd = deletedGoals
                    .filter((g) => !existingIds.has(g.id))
                    .map((g) => ({ ...g, deletedAt: undefined }))
                  return [...prev, ...toAdd]
                })
                await window.api.goals.restoreBatch(deletedGoals.map((g) => g.id))
              } catch (err) {
                console.error('useGoalOperations: Failed to restore batch goals on undo:', err)
                await loadTodayData()
                toast.error('Could not undo delete.', 'Undo Failed')
              }
            }
          }
        )
      } catch (e) {
        console.error('Failed to bulk delete goals:', e)
        await loadTodayData()
        toast.error('Could not delete tasks.', 'Action Failed')
      }
    },
    [setTodayGoals, loadTodayData, toast]
  )

  const handleGoalRestored = useCallback(
    (restoredGoal: Task): void => {
      const today = getTodayStr()
      if (restoredGoal.date === today) {
        setTodayGoals((prev) => {
          const exists = prev.some((g) => g.id === restoredGoal.id)
          return exists
            ? prev.map((g) => (g.id === restoredGoal.id ? restoredGoal : g))
            : [...prev, restoredGoal]
        })
      }
      loadHeatmap()
      if (tabRef.current === 'review') {
        loadDayReview(selectedDayDateRef.current)
      }
    },
    [getTodayStr, setTodayGoals, loadHeatmap, loadDayReview, selectedDayDateRef, tabRef]
  )

  const handleCarryGoal = async (goal: Task): Promise<void> => {
    try {
      const today = getTodayStr()
      await window.api.goals.carry(goal.date, today, goal.id)
      await Promise.all([loadTodayData(), loadDayReview(selectedDayDateRef.current)])
      toast.success(`Task "${goal.title}" carried forward to today.`, 'Carried Forward')
    } catch (e) {
      console.error('Failed to carry goal:', e)
      toast.error('Could not carry goal forward.', 'Action Failed')
    }
  }

  const handleCarryAllGoals = async (goals: Task[]): Promise<void> => {
    if (!goals || goals.length === 0) return
    try {
      const today = getTodayStr()
      // The server carries only tasks from the date it is given, so each date goes on its own
      const idsByDate = new Map<string, string[]>()
      for (const g of goals) idsByDate.set(g.date, [...(idsByDate.get(g.date) ?? []), g.id])
      let carried = 0
      for (const [fromDate, goalIds] of idsByDate) {
        carried += (await window.api.goals.carryBatch(fromDate, today, goalIds)).length
      }
      await Promise.all([loadTodayData(), loadDayReview(selectedDayDateRef.current)])
      if (carried === 0) {
        toast.error('None of these tasks could be carried forward.', 'Nothing Carried')
        return
      }
      const skipped = goals.length - carried
      toast.success(
        `${carried} task${carried > 1 ? 's' : ''} carried forward to today.` +
          (skipped > 0 ? ` ${skipped} could not be carried.` : ''),
        'Tasks Carried Forward'
      )
    } catch (e) {
      console.error('Failed to carry all goals:', e)
      toast.error('Could not carry goals forward.', 'Action Failed')
    }
  }

  const proceedReopenGoal = async (goal: Task): Promise<void> => {
    const today = getTodayStr()
    let startedId = goal.id
    try {
      // A task from another day stays done on that day, which keeps its completion in that day's
      // review; a copy on today goes on in progress
      if (goal.date === today) requestStart(goal.id)
      const reopened = await window.api.goals.reopen(goal.id, today, goal.title)
      if (reopened.id !== goal.id) {
        startedId = reopened.id
        requestStart(reopened.id)
      }
      await Promise.all([loadTodayData(), loadDayReview(selectedDayDateRef.current)])
      toast.success(`Task "${goal.title}" reopened and moved to today.`, 'Task Reopened')
    } catch (e) {
      cancelStart(startedId)
      console.error('Failed to reopen goal:', e)
      toast.error('Could not reopen task.', 'Action Failed')
    }
  }

  // Reopening starts a focus block on the task, so its title gets the same check as a promotion
  const handleReopenGoal = async (goal: Task): Promise<void> => {
    if (!needsAmbiguityCheck(goal)) {
      await proceedReopenGoal(goal)
      return
    }
    const evalResult = evaluateAmbiguity(goal.title)
    if (!evalResult.isVague) {
      await proceedReopenGoal(goal)
      return
    }
    openAmbiguityGate({
      initialTitle: goal.title,
      feedback: evalResult.feedback,
      keepLabel: 'Keep as Done',
      onRefineAndStart: async (refinedTitle: string) => {
        await proceedReopenGoal({ ...goal, title: refinedTitle })
      },
      onKeepInPlanned: () => {
        // Stays done, unchanged
      }
    })
  }

  const handleResetTriggerAdd = useCallback(() => setTriggerAddGoal(0), [setTriggerAddGoal])
  const handleNavigateToToday = useCallback(() => setTab('today'), [setTab])
  const handleOpenPlanner = useCallback(() => setTab('goals'), [setTab])

  const handleFocusOnly = useCallback(
    async (keepGoal: Task): Promise<void> => {
      const others = todayGoals.filter(
        (g) => g.status === 'in_progress' && g.id !== keepGoal.id && !g.deletedAt
      )
      if (others.length === 0) return
      const now = new Date().toISOString()
      await handleUpdateGoals(others.map((g) => ({ ...g, status: 'planned', updatedAt: now })))
      toast.success(
        `Focused on "${keepGoal.title}". Moved ${others.length} other ${others.length === 1 ? 'task' : 'tasks'} back to Planned.`,
        'Single-task mode'
      )
    },
    [todayGoals, handleUpdateGoals, toast]
  )

  return {
    handleAddGoal,
    handleFocusOnly,
    handleUpdateGoal,
    handleUpdateGoals,
    handlePromoteGoal,
    handleDeleteGoal,
    handleDeleteGoals,
    handleGoalRestored,
    handleCarryGoal,
    handleCarryAllGoals,
    handleReopenGoal,
    handleResetTriggerAdd,
    handleNavigateToToday,
    handleOpenPlanner,
    ambiguityGate,
    openAmbiguityGate,
    closeAmbiguityGate
  }
}
