import type React from 'react'
import { memo, useState } from 'react'
import { type Task, type TaskTier, getTaskTierTitle } from '@shared/types/task'
import { Icon } from './ui/icon'
import { TaskTierToggle } from './goals/TaskTierToggle'
import { useFocusSessionActions, useFocusSessionState } from '../context/FocusSessionContext'
import { useFocusSessionStore } from '../context/focusSessionStore'
import { useElapsedSeconds } from '../hooks/useElapsedSeconds'
import { cn, formatSeconds } from '../lib/utils'

interface FocusHeroProps {
  dateLabel: string
  activeGoals?: Task[]
  nextGoal?: Task
  /** Shown on the clock before a session starts. */
  sessionMinutes: number
  onStartGoal?: (goal: Task) => Promise<void>
  onUpdateGoal?: (goal: Task) => Promise<void>
  onFocusOnly?: (keepGoal: Task) => Promise<void>
  onOpenPlanner: () => void
}

interface HeroButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  kind: 'solid' | 'soft'
  onStage: boolean
}

function HeroButton({ kind, onStage, className, ...props }: HeroButtonProps): React.JSX.Element {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex h-10 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg px-4 text-[14px] font-medium transition-colors',
        onStage && 'focus-visible:outline-white',
        kind === 'solid' &&
          (onStage
            ? 'bg-white text-neutral-900 hover:bg-white/90'
            : 'bg-stage-focus text-white hover:bg-stage-focus-fill dark:bg-apple-green dark:text-background dark:hover:bg-apple-green/90'),
        kind === 'soft' &&
          (onStage
            ? 'bg-white/10 text-white hover:bg-white/20'
            : 'bg-foreground/5 text-foreground hover:bg-foreground/10'),
        className
      )}
      {...props}
    />
  )
}

/**
 * The current session. The panel is its own progress bar: it fills from the left as the session
 * elapses, green while focusing and red while paused or on a break.
 */
