import { type SyncAccountRecord, type SyncManifest } from './syncUtils'
import { logger } from '../platform/logger'
import { type SyncTarget } from '@shared/types/sync'
import type { DataManager } from '../db/dataManager'
import type { ReminderScheduler } from '../scheduler/scheduler'
import type { RemoteFileInfo, SyncStorageProvider } from './SyncStorageProvider'
import type { SyncContext } from './entities/SyncContext'
import { goalsEntity, logsEntity, syncDatedEntity } from './entities/datedFileSync'
import { syncLearningTracks } from './entities/learningSync'
import { syncHorizonGoals } from './entities/horizonGoalsSync'
import { syncPurgedRecords } from './entities/purgedSync'
import { syncSettingsFile } from './entities/settingsSync'

/** Only written by a wipe, so a concurrent sync on another device cannot erase it. */
const WIPE_MARKER_FILE = 'wipe-marker.json'
/** A sync may still be finishing (and stamping its manifest) when another device wipes. */
const WIPE_OVERLAP_MS = 10 * 60 * 1000

export interface SyncEngineOptions {
  dataManager: DataManager
  scheduler: ReminderScheduler
  provider: SyncStorageProvider
  onDataUpdated?: (target?: SyncTarget) => void
  onPerformSync?: (options?: {
    incremental?: boolean
  }) => Promise<{ success: boolean; error?: string }>
}

export class SyncEngine {
  private dataManager: DataManager
  private scheduler: ReminderScheduler
  private provider: SyncStorageProvider
  private onDataUpdated?: (target?: SyncTarget) => void
  private onPerformSync?: (options?: {
    incremental?: boolean
  }) => Promise<{ success: boolean; error?: string }>

  public isSyncing = false
  public hasPendingSync = false
  public currentSyncId = 0
  public lastSyncError: string | null = null
  public lastSuccessAt: number | null = null
  /**
   * Changes from an earlier session are only found by a full sync, so each session starts with
   * one, and it is repeated until it succeeds.
   */
  private needsFullSync = true
  private readonly controlFiles = new Map<string, { version: string; raw: string }>()
  /** The account of the current connection; looked up again after a stop. */
  private accountId: string | null = null
  public syncAbortController: AbortController | null = null
  public activeSyncPromise: Promise<{ success: boolean; error?: string }> | null = null
  private syncDebounceTimer: NodeJS.Timeout | null = null
  private pollingIntervalId: NodeJS.Timeout | null = null

  public dirtyLogDates = new Set<string>()
  public dirtyGoalDates = new Set<string>()
  public dirtySettings = false
  public dirtyPurged = false
  public dirtyLearning = false
  public dirtyHorizonGoals = false

  constructor(options: SyncEngineOptions) {
    this.dataManager = options.dataManager
    this.scheduler = options.scheduler
    this.provider = options.provider
    this.onDataUpdated = options.onDataUpdated
    this.onPerformSync = options.onPerformSync
  }

  private isSyncActive(syncId: number): boolean {
    try {
      this.checkSyncActive(syncId)
      return true
    } catch {
      return false
    }
  }

  public checkSyncActive(syncId?: number): void {
    if (this.syncAbortController?.signal.aborted) {
      throw new Error('Sync aborted')
    }
    if (typeof syncId === 'number' && syncId !== this.currentSyncId) {
      throw new Error('Sync superseded by newer run')
    }
  }

  public scheduleSyncAfterWrite(target?: SyncTarget): void {
    if (target) {
      target.logDates?.forEach((d) => this.dirtyLogDates.add(d))
      target.goalDates?.forEach((d) => this.dirtyGoalDates.add(d))
      if (target.syncSettings) this.dirtySettings = true
      if (target.syncPurged) this.dirtyPurged = true
      if (target.syncLearning) this.dirtyLearning = true
      if (target.syncHorizonGoals) this.dirtyHorizonGoals = true
    }

    if (this.syncDebounceTimer) clearTimeout(this.syncDebounceTimer)
    this.syncDebounceTimer = setTimeout(() => {
      this.syncDebounceTimer = null
      const syncFn = this.onPerformSync ?? ((opts) => this.syncNow(opts))
      syncFn({ incremental: true }).catch((e) =>
        logger.error(this.provider.providerId, 'Background sync failed:', e)
      )
    }, 1000)
  }

  public startBackgroundPolling(intervalMs = 60000): void {
    this.stopBackgroundPolling()
    this.pollingIntervalId = setInterval(() => {
      const syncFn = this.onPerformSync ?? ((opts) => this.syncNow(opts))
      syncFn({ incremental: true }).catch((e) =>
        logger.warn(this.provider.providerId, 'Polling sync error:', e)
      )
    }, intervalMs)
  }

