import type React from 'react'
import { useEffect, useState } from 'react'
import type { BackupRecoveryCounts, DriveBackupInfo } from '@shared/types/sync'
import { Icon } from '../ui/icon'
import { Dialog, DialogCancel, DialogFooter, DialogHeader, Spinner } from '../ui/dialog'
import { dialogButton } from '../ui/dialogButton'

export interface RestoreBackupModalProps {
  isOpen: boolean
  onClose: () => void
  onRestored: (counts: BackupRecoveryCounts, syncError?: string) => Promise<void>
}

const LABELS: [keyof BackupRecoveryCounts, string, string][] = [
  ['tasks', 'task', 'tasks'],
  ['logs', 'activity log', 'activity logs'],
  ['learningItems', 'learning item', 'learning items'],
  ['horizonGoals', 'horizon goal', 'horizon goals']
]

function formatDate(iso: string): string {
  const date = new Date(iso)
  return isNaN(date.getTime())
    ? 'Unknown date'
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const toMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export function RestoreBackupModal({
  isOpen,
  onClose,
  onRestored
}: RestoreBackupModalProps): React.JSX.Element | null {
  const [backups, setBackups] = useState<DriveBackupInfo[] | null>(null)
  const [selected, setSelected] = useState<DriveBackupInfo | null>(null)
  const [counts, setCounts] = useState<BackupRecoveryCounts | null>(null)
  const [isRestoring, setIsRestoring] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen)
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen)
    if (isOpen) {
      setBackups(null)
      setSelected(null)
      setError(null)
    }
  }

  const [prevSelectedId, setPrevSelectedId] = useState<string | null>(selected?.id ?? null)
  const currentSelectedId = selected?.id ?? null
  if (currentSelectedId !== prevSelectedId) {
    setPrevSelectedId(currentSelectedId)
    if (currentSelectedId) {
      setCounts(null)
      setError(null)
    }
  }

  useEffect(() => {
    if (!isOpen) return
    let active = true
    window.api.sync
      .listBackups()
      .then((res) => {
        if (!active) return
        if (res.success) setBackups(res.backups)
        else setError(res.error)
      })
      .catch((err) => active && setError(toMessage(err)))
    return () => {
      active = false
    }
  }, [isOpen])

  useEffect(() => {
    if (!selected) return
    let active = true
    window.api.sync
      .previewBackup(selected.id)
      .then((res) => {
        if (!active) return
        if (res.success) setCounts(res.counts)
        else setError(res.error)
      })
      .catch((err) => active && setError(toMessage(err)))
    return () => {
      active = false
    }
  }, [selected])

  const handleClose = (): void => {
    if (!isRestoring) onClose()
  }

  const handleRestore = async (): Promise<void> => {
    if (!selected || isRestoring) return
    setIsRestoring(true)
    setError(null)
    try {
      const res = await window.api.sync.recoverBackup(selected.id)
      if (res.success) {
        await onRestored(res.counts, res.syncError)
        onClose()
      } else {
        setError(res.error)
      }
    } catch (err) {
      setError(toMessage(err))
    } finally {
      setIsRestoring(false)
    }
  }

  const items = counts ? LABELS.filter(([key]) => counts[key] > 0) : []

  return (
    <Dialog
      open={isOpen}
      onClose={handleClose}
      dismissible={!isRestoring}
      labelledBy="restore-backup-title"
      describedBy="restore-backup-desc"
      className="max-w-105"
    >
      <DialogHeader
        id="restore-backup-title"
        descriptionId="restore-backup-desc"
        title="Restore from backup"
        description="Brings back items that were deleted or lost since the backup. Anything you have now stays as it is."
      />

      {error && (
        <div
          role="alert"
          className="break-words rounded-lg bg-apple-red/10 px-2.5 py-2 text-[12px] text-apple-red"
        >
          {error}
        </div>
      )}

      {!selected ? (
        <div aria-live="polite">
          {!backups && !error && (
            <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
              <Spinner /> Loading backups…
            </p>
          )}
          {backups?.length === 0 && (
            <p className="text-[12px] text-muted-foreground">There are no backups yet.</p>
          )}
          {backups && backups.length > 0 && (
            <div className="custom-scrollbar max-h-72 divide-y divide-border overflow-y-auto rounded-xl border border-border bg-card">
              {backups.map((backup) => (
                <button
                  key={backup.id}
                  type="button"
                  onClick={() => setSelected(backup)}
                  className="group flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-none"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[13px] font-medium text-foreground">
                      {formatDate(backup.createdAt)}
                    </span>
                    <span className="truncate text-[12px] text-muted-foreground">
                      {backup.deviceName}
                      {backup.isThisDevice && ' (this device)'} · {formatSize(backup.size)}
                    </span>
                  </span>
                  <Icon
                    name="chevronRight"
                    size={14}
                    className="shrink-0 text-muted-foreground/60 transition-colors group-hover:text-foreground"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-card px-3 py-2.5" aria-live="polite">
          <div className="text-[13px] font-medium text-foreground">
            {formatDate(selected.createdAt)}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-[12px] text-muted-foreground">
            {!counts && !error && (
              <>
                <Spinner /> Checking backup…
              </>
            )}
            {counts && items.length === 0 && 'Nothing is missing. You already have every item.'}
            {counts && items.length > 0 && 'Will bring back:'}
          </div>
          {counts && items.length > 0 && (
            <ul className="mt-1.5 flex flex-col gap-0.5 text-[12px] text-foreground">
              {items.map(([key, one, many]) => (
                <li key={key} className="flex items-center gap-2">
                  <span className="h-1 w-1 rounded-full bg-muted-foreground" aria-hidden="true" />
                  <span className="tabular-nums">{counts[key]}</span>{' '}
                  {counts[key] === 1 ? one : many}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <DialogFooter>
        {selected ? (
          <button
            type="button"
            disabled={isRestoring}
            onClick={() => {
              setSelected(null)
              setError(null)
            }}
            className={dialogButton.ghost}
          >
            <Icon name="chevronLeft" size={14} className="-mr-1" />
            <span>Back</span>
          </button>
        ) : (
          <DialogCancel onClick={handleClose} />
        )}
        {selected && (
          <button
            type="button"
            onClick={handleRestore}
            disabled={isRestoring || items.length === 0}
            className={dialogButton.primary}
          >
            {isRestoring && <Spinner />}
            <span>{isRestoring ? 'Restoring…' : 'Restore'}</span>
          </button>
        )}
      </DialogFooter>
    </Dialog>
  )
}
