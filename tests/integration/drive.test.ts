import { readdirSync } from 'fs'
import { join } from 'path'
import { shell } from 'electron'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { DriveSyncManager, encryptToken } from '../../src/main/sync/driveSync'
import { SystemIpcController } from '../../src/main/ipc/SystemIpcController'
import type { DataManager } from '../../src/main/db/dataManager'
import type { ReminderScheduler } from '../../src/main/scheduler/scheduler'
import { SettingsService } from '../../src/main/services/SettingsService'
import { IpcChannels } from '@shared/types/ipc'
import { type DeleteDataResult } from '@shared/types/sync'
import { invoke } from '../support/electron'
import { openData } from '../support/device'
import { FakeGoogle, apiError, type GoogleRequest } from '../support/google'

const DATE = '2026-03-10'

let google: FakeGoogle
beforeEach(() => {
  google = new FakeGoogle().install()
})

interface Computer {
  data: DataManager
  settings: SettingsService
  drive: DriveSyncManager
}

function makeComputer({ connected = true } = {}): Computer {
  const data = openData()
  const settings = new SettingsService(data.settingsRepo)
  if (connected) {
    settings.patchSettings({
      driveRefreshToken: encryptToken('refresh-1'),
      syncProvider: 'google-drive'
    })
  }
  const scheduler = {
    getSettings: () => settings.getSettings(),
    setSettings: settings.setSettings.bind(settings),
    patchSettings: settings.patchSettings.bind(settings),
    getSettingsService: () => settings,
    resetBlockAndTimer: () => undefined
  } as unknown as ReminderScheduler
  const drive = new DriveSyncManager(data, scheduler)
  onTestFinished(() => drive.destroy())
  return { data, settings, drive }
}

const isDelete = (r: GoogleRequest): boolean => r.method === 'DELETE'
const syncFiles = (): string[] =>
  [...google.files.values()].filter((f) => f.parents.includes('appDataFolder')).map((f) => f.name)

