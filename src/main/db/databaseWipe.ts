import type Database from 'better-sqlite3'
import { logger } from '../platform/logger'
import { CREATE_LOGS_PERMANENT_TRIGGER, LOGS_PERMANENT_TRIGGER } from './databaseSchema'

/**
 * Clears all user tables, logs included: the trigger that keeps logs permanent is lifted only
 * within this transaction. `pendingWipeAccountId` atomically flags that account's remote store to
 * be wiped on the next sync, so reconnecting does not pull the deleted data back. Only that
 * account: another one connected later never held this device's data.
 *
 * The `cloud_backup` sync state is kept: it holds this device's backup ID, and a new ID would
 * leave the device's older Drive backups unpruned and shown as another device's.
 */
export function wipeAllTables(db: Database.Database, pendingWipeAccountId: string | null): void {
  db.transaction(() => {
    db.exec(`
      DROP TRIGGER IF EXISTS ${LOGS_PERMANENT_TRIGGER};
      DELETE FROM logs;
      DELETE FROM log_goals;
      ${CREATE_LOGS_PERMANENT_TRIGGER}
      DELETE FROM daily_goals;
      DELETE FROM horizon_goals;
      DELETE FROM learning_items;
      DELETE FROM learning_questions;
      DELETE FROM learning_reviews;
      DELETE FROM learning_offers;
      DELETE FROM studies;
      DELETE FROM group_colors;
      DELETE FROM purged_records;
      DELETE FROM conditioning_entries;
      DELETE FROM sync_state WHERE key <> 'cloud_backup';
      DELETE FROM settings;
    `)
    if (pendingWipeAccountId !== null) {
      db.prepare(
        `INSERT OR REPLACE INTO sync_state (key, value) VALUES ('pending_remote_wipe', ?)`
      ).run(JSON.stringify({ accountId: pendingWipeAccountId }))
    }
  })()
}

/** The account whose cloud copy is still to be wiped, or null when none is. */
export function getPendingRemoteWipe(db: Database.Database): { accountId: string } | null {
  if (!db || !db.open) return null
  try {
    const row = db
      .prepare("SELECT value FROM sync_state WHERE key = 'pending_remote_wipe'")
      .get() as { value: string } | undefined
    const parsed: unknown = row?.value ? JSON.parse(row.value) : null
    const accountId = (parsed as { accountId?: unknown } | null)?.accountId
    return typeof accountId === 'string' && accountId ? { accountId } : null
  } catch (err) {
    logger.warn('db', 'Failed to read pending_remote_wipe in sync_state:', err)
    return null
  }
}

export function clearPendingRemoteWipe(db: Database.Database): void {
  if (!db || !db.open) return
  try {
    db.prepare("DELETE FROM sync_state WHERE key = 'pending_remote_wipe'").run()
  } catch (err) {
    logger.warn('db', 'Failed to clear pending_remote_wipe in sync_state:', err)
  }
}
