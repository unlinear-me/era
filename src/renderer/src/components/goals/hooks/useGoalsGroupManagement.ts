import { useState, useCallback, useRef, useEffect } from 'react'
import type { SyncTarget } from '@shared/types/sync'
import type { Task } from '@shared/types/task'
import { DEFAULT_SORT_ORDER } from '@shared/types/task'
import type { GroupColorId } from '@/lib/groupTheme'
import {
  saveGroupColor,
  reportGroupSaveFailure,
  deleteSavedGroupColor,
  getPreferredGroupColor
} from '@/lib/groupTheme'
import { assignGroup } from '@/lib/taskEdit'
import { calculateFractionalSortOrders, rebalanceGoals } from '../fractionalIndex'
import type { ColumnId } from '../types'

const renameFailedMessage = (oldTag: string, newTag: string): string =>
  `"${oldTag.trim()}" could not be renamed to "${newTag}" everywhere: tasks not on this board keep the old name.`

interface ActiveGroupColorPickerState {
  groupTag: string
  x: number
  y: number
}

interface ActiveGroupMenuState {
  groupTag: string
  sourceCol: ColumnId
  goals: Task[]
  isUntagged?: boolean
  x: number
  y: number
}

interface EditGroupModalState {
  groupTag: string
  newTag: string
  color: GroupColorId
  taskCount: number
  isUntagged?: boolean
  isNewGroup?: boolean
  renameOnly?: boolean
  /** The existing group the user was asked about joining. */
  confirmMerge?: string
}

interface InlineEditingGroupState {
  originalTag: string
  currentTag: string
  isUntagged?: boolean
}

export interface UseGoalsGroupManagementProps {
  dailyGoals: Task[]
  getSelectedGroupFilter?: () => string
  onFilterChange?: (filter: string) => void
  updateMultipleGoals: (goals: Task[]) => Promise<void>
  deleteMultipleGoals: (goals: Task[]) => Promise<void>
  onUpdateDailyGoal: (goal: Task) => Promise<void>
  setContextMenu?: (menu: { goal: Task; x: number; y: number } | null) => void
  toast?: { error: (msg: string, title?: string) => void }
}

export interface UseGoalsGroupManagementReturn {
  groupRegistryVersion: number
  setGroupRegistryVersion: React.Dispatch<React.SetStateAction<number>>
  customCreatedGroups: Record<string, GroupColorId>
  activeGroupColorPicker: ActiveGroupColorPickerState | null
  setActiveGroupColorPicker: React.Dispatch<
    React.SetStateAction<ActiveGroupColorPickerState | null>
  >
  activeGroupMenu: ActiveGroupMenuState | null
  setActiveGroupMenu: React.Dispatch<React.SetStateAction<ActiveGroupMenuState | null>>
  editGroupModal: EditGroupModalState | null
  setEditGroupModal: React.Dispatch<React.SetStateAction<EditGroupModalState | null>>
  inlineEditingGroup: InlineEditingGroupState | null
  setInlineEditingGroup: React.Dispatch<React.SetStateAction<InlineEditingGroupState | null>>
  updateGroupColorTheme: (groupTag: string, colorId: GroupColorId) => Promise<void>
  moveWholeGroup: (goalsToMove: Task[], newStatus: Task['status']) => Promise<void>
  handleSaveEditGroup: () => Promise<void>
  handleInlineRenameConfirm: () => Promise<void>
  handleDissolveGroup: (groupTag: string) => Promise<void>
  handleDeleteGroupWithTasks: (groupTag: string, isUntagged?: boolean) => Promise<void>
  handleAssignTaskGroup: (goal: Task, tag?: string, color?: string) => Promise<void>
}

