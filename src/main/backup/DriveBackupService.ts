import crypto from 'crypto'
import os from 'os'
import path from 'path'
import type {
  DriveBackupListResult,
  DriveBackupRecoveryResult,
  DriveBackupStatus,
  SyncTarget
} from '@shared/types/sync'
import type { DataManager } from '../db/dataManager'
import { isMissingScopeError, isReauthError, SCOPE_FILE, type drive_v3 } from '../sync/driveClient'
import { logger } from '../platform/logger'
import { withRetry } from '../sync/syncUtils'
import { previewRecovery, recoverMissing } from './recover'
import { selectExpiredBackups } from './retention'
import { createSnapshot, openSnapshot } from './snapshot'

const FOLDER_NAME = 'era Backups'
const FOLDER_MIME = 'application/vnd.google-apps.folder'
const FOLDER_QUERY = `mimeType='${FOLDER_MIME}' and appProperties has { key='eraFolder' and value='backups' } and trashed=false`
const BACKUP_QUERY = `appProperties has { key='eraBackup' and value='1' } and trashed=false`
const FILE_FIELDS = 'id, name, createdTime, size, md5Checksum, appProperties'

const STATE_KEY = 'cloud_backup'
const BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000
const CHECK_INTERVAL_MS = 60 * 60 * 1000
const FIRST_CHECK_MS = 60 * 1000

interface BackupState {
  deviceId: string
  /** Last time the cloud was known to hold this device's current data. */
  lastCheckedAt?: number
  lastBackupAt?: number
  lastHash?: string
}

export interface DriveBackupDependencies {
  dataManager: DataManager
  getDrive: () => drive_v3.Drive | null
  /** null while Google has not reported the granted scopes yet. */
  getGrantedScopes: () => Set<string> | null
  isEnabled: () => boolean
  /** Runs a full sync and reports whether it succeeded. */
  syncFully: () => Promise<{ success: boolean; error?: string }>
  onDataUpdated?: (target?: SyncTarget) => void
}

/** Some backups could not be deleted; `deleted` of `total` were. */
export class BackupDeleteError extends Error {
  constructor(
    public readonly deleted: number,
    public readonly total: number,
    cause: unknown
  ) {
    super(`Deleted ${deleted} of ${total} Drive backups`, { cause })
    this.name = 'BackupDeleteError'
  }
}

type BackupResult = { success: true; fileName: string } | { success: false; error: string }

/** Keeps dated copies of the database in a visible Google Drive folder. */
export class DriveBackupService {
  private readonly deps: DriveBackupDependencies
  private firstCheckTimeout: NodeJS.Timeout | null = null
  private checkInterval: NodeJS.Timeout | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private running = 0
  private lastError: string | null = null
  private missingPermission = false

  constructor(deps: DriveBackupDependencies) {
    this.deps = deps
  }

  public start(): void {
    this.stop()
    const check = (): void => void this.backupIfDue()
    this.firstCheckTimeout = setTimeout(check, FIRST_CHECK_MS)
    this.checkInterval = setInterval(check, CHECK_INTERVAL_MS)
  }

  public stop(): void {
    if (this.firstCheckTimeout) {
      clearTimeout(this.firstCheckTimeout)
      this.firstCheckTimeout = null
    }
    if (this.checkInterval) {
      clearInterval(this.checkInterval)
      this.checkInterval = null
    }
  }

  /** Forgets what is known about the previous connection. */
  public reset(): void {
    this.lastError = null
    this.missingPermission = false
    if (!this.deps.dataManager.isOpen()) return
    // Another account may be connected next, which has none of this device's backups
    const { deviceId } = this.readState()
    this.writeState({ deviceId })
  }

  public onConnected(): void {
    this.reset()
    this.start()
  }

  public getStatus(): DriveBackupStatus {
    const scopes = this.deps.getGrantedScopes()
    const state = this.deps.dataManager.isOpen() ? this.peekState() : null
    return {
      enabled: this.deps.isEnabled(),
      needsPermission: this.missingPermission || (scopes !== null && !scopes.has(SCOPE_FILE)),
      isRunning: this.running > 0,
      lastBackupAt: state?.lastBackupAt,
      lastError: this.lastError ?? undefined
    }
  }

  /** Automatic backup: at most daily, and only when the data changed. Never throws. */
  public async backupIfDue(now = Date.now()): Promise<void> {
    const { dataManager, getDrive, isEnabled } = this.deps
    if (!dataManager.isOpen() || !getDrive() || !isEnabled()) return
    if (this.getStatus().needsPermission) return
    const { lastCheckedAt } = this.readState()
    const age = now - (lastCheckedAt ?? 0)
    // A negative age means the clock was set back
    if (age >= 0 && age < BACKUP_INTERVAL_MS) return
    await this.run(() => this.upload({ skipUnchanged: true })).catch(() => undefined)
  }

  /** Backup that accompanies a manual sync. Never throws; problems show in the status. */
  public async backupIfChanged(): Promise<void> {
    const { dataManager, getDrive, isEnabled } = this.deps
    if (!dataManager.isOpen() || !getDrive() || !isEnabled()) return
    if (this.getStatus().needsPermission) return
    await this.run(() => this.upload({ skipUnchanged: true })).catch(() => undefined)
  }

