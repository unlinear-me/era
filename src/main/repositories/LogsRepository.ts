import type Database from 'better-sqlite3'
import { type LogEntry } from '@shared/types/log'
import { logLifecycleTime, shouldIncomingOverwrite, type SyncApplyResult } from '../sync/syncUtils'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function assertValidDate(date: string, label = 'date'): void {
  if (!DATE_RE.test(date)) {
    throw new Error(`Invalid ${label}: "${date}" — expected YYYY-MM-DD`)
  }
}

function toJsonList(list: string[] | undefined): string | null {
  return Array.isArray(list) && list.length > 0 ? JSON.stringify(list) : null
}

/** A list column (`goalIds`, `goalTitles`) as stored: a JSON array of strings, or nothing. */
export function parseJsonList(value: unknown): string[] | undefined {
  if (typeof value !== 'string' || !value) return undefined
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.map(String) : undefined
  } catch {
    return undefined
  }
}

export class LogsRepository {
  private db: Database.Database
  private onDirtyDate?: (date: string) => void

  public stmts: {
    getLogs: Database.Statement
    getLogById: Database.Statement
    getAllLogDates: Database.Statement
    getLogDatesInRange: Database.Statement
    upsertLog: Database.Statement
    backfillLogGoalTitle: Database.Statement
    getHeatmapLogs: Database.Statement
    getHeatmapLogsSince: Database.Statement
  }

  constructor(db: Database.Database, onDirtyDate?: (date: string) => void) {
    this.db = db
    this.onDirtyDate = onDirtyDate

    this.stmts = {
      getLogs: db.prepare('SELECT * FROM logs WHERE date = ? ORDER BY timestamp ASC'),
      getLogById: db.prepare('SELECT * FROM logs WHERE id = ?'),
      getAllLogDates: db.prepare('SELECT DISTINCT date FROM logs ORDER BY date ASC'),
      getLogDatesInRange: db.prepare(
        'SELECT DISTINCT date FROM logs WHERE date >= ? AND date <= ? ORDER BY date ASC'
      ),
      upsertLog: db.prepare(`
        INSERT INTO logs (id, timestamp, text, startedAt, endedAt, goalId, goalTitle, goalIds, goalTitles, note, activityType, durationMinutes, productiveMinutes, date, updatedAt)
        VALUES (@id, @timestamp, @text, @startedAt, @endedAt, @goalId, @goalTitle, @goalIds, @goalTitles, @note, @activityType, @durationMinutes, @productiveMinutes, @date, @updatedAt)
        ON CONFLICT(id) DO UPDATE SET
          timestamp=excluded.timestamp, text=excluded.text, startedAt=excluded.startedAt,
          endedAt=excluded.endedAt, goalId=excluded.goalId, goalTitle=excluded.goalTitle,
          goalIds=excluded.goalIds, goalTitles=excluded.goalTitles,
          note=excluded.note, activityType=excluded.activityType,
          durationMinutes=excluded.durationMinutes, productiveMinutes=excluded.productiveMinutes,
          date=excluded.date, updatedAt=excluded.updatedAt
      `),
      backfillLogGoalTitle: db.prepare(
        "UPDATE logs SET goalTitle = ? WHERE goalId = ? AND (goalTitle IS NULL OR goalTitle = '')"
      ),
      getHeatmapLogs: db.prepare(
        `SELECT date, COUNT(id) as count,
           ROUND(SUM(MAX(0, COALESCE(productiveMinutes,
             CASE WHEN activityType = 'productive' THEN durationMinutes END, 0)))) as focusMinutes
         FROM logs
         WHERE activityType IS NULL OR activityType != 'break'
         GROUP BY date`
      ),
      getHeatmapLogsSince: db.prepare(
        `SELECT date, COUNT(id) as count,
           ROUND(SUM(MAX(0, COALESCE(productiveMinutes,
             CASE WHEN activityType = 'productive' THEN durationMinutes END, 0)))) as focusMinutes
         FROM logs
         WHERE (activityType IS NULL OR activityType != 'break')
           AND date >= ?
         GROUP BY date`
      )
    }
  }

