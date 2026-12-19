import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { type AppSettings } from '@shared/types/settings'
import { type Task, DEFAULT_SORT_ORDER } from '@shared/types/task'
import { type SyncTarget } from '@shared/types/sync'
import { type ColumnId, type SortOption } from '../types'
import { resolveCanonicalTag } from '../groupPartitioning'
import {
  getPreferredGroupColor,
  ensureUniqueGroupColors,
  type GroupColorId
} from '@/lib/groupTheme'
import {
  computeRawGroupCounts,
  sortExistingGroups,
  type ExistingGroup,
  type GroupCounts
} from '../groupStrip'

export type { ExistingGroup, GroupCounts }

export interface UseGoalsOrganizeReturn {
  selectedGroupFilter: string | 'all'
  setSelectedGroupFilter: (filter: string | 'all') => void
  sortOption: SortOption
  setSortOption: (sort: SortOption) => void
  groupByTag: boolean
  setGroupByTag: (group: boolean | ((prev: boolean) => boolean)) => void
  collapsedGroups: Record<string, boolean>
  setCollapsedGroups: React.Dispatch<React.SetStateAction<Record<string, boolean>>>
  toggleGroupCollapse: (key: string) => void
  collapsedCols: Record<ColumnId, boolean>
  /** Changes which columns are collapsed and saves the choice. */
  updateCollapsedCols: (
    change: (prev: Record<ColumnId, boolean>) => Record<ColumnId, boolean>
  ) => void
  toggleCollapse: (colId: ColumnId) => void
  toggleFocusMode: () => void
  existingGroups: ExistingGroup[]
  groupCounts: GroupCounts
  processedGoalsByColumn: Record<ColumnId, Task[]>
}

