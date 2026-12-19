import { describe, expect, it, vi } from 'vitest'
import {
  commitDrop,
  type DropContext
} from '../../src/renderer/src/components/goals/dragDrop/commitDrop'
import { type ColumnId, type DragState } from '../../src/renderer/src/components/goals/types'
import { partitionColumnGroups } from '../../src/renderer/src/components/goals/groupPartitioning'
import type { Task } from '@shared/types/task'
import { makeTask } from '../support/factories'

const goals = [
  makeTask({ id: 'a', sortOrder: 1000, groupTag: 'work', groupColor: 'red' }),
  makeTask({ id: 'b', sortOrder: 2000 }),
  makeTask({ id: 'c', sortOrder: 3000, groupTag: 'home', groupColor: 'blue' }),
  makeTask({ id: 'd', sortOrder: 1000, status: 'done', completedAt: '2026-03-01T10:00:00.000Z' })
]
const statusOf = { planned: 'planned', in_progress: 'in_progress', done: 'done' } as const

/** Performs a drop and returns what was saved. */
async function drop(
  drag: Partial<Omit<DragState, 'payload'>> & { payload: Partial<DragState['payload']> },
  context: Partial<DropContext>
): Promise<Task[]> {
  const saved: Task[] = []
  await commitDrop({
    drag: {
      type: 'card',
      sourceCol: 'planned',
      originX: 0,
      originY: 0,
      x: 0,
      y: 0,
      active: true,
      ...drag,
      payload: { title: '', ...drag.payload }
    },
    hoverTarget: null,
    hoverGroupTarget: null,
    detectDropColumn: () => null,
    groupByTag: true,
    getGoals: () => goals,
    getFullGoalsForColumn: (col: ColumnId, exclude: string[] = []) =>
      goals.filter((g) => g.status === statusOf[col] && !exclude.includes(g.id)),
    applyLocalUpdates: vi.fn(),
    updateMultipleGoals: async (updates) => void saved.push(...updates),
    moveWholeGroup: async (moved, status) =>
      void saved.push(...moved.map((g) => ({ ...g, status }))),
    onRebalanceStart: vi.fn(),
    setManualSort: vi.fn(),
    clearSelection: vi.fn(),
    announce: vi.fn(),
    ...context
  })
  return saved
}

describe('dropping a card', () => {
  it('between two others gives it an order between theirs', async () => {
    const [moved] = await drop(
      { payload: { id: 'c' } },
      { hoverTarget: { type: 'card', targetGoalId: 'b', position: 'before', col: 'planned' } }
    )
    expect(moved.sortOrder).toBeGreaterThan(1000)
    expect(moved.sortOrder).toBeLessThan(2000)
  })

  it('into Completed marks it finished now', async () => {
    const [moved] = await drop({ payload: { id: 'a' } }, { detectDropColumn: () => 'done' })
    expect(moved.status).toBe('done')
    expect(Date.now() - Date.parse(moved.completedAt!)).toBeLessThan(5000)
  })

  it('within Completed keeps when it was finished', async () => {
    const [moved] = await drop(
      { payload: { id: 'd' }, sourceCol: 'done' },
      { detectDropColumn: () => 'done' }
    )
    expect(moved.completedAt).toBe('2026-03-01T10:00:00.000Z')
  })

  it('out of Completed reopens it', async () => {
    const [moved] = await drop(
      { payload: { id: 'd' }, sourceCol: 'done' },
      { detectDropColumn: () => 'planned' }
    )
    expect(moved).toMatchObject({ status: 'planned', completedAt: undefined })
  })

  it('onto a card of another group moves it there, but only when groups are shown', async () => {
    const hoverTarget = {
      type: 'card',
      targetGoalId: 'c',
      position: 'after',
      col: 'planned',
      groupTag: 'home'
    } as const
    const [grouped] = await drop({ payload: { id: 'a' } }, { hoverTarget })
    expect(grouped).toMatchObject({ groupTag: 'home', groupColor: 'blue' })
    const [flat] = await drop({ payload: { id: 'a' } }, { hoverTarget, groupByTag: false })
    expect(flat).toMatchObject({ groupTag: 'work', groupColor: 'red' })
  })

  it('onto the untagged section takes it out of its group', async () => {
    const [moved] = await drop(
      { payload: { id: 'a' } },
      { hoverTarget: { type: 'group', groupTag: 'Untagged', isUntagged: true, col: 'planned' } }
    )
    expect(moved.groupTag).toBeUndefined()
  })

  it('that was deleted meanwhile does nothing', async () => {
    expect(await drop({ payload: { id: 'gone' } }, { detectDropColumn: () => 'done' })).toEqual([])
  })

  it('intercepts vague task when dropped into in_progress', async () => {
    const vagueTask = makeTask({ id: 'vague', title: 'Work on billing', status: 'planned' })
    const interceptMock = vi.fn()
    const result = await drop(
      { payload: { id: 'vague' } },
      {
        getGoals: () => [...goals, vagueTask],
        detectDropColumn: () => 'in_progress',
        interceptAmbiguity: interceptMock
      }
    )
    expect(interceptMock).toHaveBeenCalledTimes(1)
    expect(interceptMock.mock.calls[0][0].title).toBe('Work on billing')
    // Was intercepted, so not directly committed yet
    expect(result).toEqual([])
  })

  it('allows concrete task dropped into in_progress without interception', async () => {
    const concreteTask = makeTask({
      id: 'concrete',
      title: 'Write unit test for Stripe webhook 404 response',
      status: 'planned'
    })
    const interceptMock = vi.fn()
    const [moved] = await drop(
      { payload: { id: 'concrete' } },
      {
        getGoals: () => [...goals, concreteTask],
        detectDropColumn: () => 'in_progress',
        interceptAmbiguity: interceptMock
      }
    )
    expect(interceptMock).not.toHaveBeenCalled()
    expect(moved.status).toBe('in_progress')
    expect(moved.title).toBe('Write unit test for Stripe webhook 404 response')
  })
})

it('a selection keeps its order when dropped', async () => {
  const moved = await drop(
    { type: 'multi', payload: { sourceGoalIds: ['a', 'c'] } },
    { detectDropColumn: () => 'in_progress' }
  )
  expect(moved.map((g) => [g.id, g.status])).toEqual([
    ['a', 'in_progress'],
    ['c', 'in_progress']
  ])
  expect(moved[0].sortOrder).toBeLessThan(moved[1].sortOrder!)
})

it('a group dropped on its own column stays', async () => {
  const moved = await drop(
    { type: 'group', payload: { sourceGoalIds: ['a'], groupTag: 'work' } },
    { detectDropColumn: () => 'planned' }
  )
  expect(moved).toEqual([])
})

it('tasks are grouped regardless of case', () => {
  const groups = partitionColumnGroups([
    makeTask({ groupTag: 'work' }),
    makeTask({ groupTag: 'Work ' }),
    makeTask({ groupTag: 'Untagged' }),
    makeTask()
  ])
  expect(groups.map((g) => [g.tag, g.goals.length])).toEqual([
    ['Work', 2],
    ['Untagged', 2]
  ])
})
