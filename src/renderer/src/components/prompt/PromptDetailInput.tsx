import type React from 'react'
import { useMemo } from 'react'
import { type PromptOption } from './types'
import { cn } from '../../lib/utils'
import { getGroupTheme, getPreferredGroupColor } from '../../lib/groupTheme'
import { Icon } from '../ui/icon'
import { Kbd } from '../ui/kbd'
import { SaveError, ghostButtonClass, primaryButtonClass } from './PromptChrome'

export interface PromptDetailInputProps {
  currentOption?: PromptOption
  note: string
  setNote: (note: string) => void
  validationError: string | null
  setValidationError: (err: string | null) => void
  status: 'idle' | 'saving' | 'error'
  detailInputRef: React.RefObject<HTMLInputElement | null>
  onBack: () => void
  onSubmit: () => void
}

function SelectedOption({ option }: { option?: PromptOption }): React.JSX.Element | null {
  if (option?.type === 'goal') {
    const { goal } = option
    const theme = goal.groupTag
      ? getGroupTheme(goal.groupColor || getPreferredGroupColor(goal.groupTag))
      : null
    return (
      <>
        <span
          className={cn('h-2 w-2 shrink-0 rounded-full', theme ? theme.dotClass : 'bg-apple-green')}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate font-medium">{goal.title}</span>
        {goal.groupTag && (
          <span className="max-w-[110px] shrink-0 truncate text-[11px] text-muted-foreground">
            {goal.groupTag}
          </span>
        )}
      </>
    )
  }
  if (option?.type === 'other') {
    return (
      <>
        <Icon name="edit" size={14} className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-medium">Something else</span>
      </>
    )
  }
  if (option?.type === 'break') {
    return (
      <>
        <Icon name="coffee" size={14} className="shrink-0 text-apple-red" />
        <span className="min-w-0 flex-1 truncate font-medium">Break</span>
      </>
    )
  }
  return null
}

export function PromptDetailInput({
  currentOption,
  note,
  setNote,
  validationError,
  setValidationError,
  status,
  detailInputRef,
  onBack,
  onSubmit
}: PromptDetailInputProps): React.JSX.Element {
  const isDetailRequired = currentOption?.type === 'other'
  const isSaving = status === 'saving'

  const placeholderText = useMemo(() => {
    if (currentOption?.type === 'goal') return `What did you do on "${currentOption.goal.title}"?`
    return 'Describe what you worked on'
  }, [currentOption])

  return (
    <>
      <div className="flex flex-col gap-1">
        <h3 className="text-[17px] font-semibold tracking-[-0.022em] text-foreground">
          {isDetailRequired ? 'What was it?' : 'Add a note'}
        </h3>
        <p className="text-[12px] text-muted-foreground">
          {isDetailRequired
            ? 'A few words so you recognize it on your timeline.'
            : 'Optional. Leave it empty and save.'}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <div
          className={cn(
            'overflow-hidden rounded-xl border bg-card transition-[border-color,box-shadow]',
            validationError
              ? 'border-apple-red/70 ring-2 ring-apple-red/20'
              : 'border-input focus-within:border-accent/70 focus-within:ring-2 focus-within:ring-accent/25'
          )}
        >
          <div className="flex h-8 items-center gap-2 border-b border-border/70 bg-surface/60 px-3 text-[12px] text-foreground">
            <SelectedOption option={currentOption} />
          </div>
          <input
            ref={detailInputRef}
            type="text"
            value={note}
            onChange={(e) => {
              setNote(e.target.value)
              if (validationError) setValidationError(null)
            }}
            placeholder={placeholderText}
            disabled={isSaving}
            aria-invalid={!!validationError}
            aria-required={isDetailRequired}
            className="h-11 w-full select-text bg-transparent px-3 text-[14px] text-foreground outline-none placeholder:text-muted-foreground/80 disabled:opacity-50"
          />
        </div>
        {validationError && (
          <div role="alert" className="px-0.5 text-[12px] text-apple-red">
            {validationError}
          </div>
        )}
      </div>

      {status === 'error' && <SaveError />}

      <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
        <button type="button" disabled={isSaving} onClick={onBack} className={ghostButtonClass}>
          <Icon name="chevronLeft" size={14} className="-mr-1" />
          <span>Back</span>
          <Kbd>Esc</Kbd>
        </button>

        <button type="button" onClick={onSubmit} disabled={isSaving} className={primaryButtonClass}>
          <span>{isSaving ? 'Saving…' : 'Save'}</span>
          <Kbd>↵</Kbd>
        </button>
      </div>
    </>
  )
}
