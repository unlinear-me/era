import { useCallback } from 'react'
import { type Task, DEFAULT_SORT_ORDER, type GoalType, type TaskTier } from '@shared/types/task'
import { localDateStr } from '@shared/date'
import { applyTaskEdit } from '@/lib/taskEdit'
import { evaluateAmbiguity, needsAmbiguityCheck } from '@/lib/ambiguityClassifier'
import { type useToast } from '@/lib/useToast'
import { calculateFractionalSortOrders, rebalanceGoals } from '../fractionalIndex'
import type { GoalsPanelProps } from '../types'

export interface UseGoalsCrudHandlersParams {
  dailyGoals: Task[]
  onUpdateDailyGoal: GoalsPanelProps['onUpdateDailyGoal']
  onUpdateDailyGoals: GoalsPanelProps['onUpdateDailyGoals']
  onDeleteDailyGoal: GoalsPanelProps['onDeleteDailyGoal']
  onDeleteDailyGoals: GoalsPanelProps['onDeleteDailyGoals']
  onCarryDailyGoal: GoalsPanelProps['onCarryDailyGoal']
  onOpenAmbiguityGate: GoalsPanelProps['onOpenAmbiguityGate']
  setEditingId: (id: string | null) => void
  toast: ReturnType<typeof useToast>
}

export interface UseGoalsCrudHandlersResult {
  updateMultipleGoals: (goalsToUpdate: Task[]) => Promise<void>
  deleteMultipleGoals: (goalsToDelete: Task[]) => Promise<void>
  moveGoal: (goal: Task, newStatus: Task['status']) => Promise<void>
  handleSaveEdit: (
    goal: Task,
    data: {
      title: string
      note?: string
      deadline?: string
      groupTag?: string
      groupColor?: string
      goalType?: GoalType
      badVersion?: string
      worstVersion?: string
      activeTier?: TaskTier
    }
  ) => Promise<void>
  handleCarryToToday: (goal: Task) => Promise<void>
  handleRescheduleGoal: (goal: Task, deadline?: string) => Promise<void>
  deleteGoal: (goal: Task) => Promise<void>
}

