import { describe, expect, it } from 'vitest'
import {
  buildGroupStripItems,
  computeRawGroupCounts,
  sortExistingGroups,
  type ExistingGroup,
  type GroupCounts
} from '../../src/renderer/src/components/goals/groupStrip'
import { makeTask } from '../support/factories'

function makeCountsFromGoals(tasks: ReturnType<typeof makeTask>[]): GroupCounts {
  const raw = computeRawGroupCounts(tasks)
  return {
    counts: { ...raw.countsByKey },
    activeCounts: { ...raw.activeByKey },
    inProgressCounts: { ...raw.inProgressByKey },
    untagged: raw.untagged,
    untaggedActive: raw.untaggedActive,
    untaggedInProgress: raw.untaggedInProgress,
    total: raw.total
  }
}

describe('groupStrip sorting', () => {
  it('ranks active groups by active count, then in-progress count, then total count, then name', () => {
    const tasks = [
      // Alpha: 2 active (0 in_progress), 1 done => total 3
      makeTask({ groupTag: 'Alpha', status: 'planned' }),
      makeTask({ groupTag: 'Alpha', status: 'planned' }),
      makeTask({ groupTag: 'Alpha', status: 'done' }),
      // Beta: 2 active (1 in_progress), 0 done => total 2 (beats Alpha via in_progress)
      makeTask({ groupTag: 'Beta', status: 'in_progress' }),
      makeTask({ groupTag: 'Beta', status: 'planned' }),
      // Gamma: 3 active => top
      makeTask({ groupTag: 'Gamma', status: 'planned' }),
      makeTask({ groupTag: 'Gamma', status: 'planned' }),
      makeTask({ groupTag: 'Gamma', status: 'planned' }),
      // DoneOnly: 0 active, 4 done => Tier 2
      makeTask({ groupTag: 'DoneOnly', status: 'done' }),
      makeTask({ groupTag: 'DoneOnly', status: 'done' }),
      makeTask({ groupTag: 'DoneOnly', status: 'done' }),
      makeTask({ groupTag: 'DoneOnly', status: 'done' })
    ]

    const groups: ExistingGroup[] = [
      { tag: 'zeta', color: 'zinc' },
      { tag: 'DoneOnly', color: 'slate' },
      { tag: 'Alpha', color: 'blue' },
      { tag: 'emptyA', color: 'cyan' },
      { tag: 'Beta', color: 'indigo' },
      { tag: 'Gamma', color: 'teal' }
    ]

    const raw = computeRawGroupCounts(tasks)
    const sorted = sortExistingGroups(groups, raw.countsByKey, raw.activeByKey, raw.inProgressByKey)

    expect(sorted.map((g) => g.tag)).toEqual([
      'Gamma',
      'Beta',
      'Alpha',
      'DoneOnly',
      'emptyA',
      'zeta'
    ])
  })

  it('places Untagged right after All when all named groups are empty', () => {
    const tasks = [makeTask({ status: 'planned' })]
    const emptyGroups: ExistingGroup[] = [
      { tag: 'sd', color: 'purple' },
      { tag: 'a', color: 'blue' },
      { tag: 'fds', color: 'slate' },
      { tag: 'dsf', color: 'plum' }
    ]

    const counts = makeCountsFromGoals(tasks)
    const items = buildGroupStripItems(emptyGroups, counts)

    expect(items.map((i) => i.tag)).toEqual(['Untagged', 'a', 'dsf', 'fds', 'sd'])
  })

  it('places Untagged within its activity tier while keeping named groups ahead on ties', () => {
    const tasks = [
      makeTask({ groupTag: 'Deep', status: 'planned' }),
      makeTask({ groupTag: 'Deep', status: 'planned' }),
      makeTask({ groupTag: 'Deep', status: 'planned' }),
      makeTask({ groupTag: 'Light', status: 'planned' }),
      makeTask({ status: 'planned' }),
      makeTask({ status: 'planned' }),
      makeTask({ status: 'planned' }),
      makeTask({ groupTag: 'Finished', status: 'done' })
    ]

    const groups: ExistingGroup[] = [
      { tag: 'Unused', color: 'zinc' },
      { tag: 'Light', color: 'cyan' },
      { tag: 'Finished', color: 'slate' },
      { tag: 'Deep', color: 'blue' }
    ]

    const counts = makeCountsFromGoals(tasks)
    const items = buildGroupStripItems(groups, counts)

    expect(items.map((i) => `${i.tag}:${i.count}`)).toEqual([
      'Deep:3',
      'Untagged:3',
      'Light:1',
      'Finished:1',
      'Unused:0'
    ])
  })

  it('keeps done-only Untagged ahead of zero-count empty groups and omits Untagged when 0', () => {
    const doneUntaggedTasks = [makeTask({ status: 'done' })]
    const emptyGroups: ExistingGroup[] = [
      { tag: 'z', color: 'zinc' },
      { tag: 'a', color: 'blue' }
    ]

    const doneItems = buildGroupStripItems(emptyGroups, makeCountsFromGoals(doneUntaggedTasks))
    expect(doneItems.map((i) => i.tag)).toEqual(['Untagged', 'a', 'z'])

    const noUntaggedItems = buildGroupStripItems(emptyGroups, makeCountsFromGoals([]))
    expect(noUntaggedItems.map((i) => i.tag)).toEqual(['a', 'z'])
  })

  it('handles case-insensitive group count lookups without losing canonical tag names', () => {
    const tasks = [
      makeTask({ groupTag: 'Work', status: 'in_progress' }),
      makeTask({ groupTag: 'work', status: 'planned' })
    ]
    const raw = computeRawGroupCounts(tasks)
    const groups: ExistingGroup[] = [
      { tag: 'Other', color: 'cyan' },
      { tag: 'Work', color: 'blue' }
    ]
    const sorted = sortExistingGroups(groups, raw.countsByKey, raw.activeByKey, raw.inProgressByKey)
    expect(sorted.map((g) => g.tag)).toEqual(['Work', 'Other'])

    const counts: GroupCounts = {
      counts: { Work: 2, work: 2 },
      activeCounts: { Work: 2, work: 2 },
      inProgressCounts: { Work: 1, work: 1 },
      untagged: 0,
      untaggedActive: 0,
      untaggedInProgress: 0,
      total: 2
    }
    const items = buildGroupStripItems(sorted, counts)
    expect(items).toMatchObject([
      { kind: 'group', tag: 'Work', count: 2, activeCount: 2, inProgressCount: 1 },
      { kind: 'group', tag: 'Other', count: 0, activeCount: 0, inProgressCount: 0 }
    ])
  })
})
