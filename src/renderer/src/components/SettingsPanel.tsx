import { lazy, useState, useEffect, useCallback, useRef } from 'react'
import { type ThemeMode } from '@shared/types/settings'
import { PageHeader, PageShell } from './DashboardLayout'
import { useToast } from '../lib/useToast'
import { logger } from '../lib/logger'
import { SettingsGroup } from './settings/SettingsGroup'
import { GeneralSettingsSection } from './settings/GeneralSettingsSection'
import { CloudSyncSection } from './settings/CloudSyncSection'
import { UpdateSettingsSection } from './settings/UpdateSettingsSection'
import { DiagnosticsSection } from './settings/DiagnosticsSection'
import { DeleteDataSection } from './settings/DeleteDataSection'
import { MadLinkSection } from '../features/mad-link/MadLinkSection'
import { StudySection } from '../features/study/StudySection'
import { useSettingsForm } from './settings/useSettingsForm'
import { useDriveSettings } from './settings/useDriveSettings'
import { LazyModal } from './LazyModal'
import { cn } from '../lib/utils'

const DeleteDataModal = lazy(() =>
  import('./settings/DeleteDataModal').then((m) => ({ default: m.DeleteDataModal }))
)

const RestoreBackupModal = lazy(() =>
  import('./settings/RestoreBackupModal').then((m) => ({ default: m.RestoreBackupModal }))
)

interface SettingsPanelProps {
  theme: ThemeMode
  setTheme: (t: ThemeMode, broadcast?: boolean) => void
  onSettingsSaved: () => Promise<void>
  onSyncComplete: () => Promise<void>
  onIntervalChange: (n: number) => void
  onOpenShortcuts?: () => void
}

const SETTINGS_SECTIONS = [
  { id: 'settings-general', label: 'General' },
  { id: 'settings-focus', label: 'Focus' },
  { id: 'settings-learning', label: 'Learning' },
  { id: 'settings-desktop', label: 'Desktop' },
  { id: 'settings-sync', label: 'Sync and backup' },
  { id: 'settings-updates', label: 'Updates' },
  { id: 'settings-support', label: 'Support' },
  { id: 'settings-data', label: 'Data' }
]

