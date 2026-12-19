import { describe, expect, it } from 'vitest'
import { CloudFolder, makeDevice } from '../support/device'
import { previewRecovery, recoverMissing } from '../../src/main/backup/recover'
import { makeLog } from '../support/factories'

describe('horizon goals sync & backup recovery', () => {
  it('syncs horizon goals and daily task horizonGoalId links across two devices', async () => {
    const cloud = new CloudFolder()
    const a = makeDevice(cloud)
    const b = makeDevice(cloud)

    const year = a.data.horizonGoalsRepo.addGoal({
      horizon: 'year',
      periodKey: '2026',
      title: 'Year objective'
    })
    const week = a.data.horizonGoalsRepo.addGoal({
      horizon: 'week',
      periodKey: '2026-W51',
      title: 'Week milestone',
      parentGoalId: year.id
    })
    const task = await a.data.goalsRepo.addGoal('2026-12-19', 'Linked task')
    a.data.horizonGoalsRepo.setTaskHorizonLink(task.id, week.id)

    await a.sync()
    await b.sync()

    expect(b.data.horizonGoalsRepo.getGoalById(year.id)?.title).toBe('Year objective')
    expect(b.data.horizonGoalsRepo.getGoalById(week.id)?.parentGoalId).toBe(year.id)
    expect((await b.data.goalsRepo.getGoalById(task.id))?.horizonGoalId).toBe(week.id)
  })

  it('prevents purged horizon goals from resurrecting during sync', async () => {
    const cloud = new CloudFolder()
    const a = makeDevice(cloud)
    const b = makeDevice(cloud)

    const goal = a.data.horizonGoalsRepo.addGoal({
      horizon: 'month',
      periodKey: '2026-12',
      title: 'Temporary goal'
    })
    await a.sync()
    await b.sync()

    a.data.horizonGoalsRepo.softDeleteGoal(goal.id)
    a.data.horizonGoalsRepo.hardDeleteGoal(goal.id)
    await a.sync()
    await b.sync()

    expect(b.data.horizonGoalsRepo.getGoalById(goal.id, true)).toBeNull()
    expect(b.data.getPurgedAmong([goal.id]).has(goal.id)).toBe(true)
  })

  it('recovers malformed remote horizon-goals.json by re-uploading local data', async () => {
    const cloud = new CloudFolder()
    const a = makeDevice(cloud)

    const goal = a.data.horizonGoalsRepo.addGoal({
      horizon: 'decade',
      periodKey: '2020-2029',
      title: 'Decade vision'
    })
    await a.sync()

    cloud.files.set('horizon-goals.json', { id: 'bad', content: '{not json', modifiedTime: 't2' })
    await a.sync()

    const repaired = cloud.json<{ id: string }[]>('horizon-goals.json')
    expect(repaired.map((g) => g.id)).toEqual([goal.id])
  })

  it('restores missing horizon goals and daily task links from a backup snapshot', async () => {
    const cloud = new CloudFolder()
    const backup = makeDevice(cloud)
    const live = makeDevice(cloud)

    const year = backup.data.horizonGoalsRepo.addGoal({
      horizon: 'year',
      periodKey: '2026',
      title: 'Recovered year'
    })
    const task = await backup.data.goalsRepo.addGoal('2026-12-19', 'Recovered task')
    backup.data.horizonGoalsRepo.setTaskHorizonLink(task.id, year.id)
    await backup.data.logsRepo.appendLog(
      '2026-12-19',
      makeLog('2026-12-19T10:00:00', '2026-12-19T10:30:00', { goalId: task.id })
    )

    const preview = previewRecovery(live.data, backup.data.getDb())
    expect(preview).toMatchObject({ tasks: 1, logs: 1, horizonGoals: 1 })

    recoverMissing(live.data, backup.data.getDb())
    expect(live.data.horizonGoalsRepo.getGoalById(year.id)?.title).toBe('Recovered year')
    expect((await live.data.goalsRepo.getGoalById(task.id))?.horizonGoalId).toBe(year.id)
  })
})
