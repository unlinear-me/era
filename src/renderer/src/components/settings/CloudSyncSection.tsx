import type React from 'react'
import { type DriveStatus } from '@shared/types/sync'
import { Button } from '../ui/button'
import { Switch } from '../ui/switch'
import { GoogleDriveLogo } from '../ui/GoogleDriveLogo'

export interface CloudSyncSectionProps {
  driveStatus: DriveStatus
  onDriveConnect: () => Promise<void>
  onDriveSyncNow: () => Promise<void>
  onDriveDisconnect: () => Promise<void>
  onBackupEnabledChange: (enabled: boolean) => Promise<void>
  onOpenRestore: () => void
}

function formatTime(time?: number): string {
  if (!time) return 'never'
  return new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function syncMessage(status: DriveStatus): string {
  if (!status.isConnected) return 'Sync and back up your data with your Google Drive.'
  if (status.needsReconnect) return 'Google Drive access has expired. Reconnect to keep syncing.'
  if (status.lastError) return `Last sync failed: ${status.lastError}`
  return `Syncs automatically. Last synced: ${formatTime(status.lastSyncedAt)}`
}

function backupMessage(status: DriveStatus['backup']): string {
  if (status.needsPermission) {
    return 'Reconnect Google Drive and allow era to save its backup files.'
  }
  if (!status.enabled) return `Off. Last backup: ${formatTime(status.lastBackupAt)}`
  if (status.isRunning) return 'Backing up…'
  if (status.lastError) return `Last backup failed: ${status.lastError}`
  return `Daily and with Sync now, if anything changed. Last backup: ${formatTime(status.lastBackupAt)}`
}

export function CloudSyncSection({
  driveStatus,
  onDriveConnect,
  onDriveSyncNow,
  onDriveDisconnect,
  onBackupEnabledChange,
  onOpenRestore
}: CloudSyncSectionProps): React.JSX.Element {
  const { backup, needsReconnect } = driveStatus
  const syncFailed = driveStatus.isConnected && Boolean(needsReconnect || driveStatus.lastError)
  const backupFailed = backup.needsPermission || Boolean(backup.lastError)

  return (
    <>
      <div className="p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground">
            <GoogleDriveLogo size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-medium text-foreground">Google Drive</span>
              {driveStatus.isConnected && (
                <span className="text-[12px] text-muted-foreground font-normal">(Connected)</span>
              )}
            </div>
            <div
              className={`text-[12px] mt-0.5 line-clamp-2 break-words ${syncFailed ? 'text-destructive' : 'text-muted-foreground'}`}
            >
              {syncMessage(driveStatus)}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {driveStatus.isConnected ? (
            <>
              {driveStatus.isSyncing ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                  <svg className="w-3 h-3 animate-spin" viewBox="0 0 24 24" fill="none">
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="3"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
                    />
                  </svg>
                  Syncing...
                </span>
              ) : syncFailed ? null : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  <svg className="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor">
                    <path
                      fillRule="evenodd"
                      d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                      clipRule="evenodd"
                    />
                  </svg>
                  Synced
                </span>
              )}
              {needsReconnect ? (
                <Button variant="outline" size="sm" onClick={onDriveConnect}>
                  Reconnect
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onDriveSyncNow}
                  disabled={driveStatus.isSyncing}
                >
                  Sync now
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={onDriveDisconnect}
                className="text-apple-red hover:bg-apple-red/10 hover:text-apple-red text-[12px] cursor-pointer"
              >
                Disconnect
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={onDriveConnect}
              className="text-[12px] cursor-pointer"
              aria-label="Connect Google Drive"
            >
              Connect to Google Drive
            </Button>
          )}
        </div>
      </div>

      {driveStatus.isConnected && !needsReconnect && (
        <div className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-60">
            <div className="text-[14px] font-medium text-foreground">Automatic backup</div>
            <div
              role={backupFailed ? 'alert' : undefined}
              className={`text-[12px] mt-0.5 line-clamp-2 break-words ${backupFailed ? 'text-destructive' : 'text-muted-foreground'}`}
            >
              {backupMessage(backup)}
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {backup.needsPermission ? (
              <Button variant="outline" size="sm" onClick={onDriveConnect}>
                Allow backups
              </Button>
            ) : (
              <>
                <Button variant="ghost" size="sm" onClick={onOpenRestore}>
                  Restore…
                </Button>
                <Switch
                  checked={backup.enabled}
                  onCheckedChange={onBackupEnabledChange}
                  aria-label="Back up automatically to Google Drive"
                />
              </>
            )}
          </div>
        </div>
      )}
    </>
  )
}
