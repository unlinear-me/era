import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyTaskEdit,
  assignGroup,
  inProgressInBoardOrder,
  toUpdatePayload
} from '../../src/renderer/src/lib/taskEdit'
import { makeTask } from '../support/factories'

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-03-10T10:00:00'), toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('editing a task', () => {
  it('keeps the date of a past or future task', () => {
    const edit = (date: string): string => applyTaskEdit(makeTask({ date }), { title: 'x' }).date
    expect(edit('2026-03-08')).toBe('2026-03-08')
    expect(edit('2026-03-12')).toBe('2026-03-12')
  })

  it('moves a past task to today when it becomes due today', () => {
    const task = makeTask({ date: '2026-03-08' })
    expect(applyTaskEdit(task, { title: 'x', deadline: '2026-03-10' }).date).toBe('2026-03-10')
  })

  it('moves a future task to today when it becomes due today', () => {
    const task = makeTask({ date: '2026-03-12' })
    const edited = applyTaskEdit(task, { title: 'x', deadline: '2026-03-10T17:00:00' })
    expect(edited.date).toBe('2026-03-10')
  })

  it('sends emptied fields as cleared, because missing ones mean unchanged', () => {
    const task = makeTask({ note: 'n', deadline: '2026-04-01', groupTag: 'g' })
    expect(applyTaskEdit(task, { title: 'x' })).toMatchObject({
      note: '',
      deadline: '',
      groupTag: ''
    })
    expect(toUpdatePayload(makeTask({ note: undefined })).note).toBe('')
  })
})

describe('moving between groups', () => {
  it('turns learning on and off with the group', () => {
    const learning = assignGroup(makeTask(), 'Learning', 'blue')
    expect(learning.goalType).toBe('learning')
    expect(assignGroup(learning, 'work', 'red').goalType).toBe('work')
  })

  it('a scheduled revision stays a learning task in any group', () => {
    const revision = makeTask({
      groupTag: 'learning',
      goalType: 'learning',
      recallTaskKind: 'recall'
    })
    expect(assignGroup(revision, 'work', 'red').goalType).toBe('learning')
  })
})

it('picks tasks in progress in board order, whatever order they were loaded in', () => {
  const tasks = [
    makeTask({ id: 'planned', status: 'planned', sortOrder: 0 }),
    makeTask({ id: 'later', status: 'in_progress', sortOrder: 20 }),
    makeTask({
      id: 'deleted',
      status: 'in_progress',
      sortOrder: 1,
      deletedAt: '2026-03-10T09:00:00Z'
    }),
    makeTask({
      id: 'top',
      status: 'in_progress',
      sortOrder: 10,
      createdAt: '2026-03-10T09:00:00Z'
    }),
    makeTask({
      id: 'top-older',
      status: 'in_progress',
      sortOrder: 10,
      createdAt: '2026-03-09T09:00:00Z'
    })
  ]
  expect(inProgressInBoardOrder(tasks).map((t) => t.id)).toEqual(['top-older', 'top', 'later'])
})