export function useGoalsCrudHandlers({
  dailyGoals,
  onUpdateDailyGoal,
  onUpdateDailyGoals,
  onDeleteDailyGoal,
  onDeleteDailyGoals,
  onCarryDailyGoal,
  onOpenAmbiguityGate,
  setEditingId,
  toast
}: UseGoalsCrudHandlersParams): UseGoalsCrudHandlersResult {
  const updateMultipleGoals = useCallback(
    async (goalsToUpdate: Task[]) => {
      try {
        if (onUpdateDailyGoals) {
          await onUpdateDailyGoals(goalsToUpdate)
        } else {
          for (const g of goalsToUpdate) {
            await onUpdateDailyGoal(g)
          }
        }
      } catch (err) {
        console.error('Failed to update goals:', err)
        toast.error('Failed to save task updates. Please try again.', 'Task Update Error')
        throw err
      }
    },
    [onUpdateDailyGoals, onUpdateDailyGoal, toast]
  )

  const deleteMultipleGoals = useCallback(
    async (goalsToDelete: Task[]) => {
      if (goalsToDelete.length === 0) return
      try {
        if (onDeleteDailyGoals) {
          await onDeleteDailyGoals(goalsToDelete)
        } else if (onDeleteDailyGoal) {
          for (const g of goalsToDelete) {
            await onDeleteDailyGoal(g)
          }
        }
      } catch (err) {
        console.error('Failed to delete goals:', err)
        toast.error('Failed to delete selected tasks.', 'Deletion Error')
      }
    },
    [onDeleteDailyGoals, onDeleteDailyGoal, toast]
  )

  const proceedMoveGoal = useCallback(
    async (goal: Task, newStatus: Task['status']) => {
      const now = new Date().toISOString()
      const destGoals = dailyGoals.filter((g) => g.status === newStatus && g.id !== goal.id)
      destGoals.sort((a, b) => {
        const orderA = typeof a.sortOrder === 'number' ? a.sortOrder : DEFAULT_SORT_ORDER
        const orderB = typeof b.sortOrder === 'number' ? b.sortOrder : DEFAULT_SORT_ORDER
        if (orderA !== orderB) return orderA - orderB
        return a.createdAt.localeCompare(b.createdAt)
      })
      const orders = calculateFractionalSortOrders(destGoals, destGoals.length, 1)
      const updatedGoal: Task = {
        ...goal,
        status: newStatus,
        completedAt: newStatus === 'done' ? goal.completedAt || now : undefined
      }
      try {
        if (orders !== null && orders.length > 0) {
          updatedGoal.sortOrder = orders[0]
          await onUpdateDailyGoal(updatedGoal)
        } else {
          const { changedGoals } = rebalanceGoals(destGoals, destGoals.length, [updatedGoal])
          await updateMultipleGoals(changedGoals)
        }
      } catch (err) {
        console.error('Failed to move goal:', err)
        toast.error(`Failed to move "${goal.title}".`, 'Task Move Error')
      }
    },
    [onUpdateDailyGoal, updateMultipleGoals, dailyGoals, toast]
  )

  const moveGoal = useCallback(
    async (goal: Task, newStatus: Task['status']) => {
      if (goal.status === newStatus) return

      if (
        newStatus === 'in_progress' &&
        goal.status !== 'in_progress' &&
        needsAmbiguityCheck(goal)
      ) {
        const evalResult = evaluateAmbiguity(goal.title)
        if (evalResult.isVague && onOpenAmbiguityGate) {
          onOpenAmbiguityGate({
            initialTitle: goal.title,
            feedback: evalResult.feedback,
            onRefineAndStart: async (refinedTitle: string) => {
              const refinedGoal: Task = { ...goal, title: refinedTitle }
              await proceedMoveGoal(refinedGoal, 'in_progress')
            },
            onKeepInPlanned: () => {
              // Retains task in planned column without penalty
            }
          })
          return
        }
      }

      await proceedMoveGoal(goal, newStatus)
    },
    [proceedMoveGoal, onOpenAmbiguityGate]
  )

  const handleSaveEdit = useCallback(
    async (
      goal: Task,
      data: {
        title: string
        note?: string
        deadline?: string
        groupTag?: string
        groupColor?: string
        goalType?: GoalType
        badVersion?: string
        worstVersion?: string
        activeTier?: TaskTier
      }
    ): Promise<void> => {
      await onUpdateDailyGoal(applyTaskEdit(goal, data))
      setEditingId(null)
    },
    [onUpdateDailyGoal, setEditingId]
  )

  const handleCarryToToday = useCallback(
    async (goal: Task) => {
      const todayStr = localDateStr(new Date())
      try {
        if (goal.date !== todayStr && onCarryDailyGoal) {
          await onCarryDailyGoal(goal)
          return
        }
        await onUpdateDailyGoal({ ...goal, date: todayStr, deadline: todayStr })
        toast.success(`Task "${goal.title}" carried forward to today.`, 'Carried Forward')
      } catch (err) {
        console.error('Failed to carry task to today:', err)
        toast.error('Failed to carry task forward.', 'Task Update Error')
      }
    },
    [onCarryDailyGoal, onUpdateDailyGoal, toast]
  )

  const handleRescheduleGoal = useCallback(
    async (goal: Task, deadline?: string) => {
      const todayStr = localDateStr(new Date())
      const isDeadlineToToday =
        deadline === todayStr || (deadline && deadline.startsWith(`${todayStr}T`))
      try {
        await onUpdateDailyGoal({
          ...goal,
          date: isDeadlineToToday || (goal.date && goal.date < todayStr) ? todayStr : goal.date,
          deadline: deadline || undefined
        })
        toast.success(
          deadline
            ? `Task "${goal.title}" rescheduled to ${deadline.split('T')[0]}.`
            : `Due date cleared for "${goal.title}".`,
          'Task Rescheduled'
        )
      } catch (err) {
        console.error('Failed to reschedule task:', err)
        toast.error('Failed to reschedule task.', 'Task Update Error')
      }
    },
    [onUpdateDailyGoal, toast]
  )

  const deleteGoal = useCallback(
    async (goal: Task): Promise<void> => {
      if (onDeleteDailyGoal) {
        await onDeleteDailyGoal(goal)
      }
    },
    [onDeleteDailyGoal]
  )

  return {
    updateMultipleGoals,
    deleteMultipleGoals,
    moveGoal,
    handleSaveEdit,
    handleCarryToToday,
    handleRescheduleGoal,
    deleteGoal
  }
}
