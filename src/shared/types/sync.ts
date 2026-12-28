export interface SyncDirtyTargets {
  logDates: string[]
  goalDates: string[]
  reviewDates: string[]
  syncSettings: boolean
  syncPurged: boolean
  syncLearning: boolean
  syncHorizonGoals: boolean
}

export interface SyncTarget extends Partial<SyncDirtyTargets> {
  todayMinutes?: number
}

export interface DriveBackupStatus {
  enabled: boolean
  /** Google Drive has to be reconnected to allow saving backups. */
  needsPermission: boolean
  isRunning: boolean
  lastBackupAt?: number
  lastError?: string
}

export interface DriveStatus {
  isConfigured: boolean
  isConnected: boolean
  isSyncing: boolean
  /** The sign-in no longer works. */
  needsReconnect: boolean
  lastSyncedAt?: number
  lastError?: string
  backup: DriveBackupStatus
}

export interface DriveBackupInfo {
  id: string
  createdAt: string
  size: number
  deviceName: string
  isThisDevice: boolean
}

export interface BackupRecoveryCounts {
  tasks: number
  logs: number
  learningItems: number
  horizonGoals: number
}

export type DriveBackupListResult =
  { success: true; backups: DriveBackupInfo[] } | { success: false; error: string }

export type DriveBackupRecoveryResult =
  | { success: true; counts: BackupRecoveryCounts; syncError?: string }
  | { success: false; error: string }

export interface DeleteDataOptions {
  /** Also deletes the visible Google Drive backups of all devices. */
  deleteBackups?: boolean
}

export interface DeleteDataResult {
  success: boolean
  message?: string
  error?: string
  /** Local data is gone, but some Google Drive files still have to be deleted. */
  remotePending?: boolean
}
