import type React from 'react'
import { useCallback, useRef, useState } from 'react'
import { useDialogA11y } from '../lib/useDialogA11y'
import type { TaskEditData } from '../lib/taskEdit'
import { AddTaskCard } from './AddTaskCard'
import { EraLogo } from './EraLogo'
import { Button } from './ui/button'
import { Icon, type IconName } from './ui/icon'
import { cn } from '../lib/utils'

export interface OnboardingConfig {
  intervalMinutes: number
  dailyTargetMinutes: number
  initialTask?: TaskEditData
}

export interface OnboardingModalProps {
  isOpen: boolean
  onClose: () => void
  defaultIntervalMinutes?: number
  defaultDailyTargetMinutes?: number
  onComplete: (config: OnboardingConfig) => void | Promise<void>
}

const INTERVALS = [
  { value: 25, label: '25 min', hint: 'Short sprints' },
  { value: 45, label: '45 min', hint: 'Balanced' },
  { value: 60, label: '60 min', hint: 'Deep work' }
]

const TARGETS = [
  { value: 120, label: '2 h', hint: 'Light' },
  { value: 240, label: '4 h', hint: 'Half day' },
  { value: 360, label: '6 h', hint: 'Steady' },
  { value: 480, label: '8 h', hint: 'Full day' }
]

const HOW_IT_WORKS: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'planner',
    title: 'Plan your day',
    text: 'List what you want to get done.'
  },
  {
    icon: 'play',
    title: 'Start a task',
    text: 'The timer runs while a task is in progress. With nothing in progress, time counts as a break.'
  },
  {
    icon: 'review',
    title: 'See where time went',
    text: 'Sessions are logged for you and add up in Review.'
  }
]

const STEPS = [
  { title: 'Welcome to era', subtitle: 'Plan your tasks, focus on them, and see your progress.' },
  { title: 'Set your rhythm', subtitle: 'You can change these any time in Settings.' },
  {
    title: 'What will you work on first?',
    subtitle: 'Only a title is needed. The timer starts as soon as you begin.'
  }
]

interface ChoiceGroupProps {
  label: string
  options: { value: number; label: string; hint: string }[]
  value: number
  onChange: (value: number) => void
  columns: string
}

function ChoiceGroup({
  label,
  options,
  value,
  onChange,
  columns
}: ChoiceGroupProps): React.JSX.Element {
  return (
    <fieldset>
      <legend className="mb-2 text-[13px] font-medium text-foreground">{label}</legend>
      <div className={cn('grid gap-2', columns)}>
        {options.map((option) => {
          const isSelected = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onChange(option.value)}
              className={cn(
                'cursor-pointer rounded-lg border px-3 py-2.5 text-left transition-colors',
                isSelected
                  ? 'border-foreground bg-surface ring-1 ring-foreground'
                  : 'border-input hover:bg-surface'
              )}
            >
              <div className="text-[14px] font-medium tabular-nums text-foreground">
                {option.label}
              </div>
              <div className="text-[12px] text-muted-foreground">{option.hint}</div>
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

export function OnboardingModal({
  isOpen,
  onClose,
  defaultIntervalMinutes = 45,
  defaultDailyTargetMinutes = 480,
  onComplete
}: OnboardingModalProps): React.JSX.Element | null {
  const [step, setStep] = useState(0)
  const [intervalMinutes, setIntervalMinutes] = useState(defaultIntervalMinutes)
  const [dailyTargetMinutes, setDailyTargetMinutes] = useState(defaultDailyTargetMinutes)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const primaryRef = useRef<HTMLButtonElement | null>(null)
  const dialogRef = useDialogA11y<HTMLDivElement>({
    isOpen,
    onClose,
    initialFocusRef: primaryRef,
    // On the last step Escape belongs to the task form and its date and group pickers
    closeOnEscape: step < STEPS.length - 1
  })

  const isLastStep = step === STEPS.length - 1
  const finish = useCallback(
    async (initialTask?: TaskEditData) => {
      if (isSubmitting) return
      setIsSubmitting(true)
      try {
        await onComplete({ intervalMinutes, dailyTargetMinutes, initialTask })
      } finally {
        setIsSubmitting(false)
      }
    },
    [isSubmitting, onComplete, intervalMinutes, dailyTargetMinutes]
  )

  if (!isOpen) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-background p-4 animate-in fade-in duration-200"
    >
      <div ref={dialogRef} tabIndex={-1} className="w-full max-w-xl text-foreground outline-none">
        <EraLogo size={44} variant="tile" />
        <h2
          id="onboarding-dialog-title"
          className="mt-6 text-[26px] font-semibold leading-tight tracking-[-0.03em]"
        >
          {STEPS[step].title}
        </h2>
        <p className="mt-1.5 text-[15px] text-muted-foreground">{STEPS[step].subtitle}</p>

        <div>
          <div className="min-h-64 pt-7">
            {step === 0 && (
              <ul className="space-y-5">
                {HOW_IT_WORKS.map((item) => (
                  <li key={item.title} className="flex gap-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
                      <Icon name={item.icon} size={18} />
                    </span>
                    <div>
                      <div className="text-[14px] font-medium">{item.title}</div>
                      <div className="text-[14px] leading-relaxed text-muted-foreground">
                        {item.text}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {step === 1 && (
              <div className="space-y-6">
                <ChoiceGroup
                  label="Session length"
                  options={INTERVALS}
                  value={intervalMinutes}
                  onChange={setIntervalMinutes}
                  columns="grid-cols-3"
                />
                <ChoiceGroup
                  label="Daily focus target"
                  options={TARGETS}
                  value={dailyTargetMinutes}
                  onChange={setDailyTargetMinutes}
                  columns="grid-cols-4"
                />
              </div>
            )}

            {step === 2 && (
              <AddTaskCard
                isExpanded
                keepOpen
                hideCancel
                submitLabel="Start focusing"
                onAdd={finish}
              />
            )}
          </div>

          <div className="flex items-center justify-between gap-4 pt-4">
            <span className="text-[13px] tabular-nums text-muted-foreground">
              {step + 1} of {STEPS.length}
            </span>
            <div className="flex items-center gap-2">
              {step > 0 ? (
                <Button type="button" variant="ghost" onClick={() => setStep((s) => s - 1)}>
                  Back
                </Button>
              ) : (
                <Button type="button" variant="ghost" onClick={onClose}>
                  Skip setup
                </Button>
              )}
              {isLastStep ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSubmitting}
                  onClick={() => void finish()}
                >
                  Finish without a task
                </Button>
              ) : (
                <Button ref={primaryRef} type="button" onClick={() => setStep((s) => s + 1)}>
                  Continue
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
