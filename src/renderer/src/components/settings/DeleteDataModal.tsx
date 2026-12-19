import type React from 'react'
import { useState } from 'react'
import { cn } from '../../lib/utils'
import { Icon } from '../ui/icon'
import { GoogleDriveLogo } from '../ui/GoogleDriveLogo'
import { Dialog, DialogCancel, DialogFooter, DialogHeader, Spinner } from '../ui/dialog'
import { dialogButton } from '../ui/dialogButton'

export interface DeleteDataModalProps {
  isOpen: boolean
  isDeleting: boolean
  isDownloadingDb?: boolean
  isUploadingToDrive?: boolean
  isDriveConnected?: boolean
  onDownloadDatabase?: () => Promise<boolean | void>
  onUploadDatabaseToDrive?: () => Promise<boolean | void>
  onClose: () => void
  onConfirmDelete: (deleteBackups: boolean) => Promise<void>
}

type Step = 1 | 2 | 3

const STEP_ACTION: Record<Step, string> = {
  1: 'Delete my data',
  2: 'I understand, continue',
  3: 'Delete everything'
}

function BackupRow({
  icon,
  label,
  hint,
  busy,
  done,
  doneLabel,
  disabled,
  onClick
}: {
  icon: React.ReactNode
  label: string
  hint: string
  busy: boolean
  done: boolean
  doneLabel: string
  disabled: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface text-muted-foreground">
        {busy ? <Spinner /> : icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[13px] font-medium text-foreground">{label}</span>
        <span className="truncate text-[12px] text-muted-foreground">{hint}</span>
      </span>
      {done && (
        <span className="flex shrink-0 items-center gap-1 text-[12px] font-medium text-apple-green animate-in fade-in">
          <Icon name="check" size={12} strokeWidth={2.4} />
          {doneLabel}
        </span>
      )}
    </button>
  )
}

export function DeleteDataModal({
  isOpen,
  isDeleting,
  isDownloadingDb = false,
  isUploadingToDrive = false,
  isDriveConnected = false,
  onDownloadDatabase,
  onUploadDatabaseToDrive,
  onClose,
  onConfirmDelete
}: DeleteDataModalProps): React.JSX.Element | null {
  const [step, setStep] = useState<Step>(1)
  const [downloadDone, setDownloadDone] = useState(false)
  const [uploadDone, setUploadDone] = useState(false)
  const [deleteBackups, setDeleteBackups] = useState(false)

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen)
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen)
    if (isOpen) {
      setStep(1)
      setDownloadDone(false)
      setUploadDone(false)
      setDeleteBackups(false)
    }
  }

  const handleClose = (): void => {
    if (!isDeleting) onClose()
  }

  const handleDownload = async (): Promise<void> => {
    if (isDownloadingDb || isDeleting || !onDownloadDatabase) return
    try {
      if ((await onDownloadDatabase()) !== false) {
        setDownloadDone(true)
        setTimeout(() => setDownloadDone(false), 3500)
      }
    } catch (err) {
      console.warn('DeleteDataModal: Download database error:', err)
    }
  }

  const handleUpload = async (): Promise<void> => {
    if (isUploadingToDrive || isDeleting || !isDriveConnected || !onUploadDatabaseToDrive) return
    try {
      if ((await onUploadDatabaseToDrive()) === true) {
        setUploadDone(true)
        setTimeout(() => setUploadDone(false), 3500)
      }
    } catch (err) {
      console.warn('DeleteDataModal: Upload database error:', err)
    }
  }

  const handleAction = (): void => {
    if (step === 3) void onConfirmDelete(deleteBackups)
    else setStep((step + 1) as Step)
  }

  const backupsNote = deleteBackups
    ? 'Your Google Drive backups are deleted too.'
    : 'Backups in your “era Backups” folder are kept.'

  return (
    <Dialog
      open={isOpen}
      onClose={handleClose}
      dismissible={!isDeleting}
      role="alertdialog"
      labelledBy="delete-data-modal-title"
      describedBy="delete-data-modal-desc"
      className="max-w-105"
    >
      <DialogHeader
        id="delete-data-modal-title"
        descriptionId="delete-data-modal-desc"
        icon="trash"
        tone="danger"
        title="Delete all data"
        aside={
          <span
            className="flex shrink-0 items-center gap-1"
            aria-label={`Step ${step} of 3`}
            role="img"
          >
            {[1, 2, 3].map((n) => (
              <span
                key={n}
                className={cn(
                  'h-1 w-4 rounded-full transition-colors duration-200',
                  step >= n ? 'bg-apple-red' : 'bg-border'
                )}
              />
            ))}
          </span>
        }
        description={
          step === 1 ? (
            'Removes every session, task, daily goal and setting on this device, and your Google Drive sync data.'
          ) : step === 2 ? (
            <span className="text-apple-red">
              This can&apos;t be undone. Everything is wiped from this device and from Drive sync
              storage. {backupsNote}
            </span>
          ) : (
            <span className="font-medium text-apple-red">
              Last check. Deleting now removes all local and cloud data for good.
            </span>
          )
        }
      />

      <div className="flex flex-col gap-2">
        <div className="text-[12px] font-medium text-muted-foreground">Back up first</div>
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          <BackupRow
            icon={<Icon name="download" size={14} />}
            label="Download a copy"
            hint={isDownloadingDb ? 'Saving…' : 'Save the database file (.db) to this computer'}
            busy={isDownloadingDb}
            done={downloadDone}
            doneLabel="Saved"
            disabled={isDownloadingDb || isDeleting}
            onClick={handleDownload}
          />
          <BackupRow
            icon={<GoogleDriveLogo size={14} />}
            label="Upload to Google Drive"
            hint={
              isUploadingToDrive
                ? 'Uploading…'
                : isDriveConnected
                  ? 'Save a backup snapshot to Drive'
                  : 'Connect Google Drive in Settings first'
            }
            busy={isUploadingToDrive}
            done={uploadDone}
            doneLabel="Uploaded"
            disabled={isUploadingToDrive || isDeleting || !isDriveConnected}
            onClick={handleUpload}
          />
        </div>
      </div>

      {isDriveConnected && (
        <label className="flex cursor-pointer items-center gap-2 text-[12px] text-foreground">
          <input
            type="checkbox"
            checked={deleteBackups}
            disabled={isDeleting}
            onChange={(e) => setDeleteBackups(e.target.checked)}
            className="h-3.5 w-3.5 cursor-pointer accent-apple-red"
          />
          Also delete my Google Drive backups
        </label>
      )}

      <DialogFooter>
        <DialogCancel onClick={handleClose} disabled={isDeleting}>
          {step === 3 ? 'Keep my data' : 'Cancel'}
        </DialogCancel>
        <button
          type="button"
          onClick={handleAction}
          disabled={isDeleting}
          className={step === 3 ? dialogButton.danger : dialogButton.dangerSoft}
        >
          {isDeleting && <Spinner />}
          <span>{isDeleting ? 'Deleting…' : STEP_ACTION[step]}</span>
        </button>
      </DialogFooter>
    </Dialog>
  )
}
