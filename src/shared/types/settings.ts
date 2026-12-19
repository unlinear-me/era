import type { SortOption } from './task'

export const THEME_MODES = ['system', 'dark', 'light'] as const
export type ThemeMode = (typeof THEME_MODES)[number]

export type CloudSyncProvider = 'none' | 'google-drive'

export type AppSettings = {
  theme?: ThemeMode
  sessionDurationMinutes: number
  dailyFocusTargetMinutes?: number
  /** A running session pauses after this long without keyboard or mouse input; 0 turns it off. */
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
