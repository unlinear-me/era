import { ipcMain } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GoalsIpcController } from '../../src/main/ipc/GoalsIpcController'
import { LogsIpcController } from '../../src/main/ipc/LogsIpcController'
import { SessionIpcController } from '../../src/main/ipc/SessionIpcController'
import { SettingsIpcController } from '../../src/main/ipc/SettingsIpcController'
import { SystemIpcController } from '../../src/main/ipc/SystemIpcController'
import { UpdateIpcController } from '../../src/main/ipc/UpdateIpcController'
import * as ipcSecurity from '../../src/main/platform/ipcSecurity'
import type { DataManager } from '../../src/main/db/dataManager'
import { DriveSyncManager } from '../../src/main/sync/driveSync'
import { ReminderScheduler } from '../../src/main/scheduler/scheduler'
import { UpdateService } from '../../src/main/services/UpdateService'
import { RevisionScheduler } from '../../src/main/services/RevisionScheduler'
import { IpcChannels } from '@shared/types/ipc'
import { localDateStr } from '@shared/date'
import { type Task } from '@shared/types/task'
import { invoke, powerMonitor, ipcMain as fakeIpc } from '../support/electron'
import { openData } from '../support/device'
import { makeBreak, makeLog, makeSession } from '../support/factories'

vi.mock('../../src/main/windows/widget', () => ({ getWidgetWindow: () => null }))
vi.mock('../../src/main/platform/notifications', () => ({ showNativeNotification: vi.fn() }))
vi.mock('../../src/main/windows/prompt', () => ({
  isPromptVisible: () => false,
  showPromptWindow: vi.fn(),
  hidePromptWindow: vi.fn(),
  onPromptDismiss: () => () => undefined,
  setPromptSnoozeHandler: vi.fn(),
  getPromptWindow: () => null
}))

type Win = Electron.BrowserWindow
const makeWindow = (id: number): Win & { webContents: { send: ReturnType<typeof vi.fn> } } =>
  ({
    isDestroyed: () => false,
    webContents: { id, send: vi.fn(), isDestroyed: () => false, isLoading: () => false }
  }) as unknown as Win & { webContents: { send: ReturnType<typeof vi.fn> } }
const from = (id: number): unknown => ({ sender: { id }, senderFrame: { parent: null } })

const MAIN = from(1)
const PROMPT = from(2)
const WIDGET = from(3)
const STRANGER = from(99)
const DATE = '2026-03-10'

let data: DataManager
let scheduler: ReminderScheduler
let main: ReturnType<typeof makeWindow>
let session: SessionIpcController
let synced: unknown[]
let cleanup: (() => void)[]

/** Everything the main process registers, with the app's real permission checks. */
beforeEach(() => {
  data = openData()
  main = makeWindow(1)
  const prompt = makeWindow(2)
  const widget = makeWindow(3)
  synced = []
  scheduler = new ReminderScheduler(data.settingsRepo, () => main)
  const security = {
    assertSenderIsMainWindow: (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) =>
      ipcSecurity.assertSenderIsMainWindow(e, () => main),
    assertSenderIsMainWindowOrPrompt: (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) =>
      ipcSecurity.assertSenderIsMainWindowOrPrompt(
        e,
        () => main,
        () => prompt
      ),
    assertSenderIsAppWindow: (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) =>
      ipcSecurity.assertSenderIsAppWindow(
        e,
        () => main,
        () => prompt,
        () => widget
      )
  }
  const syncAfterWrite = (target?: unknown): void => void synced.push(target)
  const driveSync = new DriveSyncManager(data, scheduler, undefined, () => main)
  session = new SessionIpcController({
    settingsRepo: data.settingsRepo,
    scheduler,
    getTaskbarManager: () => null,
    broadcastToWidget: () => undefined,
    getPromptWindow: () => prompt,
    getMainWindow: () => main,
    isPromptVisible: () => false,
    logBreak: () => undefined,
    security
  })
  const controllers = [
    session,
    new LogsIpcController({
      logsRepo: data.logsRepo,
      analyticsService: data.analyticsService,
      scheduler,
      syncAfterWrite,
      security
    }),
    new GoalsIpcController({
      goalsRepo: data.goalsRepo,
      settingsRepo: data.settingsRepo,
      analyticsService: data.analyticsService,
      learningService: data.learningService,
      syncAfterWrite,
      security
    }),
    new SettingsIpcController({ settingsService: scheduler.getSettingsService(), security }),
    new UpdateIpcController({
      updateService: new UpdateService({ settingsRepo: data.settingsRepo }),
      security
    }),
    new SystemIpcController({
      dataManager: data,
      scheduler,
      getMainWindow: () => main,
      getSyncManager: () => ({ driveSync }),
      syncAfterWrite,
      security
    })
  ]
  controllers.forEach((c) => c.register())
  cleanup = [
    ...controllers.map((c) => () => c.destroy()),
    () => driveSync.destroy(),
    () => scheduler.destroy()
  ]
})
afterEach(() => {
  cleanup.forEach((fn) => fn())
  expect([...fakeIpc.handlers.keys()]).toEqual([])
  vi.useRealTimers()
})

