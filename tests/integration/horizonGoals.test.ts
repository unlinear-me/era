import { describe, expect, it } from 'vitest'
import { openData } from '../support/device'
import { makeLog } from '../support/factories'
import { wipeAllTables } from '../../src/main/db/databaseWipe'

describe('HorizonGoalsRepository', () => {
  it('supports CRUD across all eight horizons with strict upward parent rules', () => {
    const data = openData()
    const repo = data.horizonGoalsRepo

    const life = repo.addGoal({ horizon: 'life', periodKey: 'life', title: 'Live meaningfully' })
    const thirtyYears = repo.addGoal({
      horizon: 'thirty_years',
      periodKey: '2010-2039',
      title: 'Build a durable body of work',
      parentGoalId: life.id
    })
    const year = repo.addGoal({
      horizon: 'year',
      periodKey: '2026',
      title: 'Ship era v2',
      parentGoalId: thirtyYears.id // skipping decade allowed
    })
    const halfYear = repo.addGoal({
      horizon: 'half_year',
      periodKey: '2026-H2',
      title: 'Launch v2 beta',
      parentGoalId: year.id
    })
    const quarter = repo.addGoal({
      horizon: 'quarter',
      periodKey: '2026-Q4',
      title: 'Finish horizons feature',
      parentGoalId: halfYear.id
    })
    const week = repo.addGoal({
      horizon: 'week',
      periodKey: '2026-W51',
      title: 'Complete horizon UI',
      parentGoalId: quarter.id
    })

    expect(repo.getGoals('week', '2026-W51').map((g) => g.id)).toEqual([week.id])
    expect(repo.getGoals('quarter', '2026-Q4').map((g) => g.id)).toEqual([quarter.id])
    expect(repo.getGoals('half_year', '2026-H2').map((g) => g.id)).toEqual([halfYear.id])
    expect(repo.getGoals('thirty_years', '2010-2039').map((g) => g.id)).toEqual([thirtyYears.id])
    expect(repo.getGoalById(week.id)?.parentGoalId).toBe(quarter.id)

    // Same level or downward parent must be rejected
    expect(() =>
      repo.addGoal({
        horizon: 'year',
        periodKey: '2027',
        title: 'Invalid same level',
        parentGoalId: year.id
      })
    ).toThrow(/Invalid parent horizon/)

    expect(() =>
      repo.addGoal({
        horizon: 'year',
        periodKey: '2027',
        title: 'Invalid downward',
        parentGoalId: week.id
      })
    ).toThrow(/Invalid parent horizon/)

    expect(() =>
      repo.addGoal({
        horizon: 'week',
        periodKey: '2026-W53',
        title: 'Missing parent',
        parentGoalId: 'does-not-exist'
      })
    ).toThrow(/not found/)

    expect(() =>
      repo.addGoal({
        horizon: 'week',
        periodKey: '2025-W53',
        title: 'Bad week key'
      })
    ).toThrow(/Invalid week period key/)
  })

  it('completes, reopens, carries forward, soft-deletes, restores, and purges cleanly', () => {
    const data = openData()
    const repo = data.horizonGoalsRepo

    const goal = repo.addGoal({
      horizon: 'week',
      periodKey: '2026-W50',
      title: 'Write spec',
      note: 'Focus on data model',
      status: 'in_progress'
    })

    const done = repo.updateGoal({ ...goal, status: 'done' })
    expect(done.completedAt).toBeTruthy()

    const reopened = repo.reopenGoal(goal.id, 'in_progress')
    expect(reopened.status).toBe('in_progress')
    expect(reopened.completedAt).toBeUndefined()
    expect(reopened.reopenedAt).toBeTruthy()

    // Carry forward preserves metadata & is idempotent
    const carried = repo.carryGoal(goal.id, '2026-W51')
    expect(carried.periodKey).toBe('2026-W51')
    expect(carried.carriedFromPeriod).toBe('2026-W50')
    expect(carried.carriedFromGoalId).toBe(goal.id)
    expect(carried.status).toBe('in_progress')
    expect(repo.carryGoal(goal.id, '2026-W51').id).toBe(carried.id)
    expect(repo.getGoals('week', '2026-W50')).toHaveLength(0)

    // Cannot carry backward or life goals
    expect(() => repo.carryGoal(carried.id, '2026-W50')).toThrow(/strictly later/)
    const life = repo.addGoal({ horizon: 'life', periodKey: 'life', title: 'Health' })
    expect(() => repo.carryGoal(life.id, 'life')).toThrow(/Life goals/)

    // Soft delete, restore, hard delete + purged_records tombstone
    expect(repo.softDeleteGoal(carried.id)).toBe(true)
    expect(repo.getDeletedGoals().map((g) => g.id)).toEqual([carried.id])
    const restored = repo.restoreGoal(carried.id)
    expect(restored?.restoredAt).toBeTruthy()
    expect(repo.getDeletedGoals()).toHaveLength(0)

    expect(repo.softDeleteGoal(carried.id)).toBe(true)
    expect(repo.hardDeleteGoal(carried.id)).toBe(true)
    expect(repo.getGoalById(carried.id, true)).toBeNull()
    expect(data.getPurgedAmong([carried.id]).has(carried.id)).toBe(true)
  })

  it('computes dynamic rollup across nested horizons without double-counting multi-task logs', async () => {
    const data = openData()
    const repo = data.horizonGoalsRepo

    const year = repo.addGoal({ horizon: 'year', periodKey: '2026', title: 'Master craft' })
    const week = repo.addGoal({
      horizon: 'week',
      periodKey: '2026-W51',
      title: 'Deep focus sprint',
      parentGoalId: year.id
    })

    const t1 = await data.goalsRepo.addGoal('2026-12-19', 'Task 1')
    const t2 = await data.goalsRepo.addGoal('2026-12-19', 'Task 2')
    repo.setTaskHorizonLink(t1.id, week.id)
    repo.setTaskHorizonLink(t2.id, week.id)
    await data.goalsRepo.updateGoal('2026-12-19', { ...t1, status: 'done' })

    // Single log referencing BOTH t1 and t2 must count ONCE (60 min, not 120!)
    const sharedLog = makeLog('2026-12-19T09:00:00', '2026-12-19T10:00:00', {
      goalId: t1.id,
      goalIds: [t1.id, t2.id],
      productiveMinutes: 60
    })
    await data.logsRepo.appendLog('2026-12-19', sharedLog)

    const weekWithRollup = repo.getGoalsWithRollup('week', '2026-W51')[0]
    expect(weekWithRollup.rollup).toEqual({
      directChildrenTotal: 0,
      directChildrenDone: 0,
      linkedTasksTotal: 2,
      linkedTasksDone: 1,
      loggedMinutes: 60
    })

    const yearWithRollup = repo.getGoalsWithRollup('year', '2026')[0]
    expect(yearWithRollup.rollup).toEqual({
      directChildrenTotal: 1,
      directChildrenDone: 0,
      linkedTasksTotal: 2,
      linkedTasksDone: 1,
      loggedMinutes: 60
    })

    // Carrying a daily task preserves horizonGoalId
    const carriedTask = await data.goalsRepo.carryGoal('2026-12-19', '2026-12-20', t2.id)
    expect(carriedTask.horizonGoalId).toBe(week.id)

    // wipeAllTables clears horizon_goals
    wipeAllTables(data.getDb(), null)
    expect(repo.getAllGoalsIncludingDeleted()).toHaveLength(0)
  })
})
