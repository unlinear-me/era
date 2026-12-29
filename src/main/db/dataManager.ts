import { app } from 'electron'
import fssync from 'fs'
import path from 'path'
import Database from 'better-sqlite3'
import type { PurgedRecord } from '../repositories/types'
import { type LogEntry } from '@shared/types/log'
import { type AppSettings } from '@shared/types/settings'
import { type Task } from '@shared/types/task'
import {
  type LearningItem,
  type LearningOffer,
  type LearningQuestion,
  type LearningReview
} from '@shared/types/learning'
import { type HorizonGoal } from '@shared/types/horizonGoal'
import { type SyncDirtyTargets } from '@shared/types/sync'
import {
  type SyncAccountRecord,
  type SyncApplyResult,
  type SyncManifest,
  type SyncTarget
} from '../sync/syncUtils'
import { initDatabaseSchema } from './databaseSchema'
import {
  DatabaseCorruptError,
  isCorruptionError,
  quarantineDatabaseFiles,
  restoreFromBackup
} from './databaseRecovery'
import { wipeAllTables, getPendingRemoteWipe, clearPendingRemoteWipe } from './databaseWipe'
import { DirtyTracker } from '../sync/DirtyTracker'
import {
  backupDatabaseToFile,
  maybePerformDailyBackup,
  exportAllData,
  type ExportPayload
} from '../backup/dataBackup'
import { removeLeftoverSnapshotDirs } from '../backup/snapshot'
import { logger } from '../platform/logger'
import { SettingsRepository, DEFAULT_SETTINGS } from '../repositories/SettingsRepository'
import { LogsRepository } from '../repositories/LogsRepository'
import { GoalsRepository } from '../repositories/GoalsRepository'
import { LearningRepository } from '../repositories/LearningRepository'
import { LearningOffersRepository } from '../repositories/LearningOffersRepository'
import { HorizonGoalsRepository } from '../repositories/HorizonGoalsRepository'
import { ConditioningRepository } from '../repositories/ConditioningRepository'
import { AnalyticsService } from '../services/AnalyticsService'
import { LearningService } from '../services/LearningService'
import { StudyService } from '../services/StudyService'

const MAINTENANCE_INTERVAL_MS = 60 * 60 * 1000

export type { PurgedRecord }

export class DataManager {
  public static readonly DEFAULT_SETTINGS: AppSettings = DEFAULT_SETTINGS

  private dataPath: string
  /** The database file; files set aside as damaged sit next to it. */
  public readonly dbPath: string
  private db!: Database.Database

  public settingsRepo!: SettingsRepository
  public logsRepo!: LogsRepository
  public goalsRepo!: GoalsRepository
  public analyticsService!: AnalyticsService
  public learningRepo!: LearningRepository
  public learningOffersRepo!: LearningOffersRepository
  public learningService!: LearningService
  public studyService!: StudyService
  public horizonGoalsRepo!: HorizonGoalsRepository
  public conditioningRepo!: ConditioningRepository

  private readonly dirty = new DirtyTracker()
  private maintenanceTimeout: NodeJS.Timeout | null = null
  private maintenanceInterval: NodeJS.Timeout | null = null
  /**
   * Set when the database was found corrupt at startup and set aside. `restoredBackupAt` is when
   * the restored backup was made, or null when no backup was usable and the database started empty.
   */
  public corruptionRecovery: { restoredBackupAt: number | null } | null = null

  constructor(customDbPath?: string) {
    if (customDbPath) {
      this.dbPath = customDbPath
      this.dataPath = path.dirname(customDbPath)
      fssync.mkdirSync(this.dataPath, { recursive: true })
      this.initDatabaseWithRecovery(customDbPath)
      return
    }

    this.dataPath = app.getPath('userData')
    fssync.mkdirSync(this.dataPath, { recursive: true })

    this.dbPath = path.join(this.dataPath, 'database.db')
    this.initDatabaseWithRecovery(this.dbPath)
    // No backup is running yet, so any working folder is from a run that stopped mid-way
    removeLeftoverSnapshotDirs(this.dataPath)
    const maintain = (): void => {
      void maybePerformDailyBackup(this.db, this.dataPath, () =>
        this.purgeSoftDeletedRecordsOlderThan(30)
      )
    }
    this.maintenanceTimeout = setTimeout(maintain, 2000)
    // The app can stay open for weeks; a backup is only made when the last one is a day old
    this.maintenanceInterval = setInterval(maintain, MAINTENANCE_INTERVAL_MS)
  }