const isRefused = async (channel: string, event: unknown): Promise<boolean> => {
  try {
    const result = (await invoke(channel, event)) as { success?: boolean; error?: string } | null
    return result?.success === false && /unauthorized/i.test(result.error ?? '')
  } catch (err) {
    return /unauthorized/i.test(String(err))
  }
}

describe('permissions', () => {
  it('a stranger is refused on every channel', async () => {
    const channels = [...fakeIpc.handlers.keys()]
    expect(channels.length).toBeGreaterThan(40)
    for (const channel of channels) {
      expect([channel, await isRefused(channel, STRANGER)]).toEqual([channel, true])
    }
    for (const channel of ipcMain.eventNames()) {
      expect(() => ipcMain.emit(channel, STRANGER)).toThrow(/unauthorized/i)
    }
  })

  it.each([
    IpcChannels.PatchSettings,
    IpcChannels.DeleteAllData,
    IpcChannels.UpdateInstall,
    IpcChannels.DriveConnect,
    IpcChannels.GoalsEmptyTrash,
    IpcChannels.DeleteGoals
  ])('%s is for the main window only', async (channel) => {
    expect(await isRefused(channel, PROMPT)).toBe(true)
    expect(await isRefused(channel, WIDGET)).toBe(true)
  })

  it('the check-in prompt may log, the widget may not', async () => {
    const payload = { date: DATE, entry: makeLog(`${DATE}T09:00:00`, `${DATE}T09:30:00`) }
    await expect(invoke(IpcChannels.AppendLog, WIDGET, payload)).rejects.toThrow('Unauthorized')
    await invoke(IpcChannels.AppendLog, PROMPT, payload)
    expect(await data.logsRepo.getLogs(DATE)).toHaveLength(1)
  })

  it('no window is told the Google sign-in, or can replace it', async () => {
    data.settingsRepo.patchSettings({ driveRefreshToken: 'secret' })
    const settings = await invoke(IpcChannels.GetSettings, MAIN)
    expect(settings).not.toHaveProperty('driveRefreshToken')
    const patched = await invoke(IpcChannels.PatchSettings, MAIN, {
      driveRefreshToken: 'evil',
      theme: 'dark'
    })
    expect(patched).not.toHaveProperty('driveRefreshToken')
    expect(data.settingsRepo.getSettings()).toMatchObject({
      driveRefreshToken: 'secret',
      theme: 'dark'
    })
  })
})

describe('malformed requests', () => {
  it.each<[IpcChannels, unknown]>([
    [IpcChannels.AddGoal, undefined],
    [IpcChannels.AddGoal, { date: DATE, title: '   ' }],
    [IpcChannels.AddGoal, { date: '2026-02-30', title: 'A' }],
    [IpcChannels.UpdateGoal, { date: DATE, goal: { title: 'no id' } }],
    [IpcChannels.UpdateGoals, { goals: [{ id: 'a' }, null] }],
    [IpcChannels.DeleteGoal, { goalId: '' }],
    [IpcChannels.DeleteGoals, { goalIds: ['a', 5] }],
    [IpcChannels.CarryGoal, { fromDate: DATE, toDate: 'tomorrow', goalId: 'a' }],
    [IpcChannels.AppendLog, { date: DATE, entry: {} }],
    [IpcChannels.PatchSettings, null],
    [IpcChannels.DriveBackupRecover, { id: 'a' }],
    [IpcChannels.SetGroupColor, { tag: 'work', color: 'url(evil)', recolorTasks: true }],
    [IpcChannels.SetGroupColor, { tag: 'work', color: 'blue' }],
    [IpcChannels.RenameGroup, { oldTag: 'work', newTag: 'home', newColor: 'red' }]
  ])('%s refuses %o', async (channel, payload) => {
    await expect(invoke(channel, MAIN, payload)).rejects.toThrow('Invalid')
    expect(synced).toEqual([])
  })

  it('a broken session report does not disturb the running session', () => {
    ipcMain.emit(IpcChannels.UpdateSessionTimer, MAIN, makeSession({ goalId: 'g' }))
    ipcMain.emit(IpcChannels.UpdateSessionTimer, MAIN, { isActive: 'no' })
    expect(session.getLatestSessionState()).toMatchObject({ isActive: true, goalId: 'g' })
  })
})