  public stopBackgroundPolling(): void {
    if (this.pollingIntervalId) {
      clearInterval(this.pollingIntervalId)
      this.pollingIntervalId = null
    }
  }

  /** Cancels any running sync and waits (bounded) until it has stopped touching the remote. */
  public async stop(timeoutMs = 5000): Promise<void> {
    const inFlight = this.activeSyncPromise
    this.destroy()
    if (!inFlight) return
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs)
    })
    await Promise.race([inFlight.catch(() => undefined), timeout])
    clearTimeout(timer)
  }

  public destroy(): void {
    this.currentSyncId++ // makes an in-flight run fail its next checkSyncActive()
    this.accountId = null
    this.stopBackgroundPolling()
    if (this.syncDebounceTimer) {
      clearTimeout(this.syncDebounceTimer)
      this.syncDebounceTimer = null
    }
    if (this.syncAbortController) {
      this.syncAbortController.abort()
      this.syncAbortController = null
    }
    this.isSyncing = false
    this.hasPendingSync = false
    this.activeSyncPromise = null
  }

  public async waitForInFlightSync(timeoutMs = 3000): Promise<void> {
    if (!this.isSyncing || !this.activeSyncPromise) return
    let timer: NodeJS.Timeout | null = null
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs)
    })
    try {
      await Promise.race([
        this.activeSyncPromise.catch((err) => {
          logger.warn(
            this.provider.providerId,
            'In-flight sync encountered error while waiting:',
            err
          )
        }),
        timeout
      ])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  public async syncNow(options?: {
    incremental?: boolean
  }): Promise<{ success: boolean; error?: string }> {
    if (this.isSyncing) {
      this.hasPendingSync = true
      // The follow-up must not shrink a full sync to the changed items
      if (!options?.incremental) this.needsFullSync = true
      logger.info(this.provider.providerId, 'Sync already in progress; flagged hasPendingSync')
      return { success: false, error: 'Cannot sync right now' }
    }

    if (!this.provider.isConnected()) {
      return { success: false, error: `${this.provider.name} is not connected` }
    }

    this.isSyncing = true
    const execution = this.executeSync(options)
    this.activeSyncPromise = execution
    try {
      return await execution
    } finally {
      if (this.activeSyncPromise === execution) this.activeSyncPromise = null
    }
  }

  /**
   * Takes the changes the data layer recorded, whatever made them (a user action, the trash purge,
   * a restore), so polling and focus syncs upload them too.
   */
  private takeDataManagerChanges(): void {
    const pending = this.dataManager.consumeDirtySyncTargets(this.provider.providerId)
    pending.logDates.forEach((d) => this.dirtyLogDates.add(d))
    pending.goalDates.forEach((d) => this.dirtyGoalDates.add(d))
    if (pending.syncSettings) this.dirtySettings = true
    if (pending.syncPurged) this.dirtyPurged = true
    if (pending.syncLearning) this.dirtyLearning = true
    if (pending.syncHorizonGoals) this.dirtyHorizonGoals = true
  }

  private async executeSync(options?: {
    incremental?: boolean
  }): Promise<{ success: boolean; error?: string }> {
    const syncId = ++this.currentSyncId
    const abortController = new AbortController()
    this.syncAbortController = abortController

    const isIncremental = Boolean(options?.incremental) && !this.needsFullSync
    let logDatesToSync: string[] = []
    let goalDatesToSync: string[] = []
    let syncSettings = true
    let syncPurged = true
    let syncLearning = true
    let shouldSyncHorizonGoals = true

    // Cleared here, so that a full sync requested during this run survives it
    if (!isIncremental) this.needsFullSync = false
    this.takeDataManagerChanges()

    if (isIncremental) {
      logDatesToSync = Array.from(this.dirtyLogDates)
      this.dirtyLogDates.clear()

      goalDatesToSync = Array.from(this.dirtyGoalDates)
      this.dirtyGoalDates.clear()

      syncSettings = this.dirtySettings
      this.dirtySettings = false

      syncPurged = this.dirtyPurged
      this.dirtyPurged = false

      syncLearning = this.dirtyLearning
      this.dirtyLearning = false

      shouldSyncHorizonGoals = this.dirtyHorizonGoals
      this.dirtyHorizonGoals = false
    }

    try {
      this.checkSyncActive(syncId)
      const accountId = this.accountId ?? (await this.provider.getAccountId(syncId))
      this.checkSyncActive(syncId)
      this.accountId = accountId
      let remoteFiles = await this.provider.listRemoteFiles(syncId)

      // 1. Honor an earlier deleteAllData: wipe the cloud, then upload whatever exists locally now
      let wipedManifest: SyncManifest | null = null
      const pendingWipe = this.dataManager.getPendingRemoteWipe()
      if (pendingWipe && pendingWipe.accountId !== accountId) {
        // Data deleted here was synced with another account; this one never held it
        logger.info(this.provider.providerId, 'Pending remote wipe is for another account; dropped')
        this.dataManager.clearPendingRemoteWipe()
      } else if (pendingWipe) {
        logger.info(this.provider.providerId, 'Pending remote wipe detected; clearing cloud files')
        // The time the cloud is cleared, not of the local delete: a device that synced in between
        // still has the data, and only a wipe newer than its last sync reaches it
        const wipe = await this.wipeRemote(Date.now(), remoteFiles, syncId)
        if (wipe.failedCount > 0) {
          // The pending flag stays set, so the next sync retries
          throw new Error(`Could not delete ${wipe.failedCount} file(s) from ${this.provider.name}`)
        }
        wipedManifest = wipe.manifest
        remoteFiles = wipe.markerFileId ? [{ name: WIPE_MARKER_FILE, id: wipe.markerFileId }] : []
        // Persist first: without a local record the marker would look like another device's wipe.
        // The cloud is cleared even when a disconnect stopped this run meanwhile, but the manifest
        // it cleared must then stay cleared.
        if (this.isSyncActive(syncId)) this.saveManifest(accountId, wipedManifest)
        else this.saveAccountRecord(accountId, wipedManifest)
        this.dataManager.clearPendingRemoteWipe()
        this.checkSyncActive(syncId)
      }

      const localManifest = this.loadManifest(accountId)

      // 2. Honor a wipe made on another device
      const marker = remoteFiles.find((f) => f.name === WIPE_MARKER_FILE)
      const wipedAt = await this.readWipeMarker(marker, syncId, abortController.signal)
      if (wipedAt > 0) {
        const isNewWipe =
          wipedAt > (localManifest.wipedAt ?? 0) &&
          wipedAt > localManifest.lastSyncedAt - WIPE_OVERLAP_MS
        if (localManifest.lastSyncedAt > 0 && isNewWipe) {
          this.checkSyncActive(syncId)
          logger.info(this.provider.providerId, 'Remote wipe detected; clearing local records')
          const previousSettings = this.scheduler.getSettings()
          const wipedLocal: SyncManifest = {
            version: 1,
            lastSyncedAt: Date.now(),
            files: {},
            wipedAt
          }
          await this.dataManager.applyRemoteWipe(wipedLocal, () => this.isSyncActive(syncId))
          this.saveAccountRecord(accountId, wipedLocal)
          this.scheduler.getSettingsService().notifyReplaced(previousSettings)
          this.lastSyncError = null
          this.lastSuccessAt = Date.now()
          this.onDataUpdated?.()
          return { success: true }
        }
        // A device that never synced has nothing the wipe could refer to, so its data is kept.
        localManifest.wipedAt = Math.max(wipedAt, localManifest.wipedAt ?? 0)
      }

      this.checkSyncActive(syncId)
      const uploaded = new Set<string>()
      const ctx: SyncContext = {
        dataManager: this.dataManager,
        scheduler: this.scheduler,
        provider: this.trackUploads(uploaded),
        remoteFiles,
        isIncremental: isIncremental && !wipedManifest,
        localManifest,
        syncId,
        checkActive: () => this.checkSyncActive(syncId),
        getSignal: () => this.syncAbortController?.signal
      }

      // Parents before children, so references resolve: purges and tracks -> goals -> logs
      // Settings depend on nothing, so they travel along
      const [purged, settings] = await Promise.allSettled([
        syncPurgedRecords(ctx, syncPurged),
        syncSettingsFile(ctx, syncSettings)
      ])
      if (purged.status === 'rejected') throw purged.reason
      if (settings.status === 'rejected') throw settings.reason
      const purgedChanged = purged.value
      const settingsChanged = settings.value

      this.checkSyncActive(syncId)
      const horizonResult = await syncHorizonGoals(ctx, shouldSyncHorizonGoals)

      this.checkSyncActive(syncId)
      const learningResult = await syncLearningTracks(ctx, syncLearning)

      this.checkSyncActive(syncId)
      const goalsResult = await syncDatedEntity(ctx, goalsEntity, goalDatesToSync)
      await horizonResult.relink()
      await learningResult.relink()
      const dedupedDates = await this.dataManager.removeDuplicateRevisions()
      if (dedupedDates.length > 0) {
        dedupedDates.forEach((d) => this.dirtyGoalDates.add(d))
        this.hasPendingSync = true // upload the removals right after this run
      }

      this.checkSyncActive(syncId)
      const logsResult = await syncDatedEntity(ctx, logsEntity, logDatesToSync)

      // The files of dates that entries moved away from may still list them: upload right after
      goalsResult.vacatedDates.forEach((d) => this.dirtyGoalDates.add(d))
      logsResult.vacatedDates.forEach((d) => this.dirtyLogDates.add(d))
      if (goalsResult.vacatedDates.length > 0 || logsResult.vacatedDates.length > 0) {
        this.hasPendingSync = true
      }

      this.checkSyncActive(syncId)
      if (uploaded.size > 0) await this.undoUploadsAfterWipe(uploaded, marker, syncId)

      localManifest.lastSyncedAt = Date.now()
      // A disconnect may have cleared the manifest while the last request was running
      this.checkSyncActive(syncId)
      this.saveManifest(accountId, localManifest)

      const changedGoalDates = [...new Set([...goalsResult.changedDates, ...dedupedDates])]
      const hasLocalChanges =
        logsResult.changed ||
        goalsResult.changed ||
        dedupedDates.length > 0 ||
        purgedChanged ||
        horizonResult.changed ||
        learningResult.changed ||
        settingsChanged
      if (hasLocalChanges) {
        this.onDataUpdated?.({
          logDates: logsResult.changedDates.length > 0 ? logsResult.changedDates : undefined,
          goalDates: changedGoalDates.length > 0 ? changedGoalDates : undefined,
          syncPurged: purgedChanged || undefined,
          syncHorizonGoals: horizonResult.changed || undefined,
          syncLearning: learningResult.changed || undefined,
          syncSettings: settingsChanged || undefined
        })
      }

      this.lastSyncError = null
      this.lastSuccessAt = localManifest.lastSyncedAt
      return { success: true }
    } catch (error: unknown) {
      if (!isIncremental) this.needsFullSync = true
      // Also when interrupted: the changes this run took are still not uploaded
      if (isIncremental) {
        logDatesToSync.forEach((d) => this.dirtyLogDates.add(d))
        goalDatesToSync.forEach((d) => this.dirtyGoalDates.add(d))
        if (syncSettings) this.dirtySettings = true
        if (syncPurged) this.dirtyPurged = true
        if (syncLearning) this.dirtyLearning = true
        if (shouldSyncHorizonGoals) this.dirtyHorizonGoals = true
      }

      if (!this.provider.isConnected() || abortController.signal.aborted) {
        logger.info(this.provider.providerId, 'Sync interrupted or aborted by disconnect')
        return { success: false, error: 'Sync disconnected' }
      }

      const message = error instanceof Error ? error.message : String(error)
      this.lastSyncError = message
      logger.error(this.provider.providerId, 'Sync error:', error)
      return { success: false, error: message }
    } finally {
      // After a stop, a newer run may be in progress by now
      const isCurrent = syncId === this.currentSyncId
      if (isCurrent) this.isSyncing = false
      if (this.syncAbortController === abortController) {
        this.syncAbortController = null
      }
      if (isCurrent) {
        const syncAgain = this.hasPendingSync && this.provider.isConnected()
        this.hasPendingSync = false
        if (syncAgain) this.scheduleSyncAfterWrite()
      }
    }
  }

  /**
   * The stored manifest, or, after a disconnect, what this device last knew of the account: a
   * device that synced with it before has data a wipe made meanwhile refers to.
   */
  private loadManifest(accountId: string): SyncManifest {
    const stored = this.dataManager.getSyncManifest()
    if (stored) return stored
    const known = this.dataManager.getSyncAccount(accountId)
    return {
      version: 1,
      lastSyncedAt: known?.lastSyncedAt ?? 0,
      files: {},
      ...(known?.wipedAt ? { wipedAt: known.wipedAt } : {})
    }
  }

  private saveManifest(accountId: string, manifest: SyncManifest): void {
    this.dataManager.setSyncManifest(manifest)
    this.saveAccountRecord(accountId, manifest)
  }

  private saveAccountRecord(accountId: string, manifest: SyncManifest): void {
    const record: SyncAccountRecord = { lastSyncedAt: manifest.lastSyncedAt }
    if (manifest.wipedAt) record.wipedAt = manifest.wipedAt
    this.dataManager.setSyncAccount(accountId, record)
  }

  /**
   * Deletes every remote file and leaves a marker of the wipe for other devices.
   * The marker is only written when every delete succeeded.
   */
  public async wipeRemote(
    wipedAt: number,
    remoteFiles: RemoteFileInfo[],
    syncId?: number
  ): Promise<{
    deletedCount: number
    failedCount: number
    manifest: SyncManifest
    markerFileId?: string
  }> {
    let deletedCount = 0
    let failedCount = 0
    const manifest: SyncManifest = { version: 1, lastSyncedAt: Date.now(), files: {}, wipedAt }

    for (const file of remoteFiles) {
      if (file.name === WIPE_MARKER_FILE) continue
      this.checkSyncActive(syncId)
      try {
        if (!file.id || !this.provider.deleteRemoteFile) throw new Error('File cannot be deleted')
        await this.provider.deleteRemoteFile(file.name, file.id, syncId)
        deletedCount++
      } catch (err) {
        failedCount++
        logger.warn(this.provider.providerId, `Failed to delete remote file ${file.name}:`, err)
      }
    }
    if (failedCount > 0) return { deletedCount, failedCount, manifest }

    const markerId = remoteFiles.find((f) => f.name === WIPE_MARKER_FILE)?.id
    this.checkSyncActive(syncId)
    const body = JSON.stringify({ wipedAt })
    const savedMarker = await this.provider.writeRemoteFile(
      WIPE_MARKER_FILE,
      body,
      markerId,
      syncId
    )
    return {
      deletedCount,
      failedCount,
      manifest,
      markerFileId: savedMarker?.fileId ?? markerId
    }
  }

  /** Reads a small control file, reusing the content while the store reports the same version. */
  private async readCached(
    file: RemoteFileInfo,
    syncId?: number,
    signal?: AbortSignal
  ): Promise<string | null> {
    const version = `${file.id}:${file.modifiedTime}`
    const cached = this.controlFiles.get(file.name)
    if (file.modifiedTime && cached?.version === version) return cached.raw
    const raw = await this.provider.readRemoteFile(file.name, file.id, syncId, signal)
    if (raw !== null) this.controlFiles.set(file.name, { version, raw })
    return raw
  }

  private async readWipeMarker(
    marker: RemoteFileInfo | undefined,
    syncId?: number,
    signal?: AbortSignal
  ): Promise<number> {
    if (!marker) return 0
    // A failed read aborts the run: syncing without the marker could undo the wipe
    const raw = await this.readCached(marker, syncId, signal)
    try {
      const { wipedAt } = JSON.parse(raw ?? '{}') as { wipedAt?: unknown }
      return typeof wipedAt === 'number' ? wipedAt : 0
    } catch (err) {
      logger.warn(this.provider.providerId, `Failed to parse ${WIPE_MARKER_FILE}:`, err)
      return 0
    }
  }

  /** The provider, recording the name of every file written through it. */
  private trackUploads(uploaded: Set<string>): SyncStorageProvider {
    const { provider } = this
    return new Proxy(provider, {
      get(target, key) {
        if (key === 'writeRemoteFile') {
          return (...args: Parameters<SyncStorageProvider['writeRemoteFile']>) => {
            uploaded.add(args[0])
            return provider.writeRemoteFile(...args)
          }
        }
        const value: unknown = Reflect.get(target, key, target)
        return typeof value === 'function' ? value.bind(target) : value
      }
    })
  }

  /** When another device wiped during this run, removes what this run put back. */
  private async undoUploadsAfterWipe(
    uploaded: Set<string>,
    markerBefore: RemoteFileInfo | undefined,
    syncId: number
  ): Promise<void> {
    const files = await this.provider.listRemoteFiles(syncId)
    const marker = files.find((f) => f.name === WIPE_MARKER_FILE)
    if (!marker) return
    if (!marker.modifiedTime && marker.id === markerBefore?.id) return
    // A marker this engine wrote itself at the start of the run has no known time
    if (markerBefore && !markerBefore.modifiedTime) return
    if (marker.modifiedTime === markerBefore?.modifiedTime && marker.id === markerBefore?.id) return

    logger.info(this.provider.providerId, 'Another device wiped during this sync; undoing uploads')
    for (const file of files) {
      if (uploaded.has(file.name) && file.id) {
        await this.provider.deleteRemoteFile?.(file.name, file.id, syncId)
      }
    }
    this.hasPendingSync = true // the next run applies the wipe locally
    throw new Error('Data was deleted on another device during this sync')
  }
}
