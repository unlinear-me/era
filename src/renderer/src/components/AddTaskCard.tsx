import type React from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { type GoalType } from '@shared/types/task'
import {
  getGroupTheme,
  getPreferredGroupColor,
  getRandomUnusedColor,
  getSavedGroupColors,
  saveGroupColor
} from '../lib/groupTheme'
import type { TaskEditData } from '../lib/taskEdit'
import { cn, formatDeadlineBadge } from '../lib/utils'
import { DueDatePopover } from './task/DueDatePopover'
import { GroupPopover } from './task/GroupPopover'
import { Button } from './ui/button'
import { Icon, type IconName } from './ui/icon'

export interface AddTaskCardProps {
  onAdd: (data: TaskEditData) => Promise<void>
  initialData?: Partial<TaskEditData>
  existingGroups?: { tag: string; color?: string }[]
  mode?: 'create' | 'edit'
  submitLabel?: string
  onCancel?: () => void
  isExpanded?: boolean
  onToggleExpand?: (expanded: boolean) => void
  triggerFocus?: number
  /** Stay open and empty after adding, ready for the next task. */
  keepOpen?: boolean
  /** For places that provide their own way out, such as onboarding. */
  hideCancel?: boolean
}

interface FormValues {
  title: string
  note: string
  dueDate: string | null
  dueTime: string | null
  groupTag: string
  groupColor: string
  isLearning: boolean
  badVersion: string
  worstVersion: string
}

const EMPTY_GROUPS: { tag: string; color?: string }[] = []

const isLearningTag = (tag?: string): boolean => tag?.trim().toLowerCase() === 'learning'

function toFormValues(data?: Partial<TaskEditData>): FormValues {
  const [date, time] = (data?.deadline ?? '').split('T')
  return {
    title: data?.title ?? '',
    note: data?.note ?? '',
    dueDate: date || null,
    dueTime: time?.slice(0, 5) || null,
    groupTag: data?.groupTag ?? '',
    groupColor:
      data?.groupColor ||
      (data?.groupTag
        ? getPreferredGroupColor(data.groupTag)
        : getRandomUnusedColor(Object.values(getSavedGroupColors()))),
    isLearning: data?.goalType === 'learning' || isLearningTag(data?.groupTag),
    badVersion: data?.badVersion ?? '',
    worstVersion: data?.worstVersion ?? ''
  }
}

function hasChanges(a: FormValues, b: FormValues): boolean {
  return (
    a.title.trim() !== b.title.trim() ||
    a.note.trim() !== b.note.trim() ||
    a.dueDate !== b.dueDate ||
    a.dueTime !== b.dueTime ||
    a.groupTag.trim() !== b.groupTag.trim() ||
    a.isLearning !== b.isLearning ||
    a.badVersion.trim() !== b.badVersion.trim() ||
    a.worstVersion.trim() !== b.worstVersion.trim()
  )
}

interface PropertyButtonProps {
  icon: IconName
  dotClass?: string
  label: string
  isSet: boolean
  isOpen?: boolean
  title: string
  onClick: () => void
  onClear?: () => void
  clearLabel?: string
  buttonRef?: React.Ref<HTMLButtonElement>
  pressed?: boolean
}

/** Shows a property's value once it has one, with a button to clear it. */
function PropertyButton({
  icon,
  dotClass,
  label,
  isSet,
  isOpen,
  title,
  onClick,
  onClear,
  clearLabel,
  buttonRef,
  pressed
}: PropertyButtonProps): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex h-8 min-w-0 items-center rounded-lg text-[13px] transition-colors hover:bg-secondary',
        isSet || isOpen ? 'bg-secondary text-foreground' : 'text-muted-foreground'
      )}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={onClick}
        title={title}
        aria-haspopup={isOpen === undefined ? undefined : 'dialog'}
        aria-expanded={isOpen}
        aria-pressed={pressed}
        className={cn(
          'flex h-8 min-w-0 cursor-pointer items-center gap-1.5 rounded-lg pl-2',
          onClear ? 'pr-1' : 'pr-2'
        )}
      >
        {dotClass ? (
          <span className={cn('mx-0.5 h-2 w-2 shrink-0 rounded-full', dotClass)} />
        ) : (
          <Icon name={icon} size={15} className="shrink-0" />
        )}
        <span className="max-w-44 truncate">{label}</span>
      </button>
      {onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label={clearLabel}
          title={clearLabel}
          className="mr-1 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
        >
          <Icon name="close" size={12} strokeWidth={2.2} />
        </button>
      )}
    </span>
  )
}

