import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataManager } from '../../src/main/db/dataManager'
import type { LearningTrack } from '@shared/types/learning'
import type { Task } from '@shared/types/task'
import { CloudFolder, makeDevice, openData } from '../support/device'

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-03-10T10:00:00'), toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

const goTo = (date: string): void => void vi.setSystemTime(new Date(`${date}T10:00:00`))

/** Saves the status the way the app does, so that the learning track follows. */
async function setStatus(data: DataManager, task: Task, status: Task['status']): Promise<Task> {
  const before = data.learningService.captureStatuses([task.id])
  const saved = await data.goalsRepo.updateGoal(task.date, { ...task, status })
  await data.learningService.onGoalsSaved([saved], before)
  return saved
}

async function learn(data: DataManager, title = 'Graph theory'): Promise<Task> {
  const task = await data.goalsRepo.addGoal('2026-03-10', title, undefined, undefined, 'learning')
  return setStatus(data, task, 'done')
}

const revisionsOn = (data: DataManager, date: string): Promise<Task[]> => {
  goTo(date)
  return data.learningService.materializeRevisionsForDate(date)
}
const track = async (data: DataManager): Promise<LearningTrack> =>
  (await data.learningRepo.getTracks())[0]

describe('spaced revisions', () => {
  it('come up one at a time until the topic is mastered', async () => {
    const data = openData()
    await learn(data)
    expect(await revisionsOn(data, '2026-03-10')).toEqual([])

    for (const stage of [1, 2, 3]) {
      const due = (await track(data))[(['day1Date', 'day7Date', 'day30Date'] as const)[stage - 1]]
      const [revision, ...others] = await revisionsOn(data, due)
      expect(others).toEqual([])
      expect(revision).toMatchObject({
        title: 'Revise: Graph theory',
        learningStage: stage
      })
      await setStatus(data, revision, 'done')
    }
    expect((await track(data)).status).toBe('mastered')
    expect(await revisionsOn(data, '2027-03-10')).toEqual([])
  })

  it('are created once, however often the day is opened', async () => {
    const data = openData()
    await learn(data)
    expect(await revisionsOn(data, '2026-03-11')).toHaveLength(1)
    expect(await revisionsOn(data, '2026-03-11')).toEqual([])
    expect(await data.goalsRepo.getGoals('2026-03-11')).toHaveLength(1)
  })

  it('finishing, editing and finishing again does not start a second track', async () => {
    const data = openData()
    const task = await learn(data)
    await setStatus(data, { ...task, title: 'Edited' }, 'done')
    const open = await setStatus(data, task, 'planned')
    await setStatus(data, open, 'done')
    expect(await data.learningRepo.getTracks()).toHaveLength(1)
  })

  it('a deleted revision is skipped and the next one still comes', async () => {
    const data = openData()
    await learn(data)
    const [first] = await revisionsOn(data, '2026-03-11')
    await data.goalsRepo.deleteGoal(first.id)
    expect(await revisionsOn(data, '2026-03-12')).toEqual([])
    expect(await track(data)).toMatchObject({ day1Status: 'skipped' })
    expect(await revisionsOn(data, '2026-03-17')).toMatchObject([{ learningStage: 2 }])
  })

  for (const how of ['deleted forever', 'emptied from the trash', 'purged after 30 days'])
    it(`a revision ${how} before the next day still lets the track go on`, async () => {
      const data = openData()
      await learn(data)
      const [first] = await revisionsOn(data, '2026-03-11')
      await data.goalsRepo.deleteGoal(first.id)
      if (how === 'deleted forever') await data.goalsRepo.trash.hardDeleteGoal(first.id)
      else if (how === 'emptied from the trash') await data.goalsRepo.trash.emptyTrash()
      else {
        goTo('2026-04-11')
        await data.goalsRepo.trash.purgeSoftDeletedRecordsOlderThan(30)
      }
      expect(await track(data)).toMatchObject({ day1Status: 'skipped', currentStage: 2 })
      expect(await revisionsOn(data, '2026-04-12')).toMatchObject([{ learningStage: 2 }])
    })

  it('a revision purged on another device lets the track go on here too', async () => {
    const data = openData()
    await learn(data)
    const [first] = await revisionsOn(data, '2026-03-11')
    await data.goalsRepo.trash.setPurgedRecords(
      [{ id: first.id, entity: 'daily_goals', purgedAt: new Date().toISOString() }],
      true
    )
    expect(await track(data)).toMatchObject({ day1Status: 'skipped' })
  })

  it('a topic that is reopened is not revised until it is finished again', async () => {
    const data = openData()
    const task = await learn(data)
    const open = await setStatus(data, task, 'planned')
    expect(await revisionsOn(data, '2026-03-11')).toEqual([])

    goTo('2026-03-15')
    await setStatus(data, open, 'done')
    expect(await track(data)).toMatchObject({ status: 'active', day1Date: '2026-03-16' })
    expect(await revisionsOn(data, '2026-03-16')).toMatchObject([{ learningStage: 1 }])
  })

  it('reopening a topic also takes back a revision that was not started', async () => {
    const data = openData()
    const task = await learn(data)
    await revisionsOn(data, '2026-03-11')
    await setStatus(data, task, 'planned')
    expect(await data.goalsRepo.getGoals('2026-03-11')).toEqual([])
  })

  it('reopening a topic keeps a revision that was started', async () => {
    const data = openData()
    const task = await learn(data)
    const [first] = await revisionsOn(data, '2026-03-11')
    await setStatus(data, first, 'in_progress')
    await setStatus(data, task, 'planned')
    expect(await track(data)).toMatchObject({ day1Status: 'scheduled' })
    expect(await data.goalsRepo.getGoals('2026-03-11')).toHaveLength(1)
  })

  it('finishing a revision late and reopening it leaves the schedule as it was', async () => {
    const data = openData()
    await learn(data)
    const before = await track(data)
    const [first] = await revisionsOn(data, '2026-03-18')
    const done = await setStatus(data, first, 'done')
    expect((await track(data)).day7Date).not.toBe(before.day7Date)
    await setStatus(data, done, 'planned')
    const { day1Date, day7Date, day30Date } = before
    expect(await track(data)).toMatchObject({ day1Date, day7Date, day30Date })
  })

  it('reopening a revision takes its completion back', async () => {
    const data = openData()
    await learn(data)
    const [first] = await revisionsOn(data, '2026-03-11')
    const done = await setStatus(data, first, 'done')
    await setStatus(data, done, 'planned')
    expect(await track(data)).toMatchObject({ day1Status: 'scheduled', currentStage: 1 })
  })
})