  public async backupNow(): Promise<BackupResult> {
    try {
      const fileName = await this.run(() => this.upload({ skipUnchanged: false }))
      return { success: true, fileName: fileName ?? '' }
    } catch (err) {
      return { success: false, error: this.describe(err) }
    }
  }

  public async list(): Promise<DriveBackupListResult> {
    try {
      const { deviceId } = this.readState()
      const backups = (await this.listFiles()).map((f) => ({
        id: f.id!,
        createdAt: f.createdTime || '',
        size: Number(f.size ?? 0),
        deviceName: f.appProperties?.deviceName || 'Unknown device',
        isThisDevice: f.appProperties?.deviceId === deviceId
      }))
      return { success: true, backups }
    } catch (err) {
      this.noteError(err)
      return { success: false, error: this.describe(err) }
    }
  }

  public async preview(fileId: string): Promise<DriveBackupRecoveryResult> {
    try {
      const { dataManager } = this.deps
      const content = await this.download(fileId)
      const counts = await openSnapshot(dataManager.getDataPath(), content, (snapshot) =>
        previewRecovery(dataManager, snapshot)
      )
      return { success: true, counts }
    } catch (err) {
      logger.error('drive:backup', 'Failed to preview backup:', err)
      return { success: false, error: this.describe(err) }
    }
  }

  /** Brings back items the backup has and this device lost, then shares them with other devices. */
  public async recover(fileId: string): Promise<DriveBackupRecoveryResult> {
    const { dataManager, syncFully, onDataUpdated } = this.deps
    try {
      const { counts, target } = await this.run(async () => {
        const content = await this.download(fileId)
        // Learn about deletions made elsewhere first, or they would win over the recovery later
        const before = await syncFully()
        if (!before.success) {
          throw new Error(`era could not sync before restoring: ${before.error ?? 'try again'}`)
        }
        const stamp = new Date().toISOString().replace(/[:.]/g, '-')
        await dataManager.backupDatabaseToFile(
          path.join(dataManager.getDataPath(), 'backups', `pre-restore-${stamp}.db`)
        )
        return openSnapshot(dataManager.getDataPath(), content, (snapshot) =>
          recoverMissing(dataManager, snapshot)
        )
      })
      onDataUpdated?.(target)
      const after = await syncFully()
      return { success: true, counts, syncError: after.success ? undefined : after.error }
    } catch (err) {
      logger.error('drive:backup', 'Failed to restore backup:', err)
      return { success: false, error: this.describe(err) }
    }
  }

  /**
   * Deletes every backup of every device. Tries each one, then throws a `BackupDeleteError`
   * saying how many were deleted when any could not be.
   */
  public async deleteAll(): Promise<number> {
    return this.run(async () => {
      const drive = this.requireDrive()
      const files = await this.listFiles()
      let deleted = 0
      let firstError: unknown = null
      for (const file of files) {
        try {
          await withRetry(() => drive.files.delete({ fileId: file.id! }))
          deleted++
        } catch (err) {
          firstError ??= err
        }
      }
      if (firstError) throw new BackupDeleteError(deleted, files.length, firstError)
      return files.length
    })
  }

  /** Runs one operation at a time; a backup must not interleave with a restore. */
  private run<T>(fn: () => Promise<T>): Promise<T> {
    const task = async (): Promise<T> => {
      this.running++
      try {
        const result = await fn()
        this.lastError = null
        return result
      } catch (err) {
        this.noteError(err)
        throw err
      } finally {
        this.running--
      }
    }
    const result = this.queue.then(task, task)
    this.queue = result.catch(() => undefined)
    return result
  }

  private async upload(options: { skipUnchanged: boolean }): Promise<string | null> {
    const { dataManager, onDataUpdated } = this.deps
    const drive = this.requireDrive()
    const snapshot = await createSnapshot(dataManager)
    const state = this.readState()

    if (options.skipUnchanged && (snapshot.isEmpty || snapshot.dataHash === state.lastHash)) {
      this.writeState({ ...state, lastCheckedAt: Date.now() })
      return null
    }

    const deviceName = getDeviceName()
    const stamp = new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '')
    const fileName = `era_${deviceName.replace(/[^A-Za-z0-9-]+/g, '-')}_${stamp}.db.gz`
    const md5 = crypto.createHash('md5').update(snapshot.content).digest('hex')
    const folderId = await this.ensureFolder(drive)
    const { data: file } = await withRetry(() =>
      drive.files.createResumable({
        requestBody: {
          name: fileName,
          parents: [folderId],
          appProperties: { eraBackup: '1', deviceId: state.deviceId, deviceName }
        },
        media: { mimeType: 'application/gzip', body: snapshot.content },
        fields: FILE_FIELDS
      })
    )
    if (file.md5Checksum !== md5) {
      if (file.id) await drive.files.delete({ fileId: file.id }).catch(() => undefined)
      throw new Error('The uploaded backup does not match the original. Please try again.')
    }