export function AddTaskCard({
  onAdd,
  initialData,
  existingGroups = EMPTY_GROUPS,
  mode = 'create',
  submitLabel,
  onCancel,
  isExpanded = false,
  onToggleExpand,
  triggerFocus,
  keepOpen = false,
  hideCancel = false
}: AddTaskCardProps): React.JSX.Element | null {
  const [expanded, setExpanded] = useState(isExpanded)
  // Read once: a list refresh passes a new object and must not undo what is being typed
  const [initial, setInitial] = useState(() => toFormValues(initialData))
  const [values, setValues] = useState(initial)
  const [popover, setPopover] = useState<'due' | 'group' | null>(null)
  const [showTiers, setShowTiers] = useState(() =>
    Boolean(initialData?.badVersion?.trim() || initialData?.worstVersion?.trim())
  )
  const [isConfirmingDiscard, setIsConfirmingDiscard] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)

  const cardRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const dueRef = useRef<HTMLButtonElement>(null)
  const groupRef = useRef<HTMLButtonElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  const isDirty = hasChanges(values, initial)

  const update = useCallback((patch: Partial<FormValues>): void => {
    setValues((v) => ({ ...v, ...patch }))
    setIsConfirmingDiscard(false)
  }, [])

  const [prevIsExpanded, setPrevIsExpanded] = useState(isExpanded)
  if (isExpanded !== prevIsExpanded) {
    setPrevIsExpanded(isExpanded)
    setExpanded(isExpanded)
  }

  const [prevTriggerFocus, setPrevTriggerFocus] = useState(triggerFocus)
  if (triggerFocus !== prevTriggerFocus) {
    setPrevTriggerFocus(triggerFocus)
    if (triggerFocus && triggerFocus > 0) setExpanded(true)
  }

  // A frame later, so it wins over focus being restored by whatever opened the form
  useEffect(() => {
    if (!expanded) return
    const timer = setTimeout(() => {
      titleRef.current?.focus()
      if (mode === 'edit') titleRef.current?.select()
    }, 50)
    return () => clearTimeout(timer)
  }, [expanded, mode, triggerFocus])

  useEffect(() => {
    if (!isConfirmingDiscard) return
    const timer = setTimeout(() => setIsConfirmingDiscard(false), 4000)
    return () => clearTimeout(timer)
  }, [isConfirmingDiscard])

  // A form that stays open gets out of the way once it is empty and no longer in use. Not before the
  // click is over: closing moves what is below, so the click would miss its target
  useEffect(() => {
    if (!keepOpen || hideCancel || !expanded || isDirty) return
    const handleClick = (e: MouseEvent): void => {
      const target = e.target as Element
      if (cardRef.current?.contains(target) || target.closest('[data-portal]')) return
      onCancel?.()
    }
    document.addEventListener('click', handleClick, true)
    return () => document.removeEventListener('click', handleClick, true)
  }, [keepOpen, hideCancel, expanded, isDirty, onCancel])

  const close = (): void => {
    setPopover(null)
    setIsConfirmingDiscard(false)
    if (mode === 'create') {
      const empty = toFormValues(initialData)
      setInitial(empty)
      setValues(empty)
      setExpanded(false)
      onToggleExpand?.(false)
    }
    onCancel?.()
  }

  const handleCancel = (): void => {
    if (isDirty && !isConfirmingDiscard) setIsConfirmingDiscard(true)
    else close()
  }

  const deadline = values.dueDate
    ? values.dueTime
      ? `${values.dueDate}T${values.dueTime}:00`
      : values.dueDate
    : undefined
  const groupTag = values.groupTag.trim()
  const groupColor = groupTag ? values.groupColor : ''
  const isLearning = values.isLearning || isLearningTag(groupTag)

  const handleSubmit = async (e?: React.FormEvent): Promise<void> => {
    e?.preventDefault()
    const title = values.title.trim()
    if (!title || isSaving) return
    if (groupTag) saveGroupColor(groupTag, groupColor)

    const goalType: GoalType = isLearning ? 'learning' : 'work'
    setPopover(null)
    setIsSaving(true)
    setSaveFailed(false)
    try {
      await onAdd({
        title,
        note: values.note.trim() || undefined,
        deadline,
        groupTag: groupTag || undefined,
        groupColor: groupTag ? groupColor : undefined,
        goalType,
        badVersion: values.badVersion.trim() || undefined,
        worstVersion: values.worstVersion.trim() || undefined
      })
    } catch (err) {
      console.error('AddTaskCard: failed to save task:', err)
      setSaveFailed(true)
      return
    } finally {
      setIsSaving(false)
    }

    if (mode === 'create' && keepOpen) {
      const empty = toFormValues()
      setInitial(empty)
      setValues(empty)
      setShowTiers(false)
      titleRef.current?.focus()
    } else {
      close()
    }
  }

  const openPopover = (which: 'due' | 'group'): void => {
    if (popover === which) return closePopover()
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setPopover(which)
  }

  /** Back to where the user was: the title for a shortcut, the button for a click or Enter. */
  const closePopover = (reason?: 'escape' | 'outside'): void => {
    setPopover(null)
    if (reason === 'outside') return
    const target = returnFocusRef.current
    setTimeout(() => (target?.isConnected ? target : titleRef.current)?.focus())
  }

  const toggleLearning = (): void => {
    const next = !isLearning
    update({
      isLearning: next,
      groupTag: !next && isLearningTag(values.groupTag) ? '' : values.groupTag
    })
  }

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (!hideCancel) handleCancel()
      return
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
    const actions: Record<string, () => void> = {
      enter: () => void handleSubmit(),
      d: () => openPopover('due'),
      g: () => openPopover('group'),
      l: toggleLearning
    }
    const action = actions[e.key.toLowerCase()]
    if (!action) return
    e.preventDefault()
    e.stopPropagation()
    action()
  }

  if (!expanded) return null

  return (
    <div
      ref={cardRef}
      onKeyDown={handleKeyDown}
      className="rounded-xl border border-input bg-card px-3.5 pt-3.5 pb-3 text-left transition-colors focus-within:border-muted-foreground"
    >
      <form noValidate onSubmit={handleSubmit}>
        <input
          ref={titleRef}
          value={values.title}
          onChange={(e) => update({ title: e.target.value })}
          placeholder={mode === 'edit' ? 'Task title' : 'What do you want to do?'}
          aria-label="Task title"
          className="w-full bg-transparent text-[15px] font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground"
        />
        <textarea
          value={values.note}
          onChange={(e) => update({ note: e.target.value })}
          placeholder="Add a description"
          aria-label="Description"
          rows={1}
          className="custom-scrollbar mt-1.5 block max-h-40 w-full resize-none bg-transparent text-[14px] leading-relaxed text-foreground outline-none field-sizing-content placeholder:text-muted-foreground"
        />

        {showTiers && (
          <div className="mt-2.5 grid gap-2 rounded-lg border border-border/60 bg-surface/50 p-2.5 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground">Bad day version</span>
              <input
                type="text"
                value={values.badVersion}
                onChange={(e) => update({ badVersion: e.target.value })}
                placeholder="e.g., 10 min home workout"
                className="w-full rounded-md border border-input bg-card px-2.5 py-1.5 text-[13px] text-foreground outline-none placeholder:text-muted-foreground/70 focus:border-ring"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground">
                Worst day version
              </span>
              <input
                type="text"
                value={values.worstVersion}
                onChange={(e) => update({ worstVersion: e.target.value })}
                placeholder="e.g., 2 min stretch or put on shoes"
                className="w-full rounded-md border border-input bg-card px-2.5 py-1.5 text-[13px] text-foreground outline-none placeholder:text-muted-foreground/70 focus:border-ring"
              />
            </label>
          </div>
        )}

        {saveFailed && (
          <p role="alert" className="mt-2 text-[13px] text-destructive">
            The task was not saved. Try again.
          </p>
        )}

        {isConfirmingDiscard && (
          <p role="status" className="mt-2 text-[13px] text-muted-foreground">
            Press Esc again to discard your changes.
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="-ml-2 flex min-w-0 flex-wrap items-center gap-1">
            <PropertyButton
              buttonRef={dueRef}
              icon="calendar"
              label={deadline ? formatDeadlineBadge(deadline) : 'Due date'}
              isSet={Boolean(deadline)}
              isOpen={popover === 'due'}
              title="Due date (Ctrl+D)"
              onClick={() => openPopover('due')}
              onClear={
                values.dueDate
                  ? () => {
                      update({ dueDate: null, dueTime: null })
                      dueRef.current?.focus()
                    }
                  : undefined
              }
              clearLabel="Clear due date"
            />
            <PropertyButton
              buttonRef={groupRef}
              icon="tag"
              dotClass={groupTag ? getGroupTheme(groupColor).dotClass : undefined}
              label={groupTag || 'Group'}
              isSet={Boolean(groupTag)}
              isOpen={popover === 'group'}
              title="Group (Ctrl+G)"
              onClick={() => openPopover('group')}
              onClear={
                values.groupTag
                  ? () => {
                      update({ groupTag: '' })
                      groupRef.current?.focus()
                    }
                  : undefined
              }
              clearLabel="Clear group"
            />
            <PropertyButton
              icon="learning"
              label="Learning"
              isSet={isLearning}
              pressed={isLearning}
              title="Revise on day 1, 7 and 30 after finishing (Ctrl+L)"
              onClick={toggleLearning}
            />
            <PropertyButton
              icon="horizons"
              label="3 versions"
              isSet={Boolean(values.badVersion.trim() || values.worstVersion.trim())}
              pressed={showTiers}
              title="Add Bad day and Worst day fallback versions (avoid All-or-Nothing quitting)"
              onClick={() => setShowTiers((v) => !v)}
            />
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-2">
            {!hideCancel && (
              <Button
                type="button"
                size="sm"
                variant={isConfirmingDiscard ? 'destructive' : 'ghost'}
                onClick={handleCancel}
                className="text-[13px]"
              >
                {isConfirmingDiscard ? 'Discard' : 'Cancel'}
              </Button>
            )}
            <Button
              type="submit"
              size="sm"
              disabled={!values.title.trim() || isSaving}
              className="text-[13px]"
            >
              {submitLabel || (mode === 'edit' ? 'Save' : 'Add task')}
            </Button>
          </div>
        </div>
      </form>

      {popover === 'due' && (
        <DueDatePopover
          anchorRef={dueRef}
          date={values.dueDate}
          time={values.dueTime}
          onCommit={(date, time) => {
            update({ dueDate: date, dueTime: date ? time : null })
            closePopover()
          }}
          onDismiss={closePopover}
        />
      )}
      {popover === 'group' && (
        <GroupPopover
          anchorRef={groupRef}
          groupTag={groupTag}
          existingGroups={existingGroups}
          onCommit={(tag, color) => {
            update({ groupTag: tag, ...(tag && { groupColor: color }) })
            closePopover()
          }}
          onDismiss={closePopover}
        />
      )}
    </div>
  )
}
