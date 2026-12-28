import type { Locator } from '@playwright/test'
import { IpcChannels } from '@shared/types/ipc'
import { type DriveStatus } from '@shared/types/sync'
import { type UpdateState } from '@shared/types/updater'
import { expect, test, type EraApp } from './app'

const CONNECTED: DriveStatus = {
  isConfigured: true,
  isConnected: true,
  isSyncing: false,
  needsReconnect: false,
  lastSyncedAt: Date.now(),
  backup: { enabled: true, needsPermission: false, isRunning: false, lastBackupAt: Date.now() }
}
const DISCONNECTED: DriveStatus = { ...CONNECTED, isConnected: false }

type Recorded = { calls?: Record<string, unknown[][]> }

const button = (era: EraApp, name: string): Locator =>
  era.page.getByRole('button', { name, exact: true })

/** Answers these requests of the window from now on, instead of the app, and records them. */
const answer = (era: EraApp, answers: Record<string, unknown>): Promise<void> =>
  era.app.evaluate(({ ipcMain }, answers) => {
    const calls = ((globalThis as Recorded).calls ??= {})
    for (const [channel, value] of Object.entries(answers)) {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, (_, ...args) => {
        const list = (calls[channel] ??= [])
        list.push(args)
        return value
      })
    }
  }, answers)

const calls = (era: EraApp, channel: string): Promise<unknown[][]> =>
  era.app.evaluate((_, channel) => (globalThis as Recorded).calls?.[channel] ?? [], channel)

const send = (era: EraApp, channel: string, payload: object): Promise<void> =>
  era.app.evaluate(
    ({ BrowserWindow }, { channel, payload }) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(channel, payload)
    },
    { channel, payload }
  )

async function openSettings(era: EraApp, drive?: DriveStatus): Promise<void> {
  if (drive) await answer(era, { [IpcChannels.DriveStatus]: drive })
  await era.skipOnboarding()
  await era.goTo('Settings')
}

test.describe('Google Drive', () => {
  test('cannot be connected by a build without credentials', async ({ era }) => {
    await openSettings(era, { ...DISCONNECTED, isConfigured: false })
    await answer(era, { [IpcChannels.DriveConnect]: { success: true } })
    await button(era, 'Connect Google Drive').click()
    await expect(era.page.getByText('Credentials Not Set')).toBeVisible()
    expect(await calls(era, IpcChannels.DriveConnect)).toEqual([])
  })

  test('is connected, synced and disconnected', async ({ era }) => {
    await openSettings(era, DISCONNECTED)
    await answer(era, {
      [IpcChannels.DriveConnect]: { success: false, error: 'You declined the sign-in.' }
    })
    await button(era, 'Connect Google Drive').click()
    await expect(era.page.getByText('You declined the sign-in.')).toBeVisible()

    await answer(era, {
      [IpcChannels.DriveConnect]: { success: true },
      [IpcChannels.DriveStatus]: CONNECTED,
      [IpcChannels.DriveSyncNow]: { success: true },
      [IpcChannels.DriveDisconnect]: { success: true }
    })
    await button(era, 'Connect Google Drive').click()
    await expect(era.page.getByText('(Connected)')).toBeVisible()
    await button(era, 'Sync now').click()
    await expect(era.page.getByText('Sync Complete')).toBeVisible()
    expect(await calls(era, IpcChannels.DriveSyncNow)).toHaveLength(1)

    await answer(era, { [IpcChannels.DriveStatus]: DISCONNECTED })
    await button(era, 'Disconnect').click()
    await expect(button(era, 'Connect Google Drive')).toBeVisible()
    expect(await calls(era, IpcChannels.DriveDisconnect)).toHaveLength(1)
  })

  test('says why a sync failed', async ({ era }) => {
    await openSettings(era, CONNECTED)
    await answer(era, {
      [IpcChannels.DriveSyncNow]: { success: false, error: 'Drive is full' },
      [IpcChannels.DriveStatus]: { ...CONNECTED, lastError: 'Drive is full' }
    })
    await button(era, 'Sync now').click()
    await expect(era.page.getByText('Sync Failed', { exact: true })).toBeVisible()
    await expect(era.page.getByText('Last sync failed: Drive is full')).toBeVisible()
    await expect(era.page.getByText('Synced', { exact: true })).toHaveCount(0)
  })

  test('asks to reconnect when the sign-in expired', async ({ era }) => {
    await openSettings(era, { ...CONNECTED, needsReconnect: true })
    await expect(era.page.getByText('Google Drive access has expired.')).toBeVisible()
    await expect(button(era, 'Sync now')).toHaveCount(0)
    await answer(era, {
      [IpcChannels.DriveConnect]: { success: true },
      [IpcChannels.DriveStatus]: CONNECTED
    })
    await button(era, 'Reconnect').click()
    await expect(button(era, 'Sync now')).toBeVisible()
  })

  test('asks for the permission to save backups', async ({ era }) => {
    const backup = { ...CONNECTED.backup, needsPermission: true }
    await openSettings(era, { ...CONNECTED, backup })
    await expect(button(era, 'Allow backups')).toBeVisible()
    await expect(button(era, 'Restore…')).toHaveCount(0)
  })

  test('backups can be turned off', async ({ era }) => {
    await openSettings(era, CONNECTED)
    const toggle = era.page.getByRole('switch', { name: 'Back up automatically to Google Drive' })
    await expect(toggle).toBeChecked()
    const backup = { ...CONNECTED.backup, enabled: false }
    await answer(era, { [IpcChannels.DriveStatus]: { ...CONNECTED, backup } })
    await toggle.click()
    await expect(toggle).not.toBeChecked()
    const saved = (): Promise<boolean | undefined> =>
      era.page.evaluate(async () => (await window.api.settings.get()).cloudBackupEnabled)
    await expect.poll(saved).toBe(false)
  })
})