export function useGoalsGroupManagement({
  dailyGoals,
  getSelectedGroupFilter,
  onFilterChange,
  updateMultipleGoals,
  deleteMultipleGoals,
  onUpdateDailyGoal,
  setContextMenu,
  toast
}: UseGoalsGroupManagementProps): UseGoalsGroupManagementReturn {
  const getFilter = useCallback(() => {
    return getSelectedGroupFilter?.() || 'all'
  }, [getSelectedGroupFilter])

  const onFilterChangeRef = useRef(onFilterChange)
  useEffect(() => {
    onFilterChangeRef.current = onFilterChange
  }, [onFilterChange])

  const [groupRegistryVersion, setGroupRegistryVersion] = useState(0)
  const [customCreatedGroups, setCreatedGroups] = useState<Record<string, GroupColorId>>({})
  const createdGroupsRef = useRef(customCreatedGroups)

  useEffect(() => {
    const load = (): void => {
      window.api.settings
        .get()
        .then(({ createdGroups }) => {
          createdGroupsRef.current = (createdGroups ?? {}) as Record<string, GroupColorId>
          setCreatedGroups(createdGroupsRef.current)
        })
        .catch((err) => console.warn('useGoalsGroupManagement: loading groups failed:', err))
    }
    load()
    return window.api.events.onDataUpdated((target?: SyncTarget) => {
      if (!target || target.syncSettings) load()
    })
  }, [])

  const setCustomCreatedGroups = useCallback(
    (change: (prev: Record<string, GroupColorId>) => Record<string, GroupColorId>): void => {
      const next = change(createdGroupsRef.current)
      createdGroupsRef.current = next
      setCreatedGroups(next)
      window.api.settings
        .patch({ createdGroups: next })
        .catch((err) => console.warn('useGoalsGroupManagement: saving groups failed:', err))
    },
    []
  )

  const [activeGroupColorPicker, setActiveGroupColorPicker] =
    useState<ActiveGroupColorPickerState | null>(null)
  const [activeGroupMenu, setActiveGroupMenu] = useState<ActiveGroupMenuState | null>(null)
  const [editGroupModal, setEditGroupModal] = useState<EditGroupModalState | null>(null)
  const [inlineEditingGroup, setInlineEditingGroup] = useState<InlineEditingGroupState | null>(null)

  // Update color theme for a whole group
  const updateGroupColorTheme = useCallback(
    async (groupTag: string, colorId: GroupColorId) => {
      const cleanTag = groupTag.trim()
      if (!cleanTag) return
      saveGroupColor(cleanTag, colorId)

      const hasCustomGroup = Object.keys(createdGroupsRef.current).some(
        (k) => k.toLowerCase() === cleanTag.toLowerCase()
      )
      if (hasCustomGroup) {
        setCustomCreatedGroups((prev) => {
          const next = { ...prev }
          for (const k of Object.keys(next)) {
            if (k.toLowerCase() === cleanTag.toLowerCase()) {
              next[k] = colorId
            }
          }
          return next
        })
      }
      setGroupRegistryVersion((v) => v + 1)

      const isUntagged = cleanTag.toLowerCase() === 'untagged'
      const matchingGoals = dailyGoals.filter((g) => {
        if (isUntagged) return !g.groupTag?.trim() || g.groupTag.trim().toLowerCase() === 'untagged'
        return g.groupTag && g.groupTag.trim().toLowerCase() === cleanTag.toLowerCase()
      })
      if (matchingGoals.length > 0) {
        const updated = matchingGoals.map((g) => ({ ...g, groupColor: colorId }))
        await updateMultipleGoals(updated)
      }
      setActiveGroupColorPicker(null)
    },
    [dailyGoals, updateMultipleGoals, setCustomCreatedGroups]
  )

  // Status update for a whole group of goals
  const moveWholeGroup = useCallback(
    async (goalsToMove: Task[], newStatus: Task['status']) => {
      const now = new Date().toISOString()
      const movingIds = new Set(goalsToMove.map((g) => g.id))
      const destGoals = dailyGoals.filter((g) => g.status === newStatus && !movingIds.has(g.id))
      destGoals.sort((a, b) => {
        const orderA = typeof a.sortOrder === 'number' ? a.sortOrder : DEFAULT_SORT_ORDER
        const orderB = typeof b.sortOrder === 'number' ? b.sortOrder : DEFAULT_SORT_ORDER
        if (orderA !== orderB) return orderA - orderB
        return a.createdAt.localeCompare(b.createdAt)
      })
      const orders = calculateFractionalSortOrders(destGoals, destGoals.length, goalsToMove.length)
      const updatedGoals = goalsToMove.map((g, idx) => ({
        ...g,
        status: newStatus,
        sortOrder: orders?.[idx],
        completedAt: newStatus === 'done' ? g.completedAt || now : undefined
      }))
      try {
        if (orders !== null) {
          await updateMultipleGoals(updatedGoals)
        } else {
          const { changedGoals } = rebalanceGoals(destGoals, destGoals.length, updatedGoals)
          await updateMultipleGoals(changedGoals)
        }
      } catch (err) {
        console.error('Failed to move group of goals:', err)
        toast?.error('Failed to move group tasks.', 'Group Move Error')
      }
    },
    [dailyGoals, updateMultipleGoals, toast]
  )

  const groupExists = useCallback(
    (tag: string, except: string): boolean => {
      const key = tag.toLowerCase()
      if (key === except.trim().toLowerCase()) return false
      return [...dailyGoals.map((g) => g.groupTag), ...Object.keys(customCreatedGroups)].some(
        (t) => t?.trim().toLowerCase() === key
      )
    },
    [dailyGoals, customCreatedGroups]
  )

  // Save changes from Edit Group modal (Rename tag and/or change color theme)
  const handleSaveEditGroup = useCallback(async () => {
    if (!editGroupModal) return
    const { groupTag, newTag, isUntagged, isNewGroup, confirmMerge } = editGroupModal
    const cleanNew = newTag.trim()
    if (!cleanNew) return
    const mergesInto = !isNewGroup && groupExists(cleanNew, isUntagged ? '' : groupTag)
    if (mergesInto && confirmMerge !== cleanNew) {
      setEditGroupModal({ ...editGroupModal, confirmMerge: cleanNew })
      return
    }
    const color = mergesInto ? getPreferredGroupColor(cleanNew) : editGroupModal.color

    saveGroupColor(cleanNew, color)
    const isTagRenamed = !isUntagged && groupTag.trim() !== cleanNew
    if (isNewGroup) {
      setCustomCreatedGroups((prev) => ({ ...prev, [cleanNew]: color }))
    } else if (isTagRenamed) {
      if (groupTag.trim().toLowerCase() !== cleanNew.toLowerCase()) {
        deleteSavedGroupColor(groupTag.trim())
      }
      setCustomCreatedGroups((prev) => {
        const next = { ...prev }
        for (const k of Object.keys(next)) {
          if (k.toLowerCase() === groupTag.trim().toLowerCase()) delete next[k]
        }
        next[cleanNew] = color
        return next
      })
    } else if (
      Object.keys(createdGroupsRef.current).some((k) => k.toLowerCase() === cleanNew.toLowerCase())
    ) {
      setCustomCreatedGroups((prev) => {
        const next = { ...prev }
        for (const k of Object.keys(next)) {
          if (k.toLowerCase() === cleanNew.toLowerCase()) {
            next[k] = color
          }
        }
        return next
      })
    }
    setGroupRegistryVersion((v) => v + 1)

    if (!isNewGroup) {
      if (isTagRenamed) {
        window.api.goals
          .renameGroup(groupTag.trim(), cleanNew, color)
          ?.catch((err) => reportGroupSaveFailure(renameFailedMessage(groupTag, cleanNew), err))
      }
      const matchingGoals = dailyGoals.filter((g) => {
        if (isUntagged) return !g.groupTag?.trim() || g.groupTag.trim().toLowerCase() === 'untagged'
        return g.groupTag && g.groupTag.trim().toLowerCase() === groupTag.trim().toLowerCase()
      })
      if (matchingGoals.length > 0) {
        const updated = matchingGoals.map((g) => assignGroup(g, cleanNew, color))
        await updateMultipleGoals(updated)
      }

      const currentFilter = getFilter()
      if (
        (isUntagged && currentFilter === '__untagged__') ||
        (!isUntagged && currentFilter.toLowerCase() === groupTag.trim().toLowerCase())
      ) {
        onFilterChangeRef.current?.(cleanNew)
      }
    }

    setEditGroupModal(null)
  }, [
    editGroupModal,
    dailyGoals,
    updateMultipleGoals,
    getFilter,
    groupExists,
    setCustomCreatedGroups
  ])

  // Save changes from inline header rename
  const handleInlineRenameConfirm = useCallback(async () => {
    if (!inlineEditingGroup) return
    const { originalTag, currentTag, isUntagged } = inlineEditingGroup
    const cleanNew = currentTag.trim()
    if (!cleanNew || (!isUntagged && cleanNew === originalTag.trim())) {
      setInlineEditingGroup(null)
      return
    }

    if (groupExists(cleanNew, isUntagged ? '' : originalTag)) {
      setInlineEditingGroup(null)
      setEditGroupModal({
        groupTag: originalTag,
        newTag: cleanNew,
        color: getPreferredGroupColor(cleanNew),
        taskCount: dailyGoals.filter((g) => {
          const tag = g.groupTag?.trim().toLowerCase() || 'untagged'
          return tag === (isUntagged ? 'untagged' : originalTag.trim().toLowerCase())
        }).length,
        isUntagged,
        confirmMerge: cleanNew
      })
      return
    }

    const prefColor = getPreferredGroupColor(isUntagged ? cleanNew : originalTag)
    saveGroupColor(cleanNew, prefColor)
    if (!isUntagged && cleanNew !== originalTag.trim()) {
      window.api.goals
        .renameGroup(originalTag.trim(), cleanNew, prefColor)
        ?.catch((err) => reportGroupSaveFailure(renameFailedMessage(originalTag, cleanNew), err))
      if (cleanNew.toLowerCase() !== originalTag.trim().toLowerCase()) {
        deleteSavedGroupColor(originalTag.trim())
      }
      setCustomCreatedGroups((prev) => {
        const next = { ...prev }
        for (const k of Object.keys(next)) {
          if (k.toLowerCase() === originalTag.trim().toLowerCase()) delete next[k]
        }
        next[cleanNew] = prefColor
        return next
      })
    }

    const matchingGoals = dailyGoals.filter((g) => {
      if (isUntagged) return !g.groupTag?.trim() || g.groupTag.trim().toLowerCase() === 'untagged'
      return g.groupTag && g.groupTag.trim().toLowerCase() === originalTag.trim().toLowerCase()
    })
    if (matchingGoals.length > 0) {
      const updated = matchingGoals.map((g) => assignGroup(g, cleanNew, prefColor))
      await updateMultipleGoals(updated)
    }

    const currentFilter = getFilter()
    if (
      (isUntagged && currentFilter === '__untagged__') ||
      (!isUntagged && currentFilter.toLowerCase() === originalTag.trim().toLowerCase())
    ) {
      onFilterChangeRef.current?.(cleanNew)
    }

    setInlineEditingGroup(null)
  }, [
    inlineEditingGroup,
    dailyGoals,
    updateMultipleGoals,
    getFilter,
    groupExists,
    setCustomCreatedGroups
  ])

  // Dissolve/ungroup: Remove group tag from tasks so they remain as Untagged
  const handleDissolveGroup = useCallback(
    async (groupTag: string) => {
      const cleanTag = groupTag.trim()
      deleteSavedGroupColor(cleanTag)
      setCustomCreatedGroups((prev) => {
        const next = { ...prev }
        for (const k of Object.keys(next)) {
          if (k.toLowerCase() === cleanTag.toLowerCase()) delete next[k]
        }
        return next
      })
      setGroupRegistryVersion((v) => v + 1)

      // The server ungroups open tasks on every date and keeps completed ones' group as history;
      // the board reloads when it reports the change
      try {
        await window.api.goals.renameGroup(cleanTag, '')
      } catch (err) {
        console.error('useGoalsGroupManagement: ungrouping failed:', err)
        toast?.error('Could not ungroup these tasks. Please try again.', 'Ungroup Failed')
        return
      }

      if (getFilter().toLowerCase() === cleanTag.toLowerCase()) {
        onFilterChangeRef.current?.('all')
      }
      setActiveGroupMenu(null)
    },
    [getFilter, setCustomCreatedGroups, toast]
  )

  // Permanently delete all tasks in a group (or untagged tasks)
  const handleDeleteGroupWithTasks = useCallback(
    async (groupTag: string, isUntagged = false) => {
      const cleanTag = groupTag.trim()
      if (!isUntagged) {
        deleteSavedGroupColor(cleanTag)
        setCustomCreatedGroups((prev) => {
          const next = { ...prev }
          for (const k of Object.keys(next)) {
            if (k.toLowerCase() === cleanTag.toLowerCase()) delete next[k]
          }
          return next
        })
        setGroupRegistryVersion((v) => v + 1)
      }

      const matchingGoals = dailyGoals.filter((g) => {
        if (isUntagged) return !g.groupTag?.trim() || g.groupTag.trim().toLowerCase() === 'untagged'
        return g.groupTag && g.groupTag.trim().toLowerCase() === cleanTag.toLowerCase()
      })

      if (matchingGoals.length > 0) {
        await deleteMultipleGoals(matchingGoals)
      }

      const currentFilter = getFilter()
      if (
        (isUntagged && currentFilter === '__untagged__') ||
        (!isUntagged && currentFilter.toLowerCase() === cleanTag.toLowerCase())
      ) {
        onFilterChangeRef.current?.('all')
      }
      setActiveGroupMenu(null)
    },
    [dailyGoals, deleteMultipleGoals, getFilter, setCustomCreatedGroups]
  )

  // Assign task to a group or remove it
  const handleAssignTaskGroup = useCallback(
    async (goal: Task, tag?: string, color?: string) => {
      const cleanTag = tag?.trim() || undefined
      const resolvedColor = cleanTag
        ? color || goal.groupColor || getPreferredGroupColor(cleanTag)
        : undefined

      if (cleanTag && resolvedColor) {
        saveGroupColor(cleanTag, resolvedColor as GroupColorId)
        setGroupRegistryVersion((v) => v + 1)
      }

      await onUpdateDailyGoal(assignGroup(goal, cleanTag, resolvedColor))
      setContextMenu?.(null)
    },
    [onUpdateDailyGoal, setContextMenu]
  )

  return {
    groupRegistryVersion,
    setGroupRegistryVersion,
    customCreatedGroups,
    activeGroupColorPicker,
    setActiveGroupColorPicker,
    activeGroupMenu,
    setActiveGroupMenu,
    editGroupModal,
    setEditGroupModal,
    inlineEditingGroup,
    setInlineEditingGroup,
    updateGroupColorTheme,
    moveWholeGroup,
    handleSaveEditGroup,
    handleInlineRenameConfirm,
    handleDissolveGroup,
    handleDeleteGroupWithTasks,
    handleAssignTaskGroup
  }
}
