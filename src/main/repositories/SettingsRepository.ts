import type Database from 'better-sqlite3'
import { type AppSettings } from '@shared/types/settings'
import { type SessionTimerPayload } from '@shared/types/session'
import { localDateStr } from '@shared/date'
import { changedSettingKeys, GROUP_COLOR_PREFIX } from '../platform/settingTimes'
import { type SyncAccountRecord, type SyncManifest } from '../sync/syncUtils'
import { isDeviceSettingKey, sanitizeSettings } from '../platform/settingsSanitizer'
import { logger } from '../platform/logger'

/** A running session is saved at least this often, so a hard kill loses little of it. */
const SESSION_HEARTBEAT_MS = 10_000

export const DEFAULT_SETTINGS: AppSettings = {
  sessionDurationMinutes: 45,
  openAtLogin: true,
  theme: 'system',
  showWidget: true,
  dailyFocusTargetMinutes: 480,
  hasCompletedOnboarding: false,
  groupColors: {},
  collapsedColumns: {
    planned: false,
    in_progress: false,
    done: false
  },
  customShortcuts: {},
  autoCheckUpdates: true,
  autoDownloadUpdates: false
}

export class SettingsRepository {
  private db: Database.Database
  private onDirty?: () => void
  private cachedSettings: AppSettings | null = null
  private lastPersistedSessionSignature: string | null = null
  private lastSessionPersistTime = 0

  public stmts: {
    getSettings: Database.Statement
    upsertSetting: Database.Statement
    deleteSetting: Database.Statement
    getGroupColors: Database.Statement
    upsertGroupColor: Database.Statement
    deleteGroupColor: Database.Statement
    clearGroupColors: Database.Statement
    getSyncState: Database.Statement
    setSyncState: Database.Statement
    deleteSyncState: Database.Statement
  }

  constructor(db: Database.Database, onDirty?: () => void) {
    this.db = db
    this.onDirty = onDirty

    this.stmts = {
      getSettings: db.prepare('SELECT key, value FROM settings'),
      upsertSetting: db.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      ),
      deleteSetting: db.prepare('DELETE FROM settings WHERE key = ?'),
      getGroupColors: db.prepare('SELECT tag, color FROM group_colors'),
      upsertGroupColor: db.prepare(
        'INSERT INTO group_colors (tag, color, updatedAt) VALUES (?, ?, ?) ON CONFLICT(tag) DO UPDATE SET color = excluded.color, updatedAt = excluded.updatedAt'
      ),
      deleteGroupColor: db.prepare('DELETE FROM group_colors WHERE tag = ?'),
      clearGroupColors: db.prepare('DELETE FROM group_colors'),
      getSyncState: db.prepare('SELECT value FROM sync_state WHERE key = ?'),
      setSyncState: db.prepare(
        'INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      ),
      deleteSyncState: db.prepare('DELETE FROM sync_state WHERE key = ?')
    }
  }

  public getSettings(): AppSettings {
    if (this.cachedSettings) {
      return { ...this.cachedSettings }
    }
    if (!this.db || !this.db.open) {
      return { ...DEFAULT_SETTINGS }
    }
    const rows = this.stmts.getSettings.all() as { key: string; value: string }[]
    const settings: Record<string, unknown> = { ...DEFAULT_SETTINGS }
    for (const row of rows) {
      try {
        settings[row.key] = JSON.parse(row.value)
      } catch (err) {
        logger.debug(
          'settings:repo',
          `Value for key "${row.key}" is not JSON, preserving as raw string:`,
          err
        )
        settings[row.key] = row.value
      }
    }
    const groupColors = this.getGroupColors()
    if (Object.keys(groupColors).length > 0) {
      settings.groupColors = groupColors
    }
    this.cachedSettings = settings as unknown as AppSettings
    return { ...this.cachedSettings }
  }

  public setSettings(settings: AppSettings): void {
    if (!this.db || !this.db.open) {
      return
    }
    const validated = sanitizeSettings(settings)
    const changedKeys = changedSettingKeys(this.getSettings(), validated)
    const tx = this.db.transaction(() => {
      this.stampSettings(changedKeys)
      for (const [k, v] of Object.entries(validated)) {
        if (v !== undefined) {
          this.stmts.upsertSetting.run(k, JSON.stringify(v))
        } else {
          this.stmts.deleteSetting.run(k)
        }
      }
      if (
        validated.groupColors &&
        typeof validated.groupColors === 'object' &&
        !Array.isArray(validated.groupColors)
      ) {
        const now = new Date().toISOString()
        for (const [tag, color] of Object.entries(
          validated.groupColors as Record<string, string>
        )) {
          const cleanTag = tag.trim().toLowerCase()
          if (cleanTag && cleanTag !== 'untagged' && color) {
            this.stmts.upsertGroupColor.run(cleanTag, color, now)
          }
        }
      }
    })
    tx()
    this.cachedSettings = null
    this.onDirty?.()
  }