test.describe('restoring a backup', () => {
  const backup = {
    id: 'b1',
    name: 'backup',
    createdAt: '2026-03-10T10:00:00.000Z',
    size: 2048,
    deviceName: 'Laptop',
    isThisDevice: true
  }

  /** Opens the settings with one backup, and chooses it. */
  async function choose(era: EraApp, preview: object): Promise<Locator> {
    await openSettings(era, CONNECTED)
    await answer(era, {
      [IpcChannels.DriveBackupList]: { success: true, backups: [backup] },
      [IpcChannels.DriveBackupPreview]: preview,
      [IpcChannels.DriveBackupRecover]: preview
    })
    await button(era, 'Restore…').click()
    const dialog = era.page.getByRole('dialog', { name: 'Restore from backup' })
    await dialog.getByRole('button', { name: /Laptop \(this device\) · 2 KB/ }).click()
    return dialog
  }

  test('shows what comes back before it does', async ({ era }) => {
    const counts = { tasks: 1, logs: 2, learningItems: 0, horizonGoals: 0 }
    const dialog = await choose(era, { success: true, counts })
    await expect(dialog.getByRole('listitem')).toHaveText(['1 task', '2 activity logs'])
    expect(await calls(era, IpcChannels.DriveBackupRecover)).toEqual([])

    await dialog.getByRole('button', { name: 'Restore' }).click()
    await expect(era.page.getByText('3 items restored.')).toBeVisible()
    await expect(dialog).toHaveCount(0)
    expect(await calls(era, IpcChannels.DriveBackupRecover)).toEqual([['b1']])
  })

  test('cannot be started when nothing is missing', async ({ era }) => {
    const counts = { tasks: 0, logs: 0, learningItems: 0, horizonGoals: 0 }
    const dialog = await choose(era, { success: true, counts })
    await expect(dialog.getByText('Nothing is missing.')).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Restore' })).toBeDisabled()
  })

  test('that is damaged can be left for another one', async ({ era }) => {
    const dialog = await choose(era, { success: false, error: 'The backup is damaged.' })
    await expect(dialog.getByRole('alert')).toHaveText('The backup is damaged.')
    await expect(dialog.getByRole('button', { name: 'Restore' })).toBeDisabled()
    await dialog.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(dialog.getByRole('alert')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: /Laptop/ })).toBeVisible()
  })
})