  private initDatabaseWithRecovery(dbPath: string): void {
    try {
      this.db = new Database(dbPath)
      this.initDb()
      this.prepareStatements()
      const checkResult = this.db.pragma('quick_check') as Array<{ quick_check: string }>
      if (
        Array.isArray(checkResult) &&
        checkResult.length > 0 &&
        checkResult[0].quick_check !== 'ok'
      ) {
        throw new DatabaseCorruptError(`SQLite quick_check failed: ${checkResult[0].quick_check}`)
      }
    } catch (err) {
      if (!isCorruptionError(err)) {
        // Locks, full disks or failed schema changes must never discard a healthy database.
        logger.error('db', 'Database initialization failed; leaving the file untouched:', err)
        this.closeQuietly()
        throw err
      }
      logger.error('db', 'Database corruption detected:', err)
      this.recoverCorruptDatabase(dbPath)
    }
  }

  private closeQuietly(): void {
    try {
      this.db?.close()
    } catch (err) {
      logger.warn('db', 'Failed to close database handle:', err)
    }
  }

  private recoverCorruptDatabase(dbPath: string): void {
    try {
      this.closeQuietly()
      quarantineDatabaseFiles(dbPath)
      const restoredBackupAt = restoreFromBackup(dbPath, path.join(this.dataPath, 'backups'))
      if (restoredBackupAt === null) {
        logger.warn(
          'db',
          'No usable backup found. Initializing a clean database to recover operation.'
        )
      }
      this.corruptionRecovery = { restoredBackupAt }

      this.db = new Database(dbPath)
      this.initDb()
      this.prepareStatements()
    } catch (criticalErr) {
      logger.error('db', 'Critical failure during database recovery:', criticalErr)
      throw criticalErr
    }
  }

  private initDb(): void {
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    this.db.pragma('synchronous = NORMAL')
    this.db.pragma('busy_timeout = 5000')
    this.db.pragma('cache_size = -4000')
    this.db.pragma('auto_vacuum = INCREMENTAL')

    initDatabaseSchema(this.db)
  }

  private prepareStatements(): void {
    this.settingsRepo = new SettingsRepository(this.db, () => {
      this.dirty.mark({ syncSettings: true })
    })

    this.logsRepo = new LogsRepository(this.db, (date) => {
      this.dirty.mark({ logDates: [date] })
      this.analyticsService?.invalidateGoalMinutesCache()
    })

    this.goalsRepo = new GoalsRepository(this.db, this.settingsRepo, this.logsRepo, {
      markDirtyGoalDate: (date) => this.dirty.mark({ goalDates: [date] }),
      markDirtyPurged: () => {
        this.dirty.mark({ syncPurged: true })
      },
      markDirtyLearning: () => this.dirty.mark({ syncLearning: true }),
      invalidateMinutesCache: () => this.analyticsService?.invalidateGoalMinutesCache()
    })

    this.analyticsService = new AnalyticsService(
      this.db,
      this.goalsRepo,
      this.logsRepo,
      this.settingsRepo
    )

    this.learningRepo = new LearningRepository(this.db, {
      markDirtyLearning: () => this.dirty.mark({ syncLearning: true }),
      markDirtyReviewMonth: (month) => this.dirty.mark({ reviewDates: [month] })
    })
    this.learningOffersRepo = new LearningOffersRepository(this.db, () => {
      this.dirty.mark({ syncLearning: true })
    })
    this.learningService = new LearningService(
      this.db,
      this.learningRepo,
      this.learningOffersRepo,
      this.goalsRepo,
      this.settingsRepo
    )
    this.studyService = new StudyService(this.db, this.settingsRepo)

    this.horizonGoalsRepo = new HorizonGoalsRepository(this.db, {
      markDirtyHorizonGoals: () => this.dirty.mark({ syncHorizonGoals: true }),
      markDirtyGoalDate: (date) => this.dirty.mark({ goalDates: [date] }),
      markDirtyPurged: () => this.dirty.mark({ syncPurged: true })
    })
    this.conditioningRepo = new ConditioningRepository(this.db)
  }

  // --- Settings & Preferences Delegation ---

  public getSettings(): AppSettings {
    return this.settingsRepo.getSettings()
  }

  public getGroupColors(): Record<string, string> {
    return this.settingsRepo.getGroupColors()
  }

  public getSyncManifest(): SyncManifest | null {
    return this.settingsRepo.getSyncManifest()
  }

  public setSyncManifest(manifest: SyncManifest): void {
    this.settingsRepo.setSyncManifest(manifest)
  }

  public getSyncAccount(accountId: string): SyncAccountRecord | null {
    return this.settingsRepo.getSyncAccount(accountId)
  }

  public setSyncAccount(accountId: string, record: SyncAccountRecord): void {
    this.settingsRepo.setSyncAccount(accountId, record)
  }

  public clearSyncManifest(): void {
    this.settingsRepo.clearSyncManifest()
  }

  // --- Dirty Tracking & Sync Targets ---