describe('the timer of a window that is still loading', () => {
  it('waits behind one listener and arrives once, up to date', () => {
    let loading = true
    const onLoad: (() => void)[] = []
    const contents = {
      id: 1,
      send: vi.fn(),
      isDestroyed: () => false,
      isLoading: () => loading,
      once: (_: string, fn: () => void) => void onLoad.push(fn)
    }
    main = { isDestroyed: () => false, webContents: contents } as unknown as typeof main
    for (let s = 60; s > 50; s--) {
      session.dispatchSessionUpdate(makeSession({ secondsRemaining: s }))
    }
    expect(onLoad).toHaveLength(1)
    loading = false
    onLoad[0]()
    expect(contents.send).toHaveBeenCalledTimes(1)
    expect(contents.send.mock.calls[0][1]).toMatchObject({ secondsRemaining: 51 })
  })
})

describe('logging time', () => {
  it('focus never counts the breaks recorded inside it, also across midnight', async () => {
    await data.logsRepo.appendLog(
      '2026-03-11',
      makeBreak('2026-03-11T00:10:00', '2026-03-11T00:30:00')
    )
    const entry = makeLog(`${DATE}T23:30:00`, '2026-03-11T00:40:00')
    await invoke(IpcChannels.AppendLog, MAIN, { date: DATE, entry })
    expect((await data.logsRepo.getLogs(DATE))[0].productiveMinutes).toBe(50)
  })

  it('the same work saved by two windows is one entry, with the note the user wrote', async () => {
    // The board logs the finished session while its check-in is being answered
    const board = makeLog(`${DATE}T09:00:00`, `${DATE}T09:45:00`, { text: 'Report' })
    const checkIn = makeLog(`${DATE}T09:00:00`, `${DATE}T09:46:00`, {
      text: 'Report: Wrote the summary',
      note: 'Wrote the summary',
      productiveMinutes: 46
    })
    await invoke(IpcChannels.AppendLog, MAIN, { date: DATE, entry: board })
    await invoke(IpcChannels.AppendLog, PROMPT, { date: DATE, entry: checkIn })
    // In the other order, the later copy without a note keeps the note
    await invoke(IpcChannels.AppendLog, MAIN, { date: DATE, entry: { ...board, id: 'late' } })

    const logs = await data.logsRepo.getLogs(DATE)
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({
      id: board.id,
      text: 'Report: Wrote the summary',
      note: 'Wrote the summary',
      productiveMinutes: 46,
      endedAt: checkIn.endedAt
    })
  })

  it('work that starts at another time, or a break, is its own entry', async () => {
    await invoke(IpcChannels.AppendLog, MAIN, {
      date: DATE,
      entry: makeLog(`${DATE}T09:00:00`, `${DATE}T09:30:00`)
    })
    await invoke(IpcChannels.AppendLog, MAIN, {
      date: DATE,
      entry: makeLog(`${DATE}T09:30:00`, `${DATE}T10:00:00`)
    })
    await invoke(IpcChannels.AppendLog, MAIN, {
      date: DATE,
      entry: makeBreak(`${DATE}T09:00:00`, `${DATE}T09:10:00`)
    })
    expect(await data.logsRepo.getLogs(DATE)).toHaveLength(3)
  })
})