  public patchSettings(partial: Partial<AppSettings>): AppSettings {
    if (!partial || typeof partial !== 'object' || !this.db || !this.db.open) {
      return this.getSettings()
    }
    const current = this.getSettings()
    const merged: AppSettings = {
      ...current,
      ...partial,
      ...(current.collapsedColumns || partial.collapsedColumns
        ? {
            collapsedColumns: {
              ...(current.collapsedColumns || {}),
              ...(partial.collapsedColumns || {})
            }
          }
        : {}),
      ...(current.groupColors || partial.groupColors
        ? {
            groupColors: {
              ...(current.groupColors || {}),
              ...(partial.groupColors || {})
            }
          }
        : {}),
      // Sync is last-writer-wins, so bookkeeping must not make this device's settings look newer
      lastUpdated:
        partial.lastUpdated ??
        (Object.keys(partial).every(isDeviceSettingKey) ? current.lastUpdated : Date.now())
    }
    this.setSettings(merged)
    return this.getSettings()
  }

  public getGroupColors(): Record<string, string> {
    if (!this.db || !this.db.open) {
      return {}
    }
    try {
      const rows = this.stmts.getGroupColors.all() as { tag: string; color: string }[]
      const result: Record<string, string> = {}
      for (const row of rows) {
        if (row.tag && row.color) {
          result[row.tag.toLowerCase()] = row.color
        }
      }
      return result
    } catch (err) {
      logger.error('settings:repo', 'Failed to retrieve group colors from database:', err)
      return {}
    }
  }

  public setGroupColor(tag: string, color: string): void {
    const cleanTag = tag.trim().toLowerCase()
    if (!cleanTag || cleanTag === 'untagged' || !color) return
    const now = new Date().toISOString()
    const tx = this.db.transaction(() => {
      this.stampSettings([GROUP_COLOR_PREFIX + cleanTag])
      this.stmts.upsertGroupColor.run(cleanTag, color, now)
      this.stmts.upsertSetting.run('lastUpdated', JSON.stringify(Date.now()))
    })
    tx()
    this.cachedSettings = null
    this.onDirty?.()
  }

  public deleteGroupColor(tag: string): void {
    const cleanTag = tag.trim().toLowerCase()
    if (!cleanTag) return
    const tx = this.db.transaction(() => {
      this.stampSettings([GROUP_COLOR_PREFIX + cleanTag])
      this.stmts.deleteGroupColor.run(cleanTag)
      this.storeGroupColorSetting()
      this.stmts.upsertSetting.run('lastUpdated', JSON.stringify(Date.now()))
    })
    tx()
    this.cachedSettings = null
    this.onDirty?.()
  }

  public setGroupColors(colors: Record<string, string>): void {
    const tx = this.db.transaction(() => {
      const tags = [...Object.keys(this.getGroupColors()), ...Object.keys(colors)]
      this.stampSettings(tags.map((tag) => GROUP_COLOR_PREFIX + tag.trim().toLowerCase()))
      this.stmts.clearGroupColors.run()
      const now = new Date().toISOString()
      for (const [tag, color] of Object.entries(colors)) {
        const cleanTag = tag.trim().toLowerCase()
        if (cleanTag && cleanTag !== 'untagged' && color) {
          this.stmts.upsertGroupColor.run(cleanTag, color, now)
        }
      }
      this.storeGroupColorSetting()
      this.stmts.upsertSetting.run('lastUpdated', JSON.stringify(Date.now()))
    })
    tx()
    this.cachedSettings = null
    this.onDirty?.()
  }

  /** The settings table keeps a copy, which is read when there are no group colors left. */
  private storeGroupColorSetting(): void {
    this.stmts.upsertSetting.run('groupColors', JSON.stringify(this.getGroupColors()))
  }

  /** When each synced setting last changed, so that sync can merge them one by one. */
  public getSettingTimes(): Record<string, number> {
    const row = this.stmts.getSyncState.get('setting_times') as { value: string } | undefined
    try {
      if (row) return JSON.parse(row.value) as Record<string, number>
    } catch (err) {
      logger.warn('settings:repo', 'Setting times are unreadable, starting over:', err)
    }
    return {}
  }

  public setSettingTimes(times: Record<string, number>): void {
    this.stmts.setSyncState.run('setting_times', JSON.stringify(times))
  }

  private stampSettings(keys: string[]): void {
    const times = this.getSettingTimes()
    const now = Date.now()
    for (const key of keys) times[key] = Math.max(now, (times[key] ?? 0) + 1)
    this.setSettingTimes(times)
  }

  public getSyncManifest(): SyncManifest | null {
    try {
      const row = this.stmts.getSyncState.get('manifest') as { value?: string } | undefined
      if (row?.value) {
        return JSON.parse(row.value)
      }
    } catch (e) {
      logger.warn('dataManager', 'Failed to read sync manifest from DB:', e)
    }
    return null
  }