export function useGoalsOrganize(
  dailyGoals: Task[],
  customCreatedGroups: Record<string, GroupColorId> = {},
  groupRegistryVersion = 0
): UseGoalsOrganizeReturn {
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<string | 'all'>('all')
  const [sortOption, setSortOptionState] = useState<SortOption>('due-date')
  const [groupByTag, setGroupByTagState] = useState<boolean>(true)
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
  const [collapsedCols, setCollapsedCols] = useState<Record<ColumnId, boolean>>({
    planned: false,
    in_progress: false,
    done: false
  })

  // Hydrate settings from SQLite / AppSettings on mount and sync on live data updates
  useEffect(() => {
    const loadSettings = (): void => {
      window.api.settings
        .get()
        .then((settings: AppSettings) => {
          if (
            settings?.sortOption &&
            (settings.sortOption === 'due-date' ||
              settings.sortOption === 'alpha-asc' ||
              settings.sortOption === 'alpha-desc' ||
              settings.sortOption === 'manual' ||
              settings.sortOption === 'newest' ||
              settings.sortOption === 'oldest')
          ) {
            setSortOptionState(settings.sortOption as SortOption)
          }
          if (typeof settings?.groupByTag === 'boolean') setGroupByTagState(settings.groupByTag)
          if (settings?.collapsedColumns) {
            const colState = {
              planned: Boolean(settings.collapsedColumns.planned),
              in_progress: Boolean(settings.collapsedColumns.in_progress),
              done: Boolean(settings.collapsedColumns.done)
            }
            setCollapsedCols(colState)
          }
        })
        .catch((err) => console.warn('useGoalsOrganize: loadSettings failed:', err))
    }

    loadSettings()

    const unsub = window.api.events.onDataUpdated((target?: SyncTarget) => {
      if (!target || target.syncSettings) {
        loadSettings()
      }
    })

    return () => {
      if (typeof unsub === 'function') unsub()
    }
  }, [])

  const setSortOption = useCallback((opt: SortOption) => {
    setSortOptionState(opt)
    window.api.settings
      .patch({ sortOption: opt })
      .catch((err) => console.warn('useGoalsOrganize: failed to patch sortOption:', err))
  }, [])

  const setGroupByTag = useCallback(
    (group: boolean | ((prev: boolean) => boolean)) => {
      const next = typeof group === 'function' ? group(groupByTag) : group
      setGroupByTagState(next)
      window.api.settings
        .patch({ groupByTag: next })
        .catch((err) => console.warn('useGoalsOrganize: failed to patch groupByTag:', err))
    },
    [groupByTag]
  )

  const persistCollapsedColumns = useCallback((cols: Record<ColumnId, boolean>) => {
    window.api.settings
      .patch({ collapsedColumns: cols })
      .catch((err) => console.warn('useGoalsOrganize: failed to patch collapsedColumns:', err))
  }, [])

  // Saved outside the state updater, which React may run more than once
  const collapsedColsRef = useRef(collapsedCols)
  collapsedColsRef.current = collapsedCols
  const updateCollapsedCols = useCallback<UseGoalsOrganizeReturn['updateCollapsedCols']>(
    (change) => {
      const prev = collapsedColsRef.current
      const next = change(prev)
      if (next === prev) return
      collapsedColsRef.current = next
      setCollapsedCols(next)
      persistCollapsedColumns(next)
    },
    [persistCollapsedColumns]
  )

  const toggleCollapse = useCallback(
    (colId: ColumnId) => updateCollapsedCols((prev) => ({ ...prev, [colId]: !prev[colId] })),
    [updateCollapsedCols]
  )

  const toggleFocusMode = useCallback(() => {
    updateCollapsedCols((prev) =>
      prev.planned && prev.done && !prev.in_progress
        ? { planned: false, in_progress: false, done: false }
        : { planned: true, in_progress: false, done: true }
    )
  }, [updateCollapsedCols])

  const toggleGroupCollapse = useCallback((key: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [key]: !prev[key]
    }))
  }, [])

  const rawGroupCounts = useMemo(() => computeRawGroupCounts(dailyGoals), [dailyGoals])

  const existingGroups = useMemo<ExistingGroup[]>(() => {
    const activeTags = dailyGoals
      .map((g) => g.groupTag?.trim())
      .filter((t): t is string => Boolean(t && t.toLowerCase() !== 'untagged'))
    const combined = Array.from(new Set([...activeTags, ...Object.keys(customCreatedGroups)]))
    const uniqueMap = ensureUniqueGroupColors(combined, customCreatedGroups, false)

    const map = new Map<string, { displayTag: string; color: GroupColorId }>()

    for (const [tag, color] of Object.entries(customCreatedGroups)) {
      const clean = tag.trim()
      if (clean && clean.toLowerCase() !== 'untagged') {
        const key = clean.toLowerCase()
        const uniqueColor = uniqueMap[key] || color || getPreferredGroupColor(clean)
        map.set(key, { displayTag: clean, color: uniqueColor })
      }
    }

    for (const g of dailyGoals) {
      const tag = g.groupTag?.trim()
      if (tag && tag.toLowerCase() !== 'untagged') {
        const key = tag.toLowerCase()
        const uniqueColor = uniqueMap[key] || getPreferredGroupColor(tag)
        const existing = map.get(key)
        if (existing) {
          existing.displayTag = resolveCanonicalTag(existing.displayTag, tag)
          existing.color = uniqueColor
        } else {
          map.set(key, { displayTag: tag, color: uniqueColor })
        }
      }
    }

    void groupRegistryVersion
    const unsorted = Array.from(map.values()).map(({ displayTag, color }) => ({
      tag: displayTag,
      color: color || getPreferredGroupColor(displayTag)
    }))

    return sortExistingGroups(
      unsorted,
      rawGroupCounts.countsByKey,
      rawGroupCounts.activeByKey,
      rawGroupCounts.inProgressByKey
    )
  }, [dailyGoals, customCreatedGroups, groupRegistryVersion, rawGroupCounts])

  const groupCounts = useMemo<GroupCounts>(() => {
    const counts: Record<string, number> = {}
    const activeCounts: Record<string, number> = {}
    const inProgressCounts: Record<string, number> = {}

    const assignKey = (tag: string): void => {
      const lower = tag.toLowerCase()
      const total = rawGroupCounts.countsByKey[lower] || 0
      const active = rawGroupCounts.activeByKey[lower] || 0
      const inProgress = rawGroupCounts.inProgressByKey[lower] || 0
      counts[tag] = total
      counts[lower] = total
      activeCounts[tag] = active
      activeCounts[lower] = active
      inProgressCounts[tag] = inProgress
      inProgressCounts[lower] = inProgress
    }

    for (const eg of existingGroups) {
      assignKey(eg.tag)
    }

    for (const g of dailyGoals) {
      const tag = g.groupTag?.trim()
      if (tag && tag.toLowerCase() !== 'untagged') {
        assignKey(tag)
      }
    }

    return {
      counts,
      activeCounts,
      inProgressCounts,
      untagged: rawGroupCounts.untagged,
      untaggedActive: rawGroupCounts.untaggedActive,
      untaggedInProgress: rawGroupCounts.untaggedInProgress,
      total: rawGroupCounts.total
    }
  }, [dailyGoals, existingGroups, rawGroupCounts])

  useEffect(() => {
    if (selectedGroupFilter !== 'all' && selectedGroupFilter !== '__untagged__') {
      const exists = existingGroups.some(
        (g) => g.tag.toLowerCase() === selectedGroupFilter.toLowerCase()
      )
      if (!exists) {
        setSelectedGroupFilter('all')
      }
    }
  }, [existingGroups, selectedGroupFilter])

  const processedGoalsByColumn = useMemo(() => {
    const map: Record<ColumnId, Task[]> = {
      planned: [],
      in_progress: [],
      done: []
    }

    let filtered = dailyGoals
    if (selectedGroupFilter !== 'all') {
      if (selectedGroupFilter === '__untagged__') {
        filtered = filtered.filter(
          (g) => !g.groupTag?.trim() || g.groupTag.trim().toLowerCase() === 'untagged'
        )
      } else {
        filtered = filtered.filter(
          (g) => g.groupTag?.trim().toLowerCase() === selectedGroupFilter.toLowerCase()
        )
      }
    }

    for (const g of filtered) {
      if (g.status === 'in_progress') map.in_progress.push(g)
      else if (g.status === 'done') map.done.push(g)
      else if (g.status === 'planned') map.planned.push(g)
    }

    const sortFn = (a: Task, b: Task): number => {
      if (sortOption === 'alpha-asc') {
        const cmp = a.title.localeCompare(b.title)
        return cmp !== 0 ? cmp : a.createdAt.localeCompare(b.createdAt)
      }
      if (sortOption === 'alpha-desc') {
        const cmp = b.title.localeCompare(a.title)
        return cmp !== 0 ? cmp : a.createdAt.localeCompare(b.createdAt)
      }
      if (sortOption === 'due-date') {
        if (!a.deadline && !b.deadline) return a.createdAt.localeCompare(b.createdAt)
        if (!a.deadline) return 1
        if (!b.deadline) return -1
        const deadA = a.deadline.length === 10 ? `${a.deadline}T23:59:59` : a.deadline
        const deadB = b.deadline.length === 10 ? `${b.deadline}T23:59:59` : b.deadline
        const timeA = Date.parse(deadA)
        const timeB = Date.parse(deadB)
        if (!Number.isNaN(timeA) && !Number.isNaN(timeB)) {
          const diff = timeA - timeB
          if (diff !== 0) return diff
        } else {
          const cmp = deadA.localeCompare(deadB)
          if (cmp !== 0) return cmp
        }
        return a.createdAt.localeCompare(b.createdAt)
      }
      if (sortOption === 'newest') return b.createdAt.localeCompare(a.createdAt)
      if (sortOption === 'oldest') return a.createdAt.localeCompare(b.createdAt)
      const orderA = typeof a.sortOrder === 'number' ? a.sortOrder : DEFAULT_SORT_ORDER
      const orderB = typeof b.sortOrder === 'number' ? b.sortOrder : DEFAULT_SORT_ORDER
      if (orderA !== orderB) return orderA - orderB
      return a.createdAt.localeCompare(b.createdAt)
    }

    map.planned.sort(sortFn)
    map.in_progress.sort(sortFn)
    map.done.sort(sortFn)

    return map
  }, [dailyGoals, selectedGroupFilter, sortOption])

  return {
    selectedGroupFilter,
    setSelectedGroupFilter,
    sortOption,
    setSortOption,
    groupByTag,
    setGroupByTag,
    collapsedGroups,
    setCollapsedGroups,
    toggleGroupCollapse,
    collapsedCols,
    updateCollapsedCols,
    toggleCollapse,
    toggleFocusMode,
    existingGroups,
    groupCounts,
    processedGoalsByColumn
  }
}