describe('on two devices', () => {
  it('both creating the same revision offline leaves one', async () => {
    const cloud = new CloudFolder()
    const a = makeDevice(cloud)
    const b = makeDevice(cloud)
    await learn(a.data)
    await a.sync()
    await b.sync()

    // Opened on different days, so even the date of the copies differs
    const [early] = await revisionsOn(a.data, '2026-03-11')
    const [late] = await revisionsOn(b.data, '2026-03-12')
    expect(late.id).not.toBe(early.id)
    for (let round = 0; round < 3; round++) {
      await a.sync()
      await b.sync()
    }

    for (const { data } of [a, b]) {
      const open = [
        ...(await data.goalsRepo.getGoals('2026-03-11')),
        ...(await data.goalsRepo.getGoals('2026-03-12'))
      ]
      expect(open.map((g) => g.id)).toEqual([early.id])
    }
  })

  it('a revision completed on one survives a change on the other', async () => {
    const cloud = new CloudFolder()
    const a = makeDevice(cloud)
    const b = makeDevice(cloud)
    await learn(a.data)
    const [first] = await revisionsOn(a.data, '2026-03-11')
    for (const d of [a, b]) await d.sync()

    await setStatus(a.data, first, 'done')
    goTo('2026-03-12')
    const t = await track(b.data)
    b.data.learningRepo.upsertTracks([
      { ...t, note: 'edited', updatedAt: new Date().toISOString() }
    ])
    for (let round = 0; round < 3; round++) {
      await b.sync()
      await a.sync()
    }
    for (const { data } of [a, b]) {
      expect(await track(data)).toMatchObject({ day1Status: 'completed', note: 'edited' })
    }
  })

  it('reopening a revision is not undone by the other', async () => {
    const cloud = new CloudFolder()
    const a = makeDevice(cloud)
    const b = makeDevice(cloud)
    await learn(a.data)
    const [first] = await revisionsOn(a.data, '2026-03-11')
    const done = await setStatus(a.data, first, 'done')
    for (const d of [a, b]) await d.sync()
    expect((await track(b.data)).day1Status).toBe('completed')

    goTo('2026-03-12')
    const open = await setStatus(a.data, done, 'planned')
    for (let round = 0; round < 3; round++) for (const d of [a, b]) await d.sync()
    for (const { data } of [a, b]) expect((await track(data)).day1Status).toBe('scheduled')

    goTo('2026-03-13')
    await setStatus(b.data, open, 'done')
    for (let round = 0; round < 3; round++) for (const d of [a, b]) await d.sync()
    for (const { data } of [a, b]) expect((await track(data)).day1Status).toBe('completed')
  })

  it('finishing a topic again right after reopening it reaches the other', async () => {
    const cloud = new CloudFolder()
    const a = makeDevice(cloud)
    const b = makeDevice(cloud)
    const task = await learn(a.data)
    for (const d of [a, b]) await d.sync()

    vi.setSystemTime(Date.now() + 5_000)
    const open = await setStatus(a.data, task, 'planned')
    for (const d of [a, b]) await d.sync()
    expect(await b.data.learningRepo.getTracks()).toEqual([])

    vi.setSystemTime(Date.now() + 5_000)
    await setStatus(a.data, open, 'done')
    for (const d of [a, b, a]) await d.sync()
    for (const { data } of [a, b]) expect(await track(data)).toMatchObject({ status: 'active' })
  })
})