  public setSyncManifest(manifest: SyncManifest): void {
    try {
      this.stmts.setSyncState.run('manifest', JSON.stringify(manifest))
    } catch (e) {
      logger.warn('dataManager', 'Failed to save sync manifest to DB:', e)
    }
  }

  /**
   * What this device last knew of each account it synced with. Kept when it disconnects, so that
   * a wipe made in the account meanwhile still applies once it reconnects.
   */
  public getSyncAccount(accountId: string): SyncAccountRecord | null {
    return this.readSyncAccounts()[accountId] ?? null
  }

  public setSyncAccount(accountId: string, record: SyncAccountRecord): void {
    try {
      const accounts = this.readSyncAccounts()
      accounts[accountId] = record
      this.stmts.setSyncState.run('sync_accounts', JSON.stringify(accounts))
    } catch (e) {
      logger.warn('dataManager', 'Failed to save sync account record to DB:', e)
    }
  }

  /** The account this device synced with most recently, or null when it never synced. */
  public getLatestSyncAccountId(): string | null {
    let latest: { id: string; at: number } | null = null
    for (const [id, record] of Object.entries(this.readSyncAccounts())) {
      const at = typeof record?.lastSyncedAt === 'number' ? record.lastSyncedAt : 0
      if (!latest || at > latest.at) latest = { id, at }
    }
    return latest?.id ?? null
  }

  private readSyncAccounts(): Record<string, SyncAccountRecord> {
    try {
      const row = this.stmts.getSyncState.get('sync_accounts') as { value?: string } | undefined
      const parsed: unknown = row?.value ? JSON.parse(row.value) : null
      if (parsed && typeof parsed === 'object') return parsed as Record<string, SyncAccountRecord>
    } catch (e) {
      logger.warn('dataManager', 'Failed to read sync account records from DB:', e)
    }
    return {}
  }

  public clearSyncManifest(): void {
    try {
      this.stmts.deleteSyncState.run('manifest')
    } catch (e) {
      logger.warn('dataManager', 'Failed to clear sync manifest in DB:', e)
    }
  }

  public getActiveSession(): SessionTimerPayload | null {
    try {
      const row = this.stmts.getSyncState.get('active_session') as { value?: string } | undefined
      if (row?.value) {
        const parsed = JSON.parse(row.value)
        if (parsed && typeof parsed === 'object' && typeof parsed.isActive === 'boolean') {
          return parsed as SessionTimerPayload
        }
      }
    } catch (e) {
      logger.warn('dataManager', 'Failed to read active session from DB:', e)
    }
    return null
  }

  public setActiveSession(payload: SessionTimerPayload | null, forceImmediate = false): void {
    try {
      if (!payload || !payload.isActive) {
        // Also when nothing was saved yet: the stored session may come from an earlier run
        this.stmts.deleteSyncState.run('active_session')
        this.lastPersistedSessionSignature = null
        this.lastSessionPersistTime = 0
        return
      }

      const signature = `${payload.isActive}:${payload.isPaused}:${payload.isBreak}:${payload.goalId || ''}:${payload.totalSeconds}:${payload.startedAt || ''}:${payload.accumulatedPausedMs || 0}:${payload.sessionNote || ''}`
      const isLifecycleChange = signature !== this.lastPersistedSessionSignature
      const now = Date.now()
      const isHeartbeatDue = now - this.lastSessionPersistTime >= SESSION_HEARTBEAT_MS

      if (isLifecycleChange || isHeartbeatDue || forceImmediate) {
        const cleanPayload: SessionTimerPayload = { ...payload, savedAt: now }
        this.stmts.setSyncState.run('active_session', JSON.stringify(cleanPayload))
        this.lastPersistedSessionSignature = signature
        this.lastSessionPersistTime = now
      }
    } catch (e) {
      logger.warn('dataManager', 'Failed to persist active session to DB:', e)
    }
  }

  /**
   * When the time with no task in progress began, and when the app last knew it was still running,
   * so a crash does not lose that time.
   */
  public getIdleSince(): { startMs: number; savedAt: number } | null {
    try {
      const row = this.stmts.getSyncState.get('idle_since') as { value?: string } | undefined
      const parsed: unknown = row?.value ? JSON.parse(row.value) : null
      if (parsed && typeof parsed === 'object') {
        const { startMs, savedAt } = parsed as Record<string, unknown>
        if (typeof startMs === 'number' && typeof savedAt === 'number') return { startMs, savedAt }
      }
    } catch (e) {
      logger.warn('dataManager', 'Failed to read idle time from DB:', e)
    }
    return null
  }

  public setIdleSince(startMs: number | null): void {
    try {
      if (startMs) {
        const value = JSON.stringify({ startMs, savedAt: Date.now() })
        this.stmts.setSyncState.run('idle_since', value)
      } else {
        this.stmts.deleteSyncState.run('idle_since')
      }
    } catch (e) {
      logger.warn('dataManager', 'Failed to persist idle time to DB:', e)
    }
  }

  public getTodayDate(): string {
    return localDateStr(new Date())
  }
}
