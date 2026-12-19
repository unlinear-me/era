import { safeStorage, ipcMain, type BrowserWindow } from 'electron'
import { auth, drive, type drive_v3 } from './driveClient'
import { DriveBackupService } from '../backup/DriveBackupService'
import { DriveOAuthServer } from './driveOAuthServer'
import { GOOGLE_OAUTH, isGoogleOAuthConfigured } from '@shared/config'
import { logger } from '../platform/logger'
import { type SyncTarget } from '@shared/types/sync'
import { IpcChannels } from '@shared/types/ipc'
import { type DataManager } from '../db/dataManager'
import { type ReminderScheduler } from '../scheduler/scheduler'
import { SyncIpcController, type DriveStatusResult } from '../ipc/SyncIpcController'
import { assertSenderIsMainWindow } from '../platform/ipcSecurity'
import { SyncEngine } from './SyncEngine'
import { GoogleDriveProvider } from './providers/GoogleDriveProvider'

export type { DriveStatusResult }

export function encryptToken(token: string): string {
  return safeStorage.encryptString(token).toString('base64')
}

function decryptToken(stored: string): string {
  if (!stored) return ''
  try {
    return safeStorage.decryptString(Buffer.from(stored, 'base64'))
  } catch (err) {
    logger.warn('drive', 'safeStorage decryption failed:', err)
    return ''
  }
}

export class DriveSyncManager {
  private dataManager: DataManager
  private scheduler: ReminderScheduler
  public drive: drive_v3.Drive | null = null
  public authClient: InstanceType<typeof auth.OAuth2> | null = null
  public oauthServer = new DriveOAuthServer()
  private onDataUpdated?: (target?: SyncTarget) => void
  private getMainWindow?: () => BrowserWindow | null
  private syncIpcController: SyncIpcController | null = null
  public readonly provider: GoogleDriveProvider
  public readonly syncEngine: SyncEngine
  public readonly backups: DriveBackupService

  constructor(
    dataManager: DataManager,
    scheduler: ReminderScheduler,
    onDataUpdated?: (target?: SyncTarget) => void,
    getMainWindow?: () => BrowserWindow | null
  ) {
    this.dataManager = dataManager
    this.scheduler = scheduler
    this.onDataUpdated = onDataUpdated
    this.getMainWindow = getMainWindow

    this.provider = new GoogleDriveProvider({
      getDriveClient: () => this.drive,
      isConnected: () =>
        Boolean(this.drive && this.scheduler.getSettings().syncProvider === 'google-drive')
    })

    this.syncEngine = new SyncEngine({
      dataManager: this.dataManager,
      scheduler: this.scheduler,
      provider: this.provider,
      onDataUpdated: this.onDataUpdated,
      onPerformSync: (opts) => this.syncNow(opts)
    })

    this.backups = new DriveBackupService({
      dataManager: this.dataManager,
      getDrive: () => this.drive,
      getGrantedScopes: () => this.authClient?.grantedScopes ?? null,
      isEnabled: () => this.scheduler.getSettings().cloudBackupEnabled !== false,
      syncFully: () => this.syncFully(),
      onDataUpdated: this.onDataUpdated
    })

    this.setupIpc()
    this.initialize()
  }

  public getStatus(): DriveStatusResult {
    const settings = this.scheduler.getSettings()
    return {
      isConfigured: isGoogleOAuthConfigured(),
      isConnected: Boolean(settings.driveRefreshToken),
      isSyncing: this.isSyncing,
      needsReconnect: this.needsReconnect,
      lastSyncedAt: this.syncEngine.lastSuccessAt ?? this.storedLastSyncedAt(),
      lastError: this.lastSyncError ?? undefined,
      backup: this.backups.getStatus()
    }
  }

  /** The stored sign-in was revoked, expired, or cannot be decrypted on this computer. */
  private get needsReconnect(): boolean {
    if (this.authClient?.reauthRequired) return true
    const { driveRefreshToken } = this.scheduler.getSettings()
    return Boolean(driveRefreshToken && !this.drive && isGoogleOAuthConfigured())
  }

  private storedLastSyncedAt(): number | undefined {
    if (!this.dataManager.isOpen()) return undefined
    return this.dataManager.getSyncManifest()?.lastSyncedAt || undefined
  }

  /** Waits for a running sync, then runs a full one. Succeeds when sync is turned off. */
  private async syncFully(): Promise<{ success: boolean; error?: string }> {
    if (!this.provider.isConnected()) return { success: true }
    for (let attempt = 0; attempt < 5 && this.isSyncing; attempt++) {
      await this.syncEngine.activeSyncPromise?.catch(() => undefined)
    }
    return this.syncNow()
  }

  /** What "Sync now" does: a full sync, then a backup when the data changed since the last one. */
  public async syncAndBackUp(): Promise<{ success: boolean; error?: string }> {
    const result = this.provider.isConnected() ? await this.syncFully() : await this.syncNow()
    if (result.success) void this.backups.backupIfChanged()
    return result
  }

