import { useState, useEffect, useCallback } from 'react'
import { type BackupRecoveryCounts, type DriveStatus } from '@shared/types/sync'
import { useToast } from '@/lib/useToast'

export interface UseDriveSettingsOptions {
  onSyncComplete: () => Promise<void>
}

export interface UseDriveSettingsResult {
  driveStatus: DriveStatus
  loadDriveStatus: () => Promise<void>
  isDownloadingDb: boolean
  isUploadingToDrive: boolean
  handleDriveConnect: () => Promise<void>
  handleDriveDisconnect: () => Promise<void>
  handleDriveSyncNow: () => Promise<void>
  handleBackupEnabledChange: (enabled: boolean) => Promise<void>
  handleDownloadDatabase: () => Promise<boolean>
  handleUploadDatabaseToDrive: () => Promise<boolean>
  handleRestored: (counts: BackupRecoveryCounts, syncError?: string) => Promise<void>
}

export function useDriveSettings({
  onSyncComplete
}: UseDriveSettingsOptions): UseDriveSettingsResult {
  const toast = useToast()

  const [driveStatus, setDriveStatus] = useState<DriveStatus>({
    isConnected: false,
    isSyncing: false,
    isConfigured: true,
    needsReconnect: false,
    backup: { enabled: true, needsPermission: false, isRunning: false }
  })
  const [isDownloadingDb, setIsDownloadingDb] = useState(false)
  const [isUploadingToDrive, setIsUploadingToDrive] = useState(false)

  const loadDriveStatus = useCallback(async () => {
    try {
      const status = await window.api.sync.driveStatus()
      if (status) {
        setDriveStatus({
          ...status,
          isConnected: Boolean(status.isConnected),
          isSyncing: Boolean(status.isSyncing),
          isConfigured: status.isConfigured !== false
        })
      }
    } catch (err) {
      console.warn('SettingsPanel: Failed to load Google Drive status:', err)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDriveStatus()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadDriveStatus])

  const isDriveBusy = driveStatus.isSyncing || driveStatus.backup.isRunning
  useEffect(() => {
    if (!driveStatus.isConnected) return
    const timer = setInterval(loadDriveStatus, isDriveBusy ? 1000 : 10000)
    return () => clearInterval(timer)
  }, [driveStatus.isConnected, isDriveBusy, loadDriveStatus])

  const handleDriveConnect = async (): Promise<void> => {
    if (!driveStatus.isConfigured) {
      toast.error('Google Drive credentials are not set to connect.', 'Credentials Not Set')
      return
    }
    try {
      const res = await window.api.sync.driveConnect()
      if (res.success) {
        await loadDriveStatus()
        toast.success('Connected to Google Drive successfully.', 'Account Connected')
        setTimeout(() => {
          void loadDriveStatus()
        }, 1200)
      } else {
        toast.error(res.error || 'Google Drive could not be connected.', 'Connection Failed')
      }
    } catch (err) {
      console.error('SettingsPanel: Google Drive connect error:', err)
      toast.error('Google Drive could not be connected.', 'Connection Failed')
    }
  }

  const handleDriveDisconnect = async (): Promise<void> => {
    await window.api.sync.driveDisconnect()
    await loadDriveStatus()
    toast.info('Disconnected from Google Drive.', 'Account Disconnected')
  }

  const handleDriveSyncNow = async (): Promise<void> => {
    setDriveStatus((s) => ({ ...s, isSyncing: true }))
    try {
      const res = await window.api.sync.driveSyncNow()
      if (res.success) {
        await onSyncComplete()
        toast.success('Activity logs and goals are up to date.', 'Sync Complete')
      } else {
        toast.error(res.error || 'Synchronization failed.', 'Sync Failed')
      }
    } catch (e) {
      console.error('SettingsPanel: Google Drive sync now error:', e)
      toast.error(String(e), 'Sync Error')
    } finally {
      void loadDriveStatus()
    }
  }

  const handleBackupEnabledChange = async (enabled: boolean): Promise<void> => {
    setDriveStatus((s) => ({ ...s, backup: { ...s.backup, enabled } }))
    try {
      await window.api.settings.patch({ cloudBackupEnabled: enabled })
    } catch (err) {
      toast.error(String(err), 'Setting Not Saved')
    } finally {
      void loadDriveStatus()
    }
  }

  const handleDownloadDatabase = useCallback(async (): Promise<boolean> => {
    if (isDownloadingDb) return false
    setIsDownloadingDb(true)
    try {
      const result = await window.api.logs.downloadDatabase()
      if (result && result.canceled) return false
      if (result && result.success) {
        toast.success('SQLite database downloaded successfully.', 'Download Complete')
        return true
      }
      if (result && result.error) {
        toast.error(String(result.error), 'Download Failed')
        return false
      }
      toast.success('SQLite database downloaded.', 'Download Complete')
      return true
    } catch (e) {
      console.error('SettingsPanel: Database download error:', e)
      toast.error(String(e), 'Download Failed')
      return false
    } finally {
      setIsDownloadingDb(false)
    }
  }, [isDownloadingDb, toast])

  const handleUploadDatabaseToDrive = useCallback(async (): Promise<boolean> => {
    if (isUploadingToDrive) return false
    if (!driveStatus.isConnected) {
      toast.error(
        'Google Drive is not connected. Please connect Google Drive first.',
        'Upload Failed'
      )
      return false
    }
    setIsUploadingToDrive(true)
    try {
      const result = await window.api.logs.uploadDatabaseToDrive()
      if (result && result.success) {
        toast.success(
          `Database snapshot uploaded to Google Drive (${result.fileName || 'backup'}).`,
          'Upload Complete'
        )
        return true
      }
      if (result && result.error) {
        toast.error(String(result.error), 'Upload Failed')
        return false
      }
      toast.error('Failed to upload database to Google Drive.', 'Upload Failed')
      return false
    } catch (e) {
      console.error('SettingsPanel: Upload database to Google Drive error:', e)
      toast.error(String(e), 'Upload Failed')
      return false
    } finally {
      setIsUploadingToDrive(false)
      void loadDriveStatus()
    }
  }, [isUploadingToDrive, driveStatus.isConnected, loadDriveStatus, toast])

  const handleRestored = async (
    counts: BackupRecoveryCounts,
    syncError?: string
  ): Promise<void> => {
    const total = Object.values(counts).reduce((sum, n) => sum + n, 0)
    await onSyncComplete()
    await loadDriveStatus()
    toast.success(`${total} item${total === 1 ? '' : 's'} restored.`, 'Restore Complete')
    if (syncError) {
      toast.info(
        'Your other devices will receive the restored items with the next sync.',
        'Sync Pending'
      )
    }
  }

  return {
    driveStatus,
    loadDriveStatus,
    isDownloadingDb,
    isUploadingToDrive,
    handleDriveConnect,
    handleDriveDisconnect,
    handleDriveSyncNow,
    handleBackupEnabledChange,
    handleDownloadDatabase,
    handleUploadDatabaseToDrive,
    handleRestored
  }
}
