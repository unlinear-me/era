import { type Task } from '@shared/types/task'
import { type ReminderStatus, type SessionTimerPayload } from '@shared/types/session'
import { formatMinutes, formatSeconds } from '@/lib/utils'

export interface WidgetDisplayInput {
  session: SessionTimerPayload | null
  reminderStatus: ReminderStatus | null
  dailyGoals: Task[]
  displaySeconds: number
  pauseSeconds: number
  emptyInProgressSeconds: number
  taskFocusSeconds: number
  todayProductiveMinutes: number
  dailyFocusTargetMinutes: number
}

export interface WidgetDisplayState {
  timerText: string
  stage: 'focus' | 'rest'
  progressFraction: number
  actionTitle: string
  tooltipText: string
  isRunning: boolean
  timerSizeClass: string
}

const REFERENCE_BREAK_SECONDS = 300

export function deriveWidgetDisplay({
  session,
  reminderStatus,
  dailyGoals,
  displaySeconds,
  pauseSeconds,
  emptyInProgressSeconds,
  taskFocusSeconds,
  todayProductiveMinutes,
  dailyFocusTargetMinutes
}: WidgetDisplayInput): WidgetDisplayState {
  const isDeepFocus = Boolean(session && session.isActive)
  const isPaused = Boolean(session?.isPaused)
  const isOvertime = Boolean(session?.isOvertime)

  const hasInProgressTasks = Boolean(
    dailyGoals.some((g) => !g.deletedAt && g.status === 'in_progress') || session?.isActive
  )
  const isIdleBreak = Boolean(
    !isDeepFocus &&
    ((session?.emptyInProgressStartEpoch && session.emptyInProgressStartEpoch > 0) ||
      !hasInProgressTasks)
  )

  const defaultIntervalSeconds = (reminderStatus?.intervalMinutes || 45) * 60
  const todayMins = Math.max(0, Math.floor(todayProductiveMinutes))
  const line2Value =
    dailyFocusTargetMinutes > 0
      ? `${formatMinutes(todayMins)} / ${formatMinutes(dailyFocusTargetMinutes)}`
      : formatMinutes(todayMins)

  const activeTask = dailyGoals
    .find((g) => !g.deletedAt && g.status === 'in_progress')
    ?.title?.trim()

  let timerText: string
  let stage: 'focus' | 'rest'
  let progressFraction: number
  let actionTitle: string
  let tooltipText: string

  if (isPaused) {
    timerText = formatSeconds(pauseSeconds)
    stage = 'rest'
    progressFraction = Math.min(1, Math.max(0, pauseSeconds / REFERENCE_BREAK_SECONDS))
    actionTitle = 'Resume Focus'
    tooltipText = `Focus Paused (counts as break): ${formatSeconds(pauseSeconds)} · ${formatSeconds(displaySeconds)} of focus left · Today: ${line2Value} · Click to resume`
  } else if (isIdleBreak) {
    timerText = formatSeconds(emptyInProgressSeconds)
    stage = 'rest'
    progressFraction = Math.min(1, Math.max(0, emptyInProgressSeconds / REFERENCE_BREAK_SECONDS))
    actionTitle = 'Start Focus'
    tooltipText = `On a break: ${formatSeconds(emptyInProgressSeconds)} · Today: ${line2Value} · Click to open`
  } else if (isDeepFocus) {
    if (isOvertime) {
      timerText = `+${formatSeconds(Math.abs(displaySeconds))}`
      stage = 'rest'
      progressFraction = 1
      actionTitle = 'Pause Focus'
      tooltipText = `Focus Overtime: +${formatSeconds(Math.abs(displaySeconds))} · Today: ${line2Value} · Click to open`
    } else if (session?.isAfk) {
      timerText = formatSeconds(displaySeconds)
      stage = 'rest'
      progressFraction = Math.min(1, Math.max(0, displaySeconds / REFERENCE_BREAK_SECONDS))
      actionTitle = 'Resume Focus'
      tooltipText = `AFK Break: ${formatSeconds(displaySeconds)} · Today: ${line2Value} · Click to resume`
    } else {
      timerText = formatSeconds(displaySeconds)
      stage = 'focus'
      const total = Math.max(1, session?.totalSeconds || defaultIntervalSeconds)
      const remaining = Math.max(0, displaySeconds)
      progressFraction = Math.min(1, Math.max(0, (total - remaining) / total))
      actionTitle = 'Pause Focus'
      const snoozeBadge =
        reminderStatus?.snoozeCount && reminderStatus.snoozeCount > 0
          ? ` · Snoozed ${reminderStatus.snoozeCount}x`
          : ''
      const taskLabel = activeTask || session?.goalTitle?.trim()
      tooltipText = taskLabel
        ? `[ ${formatSeconds(displaySeconds)} ] ──► ${taskLabel}${snoozeBadge} · Today: ${line2Value} · Click to open`
        : `Focusing: ${formatSeconds(displaySeconds)} left${snoozeBadge} · Today: ${line2Value} · Click to open`
    }
  } else {
    timerText = formatSeconds(taskFocusSeconds)
    stage = 'focus'
    progressFraction = Math.min(1, Math.max(0, taskFocusSeconds / defaultIntervalSeconds))
    actionTitle = 'Start Focus Timer'
    tooltipText = `Focusing${activeTask ? ` on ${activeTask}` : ''}: ${formatSeconds(taskFocusSeconds)} · Today: ${line2Value} · Click to open`
  }

  const isRunning = Boolean(isDeepFocus && !isPaused && !session?.isAfk)
  const timerSizeClass =
    timerText.length >= 9 ? 'text-[11.5px]' : timerText.length >= 7 ? 'text-[13px]' : 'text-[14px]'

  return {
    timerText,
    stage,
    progressFraction,
    actionTitle,
    tooltipText,
    isRunning,
    timerSizeClass
  }
}
