import type { Task } from '@shared/types/task'
import type { GroupColorId } from '../../lib/groupTheme'

export interface ExistingGroup {
  tag: string
  color: GroupColorId
}

export interface GroupCounts {
  counts: Record<string, number>
  activeCounts: Record<string, number>
  inProgressCounts: Record<string, number>
  untagged: number
  untaggedActive: number
  untaggedInProgress: number
  total: number
}

export type GroupStripItem =
  | {
      kind: 'group'
      key: string
      tag: string
      color: GroupColorId
      count: number
      activeCount: number
      inProgressCount: number
    }
  | {
      kind: 'untagged'
      key: '__untagged__'
      tag: 'Untagged'
      count: number
      activeCount: number
      inProgressCount: number
    }

interface SortMetrics {
  kind: 'group' | 'untagged'
  tag: string
  count: number
  activeCount: number
  inProgressCount: number
}

function getRelevanceTier(item: SortMetrics): number {
  if (item.activeCount > 0) return 0
  if (item.count > 0) return 1
  return 2
}

function compareGroupMetrics(a: SortMetrics, b: SortMetrics): number {
  const tierDiff = getRelevanceTier(a) - getRelevanceTier(b)
  if (tierDiff !== 0) return tierDiff

  if (a.activeCount !== b.activeCount) return b.activeCount - a.activeCount
  if (a.inProgressCount !== b.inProgressCount) return b.inProgressCount - a.inProgressCount
  if (a.count !== b.count) return b.count - a.count

  // Keep named groups ahead of Untagged when activity and counts are tied
  if (a.kind !== b.kind) return a.kind === 'group' ? -1 : 1

  const baseCmp = a.tag.localeCompare(b.tag, undefined, { sensitivity: 'base' })
  if (baseCmp !== 0) return baseCmp
  return a.tag.localeCompare(b.tag)
}

/**
 * Computes total, active (planned + in_progress), and in-progress task counts
 * per normalized lowercase group tag and for untagged tasks.
 */
export function computeRawGroupCounts(dailyGoals: Task[]): {
  countsByKey: Record<string, number>
  activeByKey: Record<string, number>
  inProgressByKey: Record<string, number>
  untagged: number
  untaggedActive: number
  untaggedInProgress: number
  total: number
} {
  const countsByKey: Record<string, number> = {}
  const activeByKey: Record<string, number> = {}
  const inProgressByKey: Record<string, number> = {}
  let untagged = 0
  let untaggedActive = 0
  let untaggedInProgress = 0

  for (const goal of dailyGoals) {
    const tag = goal.groupTag?.trim()
    const isActive = goal.status !== 'done'
    const isInProgress = goal.status === 'in_progress'

    if (tag && tag.toLowerCase() !== 'untagged') {
      const lower = tag.toLowerCase()
      countsByKey[lower] = (countsByKey[lower] || 0) + 1
      if (isActive) activeByKey[lower] = (activeByKey[lower] || 0) + 1
      if (isInProgress) inProgressByKey[lower] = (inProgressByKey[lower] || 0) + 1
    } else {
      untagged++
      if (isActive) untaggedActive++
      if (isInProgress) untaggedInProgress++
    }
  }

  return {
    countsByKey,
    activeByKey,
    inProgressByKey,
    untagged,
    untaggedActive,
    untaggedInProgress,
    total: dailyGoals.length
  }
}

/**
 * Sorts named groups by usefulness: active groups first (by active count,
 * in-progress count, total count), then done-only groups, then empty groups A-Z.
 */
export function sortExistingGroups(
  groups: ExistingGroup[],
  countsByKey: Record<string, number>,
  activeByKey: Record<string, number>,
  inProgressByKey: Record<string, number>
): ExistingGroup[] {
  return [...groups].sort((a, b) => {
    const keyA = a.tag.toLowerCase()
    const keyB = b.tag.toLowerCase()
    return compareGroupMetrics(
      {
        kind: 'group',
        tag: a.tag,
        count: countsByKey[keyA] || 0,
        activeCount: activeByKey[keyA] || 0,
        inProgressCount: inProgressByKey[keyA] || 0
      },
      {
        kind: 'group',
        tag: b.tag,
        count: countsByKey[keyB] || 0,
        activeCount: activeByKey[keyB] || 0,
        inProgressCount: inProgressByKey[keyB] || 0
      }
    )
  })
}

/**
 * Builds the sorted sequence of pills for the group filter strip, placing
 * Untagged in its activity tier ahead of done-only or empty groups.
 */
export function buildGroupStripItems(
  existingGroups: ExistingGroup[],
  groupCounts: GroupCounts
): GroupStripItem[] {
  const items: GroupStripItem[] = existingGroups.map((g) => {
    const key = g.tag.toLowerCase()
    return {
      kind: 'group',
      key,
      tag: g.tag,
      color: g.color,
      count: groupCounts.counts[g.tag] ?? groupCounts.counts[key] ?? 0,
      activeCount: groupCounts.activeCounts[g.tag] ?? groupCounts.activeCounts[key] ?? 0,
      inProgressCount: groupCounts.inProgressCounts[g.tag] ?? groupCounts.inProgressCounts[key] ?? 0
    }
  })

  if (groupCounts.untagged > 0) {
    items.push({
      kind: 'untagged',
      key: '__untagged__',
      tag: 'Untagged',
      count: groupCounts.untagged,
      activeCount: groupCounts.untaggedActive,
      inProgressCount: groupCounts.untaggedInProgress
    })
  }

  return items.sort(compareGroupMetrics)
}
