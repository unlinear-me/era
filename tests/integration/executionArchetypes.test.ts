import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DataManager } from '../../src/main/db/dataManager'
import { wipeAllTables } from '../../src/main/db/databaseWipe'

describe('Execution archetypes persistence', () => {
  let tmpDir: string
  let dm: DataManager

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'era-archetypes-'))
    dm = new DataManager(path.join(tmpDir, 'era.db'))
  })

  afterEach(() => {
    dm.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('persists, updates, and carries forward 3-version task fallbacks', async () => {
    const created = await dm.goalsRepo.addGoal(
      '2026-12-30',
      '45 min gym session',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'planned',
      undefined,
      undefined,
      'work',
      undefined,
      undefined,
      '10 min home workout',
      '2 min stretch',
      'ideal'
    )
    expect(created.badVersion).toBe('10 min home workout')
    expect(created.worstVersion).toBe('2 min stretch')
    expect(created.activeTier).toBe('ideal')

    const updated = await dm.goalsRepo.updateGoal('2026-12-30', {
      ...created,
      activeTier: 'bad',
      status: 'done'
    })
    expect(updated.activeTier).toBe('bad')
    expect(updated.badVersion).toBe('10 min home workout')

    const reloaded = await dm.goalsRepo.getGoalById(created.id)
    expect(reloaded?.activeTier).toBe('bad')
    expect(reloaded?.worstVersion).toBe('2 min stretch')

    const carrySource = await dm.goalsRepo.addGoal(
      '2026-12-30',
      'Write 1000 words',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'planned',
      undefined,
      undefined,
      'work',
      undefined,
      undefined,
      'Write 200 words',
      'Write 1 sentence'
    )
    const carried = await dm.goalsRepo.carryGoal('2026-12-30', '2026-12-31', carrySource.id)
    expect(carried.badVersion).toBe('Write 200 words')
    expect(carried.worstVersion).toBe('Write 1 sentence')
  })

  it('stores, lists, deletes, and wipes conditioning labels', () => {
    const entry = dm.conditioningRepo.add({
      goalLabel: 'Build a profitable business',
      thought: 'Rich people are bad',
      bodySignal: 'Tight chest and hesitation',
      category: 'money',
      nextStep: 'Send one customer outreach email'
    })

    const list = dm.conditioningRepo.list()
    expect(list).toHaveLength(1)
    expect(list[0].id).toBe(entry.id)
    expect(list[0].thought).toBe('Rich people are bad')
    expect(list[0].category).toBe('money')

    expect(dm.conditioningRepo.delete(entry.id)).toBe(true)
    expect(dm.conditioningRepo.list()).toHaveLength(0)

    dm.conditioningRepo.add({
      goalLabel: 'Be visible publicly',
      thought: 'People will reject me',
      category: 'belonging'
    })
    wipeAllTables(dm.getDb(), null)
    expect(dm.conditioningRepo.list()).toHaveLength(0)
  })
})
