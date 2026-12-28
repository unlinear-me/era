import fs from 'fs'
import path from 'path'
import os from 'os'
import { type spawn } from 'child_process'
import { app } from 'electron'
import { GITHUB_REPO } from '@shared/config'
import { logger } from '../platform/logger'
import { type UpdateState, type InstallUpdateOptions } from '@shared/types/updater'
import { type CleanCacheResult } from '@shared/types/logging'
import { IpcChannels } from '@shared/types/ipc'
import type { GitHubAsset } from './updateTypes'
import { checkLatestRelease } from './updateChecker'
import {
  buildUpdateTargetPath,
  streamAndVerifyUpdate,
  verifyUpdateFile,
  type VerifiedDownload
} from './updateDownloader'
import type { SettingsRepository } from '../repositories/SettingsRepository'
import { launchInstaller } from './updateInstaller'
import { cleanOldUpdateVersions, handlePostUpdateCleanup } from './updateCleanup'

export interface UpdateServiceDependencies {
  settingsRepo: SettingsRepository
  broadcast?: (channel: string, payload: unknown) => void
  prepareForExit?: () => Promise<void> | void
  quitApp?: () => void
  owner?: string
  repo?: string
  currentVersion?: string
  userDataPath?: string
  platform?: NodeJS.Platform
  arch?: string
  isPortable?: boolean
  fetchFn?: typeof fetch
  spawnProcess?: typeof spawn
  /** The running executable; on macOS it lies inside the app bundle an update replaces. */
  execPath?: string
  publicKey?: string
}

export class UpdateService {
  private deps: UpdateServiceDependencies
  private state: UpdateState
  private abortController: AbortController | null = null
  private downloadCount = 0
  private activeTempFile: string | null = null
  private releaseAssets: GitHubAsset[] = []
  private verifiedDownload: VerifiedDownload | null = null
  private autoCheckTimeout: NodeJS.Timeout | null = null
  private autoCheckInterval: NodeJS.Timeout | null = null
  private isDestroyed = false

  constructor(deps: UpdateServiceDependencies) {
    this.deps = deps
    const currentVer = deps.currentVersion ?? (app ? app.getVersion() : '1.0.0')
    this.state = {
      status: 'idle',
      currentVersion: currentVer,
      availableUpdate: null,
      progress: null,
      error: null,
      lastCheckedAt: null,
      downloadedFilePath: null
    }
  }

  public getState(): UpdateState {
    return { ...this.state }
  }

  private setState(partial: Partial<UpdateState>): void {
    this.state = { ...this.state, ...partial }
    try {
      this.deps.broadcast?.(IpcChannels.UpdateStatusChanged, this.getState())
    } catch (err) {
      logger.warn('updater', 'Failed to broadcast update status change:', err)
    }
  }

  private getOwnerAndRepo(): { owner: string; repo: string } {
    return {
      owner: this.deps.owner || GITHUB_REPO.owner,
      repo: this.deps.repo || GITHUB_REPO.repo
    }
  }

  private getUpdatesDir(): string {
    const userData = this.deps.userDataPath || (app ? app.getPath('userData') : os.tmpdir())
    const updatesDir = path.join(userData, 'updates')
    if (!fs.existsSync(updatesDir)) {
      try {
        fs.mkdirSync(updatesDir, { recursive: true })
      } catch (err) {
        logger.warn('updater', 'Failed to create updates directory:', err)
      }
    }
    return updatesDir
  }

  /**
   * Checks GitHub Releases for new versions.
   */
  public async checkForUpdates(): Promise<UpdateState> {
    if (this.state.status === 'downloading' || this.state.status === 'installing') {
      return this.getState()
    }

    const { owner, repo } = this.getOwnerAndRepo()
    this.setState({ status: 'checking', error: null })

    const checkTimestamp = Date.now()
    const outcome = await checkLatestRelease({
      owner,
      repo,
      currentVersion: this.state.currentVersion,
      platform: this.deps.platform ?? process.platform,
      arch: this.deps.arch ?? process.arch,
      isPortable: this.deps.isPortable ?? Boolean(process.env.PORTABLE_EXECUTABLE_FILE),
      fetchFn: this.deps.fetchFn || fetch
    })

    if (outcome.kind === 'error') {
      this.setCheckFailed(outcome.error, checkTimestamp)
      return this.getState()
    }

    this.saveLastCheckTime(checkTimestamp)

    if (outcome.kind === 'up-to-date') {
      this.setState({
        status: 'not-available',
        availableUpdate: null,
        lastCheckedAt: checkTimestamp,
        error: null
      })
      return this.getState()
    }

    if (outcome.kind === 'no-asset') {
      this.setState({
        status: 'available',
        availableUpdate: outcome.releaseInfo,
        lastCheckedAt: checkTimestamp,
        error: 'No compatible download asset found for your operating system.'
      })
      return this.getState()
    }

    this.releaseAssets = outcome.assets
    const { releaseInfo } = outcome

    if (this.hasVerifiedDownload(releaseInfo.version)) {
      this.setState({
        status: 'downloaded',
        availableUpdate: releaseInfo,
        lastCheckedAt: checkTimestamp,
        error: null
      })
      return this.getState()
    }

    logger.info(
      'updater',
      `Update available: ${releaseInfo.version} (${releaseInfo.assetName}, ${releaseInfo.assetSize} bytes)`
    )

    this.setState({
      status: 'available',
      availableUpdate: releaseInfo,
      lastCheckedAt: checkTimestamp,
      error: null
    })

    const settings = this.deps.settingsRepo.getSettings()
    if (settings.autoDownloadUpdates && releaseInfo.downloadUrl) {
      this.downloadUpdate().catch((err) => {
        logger.warn('updater', 'Automatic update download failed:', err)
      })
    }

    return this.getState()
  }

