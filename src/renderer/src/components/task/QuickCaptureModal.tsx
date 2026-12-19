import type React from 'react'
import { useState, useEffect, useRef, useCallback } from 'react'
import { useDialogA11y } from '../../lib/useDialogA11y'
import { Icon } from '../ui/icon'

export interface QuickCaptureModalProps {
  isOpen: boolean
  onClose: () => void
  onCapture: (title: string) => Promise<void> | void
}

export function QuickCaptureModal({
  isOpen,
  onClose,
  onCapture
}: QuickCaptureModalProps): React.JSX.Element | null {
  const [text, setText] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen)
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen)
    if (isOpen) {
      setText('')
      setIsSaving(false)
    }
  }

  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => {
        inputRef.current?.focus()
      })
    }
  }, [isOpen])

  const dialogRef = useDialogA11y<HTMLDivElement>({
    isOpen,
    onClose,
    closeOnEscape: true
  })

  const handleSubmit = useCallback(
    async (e?: React.FormEvent): Promise<void> => {
      e?.preventDefault()
      const trimmed = text.trim()
      if (!trimmed || isSaving) return

      setIsSaving(true)
      try {
        await onCapture(trimmed)
        onClose()
      } catch (err) {
        console.error('QuickCapture: Failed to capture thought:', err)
      } finally {
        setIsSaving(false)
      }
    },
    [text, isSaving, onCapture, onClose]
  )

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-[10001] flex items-center justify-center bg-black/55 backdrop-blur-[2px] animate-in fade-in duration-100"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Fast Stray Thought Capture"
        tabIndex={-1}
        className="w-[520px] max-w-[94vw] rounded-2xl border border-border/80 bg-popover/95 p-4 shadow-apple-popover focus-visible:outline-none backdrop-blur-md"
        onClick={(e) => e.stopPropagation()}
      >
        <form onSubmit={handleSubmit} className="space-y-2.5">
          <div className="flex items-center gap-2.5 px-1 pt-0.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-stage-focus/15 text-stage-focus dark:bg-apple-green/20 dark:text-apple-green">
              <Icon name="sparkles" size={15} />
            </div>
            <span className="text-[12px] font-semibold text-foreground/90 tracking-tight">
              Residue Drain (Stray Thought Capture)
            </span>
            <span className="ml-auto text-[11px] text-muted-foreground/80">
              Saves straight to Planned
            </span>
          </div>

          <div className="relative">
            <input
              ref={inputRef}
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="e.g., pay electric bill, send invoice, fix typo in docs..."
              className="w-full rounded-xl border border-border/70 bg-card px-4 py-3 text-[14px] text-foreground placeholder:text-muted-foreground/50 shadow-xs focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring transition-colors"
              autoComplete="off"
              disabled={isSaving}
            />
          </div>

          <div className="flex items-center justify-between px-1 text-[11.5px] text-muted-foreground">
            <span>
              Press{' '}
              <kbd className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">Enter</kbd> to
              save
            </span>
            <span>
              <kbd className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">Esc</kbd> to
              dismiss
            </span>
          </div>
        </form>
      </div>
    </div>
  )
}