  public markDirty(target: SyncTarget): void {
    if (target.logDates?.length || target.goalDates?.length) {
      this.analyticsService.invalidateGoalMinutesCache()
    }
    this.dirty.mark(target)
  }

  public consumeDirtySyncTargets(provider?: string): SyncDirtyTargets {
    return this.dirty.consume(provider)
  }

  public async backupDatabaseToFile(destPath: string): Promise<string> {
    return backupDatabaseToFile(this.db, destPath)
  }

  public async exportAllData(): Promise<ExportPayload> {
    return exportAllData({
      db: this.db,
      mapGoalRow: (r) => this.goalsRepo.mapGoalRow(r),
      getLearningData: () => ({
        items: this.learningRepo.getAllItemsIncludingDeleted(),
        questions: this.learningRepo.getAllQuestions(),
        reviews: this.learningRepo.getAllReviews(),
        offers: this.learningOffersRepo.getAllIncludingDeleted()
      }),
      getGroupColors: () => this.getGroupColors(),
      getSettings: () => this.getSettings()
    })
  }

  /**
   * Permanently deletes all local data, including backups.
   * - `remoteWiped`: the cloud copy is already gone, so no wipe is queued for the next sync.
   * - `keepDriveConnection`: stays signed in so a queued cloud wipe can be retried.
   */
  public async deleteAllData(
    options: { remoteWiped?: boolean; keepDriveConnection?: boolean } = {}
  ): Promise<void> {
    if (!this.db || !this.db.open) return

    this.resetLocalData(!options.remoteWiped, options.keepDriveConnection)

    try {
      this.db.exec('VACUUM;')
    } catch (err) {
      logger.warn('db', 'Failed to VACUUM database during clearAllData:', err)
    }

    try {
      const backupDir = path.join(this.dataPath, 'backups')
      if (fssync.existsSync(backupDir)) {
        const files = fssync.readdirSync(backupDir)
        for (const file of files) {
          fssync.unlinkSync(path.join(backupDir, file))
        }
      }
    } catch (e) {
      logger.warn('db', 'Failed to remove backup files during data deletion:', e)
    }

    try {
      for (const file of fssync.readdirSync(this.dataPath)) {
        if (file.includes('.db.corrupt.')) fssync.unlinkSync(path.join(this.dataPath, file))
      }
    } catch (e) {
      logger.warn('db', 'Failed to remove quarantined databases during data deletion:', e)
    }
  }

  /**
   * Honors a wipe made on another device. Local data is backed up first (a failed backup aborts
   * the wipe), and existing backups are kept. The device stays connected, so it goes on syncing
   * what is made after the wipe. `isStillWanted` is asked once the backup is done: a disconnect
   * meanwhile leaves the data alone.
   */
  public async applyRemoteWipe(
    manifest: SyncManifest,
    isStillWanted: () => boolean = () => true
  ): Promise<void> {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const backupPath = path.join(this.dataPath, 'backups', `pre-wipe-${stamp}.db`)
    await this.backupDatabaseToFile(backupPath)
    logger.info('db', `Backed up local data before remote wipe: ${backupPath}`)
    if (!isStillWanted()) throw new Error('Sync aborted')
    this.resetLocalData(false, true)
    this.setSyncManifest(manifest)
  }

  /**
   * `queueRemoteWipe` marks the cloud copy of the account this device last synced with to be
   * wiped on the next sync; a device that never synced has no cloud copy to wipe.
   */
  private resetLocalData(queueRemoteWipe: boolean, keepDriveConnection = false): void {
    const { driveRefreshToken, syncProvider } = this.settingsRepo.getSettings()
    const wipeAccount = queueRemoteWipe ? this.settingsRepo.getLatestSyncAccountId() : null
    wipeAllTables(this.db, wipeAccount)
    this.settingsRepo.setSettings({
      ...DataManager.DEFAULT_SETTINGS,
      ...(keepDriveConnection
        ? { driveRefreshToken, syncProvider }
        : { driveRefreshToken: undefined, syncProvider: 'none' })
    })
    // Defaults restored by a reset are not changes the user made
    this.settingsRepo.setSettingTimes({})
    this.dirty.reset()
    this.analyticsService?.invalidateGoalMinutesCache()
  }

  public getPendingRemoteWipe(): { accountId: string } | null {
    return getPendingRemoteWipe(this.db)
  }

  public clearPendingRemoteWipe(): void {
    clearPendingRemoteWipe(this.db)
  }

  public getDataPath(): string {
    return this.dataPath
  }

  // --- Logs Delegation ---

  public async getAllLogDates(): Promise<string[]> {
    return this.logsRepo.getAllLogDates()
  }

  public async getLogs(date: string): Promise<LogEntry[]> {
    return this.logsRepo.getLogs(date)
  }

