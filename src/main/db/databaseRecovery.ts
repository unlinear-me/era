import fssync from 'fs'
import path from 'path'
import Database from 'better-sqlite3'
import { logger } from '../platform/logger'
import { SCHEMA_VERSION } from './databaseSchema'

export class DatabaseCorruptError extends Error {}

/** True only for genuine file corruption, not for locks, I/O errors or failed schema changes. */
export function isCorruptionError(err: unknown): boolean {
  if (err instanceof DatabaseCorruptError) return true
  const code = (err as { code?: unknown } | null)?.code
  return typeof code === 'string' && (code.startsWith('SQLITE_CORRUPT') || code === 'SQLITE_NOTADB')
}

/**
 * Moves a corrupt database and its WAL/SHM siblings aside by renaming them, so nothing is ever
 * deleted. If any file cannot be moved, the others are moved back and the error is rethrown.
 */
export function quarantineDatabaseFiles(dbPath: string): void {
  const corruptTimestamp = Date.now()
  const moved: { from: string; to: string }[] = []
  try {
    for (const ext of ['', '-wal', '-shm']) {
      const from = `${dbPath}${ext}`
      if (!fssync.existsSync(from)) continue
      const to = `${dbPath}.corrupt.${corruptTimestamp}${ext}`
      fssync.renameSync(from, to)
      moved.push({ from, to })
      logger.warn('db', `Quarantined corrupt database file ${from} to ${to}`)
    }
  } catch (err) {
    for (const { from, to } of moved.reverse()) {
      try {
        fssync.renameSync(to, from)
      } catch (undoErr) {
        logger.error('db', `Failed to move ${to} back to ${from}:`, undoErr)
      }
    }
    throw err
  }
}

/**
 * Restores the newest backup that passes an integrity check. Returns when that backup was made
 * (its file time), or null when none was usable.
 */
export function restoreFromBackup(dbPath: string, backupDir: string): number | null {
  let restoredBackupAt: number | null = null
  if (fssync.existsSync(backupDir)) {
    const backups = fssync
      .readdirSync(backupDir)
      .filter((f) => f.startsWith('era-backup-') && f.endsWith('.db'))
      .sort()
      .reverse()

    for (const backup of backups) {
      const candidatePath = path.join(backupDir, backup)
      try {
        const tempDb = new Database(candidatePath, { readonly: true })
        let result: Array<{ quick_check: string }>
        let version: number
        try {
          result = tempDb.pragma('quick_check') as Array<{ quick_check: string }>
          version = Number(tempDb.pragma('user_version', { simple: true }) ?? 0)
        } finally {
          tempDb.close()
        }

        if (version < SCHEMA_VERSION) {
          logger.warn(
            'db',
            `Backup ${backup} uses older schema v${version} (< v${SCHEMA_VERSION}), skipping...`
          )
          continue
        }

        if (Array.isArray(result) && result[0]?.quick_check === 'ok') {
          // Copy next to the target first so a failed copy never leaves a partial database.
          const tempPath = `${dbPath}.restore`
          const backupAt = fssync.statSync(candidatePath).mtimeMs
          fssync.copyFileSync(candidatePath, tempPath)
          fssync.renameSync(tempPath, dbPath)
          logger.info('db', `Successfully restored database from clean backup: ${backup}`)
          restoredBackupAt = backupAt
          break
        } else {
          logger.warn('db', `Backup ${backup} failed integrity check, trying next...`)
        }
      } catch (candErr) {
        logger.warn('db', `Failed evaluating backup candidate ${backup}:`, candErr)
      }
    }
  }
  return restoredBackupAt
}