describe('signing in', () => {
  /** Signs in, with `answer` deciding what the browser sends back. */
  async function signIn(
    answer: (state: string) => Record<string, string>
  ): Promise<{ computer: Computer; result: unknown; authUrl: URL; response: Response }> {
    const computer = makeComputer({ connected: false })
    let authUrl!: URL
    let callbackResponse!: Promise<Response>
    vi.spyOn(shell, 'openExternal').mockImplementation(async (url) => {
      authUrl = new URL(url)
      const callback = new URL(authUrl.searchParams.get('redirect_uri')!)
      callback.search = String(new URLSearchParams(answer(authUrl.searchParams.get('state')!)))
      callbackResponse = fetch(callback)
    })
    const result = await computer.drive.connect()
    const response = await callbackResponse
    return { computer, result, authUrl, response }
  }

  it('stores the sign-in encrypted and starts to sync', async () => {
    const { computer, result, authUrl, response } = await signIn((state) => ({ code: 'c', state }))
    expect(result).toEqual({ success: true })
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256')
    expect(authUrl.searchParams.get('redirect_uri')).toMatch(
      /^http:\/\/127\.0\.0\.1:\d+\/oauth2callback$/
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(await response.text()).toContain('Google Drive connected')
    const stored = computer.settings.getSettings().driveRefreshToken
    expect(stored).toBeDefined()
    expect(stored).not.toContain('refresh-1')
    await expect.poll(() => syncFiles()).toContain('settings.json')
  })

  it('an answer that does not belong to this request is ignored, and the real one still counts', async () => {
    const computer = makeComputer({ connected: false })
    let callback!: URL
    let state!: string
    vi.spyOn(shell, 'openExternal').mockImplementation(async (url) => {
      const authUrl = new URL(url)
      callback = new URL(authUrl.searchParams.get('redirect_uri')!)
      state = authUrl.searchParams.get('state')!
    })
    const connecting = computer.drive.connect()
    await expect.poll(() => state).toBeDefined()

    const stray = await fetch(new URL('/favicon.ico', callback))
    expect(stray.status).toBe(404)

    const answer = (params: Record<string, string>): Promise<Response> => {
      const url = new URL(callback)
      url.search = String(new URLSearchParams(params))
      return fetch(url)
    }
    const forged = await answer({ code: 'stolen', state: 'guess' })
    expect(forged.status).toBe(400)
    expect(google.requests).toEqual([])
    const accepted = await answer({ code: 'c', state })
    expect(accepted.status).toBe(200)

    expect(await connecting).toEqual({ success: true })
  })

  it('a sign-in that is given up reports so and closes the loopback listener', async () => {
    const computer = makeComputer({ connected: false })
    let callbackUrl: URL | undefined
    vi.spyOn(shell, 'openExternal').mockImplementation(async (url) => {
      callbackUrl = new URL(new URL(url).searchParams.get('redirect_uri')!)
    })
    const connecting = computer.drive.connect()
    await expect.poll(() => callbackUrl).toBeDefined()
    await computer.drive.disconnect()
    expect(await connecting).toEqual({ success: false, error: 'Sign-in was cancelled' })
    expect(computer.settings.getSettings().driveRefreshToken).toBeUndefined()
    await expect(fetch(callbackUrl!)).rejects.toThrow()
  })

  it('reports that the user declined', async () => {
    const { result, response } = await signIn((state) => ({ error: 'access_denied', state }))
    expect(response.status).toBe(400)
    expect(result).toEqual({ success: false, error: 'access_denied' })
  })

  it('asks again when the user left the needed permission unchecked', async () => {
    google.scope = 'https://www.googleapis.com/auth/drive.file'
    const { computer, result, response } = await signIn((state) => ({ code: 'c', state }))
    expect(response.status).toBe(400)
    expect(result).toMatchObject({ success: false })
    expect((result as { error: string }).error).toContain('needs permission')
    expect(computer.drive.getStatus().isConnected).toBe(false)
  })

  it('fails clearly when Google sends no lasting sign-in', async () => {
    google.issuedRefreshToken = null
    const { result, response } = await signIn((state) => ({ code: 'c', state }))
    expect(response.status).toBe(400)
    expect(result).toEqual({ success: false, error: 'No refresh token received' })
  })
})

describe('syncing through Google Drive', () => {
  it('a task reaches another computer', async () => {
    const a = makeComputer()
    const b = makeComputer()
    await a.data.goalsRepo.addGoal(DATE, 'From A')
    expect(await a.drive.syncNow()).toEqual({ success: true })
    expect(await b.drive.syncNow()).toEqual({ success: true })
    expect((await b.data.goalsRepo.getGoals(DATE)).map((g) => g.title)).toEqual(['From A'])
  })

  it('a copy made by two computers at once is removed only after a write, and heals', async () => {
    const a = makeComputer()
    const b = makeComputer()
    await a.data.goalsRepo.addGoal(DATE, 'From A')
    await a.drive.syncNow()
    // b created the same file at the same moment, so its copy holds only b's task
    await b.data.goalsRepo.addGoal(DATE, 'From B')
    const name = 'goals-2026-03.json'
    const copy = google.add({
      name,
      modifiedTime: '2020-01-01T00:00:00.000Z',
      content: Buffer.from(JSON.stringify({ version: 1, days: {} }))
    })

    await a.drive.syncNow()
    expect(google.files.has(copy.id)).toBe(true) // listing alone changes nothing

    await a.data.goalsRepo.addGoal(DATE, 'Also from A')
    await a.drive.syncNow()
    expect(google.files.has(copy.id)).toBe(false)
    expect(syncFiles().filter((n) => n === name)).toHaveLength(1)

    await b.drive.syncNow()
    await a.drive.syncNow()
    const titles = (await a.data.goalsRepo.getGoals(DATE)).map((g) => g.title).sort()
    expect(titles).toEqual(['Also from A', 'From A', 'From B'])
  })

  it('a revoked sign-in is shown and background syncs stop asking Google', async () => {
    const { drive } = makeComputer()
    google.refreshTokens.clear()
    expect(await drive.syncNow()).toMatchObject({ success: false })
    expect(drive.getStatus().needsReconnect).toBe(true)
    const before = google.requests.length
    expect(await drive.syncNow({ incremental: true })).toMatchObject({ success: false })
    expect(google.requests.length).toBe(before)
  })

  it('a sign-in that cannot be decrypted asks to reconnect', () => {
    const computer = makeComputer({ connected: false })
    computer.settings.patchSettings({ driveRefreshToken: 'x', syncProvider: 'google-drive' })
    expect(computer.drive.getStatus().needsReconnect).toBe(true)
  })

  it('disconnecting revokes the sign-in and leaves the data alone', async () => {
    const { data, settings, drive } = makeComputer()
    await data.goalsRepo.addGoal(DATE, 'Kept')
    await drive.syncNow()
    await drive.disconnect()
    expect(google.refreshTokens.size).toBe(0)
    expect(settings.getSettings().driveRefreshToken).toBeUndefined()
    // Reconnecting, maybe to another account, is a first sync again
    expect(data.getSyncManifest()).toBeNull()
    expect(await drive.syncNow()).toMatchObject({ success: false })
    expect(await data.goalsRepo.getGoals(DATE)).toHaveLength(1)
    expect(syncFiles()).toContain('goals-2026-03.json')
  })
})

describe('backups on Google Drive', () => {
  it('are made when something changed, not otherwise', async () => {
    const { data, drive } = makeComputer()
    await drive.backups.backupIfChanged()
    expect(google.backups).toHaveLength(0) // nothing to back up yet
    await data.goalsRepo.addGoal(DATE, 'A')
    await drive.backups.backupIfChanged()
    await drive.backups.backupIfChanged()
    expect(google.backups).toHaveLength(1)
    await data.goalsRepo.addGoal(DATE, 'B')
    await drive.backups.backupIfChanged()
    expect(google.backups).toHaveLength(2)
  })

  it('happen automatically at most once a day, also after the clock was set back', async () => {
    const { data, drive } = makeComputer()
    const day = 24 * 3600_000
    await data.goalsRepo.addGoal(DATE, 'A')
    await drive.backups.backupIfDue()
    await data.goalsRepo.addGoal(DATE, 'B')
    await drive.backups.backupIfDue(Date.now() + day / 2)
    expect(google.backups).toHaveLength(1)
    await drive.backups.backupIfDue(Date.now() + day + 1000)
    expect(google.backups).toHaveLength(2)
    await data.goalsRepo.addGoal(DATE, 'C')
    await drive.backups.backupIfDue(Date.now() - 2 * day)
    expect(google.backups).toHaveLength(3)
  })

  it('share one folder between devices', async () => {
    for (const { data, drive } of [makeComputer(), makeComputer()]) {
      await data.goalsRepo.addGoal(DATE, 'A')
      expect(await drive.backups.backupNow()).toMatchObject({ success: true })
    }
    expect([...google.files.values()].filter((f) => f.name === 'era Backups')).toHaveLength(1)
  })

  it('old ones are removed, but never those of another device', async () => {
    const { data, drive } = makeComputer()
    await data.goalsRepo.addGoal(DATE, 'A')
    await drive.backups.backupNow()
    const { deviceId } = google.backups[0].appProperties!
    for (let i = 0; i < 5; i++) {
      for (const id of [deviceId, 'other']) {
        google.add({
          name: `${id}-${i}`,
          parents: [],
          createdTime: `2020-01-01T0${i}:00:00Z`,
          appProperties: { eraBackup: '1', deviceId: id }
        })
      }
    }
    await drive.backups.backupNow()
    const left = (id: string): number =>
      google.backups.filter((f) => f.appProperties?.deviceId === id).length
    expect(left('other')).toBe(5)
    expect(left(deviceId)).toBeLessThan(7)
    expect(google.backups.some((f) => f.name === `${deviceId}-4`)).toBe(true)
    expect(google.backups.some((f) => f.name === `${deviceId}-0`)).toBe(false)
  })

  it('a damaged upload is reported and removed', async () => {
    const { data, drive } = makeComputer()
    await data.goalsRepo.addGoal(DATE, 'A')
    google.intercept = (r) => {
      if (r.method === 'PUT') r.body = r.body.subarray(0, 10)
      return undefined
    }
    expect(await drive.backups.backupNow()).toMatchObject({ success: false })
    expect(google.backups).toHaveLength(0)
    expect(drive.getStatus().backup.lastBackupAt).toBeUndefined()
  })

  it.each([
    ['storageQuotaExceeded', 'Your Google Drive storage is full.', false],
    ['insufficientPermissions', 'does not have permission', true]
  ])('explains %s', async (reason, message, needsPermission) => {
    const { data, drive } = makeComputer()
    await data.goalsRepo.addGoal(DATE, 'A')
    google.intercept = (r) =>
      r.url.pathname.startsWith('/upload') ? apiError(403, reason) : undefined
    const result = await drive.backups.backupNow()
    expect(result).toMatchObject({ success: false, error: expect.stringContaining(message) })
    expect(drive.getStatus().backup.needsPermission).toBe(needsPermission)
  })

  it('restore a deleted task, keep a safety copy and share the task again', async () => {
    const a = makeComputer()
    const b = makeComputer()
    const task = await a.data.goalsRepo.addGoal(DATE, 'Precious')
    await a.drive.syncNow()
    await b.drive.syncNow()
    await a.drive.backups.backupNow()
    await a.data.goalsRepo.deleteGoal(task.id)
    await a.drive.syncNow()
    await b.drive.syncNow()
    expect(await b.data.goalsRepo.getGoals(DATE)).toEqual([])

    const list = await a.drive.backups.list()
    if (!list.success) throw new Error(list.error)
    expect(list.backups).toMatchObject([{ isThisDevice: true }])
    const [{ id }] = list.backups
    expect(await a.drive.backups.preview(id)).toMatchObject({ counts: { tasks: 1 } })
    expect(await a.data.goalsRepo.getGoals(DATE)).toEqual([])

    expect(await a.drive.backups.recover(id)).toMatchObject({ success: true })
    expect(await a.data.goalsRepo.getGoals(DATE)).toHaveLength(1)
    const local = readdirSync(join(a.data.getDataPath(), 'backups'))
    expect(local.some((f) => f.startsWith('pre-restore-'))).toBe(true)
    await b.drive.syncNow()
    expect(await b.data.goalsRepo.getGoals(DATE)).toHaveLength(1)
  })

  it('a damaged download changes nothing', async () => {
    const { data, drive } = makeComputer()
    const task = await data.goalsRepo.addGoal(DATE, 'A')
    await drive.backups.backupNow()
    await data.goalsRepo.deleteGoal(task.id)
    google.intercept = (r) =>
      r.url.searchParams.get('alt') === 'media' ? new Response('garbage') : undefined
    const result = await drive.backups.recover(google.backups[0].id)
    expect(result).toMatchObject({ success: false, error: expect.stringContaining('damaged') })
    expect(await data.goalsRepo.getGoals(DATE)).toEqual([])
  })
})

describe('deleting all data', () => {
  function register(computer: Computer): (options?: object) => Promise<DeleteDataResult> {
    const controller = new SystemIpcController({
      dataManager: computer.data,
      scheduler: {
        getSettings: () => computer.settings.getSettings(),
        getSettingsService: () => computer.settings,
        resetBlockAndTimer: () => undefined
      } as unknown as ReminderScheduler,
      getMainWindow: () => null,
      getSyncManager: () => ({ driveSync: computer.drive }),
      syncAfterWrite: () => undefined,
      security: {
        assertSenderIsMainWindow: () => undefined,
        assertSenderIsAppWindow: () => undefined
      }
    })
    controller.register()
    onTestFinished(() => controller.destroy())
    return async (options) =>
      (await invoke(IpcChannels.DeleteAllData, { sender: { id: 1 } }, options)) as DeleteDataResult
  }

  async function prepare(): Promise<Computer & { deleteAll: ReturnType<typeof register> }> {
    const computer = makeComputer()
    await computer.data.goalsRepo.addGoal(DATE, 'A')
    await computer.drive.syncNow()
    await computer.drive.backups.backupNow()
    return { ...computer, deleteAll: register(computer) }
  }

  it('clears this computer and the sync files, and keeps the backups', async () => {
    const { data, settings, deleteAll } = await prepare()
    expect(await deleteAll()).toMatchObject({ success: true })
    expect(await data.goalsRepo.getAllGoalDates(true)).toEqual([])
    expect(syncFiles().sort()).toEqual(['wipe-marker.json'])
    expect(google.backups).toHaveLength(1)
    expect(settings.getSettings().driveRefreshToken).toBeUndefined()
  })

  it('also deletes the backups when asked to', async () => {
    const { deleteAll } = await prepare()
    expect(await deleteAll({ deleteBackups: true })).toMatchObject({ success: true })
    expect(google.backups).toEqual([])
  })

  it('deletes nothing when a backup cannot be deleted', async () => {
    const { data, deleteAll } = await prepare()
    google.intercept = (r) => (isDelete(r) ? apiError(403, 'forbidden') : undefined)
    expect(await deleteAll({ deleteBackups: true })).toMatchObject({ success: false })
    expect(await data.goalsRepo.getGoals(DATE)).toHaveLength(1)
    expect(syncFiles()).toContain('goals-2026-03.json')
  })

  it('says how many backups were deleted when only some could be', async () => {
    const { data, drive, deleteAll } = await prepare()
    await data.goalsRepo.addGoal(DATE, 'B')
    await drive.backups.backupNow()
    expect(google.backups).toHaveLength(2)
    let refused = false
    google.intercept = (r) => {
      if (!isDelete(r) || refused) return undefined
      refused = true
      return apiError(403, 'forbidden')
    }
    const result = await deleteAll({ deleteBackups: true })
    expect(result).toMatchObject({ success: false, error: expect.stringContaining('1 of 2') })
    expect(result.error).not.toContain('Nothing has been deleted')
    expect(google.backups).toHaveLength(1)
    expect(await data.goalsRepo.getGoals(DATE)).toHaveLength(2)
  })

  it('what Google refused to delete is deleted by the next sync, not downloaded again', async () => {
    const { data, drive, deleteAll } = await prepare()
    google.intercept = (r) => (isDelete(r) ? apiError(403, 'forbidden') : undefined)
    expect(await deleteAll()).toMatchObject({ success: true, remotePending: true })
    expect(await data.goalsRepo.getAllGoalDates(true)).toEqual([])

    google.intercept = undefined
    expect(await drive.syncNow()).toEqual({ success: true })
    expect(syncFiles()).not.toContain('goals-2026-03.json')
    expect(await data.goalsRepo.getAllGoalDates(true)).toEqual([])
  })
})