  public async applySyncedLogs(date: string, logs: LogEntry[]): Promise<SyncApplyResult> {
    this.analyticsService.invalidateGoalMinutesCache()
    return this.logsRepo.applySyncedLogs(date, logs)
  }

  // --- Daily Goals Delegation ---

  public async getAllGoalDates(includeDeleted = false): Promise<string[]> {
    return this.goalsRepo.getAllGoalDates(includeDeleted)
  }

  public async getGoalsForSync(date: string): Promise<Task[]> {
    return this.goalsRepo.getGoals(date, true)
  }

  public relinkCarriedGoals(goals: Task[]): void {
    this.goalsRepo.daily.relinkCarriedGoals(goals)
  }

  public getLearningForSync(): {
    items: LearningItem[]
    questions: LearningQuestion[]
    offers: LearningOffer[]
  } {
    return {
      items: this.learningRepo.getAllItemsIncludingDeleted(),
      questions: this.learningRepo.getAllQuestions(),
      offers: this.learningOffersRepo.getAllIncludingDeleted()
    }
  }

  public applyLearningFromSync(data: {
    items: LearningItem[]
    questions: LearningQuestion[]
    offers: LearningOffer[]
  }): void {
    this.learningRepo.upsertItems(data.items, false)
    this.learningRepo.upsertQuestions(data.questions, false)
    this.learningOffersRepo.upsertOffers(data.offers, false)
    this.learningRepo.deleteQuestionsAndReviewsForDeletedItems()
  }

  public getReviewsForMonth(month: string): LearningReview[] {
    return this.learningRepo.getReviewsForMonth(month)
  }

  public async removeDuplicateRevisions(): Promise<string[]> {
    return this.learningService.removeDuplicateRevisions()
  }

  public async getHorizonGoalsForSync(): Promise<HorizonGoal[]> {
    return this.horizonGoalsRepo.getAllGoalsIncludingDeleted()
  }

  public async upsertHorizonGoalsFromSync(goals: HorizonGoal[]): Promise<void> {
    this.horizonGoalsRepo.upsertGoals(goals)
  }

  public relinkHorizonGoals(goals: HorizonGoal[]): void {
    this.horizonGoalsRepo.relinkReferences(goals)
  }

  public async setGoals(
    date: string,
    goals: Task[],
    isSyncApply = false
  ): Promise<SyncApplyResult> {
    const result = await this.goalsRepo.setGoals(date, goals, isSyncApply)
    if (!isSyncApply) {
      for (const g of goals) {
        if (g.date && g.date !== date) {
          this.dirty.mark({ goalDates: [g.date] })
        }
      }
    }
    return result
  }

  public getPurgedAmong(ids: Iterable<string>): Set<string> {
    return this.goalsRepo.getPurgedAmong(ids)
  }

  public async getPurgedRecords(): Promise<PurgedRecord[]> {
    return this.goalsRepo.getPurgedRecords()
  }

  public async setPurgedRecords(records: PurgedRecord[], fromSync = false): Promise<void> {
    const deleted = await this.goalsRepo.setPurgedRecords(records, fromSync)
    if (deleted > 0) this.analyticsService.invalidateGoalMinutesCache()
  }

  public async purgeSoftDeletedRecordsOlderThan(
    days = 30
  ): Promise<{ dailyGoals: number; horizonGoals: number }> {
    const res = await this.goalsRepo.purgeSoftDeletedRecordsOlderThan(days)
    const horizonGoals = this.horizonGoalsRepo.purgeSoftDeletedOlderThan(days)
    if (res.dailyGoals > 0) {
      this.analyticsService.invalidateGoalMinutesCache()
      this.dirty.mark({ syncPurged: true })
    }
    return { ...res, horizonGoals }
  }

  // --- Analytics Delegation ---

  public invalidateGoalMinutesCache(): void {
    this.analyticsService.invalidateGoalMinutesCache()
  }

  // --- Database Lifecycle ---

  public getDb(): Database.Database {
    return this.db
  }

  public isOpen(): boolean {
    return Boolean(this.db && this.db.open)
  }

  public close(): void {
    if (this.maintenanceTimeout) {
      clearTimeout(this.maintenanceTimeout)
      this.maintenanceTimeout = null
    }
    if (this.maintenanceInterval) {
      clearInterval(this.maintenanceInterval)
      this.maintenanceInterval = null
    }
    if (!this.db || !this.db.open) {
      return
    }
    try {
      this.db.pragma('optimize')
      this.db.pragma('wal_checkpoint(TRUNCATE)')
      this.db.close()
      logger.info('db', 'Database connection closed cleanly with WAL checkpoint')
    } catch (err) {
      logger.warn('db', 'Error closing database:', err)
    }
  }
}