export function SettingsPanel({
  theme,
  setTheme,
  onSettingsSaved,
  onSyncComplete,
  onIntervalChange,
  onOpenShortcuts
}: SettingsPanelProps): React.JSX.Element {
  const toast = useToast()

  const [isRestoreModalOpen, setIsRestoreModalOpen] = useState(false)
  const [isDeleteDataModalOpen, setIsDeleteDataModalOpen] = useState(false)
  const [isDeletingData, setIsDeletingData] = useState(false)

  const {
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
  } = useDriveSettings({ onSyncComplete })

  const {
    interval,
    setInterval,
    dailyFocusTarget,
    setDailyFocusTarget,
    recallMinutesPerDay,
    setRecallMinutesPerDay,
    openAtLogin,
    setOpenAtLogin,
    showWidget,
    setShowWidget,
    lastUpdateCheck
  } = useSettingsForm({
    theme,
    setTheme,
    onSettingsSaved,
    onIntervalChange,
    onExternalSync: () => void loadDriveStatus()
  })

  const handleOpenGitHubIssues = useCallback(async () => {
    await logger.openGitHubIssue()
    toast.info(
      'Gmail draft opened & logs folder revealed. You can drag era.log to attach it.',
      'Report Bug'
    )
  }, [toast])

  const handleDeleteData = useCallback(
    async (deleteBackups: boolean) => {
      try {
        setIsDeletingData(true)
        const res = await window.api.settings.deleteAllData({ deleteBackups })
        if (!res?.success) {
          setIsDeletingData(false)
          setIsDeleteDataModalOpen(false)
          toast.error(res?.error || 'Failed to delete data. Please try again.', 'Delete Failed')
          return
        }
        if (res.remotePending) {
          toast.error(
            res.message || 'Some Google Drive data could not be deleted.',
            'Google Drive Not Fully Deleted'
          )
        } else {
          toast.success(res.message || 'All data has been deleted.', 'Data Deleted')
        }
        setIsDeletingData(false)
        setIsDeleteDataModalOpen(false)
        await loadDriveStatus()
        await onSyncComplete()
        await onSettingsSaved()
      } catch (error) {
        console.error('Failed to delete data:', error)
        setIsDeletingData(false)
        setIsDeleteDataModalOpen(false)
        toast.error(
          error instanceof Error
            ? error.message
            : 'An unexpected error occurred while deleting data.',
          'Delete Error'
        )
      }
    },
    [loadDriveStatus, onSyncComplete, onSettingsSaved, toast]
  )

  const pageRef = useRef<HTMLDivElement>(null)
  const [activeSection, setActiveSection] = useState(SETTINGS_SECTIONS[0].id)

  useEffect(() => {
    const page = pageRef.current
    if (!page) return
    const update = (): void => {
      const top = page.getBoundingClientRect().top + 120
      const atBottom = page.scrollTop + page.clientHeight >= page.scrollHeight - 4
      let current = SETTINGS_SECTIONS[0].id
      for (const { id } of SETTINGS_SECTIONS) {
        const el = document.getElementById(id)
        if (el && (atBottom || el.getBoundingClientRect().top <= top)) current = id
      }
      setActiveSection(current)
    }
    page.addEventListener('scroll', update, { passive: true })
    return () => page.removeEventListener('scroll', update)
  }, [])

  return (
    <PageShell ref={pageRef} className="overflow-y-auto custom-scrollbar">
      <PageHeader title="Settings" />
      <div className="flex gap-10">
        <nav
          aria-label="Settings sections"
          className="sticky top-0 hidden w-36 shrink-0 self-start lg:block"
        >
          {SETTINGS_SECTIONS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              onClick={() =>
                document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }
              aria-current={activeSection === id ? 'true' : undefined}
              className={cn(
                '-ml-2.5 flex h-8 w-full cursor-pointer items-center rounded-md px-2.5 text-[14px] transition-colors hover:text-foreground',
                activeSection === id
                  ? 'bg-surface font-medium text-foreground'
                  : 'text-muted-foreground'
              )}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="min-w-0 max-w-180 flex-1 space-y-7 pb-4">
          <GeneralSettingsSection
            theme={theme}
            setTheme={setTheme}
            interval={interval}
            setInterval={setInterval}
            dailyFocusTarget={dailyFocusTarget}
            setDailyFocusTarget={setDailyFocusTarget}
            openAtLogin={openAtLogin}
            setOpenAtLogin={setOpenAtLogin}
            showWidget={showWidget}
            setShowWidget={setShowWidget}
            onOpenShortcuts={onOpenShortcuts}
          />
          <SettingsGroup id="settings-learning" title="Learning & MAD">
            <MadLinkSection
              recallMinutesPerDay={recallMinutesPerDay}
              onRecallMinutesChange={setRecallMinutesPerDay}
              onChanged={onSyncComplete}
            />
            <StudySection />
          </SettingsGroup>
          <SettingsGroup id="settings-sync" title="Sync and backup">
            <CloudSyncSection
              driveStatus={driveStatus}
              onDriveConnect={handleDriveConnect}
              onDriveSyncNow={handleDriveSyncNow}
              onDriveDisconnect={handleDriveDisconnect}
              onBackupEnabledChange={handleBackupEnabledChange}
              onOpenRestore={() => setIsRestoreModalOpen(true)}
            />
          </SettingsGroup>
          <SettingsGroup id="settings-updates" title="Updates" bare>
            <UpdateSettingsSection lastUpdateCheck={lastUpdateCheck} />
          </SettingsGroup>
          <SettingsGroup id="settings-support" title="Support" bare>
            <DiagnosticsSection onOpenGitHubIssues={handleOpenGitHubIssues} />
          </SettingsGroup>
          <SettingsGroup id="settings-data" title="Data" bare>
            <DeleteDataSection onOpenDeleteDataModal={() => setIsDeleteDataModalOpen(true)} />
          </SettingsGroup>
        </div>
      </div>

      <LazyModal isOpen={isRestoreModalOpen}>
        <RestoreBackupModal
          isOpen={isRestoreModalOpen}
          onClose={() => setIsRestoreModalOpen(false)}
          onRestored={handleRestored}
        />
      </LazyModal>

      <LazyModal isOpen={isDeleteDataModalOpen}>
        <DeleteDataModal
          isOpen={isDeleteDataModalOpen}
          isDeleting={isDeletingData}
          isDownloadingDb={isDownloadingDb}
          isUploadingToDrive={isUploadingToDrive}
          isDriveConnected={driveStatus.isConnected}
          onDownloadDatabase={handleDownloadDatabase}
          onUploadDatabaseToDrive={handleUploadDatabaseToDrive}
          onClose={() => setIsDeleteDataModalOpen(false)}
          onConfirmDelete={handleDeleteData}
        />
      </LazyModal>
    </PageShell>
  )
}