  private unregisterIpc(): void {
    if (this.syncIpcController) {
      this.syncIpcController.unregisterDrive()
      this.syncIpcController = null
    } else {
      ipcMain.removeHandler(IpcChannels.DriveConnect)
      ipcMain.removeHandler(IpcChannels.DriveDisconnect)
      ipcMain.removeHandler(IpcChannels.DriveSyncNow)
      ipcMain.removeHandler(IpcChannels.DriveStatus)
    }
  }

  private setupIpc(): void {
    this.unregisterIpc()

    const assertSenderIsMain = (event: Electron.IpcMainInvokeEvent): void => {
      assertSenderIsMainWindow(event, () => (this.getMainWindow ? this.getMainWindow() : null))
    }

    this.syncIpcController = new SyncIpcController({
      driveSync: this,
      security: {
        assertSenderIsMainWindow: assertSenderIsMain
      }
    })
    this.syncIpcController.registerDrive()
  }

  private async initialize(): Promise<void> {
    const settings = this.scheduler.getSettings()
    if (settings.driveRefreshToken) {
      const decrypted = decryptToken(settings.driveRefreshToken)
      if (decrypted) {
        this.initDriveClient(decrypted)
        this.backups.start()
        if (settings.syncProvider === 'google-drive') {
          setTimeout(() => this.syncNow(), 5000)
          this.startBackgroundPolling()
        }
      } else {
        logger.warn(
          'drive',
          'Drive refresh token could not be decrypted, skipping drive client initialization'
        )
      }
    }
  }

  public initDriveClient(refreshToken: string): void {
    if (!isGoogleOAuthConfigured()) {
      logger.warn(
        'drive',
        'Google Drive sync is not configured in this build. Skipping cloud sync initialization.'
      )
      return
    }

    this.authClient = new auth.OAuth2(
      GOOGLE_OAUTH.clientId,
      GOOGLE_OAUTH.clientSecret,
      GOOGLE_OAUTH.redirectUri
    )
    this.authClient.setCredentials({ refresh_token: refreshToken })
    this.drive = drive({ version: 'v3', auth: this.authClient })
  }

  public async connect(): Promise<{ success: boolean; error?: string }> {
    logger.info('drive', 'Starting Google Drive OAuth connection flow...')
    if (!safeStorage.isEncryptionAvailable()) {
      return {
        success: false,
        error: 'This computer cannot store the Google sign-in securely, so era did not connect.'
      }
    }
    const result = await this.oauthServer.acquireToken()
    if (!result.success) {
      logger.warn('drive', 'OAuth connection failed:', result.error)
      return result
    }

    logger.info('drive', 'OAuth connection succeeded, storing refresh token...')
    this.scheduler.patchSettings(
      {
        syncProvider: 'google-drive',
        driveRefreshToken: encryptToken(result.refreshToken),
        // Connecting must not make this device's settings look newer than the cloud's
        lastUpdated: this.scheduler.getSettings().lastUpdated ?? 0
      },
      false
    )
    this.initDriveClient(result.refreshToken)
    this.lastSyncError = null
    this.backups.onConnected()

    // Bring era main window to the front once connected
    try {
      const win = this.getMainWindow ? this.getMainWindow() : null
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
      }
    } catch (err) {
      logger.warn('drive', 'Failed to focus main window after authentication:', err)
    }

