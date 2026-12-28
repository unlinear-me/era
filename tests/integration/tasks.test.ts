import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Task } from '@shared/types/task'
import { openData } from '../support/device'
import { DAY, makeLog } from '../support/factories'

const TODAY = '2026-03-10'
const TOMORROW = '2026-03-11'

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${TODAY}T10:00:00`), toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

const passTime = (ms: number): void => void vi.setSystemTime(Date.now() + ms)

describe('editing', () => {
  it('only changes the fields that were sent', async () => {
    const { goalsRepo } = openData()
    const task = await goalsRepo.addGoal(TODAY, ' Report ', undefined, 'note', 'work', 'red')
    await goalsRepo.updateGoal(TODAY, { id: task.id, date: TODAY, title: 'Final' } as Task)
    expect(await goalsRepo.getGoalById(task.id)).toMatchObject({
      title: 'Final',
      status: 'planned',
      note: 'note',
      groupTag: 'work'
    })
  })

  it('an edit that leaves out the status keeps a done task done, finished when it was', async () => {
    const { goalsRepo } = openData()
    const task = await goalsRepo.addGoal(TODAY, 'Report')
    const done = await goalsRepo.updateGoal(TODAY, {
      ...task,
      status: 'done',
      completedAt: `${TOMORROW}T09:00:00.000Z`
    })
    await goalsRepo.updateGoal(TODAY, { id: task.id, title: 'Renamed' } as Task)
    expect(await goalsRepo.getGoalById(task.id)).toMatchObject({
      title: 'Renamed',
      status: 'done',
      completedAt: done.completedAt,
      effectiveDate: done.effectiveDate
    })
  })

  it('an outdated copy cannot bring back a deleted or carried task', async () => {
    const { goalsRepo } = openData()
    const deleted = await goalsRepo.addGoal(TODAY, 'Deleted')
    const carried = await goalsRepo.addGoal(TODAY, 'Carried')
    await goalsRepo.deleteGoal(deleted.id)
    await goalsRepo.carryGoal(TODAY, TOMORROW, carried.id)

    await goalsRepo.updateGoal(TODAY, { ...deleted, title: 'stale' })
    await goalsRepo.updateGoals([{ ...carried, title: 'stale' }])

    expect(await goalsRepo.getGoals(TODAY)).toEqual([])
    expect((await goalsRepo.getGoals(TOMORROW)).map((g) => g.title)).toEqual(['Carried'])
  })

  it('a batch with one invalid task changes nothing', async () => {
    const { goalsRepo } = openData()
    const a = await goalsRepo.addGoal(TODAY, 'A')
    const b = await goalsRepo.addGoal(TODAY, 'B')
    await expect(
      goalsRepo.updateGoals([
        { ...a, title: 'changed' },
        { ...b, title: '  ' }
      ])
    ).rejects.toThrow('title is required')
    expect((await goalsRepo.getGoalById(a.id))?.title).toBe('A')
  })

  it('reopening clears the completion and records when, later than the completion', async () => {
    const { goalsRepo } = openData()
    const task = await goalsRepo.addGoal(TODAY, 'Report')
    const done = await goalsRepo.updateGoal(TODAY, { ...task, status: 'done' })
    const reopened = await goalsRepo.updateGoal(TODAY, { ...done, status: 'planned' })
    expect(reopened.completedAt).toBeUndefined()
    expect(Date.parse(reopened.reopenedAt!)).toBeGreaterThan(Date.parse(done.completedAt!))
  })

  it('a task finished on a later day counts on the day it was finished', async () => {
    const { goalsRepo, analyticsService } = openData()
    const task = await goalsRepo.addGoal(TODAY, 'Report')
    passTime(DAY)
    await goalsRepo.updateGoal(TODAY, { ...task, status: 'done' })
    const heatmap = await analyticsService.getHeatmapBreakdown()
    expect(heatmap[TOMORROW]).toMatchObject({ completedGoals: 1 })
    expect(heatmap[TODAY]).toBeUndefined()
  })
})

it('a new task goes to the bottom of the board, below tasks from other days', async () => {
  const { goalsRepo } = openData()
  const today = await goalsRepo.addGoal(TODAY, 'Today')
  const old = await goalsRepo.addGoal('2026-03-01', 'Overdue')
  await goalsRepo.updateGoal('2026-03-01', { ...old, status: 'in_progress', sortOrder: 50_000 })
  const added = await goalsRepo.addGoal(TODAY, 'New')
  const board = await goalsRepo.getBoardGoals(TODAY, true)
  expect(board.map((g) => g.id)).toEqual([today.id, old.id, added.id])
})

describe('carrying to another day', () => {
  it('moves open tasks only, once, and counts the postponements', async () => {
    const { goalsRepo } = openData()
    const open = await goalsRepo.addGoal(TODAY, 'Open', undefined, 'note')
    const done = await goalsRepo.addGoal(TODAY, 'Done')
    await goalsRepo.updateGoal(TODAY, { ...done, status: 'done' })

    const first = await goalsRepo.carryGoals(TODAY, TOMORROW, [open.id, done.id])
    const again = await goalsRepo.carryGoals(TODAY, TOMORROW, [open.id, done.id])
    expect(first).toHaveLength(1)
    expect(again.map((g) => g.id)).toEqual([first[0].id])

    await goalsRepo.carryGoal(TOMORROW, '2026-03-12', first[0].id)
    passTime(2 * DAY)
    const board = await goalsRepo.getBoardGoals('2026-03-12')
    expect(board.find((g) => g.title === 'Open')).toMatchObject({
      note: 'note',
      postponedCount: 2
    })
    expect(board.filter((g) => g.title === 'Open')).toHaveLength(1)
  })

  it('keeps a task that is being worked on in progress', async () => {
    const { goalsRepo } = openData()
    const working = await goalsRepo.addGoal(TODAY, 'Working')
    await goalsRepo.updateGoal(TODAY, { ...working, status: 'in_progress' })
    const waiting = await goalsRepo.addGoal(TODAY, 'Waiting')
    const carried = await goalsRepo.carryGoals(TODAY, TOMORROW, [working.id, waiting.id])
    const statusOf = (title: string): string | undefined =>
      carried.find((g) => g.title === title)?.status
    expect(statusOf('Working')).toBe('in_progress')
    expect(statusOf('Waiting')).toBe('planned')
  })

  it('keeps the time logged before', async () => {
    const { goalsRepo, logsRepo, analyticsService } = openData()
    const task = await goalsRepo.addGoal(TODAY, 'Report')
    const log = (day: string, goalId: string): Promise<void> =>
      logsRepo.appendLog(day, makeLog(`${day}T09:00:00`, `${day}T09:30:00`, { goalId }))
    await log(TODAY, task.id)
    const carried = await goalsRepo.carryGoal(TODAY, TOMORROW, task.id)
    await log(TOMORROW, carried.id)

    expect((await analyticsService.getGoalLoggedMinutesMap())[carried.id]).toBe(60)
    // The answer for a few tasks must match the one for all of them
    analyticsService.invalidateGoalMinutesCache()
    expect(await analyticsService.getGoalLoggedMinutesMap([carried.id])).toEqual({
      [carried.id]: 60
    })
  })
})

describe('trash', () => {
  it('restores a deleted task; carried originals are not in it', async () => {
    const { goalsRepo } = openData()
    const task = await goalsRepo.addGoal(TODAY, 'Deleted')
    const carried = await goalsRepo.addGoal(TODAY, 'Carried')
    await goalsRepo.deleteGoal(task.id)
    await goalsRepo.carryGoal(TODAY, TOMORROW, carried.id)

    expect((await goalsRepo.getDeletedGoals()).map((g) => g.title)).toEqual(['Deleted'])
    await goalsRepo.restoreGoal(task.id)
    expect((await goalsRepo.getGoals(TODAY)).map((g) => g.title)).toEqual(['Deleted'])
    expect(await goalsRepo.getDeletedGoalsCount()).toBe(0)
  })

  it('lists a deleted learning task with its learning fields', async () => {
    const { goalsRepo } = openData()
    const task = await goalsRepo.addGoal(TODAY, 'Topic', undefined, undefined, 'learning')
    await goalsRepo.updateGoal(TODAY, { ...task, status: 'done' })
    await goalsRepo.deleteGoal(task.id)
    expect((await goalsRepo.getDeletedGoals())[0]).toMatchObject({
      goalType: 'learning',
      effectiveDate: TODAY
    })
  })

  it('restores only what is in the trash, never a carried original', async () => {
    const { goalsRepo } = openData()
    const active = await goalsRepo.addGoal(TODAY, 'Active')
    const carried = await goalsRepo.addGoal(TODAY, 'Carried')
    const copy = await goalsRepo.carryGoal(TODAY, TOMORROW, carried.id)
    expect(await goalsRepo.restoreGoal(active.id)).toBeNull()
    expect(await goalsRepo.restoreGoal(carried.id)).toBeNull()
    expect(await goalsRepo.restoreGoals([active.id, carried.id])).toEqual([])
    expect(await goalsRepo.getGoalById(carried.id)).toBeNull()
    expect((await goalsRepo.getGoals(TOMORROW)).map((g) => g.id)).toEqual([copy.id])
  })

  it('searches for % and _ as typed, not as wildcards', async () => {
    const { goalsRepo } = openData()
    for (const title of ['50% done', '500 done', 'my_file', 'myXfile']) {
      await goalsRepo.deleteGoal((await goalsRepo.addGoal(TODAY, title)).id)
    }
    const found = async (q: string): Promise<string[]> =>
      (await goalsRepo.getDeletedGoals(100, 0, q)).map((g) => g.title)
    expect(await found('50%')).toEqual(['50% done'])
    expect(await found('my_')).toEqual(['my_file'])
    expect(await goalsRepo.getDeletedGoalsCount('50%')).toBe(1)
  })

  it('only deletes permanently what is already in the trash', async () => {
    const { goalsRepo } = openData()
    const task = await goalsRepo.addGoal(TODAY, 'Active')
    expect((await goalsRepo.hardDeleteGoal(task.id)).success).toBe(false)
    expect(await goalsRepo.getGoalById(task.id)).not.toBeNull()
  })

  it('time logged on a permanently deleted task keeps its name', async () => {
    const { goalsRepo, logsRepo } = openData()
    const task = await goalsRepo.addGoal(TODAY, 'Report')
    const log = makeLog(`${TODAY}T09:00:00`, `${TODAY}T09:30:00`, { goalId: task.id })
    await logsRepo.appendLog(TODAY, log)
    await goalsRepo.deleteGoal(task.id)
    await goalsRepo.emptyTrash()

    const [kept] = await logsRepo.getLogs(TODAY)
    expect(kept).toMatchObject({ goalTitle: 'Report', productiveMinutes: 30 })
    expect(kept.goalId).toBeUndefined()
    expect(goalsRepo.getPurgedAmong([task.id, 'other'])).toEqual(new Set([task.id]))
  })

  it('is emptied automatically after 30 days, but active and carried tasks stay', async () => {
    const { goalsRepo } = openData()
    const old = await goalsRepo.addGoal(TODAY, 'Old')
    const active = await goalsRepo.addGoal(TODAY, 'Active')
    const carried = await goalsRepo.addGoal(TODAY, 'Carried')
    await goalsRepo.deleteGoal(old.id)
    await goalsRepo.carryGoal(TODAY, TOMORROW, carried.id)
    passTime(29 * DAY)
    expect((await goalsRepo.purgeSoftDeletedRecordsOlderThan(30)).dailyGoals).toBe(0)
    passTime(2 * DAY)
    expect((await goalsRepo.purgeSoftDeletedRecordsOlderThan(30)).dailyGoals).toBe(1)
    expect(await goalsRepo.getGoalById(old.id, true)).toBeNull()
    expect(await goalsRepo.getGoalById(active.id)).not.toBeNull()
    expect(await goalsRepo.getGoalById(carried.id, true)).not.toBeNull()
  })
})

describe('logs are permanent', () => {
  it('the database refuses to delete one', async () => {
    const data = openData()
    const log = makeLog(`${TODAY}T09:00:00`, `${TODAY}T09:30:00`)
    await data.logsRepo.appendLog(TODAY, log)
    expect(() => data.getDb().prepare('DELETE FROM logs WHERE id = ?').run(log.id)).toThrow(
      'Logs are permanent'
    )
    expect((await data.logsRepo.getLogs(TODAY)).map((l) => l.id)).toEqual([log.id])
  })

  it('outlive the purge of the trash, and keep the title of their purged task', async () => {
    const data = openData()
    const task = await data.goalsRepo.addGoal(TODAY, 'Report')
    const log = makeLog(`${TODAY}T09:00:00`, `${TODAY}T09:30:00`, { goalId: task.id })
    await data.logsRepo.appendLog(TODAY, log)
    await data.goalsRepo.deleteGoal(task.id)
    passTime(31 * DAY)
    expect(await data.purgeSoftDeletedRecordsOlderThan(30)).toEqual({
      dailyGoals: 1,
      horizonGoals: 0
    })
    expect(await data.logsRepo.getLogs(TODAY)).toEqual([
      expect.objectContaining({ id: log.id, goalTitle: 'Report' })
    ])
  })

  it('a purge record for a log from another device is ignored', async () => {
    const data = openData()
    const log = makeLog(`${TODAY}T09:00:00`, `${TODAY}T09:30:00`)
    await data.logsRepo.appendLog(TODAY, log)
    const purgedAt = new Date().toISOString()
    await data.setPurgedRecords([{ id: log.id, entity: 'logs', purgedAt }], true)
    expect((await data.logsRepo.getLogs(TODAY)).map((l) => l.id)).toEqual([log.id])
    expect(await data.getPurgedRecords()).toEqual([])
  })

  it('only deleting all data removes them, and they stay permanent after', async () => {
    const data = openData()
    const task = await data.goalsRepo.addGoal(TODAY, 'Report')
    await data.logsRepo.appendLog(
      TODAY,
      makeLog(`${TODAY}T09:00:00`, `${TODAY}T09:30:00`, { goalId: task.id })
    )
    await data.deleteAllData()
    expect(await data.goalsRepo.getGoals(TODAY)).toEqual([])
    expect(await data.logsRepo.getLogs(TODAY)).toEqual([])

    await data.logsRepo.appendLog(TODAY, makeLog(`${TODAY}T10:00:00`, `${TODAY}T10:30:00`))
    expect(() => data.getDb().exec('DELETE FROM logs')).toThrow('Logs are permanent')
  })
})

describe('groups', () => {
  it('a rename moves every task and the color, ignoring case', async () => {
    const { goalsRepo, settingsRepo } = openData()
    const task = await goalsRepo.addGoal(TODAY, 'A', undefined, undefined, 'Work', 'red')
    settingsRepo.setGroupColor('work', 'red')
    await goalsRepo.renameGroupAcrossGoals('WORK', 'Office')
    expect(await goalsRepo.getGoalById(task.id)).toMatchObject({ groupTag: 'Office' })
    expect(settingsRepo.getGroupColors()).toEqual({ office: 'red' })
  })

  it('a rename into a group that has a color keeps that color', async () => {
    const { goalsRepo, settingsRepo } = openData()
    settingsRepo.setGroupColor('home', 'red')
    settingsRepo.setGroupColor('office', 'blue')
    const moved = await goalsRepo.addGoal(TODAY, 'A', undefined, undefined, 'Home', 'red')
    const own = await goalsRepo.addGoal(TODAY, 'B', undefined, undefined, 'Home', 'teal')
    await goalsRepo.renameGroupAcrossGoals('home', 'Office')
    expect(settingsRepo.getGroupColors()).toEqual({ office: 'blue' })
    expect(await goalsRepo.getGoalById(moved.id)).toMatchObject({ groupColor: 'blue' })
    expect(await goalsRepo.getGoalById(own.id)).toMatchObject({ groupColor: 'teal' })
  })

  it('renaming to or from "Learning" switches open tasks in and out of learning mode', async () => {
    const { goalsRepo } = openData()
    const open = await goalsRepo.addGoal('2026-03-01', 'Open', undefined, undefined, 'Study')
    const done = await goalsRepo.addGoal('2026-03-01', 'Done', undefined, undefined, 'Study')

    await goalsRepo.renameGroupAcrossGoals('study', 'Learning')
    expect((await goalsRepo.getGoalById(open.id))?.goalType).toBe('learning')

    // Finished tasks keep what they were when done
    const learning = (await goalsRepo.getGoalById(done.id))!
    expect(learning.groupTag).toBe('Learning')
    await goalsRepo.updateGoal(done.date, { ...learning, status: 'done' })
    await goalsRepo.renameGroupAcrossGoals('learning', 'Reading')
    expect((await goalsRepo.getGoalById(open.id))?.goalType).toBe('work')
    expect((await goalsRepo.getGoalById(done.id))?.goalType).toBe('learning')
  })

  it('a group getting its first color leaves its tasks untouched', async () => {
    const { goalsRepo, settingsRepo } = openData()
    const task = await goalsRepo.addGoal(TODAY, 'A', undefined, undefined, 'Work', 'teal')
    passTime(DAY)
    expect(await goalsRepo.updateGroupColorAcrossGoals('work', 'blue', false)).toEqual([])
    expect(settingsRepo.getGroupColors()).toEqual({ work: 'blue' })
    expect(await goalsRepo.getGoalById(task.id)).toMatchObject({
      groupColor: 'teal',
      updatedAt: task.updatedAt
    })
  })

  it('a chosen group color recolors only tasks that carry another color', async () => {
    const { goalsRepo } = openData()
    const colored = await goalsRepo.addGoal(TODAY, 'A', undefined, undefined, 'Work', 'teal')
    const plain = await goalsRepo.addGoal(TODAY, 'B', undefined, undefined, 'Work')
    passTime(DAY)
    expect(await goalsRepo.updateGroupColorAcrossGoals('work', 'blue', true)).toEqual([TODAY])
    expect((await goalsRepo.getGoalById(colored.id))?.groupColor).toBe('blue')
    expect((await goalsRepo.getGoalById(plain.id))?.updatedAt).toBe(plain.updatedAt)
  })

  it('removing a group leaves finished tasks in it', async () => {
    const { goalsRepo } = openData()
    const add = (title: string): Promise<Task> =>
      goalsRepo.addGoal(TODAY, title, undefined, undefined, 'work', 'red')
    const open = await add('Open')
    const done = await add('Done')
    await goalsRepo.updateGoal(TODAY, { ...done, status: 'done' })
    await goalsRepo.renameGroupAcrossGoals('work', '')
    expect((await goalsRepo.getGoalById(open.id))?.groupTag).toBeUndefined()
    expect((await goalsRepo.getGoalById(done.id))?.groupTag).toBe('work')
  })
})

describe('day review', () => {
  it('adds up focus per task and leaves breaks out', async () => {
    const { goalsRepo, logsRepo, analyticsService } = openData()
    const task = await goalsRepo.addGoal(TODAY, 'Report')
    const add = (from: string, to: string, o = {}): Promise<void> =>
      logsRepo.appendLog(TODAY, makeLog(`${TODAY}T${from}:00`, `${TODAY}T${to}:00`, o))
    await add('08:00', '08:40', { goalId: task.id })
    await add('08:40', '08:50', { activityType: 'break', productiveMinutes: 0 })
    await add('08:50', '09:00', { text: 'Other' })

    const review = await analyticsService.getDayReview(TODAY)
    expect(review.totalProductiveMinutes).toBe(50)
    expect(review.otherProductiveMinutes).toBe(10)
    expect(review.goalBreakdown.find((g) => g.goalId === task.id)?.productiveMinutes).toBe(40)
  })

  it('reviews today as its board, or by its own tasks to compare it with other days', async () => {
    const { goalsRepo, analyticsService } = openData()
    const old = await goalsRepo.addGoal('2026-03-08', 'Overdue')
    await goalsRepo.updateGoal(old.date, { ...old, status: 'in_progress' })
    await goalsRepo.addGoal(TODAY, 'Today')
    const titles = async (ownTasksOnly: boolean): Promise<string[]> =>
      (await analyticsService.getDayReview(TODAY, { ownTasksOnly })).goals.map((g) => g.title)
    expect(await titles(false)).toEqual(expect.arrayContaining(['Overdue', 'Today']))
    expect(await titles(true)).toEqual(['Today'])
  })

  it('shares a check-in for several tasks between them, as their totals do', async () => {
    const { goalsRepo, logsRepo, analyticsService } = openData()
    const a = await goalsRepo.addGoal(TODAY, 'Report')
    const b = await goalsRepo.addGoal(TODAY, 'Slides')
    await logsRepo.appendLog(
      TODAY,
      makeLog(`${TODAY}T08:00:00`, `${TODAY}T08:40:00`, { goalId: a.id, goalIds: [a.id, b.id] })
    )

    const review = await analyticsService.getDayReview(TODAY)
    const minutesOf = (id: string): number | undefined =>
      review.goalBreakdown.find((g) => g.goalId === id)?.productiveMinutes
    expect(minutesOf(a.id)).toBe(20)
    expect(minutesOf(b.id)).toBe(20)
    expect(review.totalProductiveMinutes).toBe(40)
    expect(await analyticsService.getGoalLoggedMinutesMap([a.id, b.id])).toEqual({
      [a.id]: 20,
      [b.id]: 20
    })
  })
})

it("a task's time follows its logs when they are moved to another task or deleted", async () => {
  const { goalsRepo, logsRepo, analyticsService } = openData()
  const a = await goalsRepo.addGoal(TODAY, 'A')
  const b = await goalsRepo.addGoal(TODAY, 'B')
  const log = makeLog(`${TODAY}T08:00:00`, `${TODAY}T08:30:00`, { goalId: a.id })
  await logsRepo.appendLog(TODAY, log)
  const minutes = (): Promise<Record<string, number>> =>
    analyticsService.getGoalLoggedMinutesMap([a.id, b.id])
  expect(await minutes()).toEqual({ [a.id]: 30, [b.id]: 0 })

  await logsRepo.appendLog(TODAY, { ...log, goalId: b.id, goalIds: [b.id, a.id] })
  expect(await minutes()).toEqual({ [a.id]: 15, [b.id]: 15 })
})

it('a task and its day count an entry without an activity type the same', async () => {
  const { goalsRepo, logsRepo, analyticsService } = openData()
  const task = await goalsRepo.addGoal(TODAY, 'Report')
  const unclassified = makeLog(`${TODAY}T08:00:00`, `${TODAY}T08:30:00`, { goalId: task.id })
  delete unclassified.activityType
  delete unclassified.productiveMinutes
  await logsRepo.appendLog(TODAY, unclassified)

  const review = await analyticsService.getDayReview(TODAY)
  const taskTotal = (await analyticsService.getGoalLoggedMinutesMap([task.id]))[task.id] ?? 0
  expect(taskTotal).toBe(review.totalProductiveMinutes)
})

describe('reopening a finished task from another day', () => {
  const YESTERDAY = '2026-03-09'

  it('keeps it done on its day, next to its logs, and goes on with a copy today', async () => {
    const { goalsRepo, logsRepo, analyticsService } = openData()
    const task = await goalsRepo.addGoal(YESTERDAY, 'Report')
    const done = await goalsRepo.updateGoal(YESTERDAY, {
      ...task,
      status: 'done',
      completedAt: `${YESTERDAY}T09:00:00.000Z`
    })
    await logsRepo.appendLog(
      YESTERDAY,
      makeLog(`${YESTERDAY}T08:00:00`, `${YESTERDAY}T08:30:00`, { goalId: task.id })
    )

    const copy = await goalsRepo.reopenGoal(task.id, TODAY, 'Final report')

    expect(copy).toMatchObject({
      date: TODAY,
      title: 'Final report',
      status: 'in_progress',
      carriedFromGoalId: task.id
    })
    expect(await goalsRepo.getGoalById(task.id)).toMatchObject({
      status: 'done',
      title: 'Report',
      completedAt: done.completedAt
    })
    const review = await analyticsService.getDayReview(YESTERDAY)
    expect(review.goals.find((g) => g.id === task.id)).toMatchObject({ status: 'done' })
    expect(review.totalProductiveMinutes).toBe(30)
    const heatmap = await analyticsService.getHeatmapBreakdown()
    expect(heatmap[YESTERDAY]).toMatchObject({ completedGoals: 1 })
    expect((await analyticsService.getGoalLoggedMinutesMap([copy.id]))[copy.id]).toBe(30)
  })

  it('a second time goes on with the same copy', async () => {
    const { goalsRepo } = openData()
    const task = await goalsRepo.addGoal(YESTERDAY, 'Report')
    await goalsRepo.updateGoal(YESTERDAY, { ...task, status: 'done' })
    const copy = await goalsRepo.reopenGoal(task.id, TODAY)
    await goalsRepo.updateGoal(TODAY, { ...copy, status: 'done' })
    expect(await goalsRepo.reopenGoal(task.id, TODAY)).toMatchObject({
      id: copy.id,
      status: 'in_progress'
    })
    expect(await goalsRepo.getGoals(TODAY)).toHaveLength(1)
  })

  it('from today reopens the task itself', async () => {
    const { goalsRepo } = openData()
    const task = await goalsRepo.addGoal(TODAY, 'Report')
    await goalsRepo.updateGoal(TODAY, { ...task, status: 'done' })
    expect(await goalsRepo.reopenGoal(task.id, TODAY)).toMatchObject({
      id: task.id,
      status: 'in_progress',
      completedAt: undefined
    })
  })
})

describe('the task of a log', () => {
  it('keeps the title of each task of a check-in on several tasks', async () => {
    const { logsRepo } = openData()
    const goalTitles = ['Report · draft', 'Slides']
    await logsRepo.appendLog(
      TODAY,
      makeLog(`${TODAY}T08:00:00`, `${TODAY}T08:40:00`, { goalIds: ['a', 'b'], goalTitles })
    )
    expect((await logsRepo.getLogs(TODAY))[0]).toMatchObject({ goalIds: ['a', 'b'], goalTitles })
  })

  it('is kept when the task has not reached this device yet', async () => {
    const { logsRepo, goalsRepo } = openData()
    const log = makeLog(`${TODAY}T08:00:00`, `${TODAY}T08:30:00`, { goalId: 'from-elsewhere' })
    await logsRepo.applySyncedLogs(TODAY, [log])
    expect((await logsRepo.getLogs(TODAY))[0].goalId).toBe('from-elsewhere')

    await goalsRepo.setGoals(TODAY, [{ ...(await goalsRepo.addGoal(TODAY, 'Later')), id: 'x' }])
    expect((await logsRepo.getLogs(TODAY))[0].goalId).toBe('from-elsewhere')
  })

  it('is let go when the task is deleted for good, and the log keeps its title', async () => {
    const { logsRepo, goalsRepo } = openData()
    const task = await goalsRepo.addGoal(TODAY, 'Report')
    await logsRepo.appendLog(
      TODAY,
      makeLog(`${TODAY}T08:00:00`, `${TODAY}T08:30:00`, { goalId: task.id })
    )
    await goalsRepo.deleteGoal(task.id)
    passTime(31 * DAY)
    await goalsRepo.purgeSoftDeletedRecordsOlderThan(30)

    const [log] = await logsRepo.getLogs(TODAY)
    expect(log.goalId).toBeUndefined()
    expect(log.goalTitle).toBe('Report')
  })

  it('of several goes to the others when one is deleted for good on another device', async () => {
    const data = openData()
    const { goalsRepo, logsRepo, analyticsService } = data
    const a = await goalsRepo.addGoal(TODAY, 'Report')
    const b = await goalsRepo.addGoal(TODAY, 'Slides')
    await logsRepo.appendLog(
      TODAY,
      makeLog(`${TODAY}T08:00:00`, `${TODAY}T08:40:00`, {
        goalId: a.id,
        goalIds: [a.id, b.id],
        goalTitles: ['Report', 'Slides']
      })
    )
    // All tasks at once, which is the total that is kept between calls
    const minutes = (): Promise<Record<string, number>> =>
      analyticsService.getGoalLoggedMinutesMap()
    expect(await minutes()).toEqual({ [a.id]: 20, [b.id]: 20 })

    await data.setPurgedRecords(
      [{ id: a.id, entity: 'daily_goals', purgedAt: new Date().toISOString() }],
      true
    )

    expect((await logsRepo.getLogs(TODAY))[0]).toMatchObject({
      goalId: b.id,
      goalIds: [b.id],
      goalTitles: ['Slides']
    })
    expect(await minutes()).toEqual({ [b.id]: 40 })
  })
})

describe('editing a task that is gone', () => {
  it('fails instead of looking saved, and leaves the others of a batch saved', async () => {
    const { goalsRepo } = openData()
    const kept = await goalsRepo.addGoal(TODAY, 'Kept')
    const gone = { ...kept, id: 'gone', title: 'Gone' }
    await expect(goalsRepo.updateGoal(TODAY, gone)).rejects.toThrow('not found')

    const saved = await goalsRepo.updateGoals([gone, { ...kept, title: 'Renamed' }])
    expect(saved.map((g) => g.title)).toEqual(['Renamed'])
    expect((await goalsRepo.getGoals(TODAY)).map((g) => g.title)).toEqual(['Renamed'])
  })
})

describe('the learning link of a task', () => {
  it('stays when an edit leaves it out, and goes when the edit clears it', async () => {
    const { goalsRepo } = openData()
    const task = await goalsRepo.addGoal(
      TODAY,
      'Revise: SQL joins',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'planned',
      undefined,
      'recall'
    )
    const { recallTaskKind: _, ...withoutKind } = task
    void _
    await goalsRepo.updateGoal(TODAY, { ...withoutKind, title: 'Recall: SQL joins (2)' })
    expect((await goalsRepo.getGoalById(task.id))?.recallTaskKind).toBe('recall')

    await goalsRepo.updateGoal(TODAY, {
      ...task,
      recallTaskKind: null as unknown as undefined
    })
    expect((await goalsRepo.getGoalById(task.id))?.recallTaskKind).toBeUndefined()
  })
})