    const now = Date.now()
    if (dataManager.isOpen()) {
      this.writeState({
        ...state,
        lastCheckedAt: now,
        lastBackupAt: now,
        lastHash: snapshot.dataHash
      })
    }
    logger.info('drive:backup', `Uploaded backup ${fileName}`)
    await this.prune(drive, state.deviceId).catch((err) =>
      logger.warn('drive:backup', 'Failed to remove old backups:', err)
    )
    onDataUpdated?.({ syncSettings: true })
    return fileName
  }

  /** Other devices prune their own backups. */
  private async prune(drive: drive_v3.Drive, deviceId: string): Promise<void> {
    const own = (await this.listFiles())
      .filter((f) => f.appProperties?.deviceId === deviceId)
      .map((f) => ({ id: f.id!, time: new Date(f.createdTime ?? '').getTime() }))
      .filter((f) => Number.isFinite(f.time))
    for (const { id } of selectExpiredBackups(own)) {
      await withRetry(() => drive.files.delete({ fileId: id }))
    }
  }

  private async ensureFolder(drive: drive_v3.Drive): Promise<string> {
    const existing = await withRetry(() =>
      drive.files.list({ q: FOLDER_QUERY, spaces: 'drive', fields: 'files(id)', pageSize: 1 })
    )
    const id = existing.data.files[0]?.id
    if (id) return id
    const created = await withRetry(() =>
      drive.files.createMetadata({
        requestBody: {
          name: FOLDER_NAME,
          mimeType: FOLDER_MIME,
          appProperties: { eraFolder: 'backups' }
        },
        fields: 'id'
      })
    )
    if (!created.data.id) throw new Error('Could not create the backup folder in Google Drive')
    return created.data.id
  }

  /** All backups this app created, newest first. Found by property, so moving them is fine. */
  private async listFiles(): Promise<drive_v3.Schema$File[]> {
    const drive = this.requireDrive()
    const files: drive_v3.Schema$File[] = []
    let pageToken: string | undefined
    do {
      const res = await withRetry(() =>
        drive.files.list({
          q: BACKUP_QUERY,
          spaces: 'drive',
          fields: `nextPageToken, files(${FILE_FIELDS})`,
          orderBy: 'createdTime desc',
          pageSize: 100,
          pageToken
        })
      )
      files.push(...res.data.files.filter((f) => f.id))
      pageToken = res.data.nextPageToken ?? undefined
    } while (pageToken)
    return files
  }

  private async download(fileId: string): Promise<Buffer> {
    const drive = this.requireDrive()
    const file = (await this.listFiles()).find((f) => f.id === fileId)
    if (!file) throw new Error('This backup no longer exists in Google Drive')
    const content = await withRetry(() => drive.files.download({ fileId }))
    const md5 = crypto.createHash('md5').update(content).digest('hex')
    if (file.md5Checksum && file.md5Checksum !== md5) {
      throw new Error('The backup was damaged during download. Please try again.')
    }
    return content
  }

  private requireDrive(): drive_v3.Drive {
    const drive = this.deps.getDrive()
    if (!drive) throw new Error('Google Drive is not connected')
    return drive
  }

  private noteError(err: unknown): void {
    if (isMissingScopeError(err)) this.missingPermission = true
    this.lastError = this.describe(err)
    logger.error('drive:backup', 'Backup operation failed:', err)
  }

  private describe(err: unknown): string {
    if (isMissingScopeError(err)) {
      return 'era does not have permission to save backups. Reconnect Google Drive and allow it.'
    }
    if (isReauthError(err)) return 'Google Drive access has expired. Please reconnect.'
    const message = err instanceof Error ? err.message : String(err)
    if (/storageQuotaExceeded/.test(message)) return 'Your Google Drive storage is full.'
    if (message === 'fetch failed')
      return 'Google Drive could not be reached. Check your connection.'
    return message.slice(0, 300)
  }

  /** The stored state, or null when there is none yet. Never writes. */
  private peekState(): BackupState | null {
    const db = this.deps.dataManager.getDb()
    const row = db.prepare('SELECT value FROM sync_state WHERE key = ?').get(STATE_KEY) as
      { value: string } | undefined
    try {
      const state = JSON.parse(row?.value ?? 'null') as BackupState | null
      if (state?.deviceId) return state
    } catch (err) {
      logger.warn('drive:backup', 'Backup state is unreadable, starting over:', err)
    }
    return null
  }

  /** The stored state, created with a new device ID when there is none. */
  private readState(): BackupState {
    const stored = this.peekState()
    if (stored) return stored
    const fresh: BackupState = { deviceId: crypto.randomUUID() }
    this.writeState(fresh)
    return fresh
  }

  private writeState(state: BackupState): void {
    this.deps.dataManager
      .getDb()
      .prepare('INSERT OR REPLACE INTO sync_state (key, value) VALUES (?, ?)')
      .run(STATE_KEY, JSON.stringify(state))
  }
}

/** Drive limits a property to 124 bytes, so the name is reduced to short ASCII. */
function getDeviceName(): string {
  const name = os
    .hostname()
    .replace(/[^\x20-\x7e]/g, '')
    .trim()
    .slice(0, 40)
  return name || 'device'
}
