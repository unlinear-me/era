import type React from 'react'
import { useId } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../../lib/utils'
import { useDialogA11y } from '../../lib/useDialogA11y'
import { Icon, type IconName } from './icon'
import { Kbd } from './kbd'
import { dialogButton } from './dialogButton'

export function Spinner({ className }: { className?: string }): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block h-3 w-3 shrink-0 animate-spin rounded-full border-[1.5px] border-current border-t-transparent',
        className
      )}
    />
  )
}

interface DialogProps {
  open: boolean
  onClose: () => void
  /** False while work is in flight: Esc and backdrop clicks do nothing. */
  dismissible?: boolean
  role?: 'dialog' | 'alertdialog'
  labelledBy?: string
  describedBy?: string
  initialFocusRef?: React.RefObject<HTMLElement | null>
  className?: string
  children: React.ReactNode
}

/** Backdrop, panel and focus handling shared by every modal in the main window. */
export function Dialog({
  open,
  onClose,
  dismissible = true,
  role = 'dialog',
  labelledBy,
  describedBy,
  initialFocusRef,
  className,
  children
}: DialogProps): React.JSX.Element | null {
  const panelRef = useDialogA11y<HTMLDivElement>({
    isOpen: open,
    onClose,
    initialFocusRef,
    closeOnEscape: dismissible
  })

  if (!open) return null

  return createPortal(
    <div
      className="fixed inset-0 z-[10010] flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px] animate-in fade-in duration-150"
      onClick={(e) => {
        e.stopPropagation()
        if (dismissible) onClose()
      }}
    >
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'flex max-h-full w-full max-w-95 flex-col gap-4 overflow-y-auto rounded-2xl border border-border bg-popover p-5 text-foreground shadow-apple-popover outline-none animate-in fade-in zoom-in-[0.98] duration-150',
          className
        )}
      >
        {children}
      </div>
    </div>,
    document.body
  )
}

export type DialogTone = 'neutral' | 'danger'

export function DialogHeader({
  id,
  descriptionId,
  icon,
  tone = 'neutral',
  title,
  description,
  aside
}: {
  id?: string
  descriptionId?: string
  icon?: IconName
  tone?: DialogTone
  title: React.ReactNode
  description?: React.ReactNode
  aside?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex items-start gap-3">
      {icon && (
        <span
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
            tone === 'danger'
              ? 'bg-apple-red/10 text-apple-red'
              : 'bg-surface text-muted-foreground'
          )}
        >
          <Icon name={icon} size={16} />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center justify-between gap-3">
          <h3 id={id} className="text-[17px] font-semibold tracking-[-0.022em] text-foreground">
            {title}
          </h3>
          {aside}
        </div>
        {description && (
          <div id={descriptionId} className="text-[12px] leading-relaxed text-muted-foreground">
            {description}
          </div>
        )}
      </div>
    </div>
  )
}

export function DialogFooter({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
      {children}
    </div>
  )
}

export function DialogCancel({
  onClick,
  disabled,
  children = 'Cancel'
}: {
  onClick: () => void
  disabled?: boolean
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={dialogButton.ghost}>
      <span>{children}</span>
      <Kbd>Esc</Kbd>
    </button>
  )
}

interface ConfirmDialogProps {
  open: boolean
  onCancel: () => void
  onConfirm: () => void
  title: React.ReactNode
  description?: React.ReactNode
  confirmLabel: string
  busy?: boolean
  busyLabel?: string
  tone?: DialogTone
  icon?: IconName
}

/** A yes/no question. Focus starts on Cancel so Enter never destroys anything by accident. */
export function ConfirmDialog({
  open,
  onCancel,
  onConfirm,
  title,
  description,
  confirmLabel,
  busy = false,
  busyLabel,
  tone = 'danger',
  icon = tone === 'danger' ? 'trash' : undefined
}: ConfirmDialogProps): React.JSX.Element {
  const titleId = useId()
  const descId = useId()
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      dismissible={!busy}
      role="alertdialog"
      labelledBy={titleId}
      describedBy={description ? descId : undefined}
    >
      <DialogHeader
        id={titleId}
        descriptionId={descId}
        icon={icon}
        tone={tone}
        title={title}
        description={description}
      />
      <DialogFooter>
        <DialogCancel onClick={onCancel} disabled={busy} />
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className={tone === 'danger' ? dialogButton.danger : dialogButton.primary}
        >
          {busy && <Spinner />}
          <span>{busy && busyLabel ? busyLabel : confirmLabel}</span>
        </button>
      </DialogFooter>
    </Dialog>
  )
}
