import { readdirSync } from 'fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Task } from '@shared/types/task'
import { CloudFolder, makeDevice, type Device } from '../support/device'
import { DAY, HOUR, MIN, makeLog } from '../support/factories'

const TODAY = '2026-03-10'
const TOMORROW = '2026-03-11'

let cloud: CloudFolder
let laptop: Device
let desktop: Device

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${TODAY}T10:00:00`), toFake: ['Date'] })
  cloud = new CloudFolder()
  laptop = makeDevice(cloud)
  desktop = makeDevice(cloud)
})
afterEach(() => {
  vi.useRealTimers()
})

const passTime = (ms: number): void => void vi.setSystemTime(Date.now() + ms)
const titles = async (device: Device, date = TODAY): Promise<string[]> =>
  (await device.data.goalsRepo.getGoals(date)).map((g) => g.title).sort()
const add = (device: Device, title: string): Promise<Task> =>
  device.data.goalsRepo.addGoal(TODAY, title)
const edit = (device: Device, task: Task, change: Partial<Task>): Promise<Task> =>
  device.data.goalsRepo.updateGoal(task.date, { ...task, ...change })

/** Enough rounds for every change, and its consequences, to reach both devices. */
async function syncBoth(): Promise<void> {
  for (let round = 0; round < 3; round++) {
    await laptop.sync()
    await desktop.sync()
    passTime(1000)
  }
}

/** What disconnecting from Drive does to the sync state. */
function disconnect(device: Device): void {
  device.engine.destroy()
  device.data.clearSyncManifest()
}

/** A task known to both devices. */
async function shared(title = 'Report'): Promise<Task> {
  const task = await add(laptop, title)
  await syncBoth()
  passTime(5 * MIN)
  return task
}

async function expectSameData(): Promise<void> {
  const dump = async (d: Device): Promise<unknown> => {
    const { dailyGoals, logs, learningTracks, groupColors } = await d.data.exportAllData()
    // Tasks added in the same millisecond have no defined order
    dailyGoals.sort((a, b) => a.id.localeCompare(b.id))
    return { dailyGoals, logs, learningTracks, groupColors }
  }
  expect(await dump(desktop)).toEqual(await dump(laptop))
}

describe('two devices', () => {
  it('both get what was added on either while offline', async () => {
    const task = await add(laptop, 'From laptop')
    await laptop.data.logsRepo.appendLog(
      TODAY,
      makeLog(`${TODAY}T09:00:00`, `${TODAY}T09:30:00`, { goalId: task.id })
    )
    await add(desktop, 'From desktop')
    await syncBoth()
    expect(await titles(laptop)).toEqual(['From desktop', 'From laptop'])
    expect((await desktop.data.logsRepo.getLogs(TODAY))[0].goalId).toBe(task.id)
    await expectSameData()
  })

  it('the later of two conflicting edits wins on both', async () => {
    const task = await shared()
    await edit(laptop, task, { title: 'Earlier' })
    passTime(5 * MIN)
    await edit(desktop, task, { title: 'Later' })
    await syncBoth()
    expect(await titles(laptop)).toEqual(['Later'])
    await expectSameData()
  })

  it('completing on one and editing on the other keeps both', async () => {
    const task = await shared()
    await edit(laptop, task, { status: 'done' })
    passTime(5 * MIN)
    await edit(desktop, task, { title: 'Renamed' })
    await syncBoth()
    expect(await desktop.data.goalsRepo.getGoalById(task.id)).toMatchObject({
      title: 'Renamed',
      status: 'done'
    })
    await expectSameData()
  })

  it('reopening a task is not undone by the other device', async () => {
    const task = await shared()
    const done = await edit(laptop, task, { status: 'done' })
    await syncBoth()
    await edit(desktop, done, { status: 'planned' })
    await syncBoth()
    expect((await laptop.data.goalsRepo.getGoalById(task.id))?.status).toBe('planned')
  })

  it('a task moved to another day exists once, also when it crosses a month', async () => {
    const task = await shared()
    await edit(desktop, task, { date: '2026-04-02' })
    await syncBoth()
    expect(await titles(laptop)).toEqual([])
    expect(await titles(laptop, '2026-04-02')).toEqual(['Report'])
    const march = cloud.json<{ days: Record<string, Task[]> }>('goals-2026-03.json')
    expect(Object.values(march.days).flat()).toEqual([])
    await expectSameData()
  })

  it('the window is told about both days when a move arrives', async () => {
    const task = await shared()
    await edit(desktop, task, { date: '2026-04-02' })
    await desktop.sync({ incremental: true })
    laptop.updates.length = 0
    await laptop.sync({ incremental: true })
    const dates = laptop.updates.flatMap((u) => u?.goalDates ?? [])
    expect(dates.sort()).toEqual([TODAY, '2026-04-02'])
  })

  it('a carried task keeps its history on the other device', async () => {
    const task = await shared()
    const carried = await laptop.data.goalsRepo.carryGoal(TODAY, TOMORROW, task.id)
    await syncBoth()
    expect(await titles(desktop)).toEqual([])
    expect(await desktop.data.goalsRepo.getGoalById(carried.id)).toMatchObject({
      carriedFromGoalId: task.id
    })
  })

  it('deleting, restoring and purging all arrive', async () => {
    const task = await shared()
    await laptop.data.goalsRepo.deleteGoal(task.id)
    await syncBoth()
    expect(await titles(desktop)).toEqual([])

    passTime(5 * MIN)
    await desktop.data.goalsRepo.restoreGoal(task.id)
    await syncBoth()
    expect(await titles(laptop)).toEqual(['Report'])

    passTime(5 * MIN)
    await laptop.data.goalsRepo.deleteGoal(task.id)
    await laptop.data.goalsRepo.emptyTrash()
    await syncBoth()
    expect(await desktop.data.goalsRepo.getGoalById(task.id, true)).toBeNull()
    await expectSameData()
  })

  it('a purged task does not return from a device that edited it offline', async () => {
    const task = await shared()
    await laptop.data.goalsRepo.deleteGoal(task.id)
    await laptop.data.goalsRepo.emptyTrash()
    passTime(HOUR)
    await edit(desktop, task, { title: 'Edited offline' })
    await syncBoth()
    expect(await titles(laptop)).toEqual([])
    expect(await titles(desktop)).toEqual([])
  })

  it('a log stays in the cloud and on every device for good', async () => {
    const log = makeLog(`2026-03-10T09:00:00`, `2026-03-10T09:30:00`)
    await laptop.data.logsRepo.appendLog('2026-03-10', log)
    await syncBoth()
    passTime(365 * DAY)
    await laptop.data.purgeSoftDeletedRecordsOlderThan(30)
    await syncBoth()
    expect(cloud.files.get('logs-2026-03.json')?.content ?? '').toContain(log.id)
    expect((await desktop.data.getLogs('2026-03-10')).map((l) => l.id)).toEqual([log.id])
  })

  it('settings merge one by one, and device settings stay put', async () => {
    await syncBoth()
    laptop.settings.patchSettings({
      theme: 'dark',
      showWidget: false,
      collapsedColumns: { done: true }
    })
    passTime(MIN)
    desktop.settings.patchSettings({ dailyFocusTargetMinutes: 300 })
    await syncBoth()
    for (const device of [laptop, desktop]) {
      expect(device.settings.getSettings()).toMatchObject({
        theme: 'dark',
        dailyFocusTargetMinutes: 300
      })
    }
    expect(desktop.settings.getSettings().showWidget).toBe(true)
    expect(desktop.settings.getSettings().collapsedColumns?.done).toBe(false)
  })

  it('changing a device setting does not make the settings look newer', async () => {
    laptop.settings.patchSettings({ theme: 'dark' })
    const before = laptop.settings.getSettings().lastUpdated
    expect(before).toEqual(expect.any(Number))
    passTime(MIN)
    laptop.settings.patchSettings({ showWidget: false, openAtLogin: false })
    expect(laptop.settings.getSettings()).toMatchObject({ showWidget: false, lastUpdated: before })
  })

  it('a new device takes over existing settings instead of its defaults', async () => {
    laptop.settings.patchSettings({ sessionDurationMinutes: 25 })
    await laptop.sync()
    passTime(HOUR)
    await desktop.sync()
    expect(desktop.settings.getSettings().sessionDurationMinutes).toBe(25)
  })

  it('connecting a device used offline keeps what was changed on it since', async () => {
    laptop.settings.patchSettings({ sessionDurationMinutes: 25, theme: 'dark' })
    await laptop.sync()
    passTime(HOUR)
    desktop.settings.patchSettings({ sessionDurationMinutes: 60 })
    await desktop.sync()
    await laptop.sync()
    for (const device of [laptop, desktop]) {
      expect(device.settings.getSettings()).toMatchObject({
        sessionDurationMinutes: 60,
        theme: 'dark'
      })
    }
  })

  it('connecting a device keeps the newer of two changes made apart', async () => {
    desktop.settings.patchSettings({ sessionDurationMinutes: 60 })
    passTime(HOUR)
    laptop.settings.patchSettings({ sessionDurationMinutes: 25 })
    await laptop.sync()
    await desktop.sync()
    expect(desktop.settings.getSettings().sessionDurationMinutes).toBe(25)
  })

  it('settings changed while disconnected are kept on reconnect', async () => {
    await syncBoth()
    disconnect(laptop)
    passTime(HOUR)
    laptop.settings.patchSettings({ sessionDurationMinutes: 45 })
    await laptop.sync()
    await desktop.sync()
    expect(laptop.settings.getSettings().sessionDurationMinutes).toBe(45)
    expect(desktop.settings.getSettings().sessionDurationMinutes).toBe(45)
  })

  it('groups and shortcuts made on two devices around the same time are all kept', async () => {
    await syncBoth()
    laptop.settings.patchSettings({
      createdGroups: { Work: 'blue' },
      customShortcuts: { log: 'Ctrl+L' }
    })
    passTime(MIN)
    desktop.settings.patchSettings({
      createdGroups: { Errands: 'teal' },
      customShortcuts: { bringToFront: 'Ctrl+B' }
    })
    await syncBoth()
    for (const device of [laptop, desktop]) {
      expect(device.settings.getSettings()).toMatchObject({
        createdGroups: { Work: 'blue', Errands: 'teal' },
        customShortcuts: { log: 'Ctrl+L', bringToFront: 'Ctrl+B' }
      })
    }
  })

  it('a group removed on one device is removed on the other', async () => {
    laptop.settings.patchSettings({ createdGroups: { Work: 'blue', Errands: 'teal' } })
    await syncBoth()
    passTime(MIN)
    desktop.settings.patchSettings({ createdGroups: { Work: 'blue' } })
    await syncBoth()
    expect(laptop.settings.getSettings().createdGroups).toEqual({ Work: 'blue' })
  })

  it('never uploads the Google sign-in', async () => {
    laptop.settings.patchSettings({ driveRefreshToken: 'secret-token' })
    await laptop.sync()
    for (const { content } of cloud.files.values()) expect(content).not.toContain('secret-token')
  })
})

describe('reliability', () => {
  it('uploads nothing when nothing changed', async () => {
    await shared()
    cloud.writes = []
    await syncBoth()
    expect(cloud.writes).toEqual([])
  })

  it('an incremental sync sends local changes and picks up remote ones', async () => {
    await shared()
    await add(laptop, 'Second')
    await laptop.sync({ incremental: true })
    await desktop.sync({ incremental: true })
    expect(await titles(desktop)).toEqual(['Report', 'Second'])
  })

  it('changes made while offline are sent once the connection is back', async () => {
    await shared()
    await add(laptop, 'Offline')
    cloud.offline = true
    await expect(laptop.sync({ incremental: true })).rejects.toThrow('offline')
    cloud.offline = false
    await laptop.sync({ incremental: true })
    await desktop.sync()
    expect(await titles(desktop)).toEqual(['Offline', 'Report'])
  })

  it('an edit made during the download is kept', async () => {
    const task = await shared()
    await edit(desktop, task, { title: 'Remote' })
    await desktop.sync()
    cloud.beforeRead = async (name) => {
      if (!name.startsWith('goals-')) return
      cloud.beforeRead = undefined
      await add(laptop, 'Added meanwhile')
    }
    await syncBoth()
    expect(await titles(laptop)).toEqual(['Added meanwhile', 'Remote'])
    await expectSameData()
  })

  it('an entry saved while a sync applies its merge is not deleted by it', async () => {
    const saved = makeLog(`${TODAY}T09:00:00`, `${TODAY}T09:30:00`, { text: 'Saved meanwhile' })
    await laptop.data.logsRepo.appendLog(TODAY, saved)
    // The merge was read before the entry existed
    await laptop.data.applySyncedLogs(TODAY, [])
    await laptop.data.goalsRepo.addGoal(TODAY, 'Added meanwhile')
    await laptop.data.setGoals(TODAY, [], true)
    expect((await laptop.data.logsRepo.getLogs(TODAY)).map((l) => l.text)).toEqual([
      'Saved meanwhile'
    ])
    expect(await titles(laptop)).toEqual(['Added meanwhile'])
  })

  it('a damaged file is not applied, and is replaced with local data', async () => {
    await shared()
    const file = cloud.files.get('goals-2026-03.json')!
    cloud.files.set('goals-2026-03.json', { ...file, content: '{"days":', modifiedTime: 'bad' })
    await laptop.sync()
    expect(await titles(laptop)).toEqual(['Report'])
    expect(cloud.files.get('goals-2026-03.json')!.content).toContain('"Report"')
  })

  it('entries lost with a damaged file come back from the device that has them', async () => {
    await shared()
    await add(desktop, 'Only on desktop')
    await desktop.sync()
    const file = cloud.files.get('goals-2026-03.json')!
    cloud.files.set('goals-2026-03.json', { ...file, content: '{"days":', modifiedTime: 'bad' })
    passTime(MIN)
    await laptop.sync()
    expect(cloud.files.get('goals-2026-03.json')!.content).not.toContain('Only on desktop')

    await syncBoth()
    expect(await titles(laptop)).toEqual(['Only on desktop', 'Report'])
    await expectSameData()
  })
})

describe('damaged single files', () => {
  /** Adds a learning task and finishes it, which starts a learning track. */
  async function startTrack(device: Device): Promise<void> {
    const task = await device.data.goalsRepo.addGoal(
      TODAY,
      'Graphs',
      undefined,
      undefined,
      'learning'
    )
    const before = device.data.learningService.captureStatuses([task.id])
    const done = await device.data.goalsRepo.updateGoal(TODAY, { ...task, status: 'done' })
    await device.data.learningService.onGoalsSaved([done], before)
  }

  const damage = (name: string): void => {
    const file = cloud.files.get(name)!
    cloud.files.set(name, { ...file, content: '{"broken', modifiedTime: 'bad' })
  }

  it.each([
    [
      'settings.json',
      async (): Promise<void> => void laptop.settings.patchSettings({ theme: 'dark' })
    ],
    ['learning-tracks.json', (): Promise<void> => startTrack(laptop)],
    [
      'purged-records.json',
      async (): Promise<void> => {
        const task = await add(laptop, 'Purged')
        await laptop.data.goalsRepo.deleteGoal(task.id)
        await laptop.data.goalsRepo.emptyTrash()
      }
    ]
  ])('a damaged %s is replaced with local data, and later changes upload', async (name, create) => {
    await create()
    await syncBoth()
    damage(name)
    await laptop.sync()
    expect(() => cloud.json(name)).not.toThrow()

    // The file is no longer read again on every sync
    cloud.writes = []
    await syncBoth()
    expect(cloud.writes).toEqual([])
  })
})

describe('changes not made by the user', () => {
  it('a background sync uploads them', async () => {
    const task = await add(laptop, 'Old')
    await syncBoth()
    await laptop.data.goalsRepo.deleteGoal(task.id)
    await syncBoth()
    passTime(31 * DAY)

    // The hourly purge runs without a user action that would schedule a sync
    await laptop.data.purgeSoftDeletedRecordsOlderThan(30)
    await laptop.engine.syncNow({ incremental: true })
    expect(cloud.json<{ id: string }[]>('purged-records.json').map((r) => r.id)).toContain(task.id)
  })
})

describe('deleting all data', () => {
  it('clears the cloud and the other device, which keeps a backup', async () => {
    await shared()
    await laptop.data.deleteAllData()
    await laptop.sync()
    passTime(MIN)
    await desktop.sync()
    expect(await titles(desktop)).toEqual([])
    expect([...cloud.files.keys()].some((n) => n.startsWith('goals-'))).toBe(false)

    await syncBoth()
    expect(await titles(laptop)).toEqual([])
    const backups = readdirSync(`${desktop.data.getDataPath()}/backups`)
    expect(backups.some((f) => f.startsWith('pre-wipe-'))).toBe(true)
  })

  it('clears the logs, in the cloud and on the other device', async () => {
    const log = makeLog(`${TODAY}T09:00:00`, `${TODAY}T09:30:00`)
    await laptop.data.logsRepo.appendLog(TODAY, log)
    await syncBoth()
    await laptop.data.deleteAllData()
    await laptop.sync()
    passTime(MIN)
    await desktop.sync()
    expect([...cloud.files.keys()].some((n) => n.startsWith('logs-'))).toBe(false)
    for (const device of [laptop, desktop]) {
      expect(await device.data.getLogs(TODAY)).toEqual([])
    }

    // Syncing on brings nothing back
    await syncBoth()
    expect([...cloud.files.keys()].some((n) => n.startsWith('logs-'))).toBe(false)
    expect(await laptop.data.getLogs(TODAY)).toEqual([])
  })

  it('keeps the device’s backup ID, so its older Drive backups are still pruned', async () => {
    const db = laptop.data.getDb()
    const state = JSON.stringify({ deviceId: 'laptop-backup-id' })
    db.prepare("INSERT OR REPLACE INTO sync_state (key, value) VALUES ('cloud_backup', ?)").run(
      state
    )
    await laptop.data.deleteAllData()
    const row = db.prepare("SELECT value FROM sync_state WHERE key = 'cloud_backup'").pluck().get()
    expect(row).toBe(state)
  })

  it('a new device joining later keeps its own data', async () => {
    await shared()
    await laptop.data.deleteAllData()
    await laptop.sync()
    passTime(DAY)
    const phone = makeDevice(cloud)
    await add(phone, 'On new device')
    await phone.sync()
    await laptop.sync()
    expect(await titles(laptop)).toEqual(['On new device'])
  })

  it('a wipe made offline still reaches a device that synced before it was sent', async () => {
    await shared()
    await laptop.data.deleteAllData()
    passTime(HOUR)
    await desktop.sync()
    passTime(HOUR)
    await laptop.sync()
    passTime(MIN)
    await syncBoth()
    expect(await titles(desktop)).toEqual([])
    expect(await titles(laptop)).toEqual([])
  })

  it('a wipe made while a device was disconnected applies once it reconnects', async () => {
    await shared()
    disconnect(desktop)
    passTime(HOUR)
    await laptop.data.deleteAllData()
    await laptop.sync()
    passTime(HOUR)
    await desktop.sync()
    await syncBoth()
    expect(await titles(desktop)).toEqual([])
    expect(await titles(laptop)).toEqual([])
  })

  it('a device reconnecting to another account keeps its data despite a wipe there', async () => {
    await shared()
    disconnect(desktop)
    passTime(HOUR)
    await laptop.data.deleteAllData()
    await laptop.sync()
    passTime(HOUR)
    cloud.accountId = 'account-2'
    await desktop.sync()
    expect(await titles(desktop)).toEqual(['Report'])
  })

  it('deleting on a device that never synced does not wipe the account it joins later', async () => {
    await shared()
    const phone = makeDevice(cloud)
    await phone.data.deleteAllData()
    await phone.sync()
    await syncBoth()
    expect(await titles(laptop)).toEqual(['Report'])
    expect(await titles(phone)).toEqual(['Report'])
  })

  it('a wipe queued for one account is dropped when another account connects', async () => {
    await shared()
    await laptop.data.deleteAllData()
    disconnect(laptop)
    cloud.accountId = 'account-2'
    await laptop.sync()
    await desktop.sync()
    expect(await titles(desktop)).toEqual(['Report'])
    expect(laptop.data.getPendingRemoteWipe()).toBeNull()
  })

  it('a device that applies a wipe stays connected and keeps syncing', async () => {
    await shared()
    desktop.settings.patchSettings({
      driveRefreshToken: 'token',
      syncProvider: 'google-drive'
    })
    await laptop.data.deleteAllData()
    await laptop.sync()
    passTime(MIN)
    await desktop.sync()
    expect(desktop.settings.getSettings()).toMatchObject({
      driveRefreshToken: 'token',
      syncProvider: 'google-drive'
    })
    await add(desktop, 'After the wipe')
    await syncBoth()
    expect(await titles(laptop)).toEqual(['After the wipe'])
  })

  it('a disconnect while the backup before a wipe is made leaves the data alone', async () => {
    await shared()
    await laptop.data.deleteAllData()
    await laptop.sync()
    passTime(MIN)
    const backup = desktop.data.backupDatabaseToFile.bind(desktop.data)
    vi.spyOn(desktop.data, 'backupDatabaseToFile').mockImplementation(async (dest) => {
      const result = await backup(dest)
      disconnect(desktop)
      return result
    })
    await desktop.engine.syncNow()
    expect(await titles(desktop)).toEqual(['Report'])
    expect(desktop.data.getSyncManifest()).toBeNull()
  })

  it('a disconnect during a sync does not bring the old manifest back', async () => {
    await shared()
    await add(desktop, 'Uploading')
    cloud.beforeRead = (name) => {
      if (name === 'settings.json') disconnect(desktop)
    }
    await desktop.engine.syncNow()
    cloud.beforeRead = undefined
    expect(desktop.data.getSyncManifest()).toBeNull()
  })

  it('a wipe during another device’s sync is not undone by it', async () => {
    await shared()
    await add(desktop, 'Uploading')
    let wiped = false
    const provider = cloud.provider()
    const originalSet = cloud.files.set.bind(cloud.files)
    vi.spyOn(cloud.files, 'set').mockImplementation((name, file) => {
      originalSet(name, file)
      if (name.startsWith('goals-') && !wiped) {
        wiped = true
        const marker = { wipedAt: Date.now() }
        void provider.writeRemoteFile('wipe-marker.json', JSON.stringify(marker))
      }
      return cloud.files
    })

    await expect(desktop.sync()).rejects.toThrow('deleted on another device')
    expect(cloud.files.has('goals-2026-03.json')).toBe(false)
    await desktop.sync()
    expect(await titles(desktop)).toEqual([])
  })
})