  private hasVerifiedDownload(version: string | undefined): boolean {
    const file = this.verifiedDownload
    return Boolean(file && file.version === version && fs.existsSync(file.path))
  }

  /** A failed check does not take away an update that is ready to install. */
  private setCheckFailed(error: string, lastCheckedAt: number): void {
    const isReady = this.hasVerifiedDownload(this.state.availableUpdate?.version)
    this.setState({
      status: isReady ? 'downloaded' : 'error',
      error: isReady ? null : error,
      lastCheckedAt
    })
  }

  private saveLastCheckTime(timestamp: number): void {
    try {
      this.deps.settingsRepo.patchSettings({ lastUpdateCheck: timestamp })
    } catch (err) {
      logger.warn('updater', 'Failed to persist lastUpdateCheck timestamp:', err)
    }
  }

  /**
   * Downloads the available update asset with streaming progress tracking.
   */
  public async downloadUpdate(): Promise<boolean> {
    if (this.state.status === 'downloading') {
      return true
    }

    const update = this.state.availableUpdate
    if (!update || !update.downloadUrl) {
      this.setState({ error: 'No update available to download.' })
      return false
    }

    const targetFile = buildUpdateTargetPath(this.getUpdatesDir(), update.assetName)
    // A download that was just cancelled may still be cleaning up its own file
    const downloadTempFile = `${targetFile}.${++this.downloadCount}.download`
    this.activeTempFile = downloadTempFile

    const controller = new AbortController()
    this.abortController = controller
    const { signal } = controller
    this.verifiedDownload = null
    this.setState({
      status: 'downloading',
      downloadedFilePath: null,
      error: null,
      progress: {
        bytesDownloaded: 0,
        totalBytes: update.assetSize || 0,
        percent: 0,
        bytesPerSecond: 0,
        remainingSeconds: 0
      }
    })

    const { owner, repo } = this.getOwnerAndRepo()
    try {
      const verified = await streamAndVerifyUpdate({
        update,
        targetFile,
        tempFile: downloadTempFile,
        currentVersion: this.state.currentVersion,
        owner,
        repo,
        releaseAssets: this.releaseAssets,
        platform: this.deps.platform ?? process.platform,
        publicKey: this.deps.publicKey,
        fetchFn: this.deps.fetchFn || fetch,
        signal,
        onProgress: (progress) => {
          this.state = { ...this.state, progress }
          try {
            this.deps.broadcast?.(IpcChannels.UpdateDownloadProgress, progress)
          } catch (err) {
            logger.warn('updater', 'Failed to broadcast update download progress:', err)
          }
        }
      })

      this.verifiedDownload = verified
      logger.info('updater', `Update downloaded and verified: ${targetFile}`)

      const finalBytes = this.state.progress?.bytesDownloaded ?? update.assetSize ?? 0
      this.setState({
        status: 'downloaded',
        downloadedFilePath: targetFile,
        progress: {
          bytesDownloaded: finalBytes,
          totalBytes: finalBytes,
          percent: 100,
          bytesPerSecond: 0,
          remainingSeconds: 0
        },
        error: null
      })

      return true
    } catch (err: unknown) {
      if (signal.aborted) {
        logger.info('updater', 'Download was cancelled by user.')
        // Unless another download has been started since
        if (this.abortController === controller) {
          this.setState({ status: 'available', progress: null, error: null })
        }
        return false
      }

      const msg = err instanceof Error ? err.message : String(err)
      logger.error('updater', 'Download failed:', err)
      this.setState({ status: 'error', error: `Download error: ${msg}` })
      return false
    } finally {
      if (this.abortController === controller) {
        this.abortController = null
        this.activeTempFile = null
      }
    }
  }

