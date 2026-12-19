import { canonicalStringify } from '../syncUtils'
import { DEVICE_SETTING_KEYS, sanitizeSettings } from '../../platform/settingsSanitizer'
import { flattenSettings, isEntryKey, unflattenSettings } from '../../platform/settingTimes'
import { logger } from '../../platform/logger'
import type { AppSettings } from '@shared/types/settings'
import { remoteFileChanged, type SyncContext } from './SyncContext'

const FILE_NAME = 'settings.json'

type Times = Record<string, number>
type RemoteSettings = Partial<AppSettings> & { settingTimes?: unknown }

function toSharedSettings(settings: Partial<AppSettings>): Record<string, unknown> {
  const shared = sanitizeSettings(settings)
  for (const key of DEVICE_SETTING_KEYS) delete shared[key]
  return shared
}

function readTimes(remote: RemoteSettings): Times {
  const times: Times = {}
  if (remote.settingTimes && typeof remote.settingTimes === 'object') {
    for (const [key, time] of Object.entries(remote.settingTimes)) {
      if (typeof time === 'number' && Number.isFinite(time)) times[key] = time
    }
  }
  return times
}

/** A missing value only counts when it was removed on purpose. */
function timeOf(key: string, values: Record<string, unknown>, times: Times): number {
  return times[key] ?? (values[key] === undefined ? -1 : 0)
}

/** Syncs each setting on its own; the newest change wins. Returns true when local ones changed. */
export async function syncSettingsFile(ctx: SyncContext, shouldSync: boolean): Promise<boolean> {
  if (ctx.isIncremental && !shouldSync && !remoteFileChanged(ctx, FILE_NAME)) return false
  ctx.checkActive()
  const { provider, scheduler, syncId, localManifest, dataManager } = ctx
  const remoteFile = ctx.remoteFiles.find((f) => f.name === FILE_NAME)

  const record = (fileId?: string, remoteModifiedTime?: string): void => {
    localManifest.files[FILE_NAME] = { fileId, remoteModifiedTime, localTimestamp: 0 }
  }
  const upload = async (): Promise<void> => {
    const shared = toSharedSettings(scheduler.getSettings())
    const settingTimes = dataManager.settingsRepo.getSettingTimes()
    const body = JSON.stringify({ ...shared, settingTimes }, null, 2)
    ctx.checkActive()
    const res = await provider.writeRemoteFile(FILE_NAME, body, remoteFile?.id, syncId)
    record(res?.fileId ?? remoteFile?.id, res?.modifiedTime)
  }

  if (!remoteFile) {
    await upload()
    return false
  }

  const remoteRaw = await provider.readRemoteFile(FILE_NAME, remoteFile.id, syncId, ctx.getSignal())
  if (!remoteRaw) return false

  let remoteSettings: RemoteSettings
  try {
    remoteSettings = JSON.parse(remoteRaw) as RemoteSettings
    if (!remoteSettings || typeof remoteSettings !== 'object') throw new Error('Not an object')
  } catch (err) {
    // Skipping it would download the bad file on every sync and never upload local changes
    logger.warn(
      provider.providerId,
      `Failed to parse ${FILE_NAME}, replacing it with local data:`,
      err
    )
    await upload()
    return false
  }

  ctx.checkActive()
  // Read after the download; nothing waits from here until the result is stored
  const localSettings = scheduler.getSettings()
  const localTimes = dataManager.settingsRepo.getSettingTimes()
  const remoteTimes = readTimes(remoteSettings)
  const local = flattenSettings(toSharedSettings(localSettings))
  const remote = flattenSettings(toSharedSettings(remoteSettings))
  // A new device's defaults must not replace the user's settings. Defaults are never stamped, so
  // what this device stamped was changed by the user here, and is merged like any later change.
  const isFirstSync = localManifest.lastSyncedAt === 0

  const values = { ...local }
  const times: Times = { ...localTimes }
  let localChanged = false
  let remoteDiffers = !remoteSettings.settingTimes
  const keys = new Set(
    [local, remote, localTimes, remoteTimes].flatMap((source) => Object.keys(source))
  )

  for (const key of keys) {
    const localTime = timeOf(key, local, localTimes)
    const remoteTime = timeOf(key, remote, remoteTimes)
    const localText = canonicalStringify(local[key]) ?? ''
    const remoteText = canonicalStringify(remote[key]) ?? ''
    const same = localText === remoteText
    const isRemoved = remote[key] === undefined

    let remoteWins = remoteTime > localTime
    if (isFirstSync && !isRemoved && localTimes[key] === undefined) remoteWins = true
    else if (remoteTime === localTime) remoteWins = remoteText > localText
    // Only entries (a group, a shortcut) can be removed
    if (isRemoved && !isEntryKey(key)) remoteWins = false

    if (remoteWins) {
      values[key] = remote[key]
      if (remoteTime >= 0) times[key] = remoteTime
      if (!same) localChanged = true
    } else {
      if (localTime >= 0) times[key] = localTime
      if (!same || localTime > remoteTime) remoteDiffers = true
    }
  }

  if (localChanged) {
    const next = unflattenSettings(values)
    const groupColors = next.groupColors as Record<string, string>
    const lastUpdated = Math.max(localSettings.lastUpdated || 0, remoteSettings.lastUpdated || 0)
    dataManager.settingsRepo.setGroupColors(groupColors)
    scheduler.setSettings({ ...localSettings, ...next, groupColors, lastUpdated }, false)
  }
  dataManager.settingsRepo.setSettingTimes(times)

  if (remoteDiffers) await upload()
  else record(remoteFile.id, remoteFile.modifiedTime)
  return localChanged
}