  private logParams(entry: LogEntry, date: string): Record<string, unknown> {
    const now = new Date().toISOString()
    const goalIds = toJsonList(entry.goalIds)
    const goalTitles = toJsonList(entry.goalTitles)
    return {
      ...entry,
      text: entry.text || '',
      startedAt: entry.startedAt ?? null,
      endedAt: entry.endedAt ?? null,
      goalId: entry.goalId ?? null,
      goalTitle: entry.goalTitle ?? null,
      goalIds,
      goalTitles,
      note: entry.note ?? null,
      activityType: entry.activityType ?? null,
      durationMinutes: entry.durationMinutes ?? null,
      productiveMinutes: entry.productiveMinutes ?? null,
      updatedAt: entry.updatedAt ?? now,
      date
    }
  }

  /** Every date of a month (`YYYY-MM`) with an entry on it. */
  public getLogDatesInMonth(month: string): string[] {
    if (!this.db || !this.db.open) return []
    const rows = this.stmts.getLogDatesInRange.all(`${month}-01`, `${month}-31`) as {
      date: string
    }[]
    return rows.map((r) => r.date)
  }

  public async getAllLogDates(): Promise<string[]> {
    if (!this.db || !this.db.open) return []
    const rows = this.stmts.getAllLogDates.all() as { date: string }[]
    return rows.map((r) => r.date)
  }

  public async getLogs(date: string): Promise<LogEntry[]> {
    if (!this.db || !this.db.open) return []
    const rows = this.stmts.getLogs.all(date) as (LogEntry & {
      activityType: string | null
    })[]
    return rows.map((r) => this.mapLogRow(r))
  }

  private mapLogRow<T extends LogEntry>(r: T): T {
    const raw = r as Record<string, unknown>
    return {
      ...r,
      activityType: (r.activityType || undefined) as LogEntry['activityType'],
      startedAt: r.startedAt ?? undefined,
      endedAt: r.endedAt ?? undefined,
      goalId: r.goalId ?? undefined,
      goalTitle: r.goalTitle ?? undefined,
      goalIds: parseJsonList(raw.goalIds),
      goalTitles: parseJsonList(raw.goalTitles),
      note: r.note ?? undefined,
      durationMinutes: r.durationMinutes ?? undefined,
      productiveMinutes: r.productiveMinutes ?? undefined,
      updatedAt: r.updatedAt ?? undefined
    }
  }

  public async appendLog(date: string, entry: LogEntry): Promise<void> {
    assertValidDate(date)
    this.stmts.upsertLog.run(this.logParams(entry, date))
    this.onDirtyDate?.(date)
  }

  public upsertLog(entry: LogEntry, date: string): void {
    assertValidDate(date)
    this.stmts.upsertLog.run(this.logParams(entry, date))
    this.onDirtyDate?.(date)
  }

  /**
   * Writes the merge of this device's and the cloud's entries for a date. Logs are permanent: an
   * entry missing from the merge is kept, and nothing is ever removed.
   */
  public async applySyncedLogs(date: string, logs: LogEntry[]): Promise<SyncApplyResult> {
    assertValidDate(date)
    const superseded = new Set<string>()
    const vacatedDates = new Set<string>()
    this.db.transaction(() => {
      for (const entry of logs) {
        const row = this.stmts.getLogById.get(entry.id) as (LogEntry & { date: string }) | undefined
        if (row && row.date !== date) {
          // The log was moved: this date's file may hold the copy from before the move
          if (!shouldIncomingOverwrite(entry, this.mapLogRow(row), logLifecycleTime)) {
            superseded.add(entry.id)
            continue
          }
          vacatedDates.add(row.date)
        }
        this.stmts.upsertLog.run(this.logParams(entry, date))
      }
    })()
    return { superseded, vacatedDates }
  }
}