test.describe('updates', () => {
  /** GitHub has a release of this version. Nothing else can be downloaded. */
  const publish = (era: EraApp, version: string): Promise<void> =>
    era.app.evaluate((_, version) => {
      const names = ['setup.exe', 'x64.AppImage', 'x64.dmg'].map((end) => `era-${version}-${end}`)
      const release = {
        tag_name: `v${version}`,
        name: `era ${version}`,
        body: 'Faster than before.',
        published_at: '2026-03-10T10:00:00Z',
        html_url: 'https://github.com/unlinear-me/era/releases',
        assets: names.map((name) => ({
          name,
          size: 2048,
          browser_download_url: `https://github.com/unlinear-me/era/releases/download/v${version}/${name}`,
          digest: `sha256:${'0'.repeat(64)}`
        }))
      }
      globalThis.fetch = async (input) => {
        if (String(input).startsWith('https://api.github.com/')) {
          return new Response(JSON.stringify(release))
        }
        return new Response(null, { status: 404 })
      }
    }, version)

  const check = (era: EraApp): Promise<void> => button(era, 'Check for updates').click()

  /** The updater reports a new state, on top of its current one. */
  async function report(era: EraApp, state: Partial<UpdateState>): Promise<void> {
    const current = await era.page.evaluate(() => window.api.updater.getState())
    await send(era, IpcChannels.UpdateStatusChanged, { ...current, ...state })
  }

  test('a failed check says why and can be repeated', async ({ era }) => {
    await openSettings(era)
    await check(era)
    await expect(era.page.getByText('Update check issue:')).toBeVisible()
    await publish(era, '0.0.1')
    await check(era)
    await expect(era.page.getByText('Up to Date', { exact: true })).toBeVisible()
    await expect(era.page.getByText('Update check issue:')).toHaveCount(0)
    await expect(button(era, 'Download Update')).toHaveCount(0)
  })

  test('a new version shows its notes, and is not installed unverified', async ({ era }) => {
    await openSettings(era)
    await publish(era, '99.0.0')
    await check(era)
    await expect(era.page.getByText('v99.0.0', { exact: true })).toBeVisible()
    await expect(era.page.getByText('Faster than before.')).toHaveCount(0)
    await button(era, 'Show Release Notes').click()
    await expect(era.page.getByText('Faster than before.')).toBeVisible()

    await button(era, 'Download Update').click()
    await expect(era.page.getByText('Download error:')).toBeVisible()
    await expect(button(era, 'Restart & Install Update')).toHaveCount(0)
  })

  test('a download shows its progress and can be cancelled', async ({ era }) => {
    await openSettings(era)
    await publish(era, '99.0.0')
    await check(era)
    await expect(button(era, 'Download Update')).toBeVisible()
    await answer(era, { [IpcChannels.UpdateCancelDownload]: true })
    await report(era, { status: 'downloading' })
    await send(era, IpcChannels.UpdateDownloadProgress, {
      bytesDownloaded: 1024,
      totalBytes: 2048,
      percent: 50,
      bytesPerSecond: 512,
      remainingSeconds: 2
    })
    await expect(era.page.getByText('Downloading era v99.0.0...')).toBeVisible()
    await expect(era.page.getByText('1.0 KB of 2.0 KB · 512.0 B/s')).toBeVisible()
    await expect(button(era, 'Check for updates')).toBeDisabled()

    await button(era, 'Cancel').click()
    await expect(era.page.getByText('Update download cancelled.')).toBeVisible()
    expect(await calls(era, IpcChannels.UpdateCancelDownload)).toHaveLength(1)
    await report(era, { status: 'available' })
    await expect(button(era, 'Download Update')).toBeEnabled()
  })

  test('a finished download is installed once', async ({ era }) => {
    await openSettings(era)
    await publish(era, '99.0.0')
    await check(era)
    await expect(button(era, 'Download Update')).toBeVisible()
    await answer(era, { [IpcChannels.UpdateInstall]: true })
    await report(era, { status: 'downloaded' })
    await button(era, 'Restart & Install Update').click()
    await expect(button(era, 'Installing...')).toBeDisabled()
    expect(await calls(era, IpcChannels.UpdateInstall)).toHaveLength(1)
  })
})