describe('tasks', () => {
  it('finishing a learning task brings up its revision on the next day', async () => {
    vi.useFakeTimers({ now: new Date(`${DATE}T10:00:00`), toFake: ['Date'] })
    const task = (await invoke(IpcChannels.AddGoal, MAIN, {
      date: DATE,
      title: 'Topic',
      groupTag: 'learning'
    })) as Task
    await invoke(IpcChannels.UpdateGoal, MAIN, { date: DATE, goal: { ...task, status: 'done' } })
    const revisions = new RevisionScheduler({ dataManager: data, syncAfterWrite: () => undefined })
    await revisions.checkDay()
    vi.setSystemTime(new Date('2026-03-11T10:00:00'))
    // Reading the board creates nothing; the new day does
    const before = (await invoke(IpcChannels.GetGoals, MAIN, { date: '2026-03-11' })) as Task[]
    expect(before.map((g) => g.title)).not.toContain('Revise: Topic')
    await revisions.checkDay()
    const board = (await invoke(IpcChannels.GetGoals, MAIN, { date: '2026-03-11' })) as Task[]
    expect(board.map((g) => g.title)).toContain('Revise: Topic')
  })

  it('reopening a learning topic from another day takes back its track', async () => {
    vi.useFakeTimers({ now: new Date(`${DATE}T10:00:00`), toFake: ['Date'] })
    const task = (await invoke(IpcChannels.AddGoal, MAIN, {
      date: DATE,
      title: 'Topic',
      groupTag: 'learning'
    })) as Task
    await invoke(IpcChannels.UpdateGoal, MAIN, { date: DATE, goal: { ...task, status: 'done' } })
    expect(await data.learningRepo.getTracks()).toHaveLength(1)
    vi.setSystemTime(new Date('2026-03-12T10:00:00'))

    const copy = (await invoke(IpcChannels.ReopenGoal, MAIN, {
      goalId: task.id,
      toDate: '2026-03-12'
    })) as Task
    expect(copy).toMatchObject({ date: '2026-03-12', status: 'in_progress' })
    expect(await data.learningRepo.getTracks()).toEqual([])
    expect(synced.at(-1)).toMatchObject({ goalDates: [DATE, '2026-03-12'] })
  })

  it('a move is synced for both days', async () => {
    const task = await data.goalsRepo.addGoal(DATE, 'A')
    await invoke(IpcChannels.UpdateGoal, MAIN, {
      date: DATE,
      goal: { ...task, date: '2026-03-12' }
    })
    expect(synced).toMatchObject([
      { goalDates: expect.arrayContaining([DATE, '2026-03-12', localDateStr()]) }
    ])
  })
})

describe('locking the screen during a session', () => {
  const start = new Date(`${DATE}T09:00:00`).getTime()
  const run = (overrides = {}): void => {
    vi.useFakeTimers({ now: start })
    session.destroy()
    session.register()
    ipcMain.emit(IpcChannels.UpdateSessionTimer, MAIN, makeSession(overrides))
    main.webContents.send.mockClear()
  }
  const pauses = (): unknown[][] =>
    main.webContents.send.mock.calls.filter((c) => c[1] === 'pause').map((c) => c.slice(1))
  const resumes = (): unknown[][] =>
    main.webContents.send.mock.calls.filter((c) => c[1] === 'resume').map((c) => c.slice(1))

  it('locking the screen pauses at once', () => {
    run()
    powerMonitor.emit('lock-screen')
    expect(pauses()).toHaveLength(1)
  })

  it('unlocking the screen resumes if paused by lock', () => {
    run()
    powerMonitor.emit('lock-screen')
    expect(pauses()).toHaveLength(1)
    powerMonitor.emit('unlock-screen')
    expect(resumes()).toHaveLength(1)
  })

  it('unlocking the screen does not resume if timer was already paused before lock', () => {
    run({ isPaused: true })
    powerMonitor.emit('lock-screen')
    expect(pauses()).toHaveLength(0)
    powerMonitor.emit('unlock-screen')
    expect(resumes()).toHaveLength(0)
  })

  it('resumes when unlock-screen is missed but input is detected via lock watch', () => {
    const idleSpy = vi.spyOn(powerMonitor, 'getSystemIdleState').mockReturnValue('locked')
    run()
    powerMonitor.emit('lock-screen')
    expect(pauses()).toHaveLength(1)

    // OS missed unlock event, but user is now active
    idleSpy.mockReturnValue('active')
    vi.advanceTimersByTime(5000)
    expect(resumes()).toHaveLength(1)
    idleSpy.mockRestore()
  })

  it('does not resume on unlock if the session was stopped while locked', () => {
    run()
    powerMonitor.emit('lock-screen')
    expect(pauses()).toHaveLength(1)

    // Session ended while locked
    ipcMain.emit(IpcChannels.UpdateSessionTimer, MAIN, makeSession({ isActive: false }))
    main.webContents.send.mockClear()

    powerMonitor.emit('unlock-screen')
    expect(resumes()).toHaveLength(0)
  })
})
