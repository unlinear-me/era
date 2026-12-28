import type { SortOption } from './task'

export const THEME_MODES = ['system', 'dark', 'light'] as const
export type ThemeMode = (typeof THEME_MODES)[number]

export const THEME_STORAGE_KEY = 'era-theme'
export const DEFAULT_SESSION_MINUTES = 45
export const DEFAULT_DAILY_FOCUS_TARGET_MINUTES = 480
export const MAX_DAILY_TARGET_MINUTES = 24 * 60
export const DEFAULT_RECALL_MINUTES_PER_DAY = 15
export const MIN_RECALL_MINUTES_PER_DAY = 5
export const MAX_RECALL_MINUTES_PER_DAY = 60

export type CloudSyncProvider = 'none' | 'google-drive'

export type AppSettings = {
  theme?: ThemeMode
  sessionDurationMinutes: number
  dailyFocusTargetMinutes?: number
  recallMinutesPerDay?: number
  openAtLogin: boolean
  showWidget?: boolean
  customShortcuts?: Record<string, string>
  syncProvider?: CloudSyncProvider
  driveRefreshToken?: string
  /** Daily backups to Google Drive; on unless explicitly disabled. */
  cloudBackupEnabled?: boolean
  lastUpdated?: number
  autoCheckUpdates?: boolean
  autoDownloadUpdates?: boolean
  lastUpdateCheck?: number
  lastRunVersion?: string
  hasCompletedOnboarding?: boolean
  collapsedColumns?: Record<string, boolean>
  groupColors?: Record<string, string>
  /** Groups the user made, with their colors; they stay without tasks. */
  createdGroups?: Record<string, string>
  sortOption?: SortOption
  groupByTag?: boolean
}