export const FocusHero = memo(function FocusHero({
  dateLabel,
  activeGoals = [],
  nextGoal,
  sessionMinutes,
  onStartGoal,
  onUpdateGoal,
  onFocusOnly,
  onOpenPlanner
}: FocusHeroProps): React.JSX.Element {
  const { isActive, isPaused, isBreak, activeGoal } = useFocusSessionState()
  const secondsRemaining = useFocusSessionStore((s) => s.secondsRemaining)
  const totalSeconds = useFocusSessionStore((s) => s.totalSeconds)
  const breakEpoch = useFocusSessionStore((s) => s.emptyInProgressStartEpoch)
  const { startFocus, togglePause, addMinutes, completeTask } = useFocusSessionActions()
  const breakElapsed = useElapsedSeconds(isActive ? 0 : breakEpoch)
  const [showHoldPrompt, setShowHoldPrompt] = useState(false)

  const remaining = Math.max(0, secondsRemaining)
  const isFinished = isActive && isPaused && remaining === 0
  const isFocusing = isActive && !isPaused && !isBreak
  const onIdleBreak = !isActive && breakEpoch > 0
  const onStage = isActive || onIdleBreak
  const elapsed =
    isActive && totalSeconds > 0 ? Math.min(1, Math.max(0, 1 - remaining / totalSeconds)) : 0
  const current = activeGoal ?? (activeGoals.length === 1 ? activeGoals[0] : null)
  const clock = formatSeconds(
    isActive ? remaining : onIdleBreak ? breakElapsed : sessionMinutes * 60
  )

  let status = 'Ready to focus'
  if (isBreak) status = 'On a break'
  else if (isFinished) status = 'Session complete'
  else if (isActive) status = isPaused ? 'Paused' : 'Focusing'
  else if (onIdleBreak) status = 'On a break'

  const tierGoal = isActive ? current : nextGoal
  let title = nextGoal ? getTaskTierTitle(nextGoal) : 'Nothing planned yet'
  let detail: string | undefined = nextGoal
    ? 'Next on your list'
    : 'Add a task below, or plan your day first.'
  if (isBreak) {
    title = 'Take a breather'
    detail = undefined
  } else if (isActive && activeGoals.length > 1) {
    title = current ? getTaskTierTitle(current) : 'Focus session'
    detail = `${activeGoals.length} tasks in progress — stick to one goal at a time.`
  } else if (isActive) {
    title = current ? getTaskTierTitle(current) : 'Focus session'
    detail = current?.note
  }

  return (
    <section
      aria-label="Current session"
      className={cn(
        'relative isolate shrink-0 overflow-hidden rounded-2xl transition-colors duration-500',
        isFocusing
          ? 'bg-stage-focus text-white'
          : onStage
            ? 'bg-stage-rest text-white'
            : 'bg-surface text-foreground'
      )}
    >
      {isActive && (
        <div
          aria-hidden="true"
          className={cn(
            'absolute inset-y-0 left-0 -z-10 w-full origin-left transition-transform duration-1000 ease-linear',
            isFocusing ? 'bg-stage-focus-fill' : 'bg-stage-rest-fill'
          )}
          style={{ transform: `scaleX(${elapsed})` }}
        />
      )}

      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 p-6 lg:px-7">
        <div className="flex min-w-0 flex-1 basis-72 flex-col self-stretch">
          <p className={cn('text-[14px]', onStage ? 'text-white/75' : 'text-muted-foreground')}>
            <span className={cn('mr-2.5 font-medium', onStage ? 'text-white' : 'text-foreground')}>
              {status}
            </span>
            {dateLabel}
          </p>
          <h2
            className="mt-2 line-clamp-2 text-balance text-[26px] font-semibold leading-[1.15] tracking-[-0.03em]"
            title={title}
          >
            {title}
          </h2>
          {detail && (
            <p
              className={cn(
                'mt-1.5 truncate text-[14px]',
                onStage ? 'text-white/75' : 'text-muted-foreground'
              )}
            >
              {detail}
            </p>
          )}
          {!isBreak && tierGoal && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <TaskTierToggle
                task={tierGoal}
                onStage={onStage}
                size="sm"
                onChangeTier={
                  onUpdateGoal
                    ? (tier: TaskTier) => void onUpdateGoal({ ...tierGoal, activeTier: tier })
                    : undefined
                }
              />
              {activeGoals.length > 1 && onFocusOnly && (current ?? activeGoals[0]) && (
                <button
                  type="button"
                  onClick={() => void onFocusOnly(current ?? activeGoals[0])}
                  className={cn(
                    'cursor-pointer rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors',
                    onStage
                      ? 'bg-white/15 text-white hover:bg-white/25'
                      : 'bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300'
                  )}
                >
                  Focus only on this
                </button>
              )}
            </div>
          )}

          {showHoldPrompt && isFocusing && (
            <div
              role="note"
              className="mt-3 max-w-md rounded-xl border border-white/20 bg-black/25 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-white"
            >
              <p>
                Nothing flashy happening? Don&apos;t chase dopamine — stay on this one task until it
                moves forward.
              </p>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowHoldPrompt(false)}
                  className="cursor-pointer rounded-md bg-white px-2.5 py-1 text-[12px] font-medium text-neutral-900 hover:bg-white/90"
                >
                  Stay on task
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowHoldPrompt(false)
                    togglePause()
                  }}
                  className="cursor-pointer rounded-md bg-white/15 px-2.5 py-1 text-[12px] font-medium text-white hover:bg-white/25"
                >
                  Pause anyway
                </button>
              </div>
            </div>
          )}

          <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
            {isActive ? (
              <>
                <HeroButton kind="solid" onStage onClick={togglePause}>
                  <Icon name={isPaused || isBreak ? 'play' : 'pause'} strokeWidth={2.2} />
                  {isFinished ? 'Start next session' : isPaused || isBreak ? 'Resume' : 'Pause'}
                </HeroButton>
                {!isBreak && (
                  <HeroButton kind="soft" onStage onClick={() => void completeTask()}>
                    <Icon name="check" strokeWidth={2.2} />
                    {activeGoal ? 'Complete task' : 'End session'}
                  </HeroButton>
                )}
                {!isBreak && (
                  <HeroButton
                    kind="soft"
                    onStage
                    onClick={() => addMinutes(5)}
                    title="Add 5 minutes"
                  >
                    +5 min
                  </HeroButton>
                )}
                {isFocusing && (
                  <HeroButton
                    kind="soft"
                    onStage
                    onClick={() => setShowHoldPrompt((v) => !v)}
                    title="Low dopamine or tempted to switch? Ground yourself on this single task."
                  >
                    Urge to switch?
                  </HeroButton>
                )}
              </>
            ) : nextGoal ? (
              <HeroButton
                kind="solid"
                onStage={onStage}
                onClick={() =>
                  void (nextGoal.status === 'in_progress'
                    ? startFocus(nextGoal)
                    : onStartGoal
                      ? onStartGoal(nextGoal)
                      : startFocus(nextGoal))
                }
              >
                <Icon name="play" />
                Start focusing
              </HeroButton>
            ) : (
              <>
                <HeroButton kind="solid" onStage={onStage} onClick={() => void startFocus()}>
                  <Icon name="play" />
                  Start focusing
                </HeroButton>
                {onOpenPlanner && (
                  <HeroButton kind="soft" onStage={onStage} onClick={onOpenPlanner}>
                    Open Planner
                  </HeroButton>
                )}
              </>
            )}
          </div>
        </div>

        <div
          role="timer"
          aria-label={status}
          className={cn(
            'shrink-0 font-light leading-[0.8] tracking-[-0.055em] tabular-nums',
            clock.length > 5
              ? 'text-[64px] lg:text-[84px] xl:text-[104px]'
              : 'text-[84px] lg:text-[112px] xl:text-[136px]',
            !onStage && 'text-muted-foreground'
          )}
        >
          {clock}
        </div>
      </div>
    </section>
  )
})
