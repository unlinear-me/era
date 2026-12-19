import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HorizonGoalsIpcController } from '../../src/main/ipc/HorizonGoalsIpcController'
import * as ipcSecurity from '../../src/main/platform/ipcSecurity'
import type { DataManager } from '../../src/main/db/dataManager'
import { IpcChannels } from '@shared/types/ipc'
import type { HorizonGoal, HorizonGoalWithRollup } from '@shared/types/horizonGoal'
import type { Task } from '@shared/types/task'
import { invoke, ipcMain as fakeIpc } from '../support/electron'
import { openData } from '../support/device'

type Win = Electron.BrowserWindow
const makeWindow = (id: number): Win =>
  ({ isDestroyed: () => false, webContents: { id, isDestroyed: () => false } }) as unknown as Win
const from = (id: number): unknown => ({ sender: { id }, senderFrame: { parent: null } })

const MAIN = from(1)
const PROMPT = from(2)
const WIDGET = from(3)
const STRANGER = from(99)

let data: DataManager
let controller: HorizonGoalsIpcController
let synced: unknown[]

beforeEach(() => {
  data = openData()
  synced = []
  const main = makeWindow(1)
  const prompt = makeWindow(2)
  const widget = makeWindow(3)
  controller = new HorizonGoalsIpcController({
    horizonGoalsRepo: data.horizonGoalsRepo,
    syncAfterWrite: (target) => void synced.push(target),
    security: {
      assertSenderIsMainWindow: (e) => ipcSecurity.assertSenderIsMainWindow(e, () => main),
      assertSenderIsMainWindowOrPrompt: (e) =>
        ipcSecurity.assertSenderIsMainWindowOrPrompt(
          e,
          () => main,
          () => prompt
        ),
      assertSenderIsAppWindow: (e) =>
        ipcSecurity.assertSenderIsAppWindow(
          e,
          () => main,
          () => prompt,
          () => widget
        )
    }
  })
  controller.register()
})

afterEach(() => {
  controller.destroy()
  expect([...fakeIpc.handlers.keys()]).toEqual([])
})

describe('HorizonGoalsIpcController', () => {
  it('enforces sender permissions across read, write, and task-link channels', async () => {
    await expect(invoke(IpcChannels.GetAllHorizonGoals, STRANGER)).rejects.toThrow(/Unauthorized/)
    await expect(
      invoke(IpcChannels.AddHorizonGoal, PROMPT, {
        horizon: 'week',
        periodKey: '2026-W51',
        title: 'Nope'
      })
    ).rejects.toThrow(/Unauthorized/)
    await expect(
      invoke(IpcChannels.LinkTaskHorizon, WIDGET, { taskId: 'a', horizonGoalId: null })
    ).rejects.toThrow(/Unauthorized/)
  })

  it('rejects malformed payloads and invalid period keys', async () => {
    await expect(
      invoke(IpcChannels.GetHorizonGoals, MAIN, { horizon: 'day', periodKey: '2026-12-19' })
    ).rejects.toThrow(/Invalid/)
    await expect(
      invoke(IpcChannels.AddHorizonGoal, MAIN, {
        horizon: 'week',
        periodKey: '2025-W53',
        title: 'Invalid ISO week'
      })
    ).rejects.toThrow(/Invalid/)
    await expect(
      invoke(IpcChannels.AddHorizonGoal, MAIN, {
        horizon: 'year',
        periodKey: '2026',
        title: '   '
      })
    ).rejects.toThrow(/Invalid/)
  })

  it('handles full CRUD, carry, reopen, task linking, and trash teardown', async () => {
    const year = (await invoke(IpcChannels.AddHorizonGoal, MAIN, {
      horizon: 'year',
      periodKey: '2026',
      title: 'Year goal'
    })) as HorizonGoal

    const week = (await invoke(IpcChannels.AddHorizonGoal, MAIN, {
      horizon: 'week',
      periodKey: '2026-W51',
      title: 'Week goal',
      parentGoalId: year.id
    })) as HorizonGoal

    // Invalid downward link rejected
    await expect(
      invoke(IpcChannels.UpdateHorizonGoal, MAIN, {
        goal: { ...year, parentGoalId: week.id }
      })
    ).rejects.toThrow(/Invalid parent horizon/)

    // Link a daily task from prompt window (allowed)
    const task = await data.goalsRepo.addGoal('2026-12-19', 'Daily work')
    const linked = (await invoke(IpcChannels.LinkTaskHorizon, PROMPT, {
      taskId: task.id,
      horizonGoalId: week.id
    })) as Task
    expect(linked.horizonGoalId).toBe(week.id)

    const fetched = (await invoke(IpcChannels.GetHorizonGoals, MAIN, {
      horizon: 'week',
      periodKey: '2026-W51'
    })) as HorizonGoalWithRollup[]
    expect(fetched[0].rollup.linkedTasksTotal).toBe(1)

    const carried = (await invoke(IpcChannels.CarryHorizonGoal, MAIN, {
      goalId: week.id,
      toPeriodKey: '2026-W52'
    })) as HorizonGoal
    expect(carried.periodKey).toBe('2026-W52')

    const completed = (await invoke(IpcChannels.UpdateHorizonGoal, MAIN, {
      goal: { ...carried, status: 'done' }
    })) as HorizonGoal
    expect(completed.status).toBe('done')

    const reopened = (await invoke(IpcChannels.ReopenHorizonGoal, MAIN, {
      goalId: carried.id,
      status: 'in_progress'
    })) as HorizonGoal
    expect(reopened.status).toBe('in_progress')

    await invoke(IpcChannels.DeleteHorizonGoal, MAIN, { goalId: carried.id })
    expect(await invoke(IpcChannels.GetDeletedHorizonGoals, MAIN)).toHaveLength(1)
    await invoke(IpcChannels.RestoreHorizonGoal, MAIN, { goalId: carried.id })
    expect(await invoke(IpcChannels.GetDeletedHorizonGoals, MAIN)).toHaveLength(0)

    await invoke(IpcChannels.DeleteHorizonGoal, MAIN, { goalId: carried.id })
    await invoke(IpcChannels.HardDeleteHorizonGoal, MAIN, { goalId: carried.id })
    expect(data.getPurgedAmong([carried.id]).has(carried.id)).toBe(true)
    expect(synced.some((s) => (s as { syncPurged?: boolean })?.syncPurged)).toBe(true)
  })
})
