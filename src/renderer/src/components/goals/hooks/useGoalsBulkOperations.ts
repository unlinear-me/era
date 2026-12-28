import { useCallback } from 'react'
import { type Task, DEFAULT_SORT_ORDER } from '@shared/types/task'
import { localDateStr } from '@shared/date'
import { assignGroup } from '@/lib/taskEdit'
import { evaluateAmbiguity, needsAmbiguityCheck } from '@/lib/ambiguityClassifier'
import { getPreferredGroupColor, saveGroupColor, type GroupColorId } from '@/lib/groupTheme'
import { calculateFractionalSortOrders, rebalanceGoals } from '../fractionalIndex'
import type { ColumnId, GoalsPanelProps } from '../types'

export interface UseGoalsBulkOperationsParams {
  dailyGoals: Task[]
  selectedGoalIds: Set<string>
  selectedGoals: Task[]
  visibleGoalsInOrder: Task[]
  updateMultipleGoals: (goals: Task[]) => Promise<void>
  deleteMultipleGoals: (goals: Task[]) => Promise<void>
  selectAll: (goals: Task[]) => void
  clearSelection: () => void
  setBulkDeleteModalOpen: (open: boolean) => void
  setGroupRegistryVersion: React.Dispatch<React.SetStateAction<number>>
  onOpenAmbiguityGate: GoalsPanelProps['onOpenAmbiguityGate']
}

export interface UseGoalsBulkOperationsResult {
  handleSelectAllVisible: () => void
  handleClearSelection: () => void
  handleBulkMoveStatus: (newStatus: ColumnId) => Promise<number>
  handleBulkReschedule: (deadline?: string) => Promise<void>
  handleBulkAssignGroup: (groupTag?: string, groupColor?: string) => Promise<void>
  handleBulkDelete: () => Promise<void>
}

export function useGoalsBulkOperations({
  dailyGoals,
  selectedGoalIds,
  selectedGoals,
  visibleGoalsInOrder,
  updateMultipleGoals,
  deleteMultipleGoals,
  selectAll,
  clearSelection,
  setBulkDeleteModalOpen,
  setGroupRegistryVersion,
  onOpenAmbiguityGate
}: UseGoalsBulkOperationsParams): UseGoalsBulkOperationsResult {
  const handleSelectAllVisible = useCallback(() => {
    if (selectedGoalIds.size === visibleGoalsInOrder.length && visibleGoalsInOrder.length > 0) {
      clearSelection()
    } else {
      selectAll(visibleGoalsInOrder)
    }
  }, [selectedGoalIds, visibleGoalsInOrder, clearSelection, selectAll])

  const handleClearSelection = useCallback(() => {
    clearSelection()
    setBulkDeleteModalOpen(false)
  }, [clearSelection, setBulkDeleteModalOpen])

  const proceedBulkMoveStatus = useCallback(
    async (newStatus: ColumnId, targetGoals: Task[]) => {
      if (targetGoals.length === 0) return
      const now = new Date().toISOString()
      const destGoals = dailyGoals.filter(
        (g) => g.status === newStatus && !selectedGoalIds.has(g.id)
      )
      destGoals.sort((a, b) => {
        const orderA = typeof a.sortOrder === 'number' ? a.sortOrder : DEFAULT_SORT_ORDER
        const orderB = typeof b.sortOrder === 'number' ? b.sortOrder : DEFAULT_SORT_ORDER
        if (orderA !== orderB) return orderA - orderB
        return a.createdAt.localeCompare(b.createdAt)
      })
      const orders = calculateFractionalSortOrders(destGoals, destGoals.length, targetGoals.length)
      const updated = targetGoals.map((g, idx) => ({
        ...g,
        status: newStatus,
        sortOrder: orders?.[idx],
        completedAt: newStatus === 'done' ? g.completedAt || now : undefined
      }))
      if (orders !== null) {
        await updateMultipleGoals(updated)
      } else {
        const { changedGoals } = rebalanceGoals(destGoals, destGoals.length, updated)
        await updateMultipleGoals(changedGoals)
      }
    },
    [dailyGoals, selectedGoalIds, updateMultipleGoals]
  )

  /** Returns how many tasks were moved: none when the vague-task dialog took over. */
  const handleBulkMoveStatus = useCallback(
    async (newStatus: ColumnId): Promise<number> => {
      if (selectedGoals.length === 0) return 0

      if (newStatus === 'in_progress') {
        const firstVague = selectedGoals.find(
          (g) =>
            g.status !== 'in_progress' &&
            needsAmbiguityCheck(g) &&
            evaluateAmbiguity(g.title).isVague
        )
        if (firstVague && onOpenAmbiguityGate) {
          const evalResult = evaluateAmbiguity(firstVague.title)
          onOpenAmbiguityGate({
            initialTitle: firstVague.title,
            feedback: evalResult.feedback,
            onRefineAndStart: async (refinedTitle: string) => {
              const refinedList = selectedGoals.map((g) =>
                g.id === firstVague.id ? { ...g, title: refinedTitle } : g
              )
              await proceedBulkMoveStatus(newStatus, refinedList)
            },
            onKeepInPlanned: () => {
              // Retains tasks in planned column without penalty
            }
          })
          return 0
        }
      }

      await proceedBulkMoveStatus(newStatus, selectedGoals)
      return selectedGoals.length
    },
    [selectedGoals, proceedBulkMoveStatus, onOpenAmbiguityGate]
  )

  const handleBulkReschedule = useCallback(
    async (deadline?: string) => {
      if (selectedGoals.length === 0) return
      const todayStr = localDateStr(new Date())
      const isDeadlineToToday =
        deadline === todayStr || Boolean(deadline?.startsWith(`${todayStr}T`))
      // Like a single edit: tasks keep their date unless they are made due today
      const updated = selectedGoals.map((g) => ({
        ...g,
        date: isDeadlineToToday ? todayStr : g.date,
        deadline: deadline || undefined
      }))
      await updateMultipleGoals(updated)
    },
    [selectedGoals, updateMultipleGoals]
  )

  const handleBulkAssignGroup = useCallback(
    async (groupTag?: string, groupColor?: string) => {
      const cleanTag = groupTag?.trim() || undefined
      const resolvedColor = cleanTag
        ? (groupColor as GroupColorId) || getPreferredGroupColor(cleanTag)
        : undefined

      if (cleanTag && resolvedColor) {
        saveGroupColor(cleanTag, resolvedColor)
        setGroupRegistryVersion((v) => v + 1)
      }

      if (selectedGoals.length === 0) return

      const updated = selectedGoals.map((g) => assignGroup(g, cleanTag, resolvedColor))
      await updateMultipleGoals(updated)
    },
    [selectedGoals, updateMultipleGoals, setGroupRegistryVersion]
  )

  const handleBulkDelete = useCallback(async () => {
    if (selectedGoals.length === 0) return
    await deleteMultipleGoals(selectedGoals)
    clearSelection()
    setBulkDeleteModalOpen(false)
  }, [selectedGoals, deleteMultipleGoals, clearSelection, setBulkDeleteModalOpen])

  return {
    handleSelectAllVisible,
    handleClearSelection,
    handleBulkMoveStatus,
    handleBulkReschedule,
    handleBulkAssignGroup,
    handleBulkDelete
  }
}