  /**
   * Cancels any active download operation.
   */
  public async cancelDownload(): Promise<boolean> {
    if (this.state.status !== 'downloading' || !this.abortController) {
      return false
    }
    this.abortController.abort()
    this.setState({ status: 'available', progress: null, error: null })
    return true
  }

  /**
   * Installs the downloaded update.
   * Cleans up open database handles, windows, and executes the installer or portable replacement.
   */
  public async installUpdate(options: InstallUpdateOptions = {}): Promise<boolean> {
    const downloadedPath = this.state.downloadedFilePath
    if (!downloadedPath || !fs.existsSync(downloadedPath)) {
      this.setState({ error: 'Downloaded update file not found. Please download again.' })
      return false
    }

    this.setState({ status: 'installing' })

    // Check again: the file may have been replaced on disk since it was downloaded
    const verified = this.verifiedDownload
    try {
      if (!verified || verified.path !== downloadedPath) throw new Error('File was not verified.')
      await verifyUpdateFile(
        downloadedPath,
        verified.version,
        verified.assetName,
        verified.expected,
        this.deps.publicKey
      )
    } catch (err) {
      logger.error('updater', 'Refusing to install an update that failed verification:', err)
      this.verifiedDownload = null
      try {
        fs.unlinkSync(downloadedPath)
      } catch (unlinkErr) {
        logger.warn('updater', 'Failed to delete rejected update file:', unlinkErr)
      }
      this.setState({
        status: 'error',
        downloadedFilePath: null,
        error: `The update could not be verified and was not installed: ${err instanceof Error ? err.message : String(err)}`
      })
      return false
    }

    logger.info('updater', `Initiating installation of update: ${downloadedPath}`)

    const platform = this.deps.platform ?? process.platform
    const quitApp =
      this.deps.quitApp ??
      (() => {
        app.exit(0)
      })

    // Launched before anything is closed, so that era keeps working when it fails
    let mustExit: boolean
    try {
      mustExit = await launchInstaller({
        file: downloadedPath,
        platform,
        options,
        isPortable: this.deps.isPortable,
        execPath: this.deps.execPath,
        spawnProcess: this.deps.spawnProcess
      })
    } catch (err) {
      logger.error('updater', 'Failed to launch the update:', err)
      this.setState({
        status: 'error',
        error: `The update could not be started: ${err instanceof Error ? err.message : String(err)}`
      })
      return false
    }
    if (!mustExit) {
      this.setState({ status: 'downloaded' })
      return true
    }

    if (this.deps.prepareForExit) {
      try {
        await this.deps.prepareForExit()
      } catch (err) {
        logger.warn('updater', 'Error during prepareForExit before update:', err)
      }
    }
    setTimeout(() => quitApp(), 100)
    return true
  }

  /**
   * Cleans old versions, orphaned partial downloads, and stale cache artifacts.
   */
  public cleanOldVersions(): CleanCacheResult {
    return cleanOldUpdateVersions(
      this.getUpdatesDir(),
      this.state.downloadedFilePath ?? null,
      this.activeTempFile
    )
  }

  /**
   * Handles post-update first-run cleanup.
   */
  public handlePostUpdateCleanup(): void {
    handlePostUpdateCleanup(this.deps.settingsRepo, this.state.currentVersion, () =>
      this.cleanOldVersions()
    )
  }

  /**
   * Starts automatic update checking timers.
   */
  public startAutoCheckTimer(initialDelayMs = 6000, intervalMs = 24 * 60 * 60 * 1000): void {
    this.stopAutoCheckTimer()

    this.autoCheckTimeout = setTimeout(() => {
      if (this.isDestroyed) return
      const s = this.deps.settingsRepo.getSettings()
      if (s.autoCheckUpdates !== false) {
        this.checkForUpdates().catch((err) => {
          logger.warn('updater', 'Scheduled startup update check failed:', err)
        })
      }

      this.autoCheckInterval = setInterval(() => {
        if (this.isDestroyed) return
        const currentSettings = this.deps.settingsRepo.getSettings()
        if (currentSettings.autoCheckUpdates !== false) {
          this.checkForUpdates().catch((err) => {
            logger.warn('updater', 'Periodic update check failed:', err)
          })
        }
      }, intervalMs)
    }, initialDelayMs)
  }

  public stopAutoCheckTimer(): void {
    if (this.autoCheckTimeout) {
      clearTimeout(this.autoCheckTimeout)
      this.autoCheckTimeout = null
    }
    if (this.autoCheckInterval) {
      clearInterval(this.autoCheckInterval)
      this.autoCheckInterval = null
    }
  }

  public destroy(): void {
    this.isDestroyed = true
    this.stopAutoCheckTimer()
    if (this.abortController) {
      this.abortController.abort()
      this.abortController = null
    }
  }
}
