import fssync from 'fs'
import path from 'path'
import type Database from 'better-sqlite3'
import { type LogEntry } from '@shared/types/log'
import { type AppSettings } from '@shared/types/settings'
import { type Task } from '@shared/types/task'
import { type HorizonGoal } from '@shared/types/horizonGoal'
import {
  type LearningItem,
  type LearningOffer,
  type LearningQuestion,
  type LearningReview
} from '@shared/types/learning'
import { logger } from '../platform/logger'
import { mapLogRow } from '../repositories/LogsRepository'
import { mapHorizonGoalRow, type RawHorizonGoalRow } from '../repositories/horizonGoalRow'
import { selectExpiredBackups } from './retention'

export interface ExportPayload {
  version: number
  exportedAt: string
  settings: AppSettings
  logs: LogEntry[]
  dailyGoals: Task[]
  horizonGoals: HorizonGoal[]
  learningItems: LearningItem[]
  learningQuestions: LearningQuestion[]
  learningReviews: LearningReview[]
  learningOffers: LearningOffer[]
  groupColors: Record<string, string>
}

interface ExportContext {
  db: Database.Database
  mapGoalRow: (row: Task & { sortOrder: number | null }) => Task
  getLearningData: () => {
    items: LearningItem[]
    questions: LearningQuestion[]
    reviews: LearningReview[]
    offers: LearningOffer[]
  }
  getGroupColors: () => Record<string, string>
  getSettings: () => AppSettings
}

interface BackupFile {
  path: string
  time: number
}

/** The newest few, for copies kept only to undo the last wipe or restore. */
const keepNewest =
  (count: number) =>
  (files: BackupFile[]): BackupFile[] =>
    [...files].sort((a, b) => b.time - a.time).slice(count)

/**
 * Deletes the backups starting with `prefix` that `selectExpired` picks. Daily backups follow the
 * cloud's retention, so damage noticed weeks later can still be undone from a local copy.
 */
function pruneOldBackups(
  targetDir: string,
  prefix: string,
  selectExpired: (files: BackupFile[]) => BackupFile[]
): void {
  try {
    const files = fssync
      .readdirSync(targetDir)
      .filter((f) => f.startsWith(prefix) && f.endsWith('.db'))
      .map((f) => ({
        path: path.join(targetDir, f),
        time: fssync.statSync(path.join(targetDir, f)).mtimeMs
      }))

    for (const f of selectExpired(files)) {
      try {
        fssync.unlinkSync(f.path)
      } catch (unlinkErr) {
        logger.warn('db', `Failed to delete pruned backup file ${f.path}:`, unlinkErr)
      }
    }
  } catch (err) {
    logger.warn('db', 'Failed to prune old backups:', err)
  }
}

/**
 * Copies the database (the backup API reads through the WAL itself) to a temporary file that
 * takes the final name only once complete, so a failed copy never passes for a backup.
 */
async function backupAtomically(db: Database.Database, destPath: string): Promise<void> {
  const tempPath = `${destPath}.partial`
  try {
    await db.backup(tempPath)
    fssync.renameSync(tempPath, destPath)
  } catch (err) {
    fssync.rmSync(tempPath, { force: true })
    throw err
  }
}

let activeBackupQueue: Promise<string> = Promise.resolve('')

async function backupDatabase(
  db: Database.Database,
  dataPath: string,
  backupDir?: string
): Promise<string> {
  if (!db || !db.open) {
    throw new Error('Database is closed')
  }

  const runBackup = async (): Promise<string> => {
    const targetDir = backupDir || path.join(dataPath, 'backups')
    fssync.mkdirSync(targetDir, { recursive: true })
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
    const backupPath = path.join(targetDir, `era-backup-${timestamp}.db`)

    await backupAtomically(db, backupPath)
    pruneOldBackups(targetDir, 'era-backup-', selectExpiredBackups)
    return backupPath
  }

  activeBackupQueue = activeBackupQueue.then(runBackup, runBackup)
  return activeBackupQueue
}