    // Trigger initial sync and ensure status refreshes when complete
    this.syncNow()
      .catch((err) => logger.warn('drive', 'Initial sync failed:', err))
      .finally(() => {
        this.onDataUpdated?.({ syncSettings: true })
      })
    this.startBackgroundPolling()
    this.onDataUpdated?.({ syncSettings: true })
    logger.info('drive', 'Google Drive connected and initial sync triggered')
    return { success: true }
  }

  public async disconnect(): Promise<void> {
    // A sync still running could save its manifest after the one below is cleared
    await this.syncEngine.stop()
    this.backups.stop()
    this.backups.reset()
    this.oauthServer.close()

    const settings = this.scheduler.getSettings()
    const rawToken = settings.driveRefreshToken
    if (rawToken) {
      try {
        const decrypted = decryptToken(rawToken)
        if (decrypted) {
          if (this.authClient) {
            await this.authClient.revokeToken(decrypted).catch((err) => {
              logger.debug('drive', 'OAuth client revokeToken failed:', err)
            })
          } else {
            try {
              const tempClient = new auth.OAuth2(
                GOOGLE_OAUTH.clientId,
                GOOGLE_OAUTH.clientSecret,
                GOOGLE_OAUTH.redirectUri
              )
              await tempClient.revokeToken(decrypted).catch((err) => {
                logger.debug('drive', 'Temporary client revokeToken failed:', err)
              })
            } catch (err) {
              logger.debug(
                'drive',
                'Failed to initialize temporary OAuth client for token revocation:',
                err
              )
            }
          }
        }
      } catch (err) {
        logger.warn('drive', 'Failed to revoke token on disconnect:', err)
      }
    }

    this.scheduler.patchSettings(
      {
        syncProvider: 'none',
        driveRefreshToken: undefined
      },
      false
    )
    // The next connection may be another account: it starts as a first sync, where the cloud's
    // settings win, instead of comparing against files this device knew from the old one
    this.dataManager.clearSyncManifest()
    this.drive = null
    this.authClient = null
    this.dirtyLogDates.clear()
    this.dirtyGoalDates.clear()
    this.dirtyPurged = false
    this.dirtySettings = false
    this.syncEngine.dirtyLearning = false
    this.lastSyncError = null
    this.onDataUpdated?.()
  }

  /**
   * Deletes the cloud copy and disconnects. On failure the connection is kept so the wipe can be
   * retried; callers restart polling via startBackgroundPolling() once the wipe is queued.
   */
  public async deleteAllRemoteData(): Promise<{
    success: boolean
    /** False when Drive was never connected, so there was nothing to delete. */
    connected: boolean
    deletedCount: number
    failedCount: number
    error?: string
  }> {
    const { driveRefreshToken } = this.scheduler.getSettings()
    if (!this.drive && !driveRefreshToken) {
      return { success: true, connected: false, deletedCount: 0, failedCount: 0 }
    }

    try {
      await this.syncEngine.stop()
      if (!this.drive && driveRefreshToken) {
        const decrypted = decryptToken(driveRefreshToken)
        if (decrypted) this.initDriveClient(decrypted)
      }
      if (!this.drive) throw new Error('Google Drive is not available. Please reconnect it.')

      const files = await this.provider.listRemoteFiles()
      const { deletedCount, failedCount } = await this.syncEngine.wipeRemote(Date.now(), files)
      if (failedCount > 0) {
        return {
          success: false,
          connected: true,
          deletedCount,
          failedCount,
          error: `${failedCount} file(s) could not be deleted from Google Drive`
        }
      }

      await this.disconnect()
      return { success: true, connected: true, deletedCount, failedCount }
    } catch (err) {
      logger.error('drive:sync', 'Failed to delete remote drive data:', err)
      return {
        success: false,
        connected: true,
        deletedCount: 0,
        failedCount: 0,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  }

  public async uploadDatabaseBackup(): Promise<{
    success: boolean
    fileName?: string
    error?: string
  }> {
    return this.backups.backupNow()
  }

  public async syncNow(options?: {
    incremental?: boolean
  }): Promise<{ success: boolean; error?: string }> {
    if (!this.drive) {
      return { success: false, error: 'Google Drive is not connected' }
    }
    if (this.scheduler.getSettings().syncProvider !== 'google-drive') {
      return { success: false, error: 'Sync is disabled' }
    }
    if (options?.incremental && this.authClient?.reauthRequired) {
      return { success: false, error: 'Google Drive access has expired. Please reconnect.' }
    }
    const result = await this.syncEngine.syncNow(options)
    if (!result.success && this.authClient?.reauthRequired) {
      const error = 'Google Drive access has expired. Please reconnect.'
      this.lastSyncError = error
      return { success: false, error }
    }
    return result
  }

  private lastFocusSyncAt = 0

  /** Picks up other devices' changes when the user returns to the app. */
  public syncOnFocus(): void {
    const now = Date.now()
    if (!this.provider.isConnected() || this.isSyncing) return
    if (Math.abs(now - this.lastFocusSyncAt) < 5_000) return
    this.lastFocusSyncAt = now
    this.syncNow({ incremental: true }).catch((err) =>
      logger.warn('drive', 'Sync on focus failed:', err)
    )
  }

  public scheduleSyncAfterWrite(target?: SyncTarget): void {
    this.syncEngine.scheduleSyncAfterWrite(target)
  }

  public startBackgroundPolling(intervalMs = 60000): void {
    this.syncEngine.startBackgroundPolling(intervalMs)
  }

  public async waitForInFlightSync(timeoutMs = 3000): Promise<void> {
    await this.syncEngine.waitForInFlightSync(timeoutMs)
  }

  public destroy(): void {
    this.unregisterIpc()
    this.backups.stop()
    this.syncEngine.destroy()
    this.oauthServer.close()
  }

  public get isSyncing(): boolean {
    return this.syncEngine.isSyncing
  }
  public set isSyncing(val: boolean) {
    this.syncEngine.isSyncing = val
  }

  public get lastSyncError(): string | null {
    return this.syncEngine.lastSyncError
  }
  public set lastSyncError(val: string | null) {
    this.syncEngine.lastSyncError = val
  }

  public get dirtyLogDates(): Set<string> {
    return this.syncEngine.dirtyLogDates
  }

  public get dirtyGoalDates(): Set<string> {
    return this.syncEngine.dirtyGoalDates
  }

  public get dirtySettings(): boolean {
    return this.syncEngine.dirtySettings
  }
  public set dirtySettings(val: boolean) {
    this.syncEngine.dirtySettings = val
  }

  public get dirtyPurged(): boolean {
    return this.syncEngine.dirtyPurged
  }
  public set dirtyPurged(val: boolean) {
    this.syncEngine.dirtyPurged = val
  }
}
