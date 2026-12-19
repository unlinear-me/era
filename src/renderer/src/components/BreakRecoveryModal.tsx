import type React from 'react'
import { useEffect, useRef } from 'react'
import { type BreakNudgePayload } from '@shared/types/session'
import { type Task } from '@shared/types/task'
import { useDialogA11y } from '../lib/useDialogA11y'
import { useFocusSessionActions, useFocusSessionState } from '../context/FocusSessionContext'
import { formatMinutes } from '../lib/utils'
import { Button } from './ui/button'
import { Icon } from './ui/icon'

export interface BreakRecoveryModalProps {
  nudge: BreakNudgePayload | null
  nextGoal?: Task
  onClose: () => void
  onOpenPlanner?: () => void
}

const SHORT_SESSION_MINUTES = 5

export function BreakRecoveryModal({
  nudge,
  onClose
}: BreakRecoveryModalProps): React.JSX.Element | null {
  const { isActive, isPaused, isBreak } = useFocusSessionState()
  const { startFocus, togglePause } = useFocusSessionActions()
  const initialFocusRef = useRef<HTMLButtonElement | null>(null)
  const dialogRef = useDialogA11y<HTMLDivElement>({
    isOpen: Boolean(nudge),
    onClose,
    initialFocusRef
  })

  // The break can also be ended elsewhere, such as from the widget
  const isFocusing = isActive && !isPaused && !isBreak
  useEffect(() => {
    if (isFocusing) onClose()
  }, [isFocusing, onClose])

  if (!nudge) return null

  const hasPausedSession = isActive && isPaused && !isBreak

  const start = (minutes?: number): void => {
    onClose()
    startFocus(null, minutes).catch((err) =>
      console.error('BreakRecoveryModal: failed to start focus:', err)
    )
  }

  const resume = (): void => {
    onClose()
    togglePause()
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="break-nudge-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-in fade-in duration-200"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="apple-glass w-full max-w-sm rounded-xl p-6 text-foreground outline-none"
      >
        <div className="text-[13px] font-medium text-apple-red">
          {formatMinutes(nudge.breakMinutes)} on break
        </div>
        <h2 id="break-nudge-title" className="mt-1 text-[20px] font-semibold tracking-[-0.02em]">
          {nudge.title}
        </h2>
        <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{nudge.body}</p>

        <div className="mt-5 flex flex-col gap-2">
          <Button
            ref={initialFocusRef}
            onClick={hasPausedSession ? resume : () => start()}
            className="w-full"
          >
            <Icon name="play" />
            {hasPausedSession ? 'Resume session' : 'Start focusing'}
          </Button>
          {!hasPausedSession && (
            <Button
              variant="outline"
              onClick={() => start(SHORT_SESSION_MINUTES)}
              className="w-full"
            >
              Start with just {SHORT_SESSION_MINUTES} minutes
            </Button>
          )}
          <Button variant="ghost" onClick={onClose} className="w-full">
            Not now
          </Button>
        </div>
      </div>
    </div>
  )
}