export async function backupDatabaseToFile(
  db: Database.Database,
  destPath: string
): Promise<string> {
  if (!db || !db.open) {
    throw new Error('Database is closed')
  }

  const runBackupToFile = async (): Promise<string> => {
    const targetDir = path.dirname(destPath)
    fssync.mkdirSync(targetDir, { recursive: true })

    await backupAtomically(db, destPath)
    return destPath
  }

  activeBackupQueue = activeBackupQueue.then(runBackupToFile, runBackupToFile)
  return activeBackupQueue
}

export async function maybePerformDailyBackup(
  db: Database.Database,
  dataPath: string,
  purgeCallback?: () => Promise<unknown>
): Promise<void> {
  if (!db || !db.open) {
    return
  }
  try {
    const targetDir = path.join(dataPath, 'backups')
    let performedBackup = false

    if (!fssync.existsSync(targetDir)) {
      performedBackup = true
    } else {
      const files = fssync
        .readdirSync(targetDir)
        .filter((f) => f.startsWith('era-backup-') && f.endsWith('.db'))
      const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000
      const hasRecent = files.some((f) => {
        try {
          return fssync.statSync(path.join(targetDir, f)).mtimeMs > oneDayAgo
        } catch (statErr) {
          logger.debug('db', `Failed to stat backup file ${f}:`, statErr)
          return false
        }
      })
      if (!hasRecent) {
        performedBackup = true
      }
    }

    if (performedBackup) {
      try {
        await backupDatabase(db, dataPath, targetDir)
      } catch (err) {
        logger.warn('db', 'Daily database backup failed:', err)
      }
    }

    pruneOldBackups(targetDir, 'pre-wipe-', keepNewest(3))
    pruneOldBackups(targetDir, 'pre-restore-', keepNewest(3))

    if (purgeCallback) {
      try {
        await purgeCallback()
      } catch (err) {
        logger.warn('db', 'Failed to purge soft-deleted records during maintenance:', err)
      }
    }

    try {
      if (db && db.open) {
        db.pragma('incremental_vacuum(500)')
        db.pragma('wal_checkpoint(PASSIVE)')
        db.pragma('optimize')
      }
    } catch (e) {
      logger.warn('db', 'Database maintenance optimization failed:', e)
    }
  } catch (err) {
    logger.warn('db', 'Unexpected error during daily maintenance:', err)
  }
}

export async function exportAllData(context: ExportContext): Promise<ExportPayload> {
  const logRows = context.db
    .prepare('SELECT * FROM logs ORDER BY date ASC, timestamp ASC')
    .all() as (LogEntry & { activityType: string | null })[]
  const allLogs: LogEntry[] = logRows.map((r) => mapLogRow(r))

  const goalRows = context.db
    .prepare(
      // Carried originals are hidden, but the time logged on them belongs to the carried task
      `SELECT * FROM daily_goals WHERE deletedAt IS NULL OR COALESCE(carriedToDate, '') != ''
       ORDER BY date ASC, sortOrder ASC`
    )
    .all() as (Task & { sortOrder: number | null })[]
  const allDailyGoals: Task[] = goalRows.map((r) => context.mapGoalRow(r))

  const horizonGoalRows = context.db
    .prepare('SELECT * FROM horizon_goals ORDER BY horizon ASC, periodKey ASC, sortOrder ASC')
    .all() as RawHorizonGoalRow[]
  const allHorizonGoals: HorizonGoal[] = horizonGoalRows.map(mapHorizonGoalRow)

  const learning = context.getLearningData()
  const groupColors = context.getGroupColors()

  const rawSettings = context.getSettings()
  const sanitizedSettings: AppSettings = { ...rawSettings }
  sanitizedSettings.groupColors = groupColors
  if ('driveRefreshToken' in sanitizedSettings) {
    delete sanitizedSettings.driveRefreshToken
  }

  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    settings: sanitizedSettings,
    logs: allLogs,
    dailyGoals: allDailyGoals,
    horizonGoals: allHorizonGoals,
    learningItems: learning.items,
    learningQuestions: learning.questions,
    learningReviews: learning.reviews,
    learningOffers: learning.offers,
    groupColors
  }
}
