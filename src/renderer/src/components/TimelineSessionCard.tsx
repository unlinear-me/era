import React from 'react'
import { type LogEntry } from '@shared/types/log'
import { type Task } from '@shared/types/task'
import { formatTime, formatMinutes, formatDurationMs, cn } from '../lib/utils'
import { getLogThemeConfig } from '../lib/timelineTheme'
import { getLogTime, isUnrecordedGap } from '../lib/timelineUtils'

const formatDuration = formatDurationMs

export interface TimelineSessionCardProps {
  log: LogEntry
  shortBreaks: number
  shortBreakMs: number
  goals?: Task[]
  isSelected: boolean
  isFirst: boolean
  prevLog: LogEntry | null
  onSelect: (id: string) => void
  onHover: (id: string | null) => void
  setRef?: (el: HTMLDivElement | null) => void
}

export const TimelineSessionCard = React.memo(function TimelineSessionCard({
  log,
  shortBreaks,
  shortBreakMs,
  goals,
  isSelected,
  isFirst,
  prevLog,
  onSelect,
  onHover,
  setRef
}: TimelineSessionCardProps): React.JSX.Element {
  const config = getLogThemeConfig(log, goals)
  const isBreak = log.activityType === 'break'
  const breakLabel = isUnrecordedGap(log) ? 'No record' : 'Break'
  const isTask = Boolean(log.goalId || log.goalTitle || (log.goalIds && log.goalIds.length > 0))
  const displayMinutes =
    !isBreak && typeof log.productiveMinutes === 'number' && log.productiveMinutes > 0
      ? log.productiveMinutes
      : log.durationMinutes || log.productiveMinutes
  const durationText = displayMinutes && displayMinutes > 0 ? formatMinutes(displayMinutes) : ''

  // A check-in on several tasks names each of them; the log's text is the user's own words
  const multiGoals = React.useMemo(() => {
    if (!log.goalIds || log.goalIds.length < 2) return []
    return log.goalIds.map((id, index) => ({
      id,
      title:
        log.goalTitles?.[index] || goals?.find((g) => g.id === id)?.title || `Task ${index + 1}`
    }))
  }, [log.goalTitles, log.goalIds, goals])

  const shortBreakText =
    shortBreaks > 0
      ? `${shortBreaks} short ${shortBreaks === 1 ? 'break' : 'breaks'} (${formatMinutes(Math.round(shortBreakMs / 60000))})`
      : ''

  const timeCurrent = getLogTime(log)
  const timePrev = !isFirst && prevLog ? getLogTime(prevLog) : null
  const gapMs = timePrev ? Math.max(0, timeCurrent.start - timePrev.end) : 0

  return (
    <div role="listitem">
      {!isFirst && gapMs > 3600000 && (
        <div className="flex items-center gap-2 py-1.5 px-2">
          <div className="flex-1 border-t border-dashed border-border/60" />
          <span className="text-[12px] tabular-nums text-muted-foreground">
            {formatDuration(gapMs)} idle
          </span>
          <div className="flex-1 border-t border-dashed border-border/60" />
        </div>
      )}

      <div
        ref={setRef}
        tabIndex={0}
        role="article"
        aria-label={`${isBreak ? breakLabel : log.goalTitle || log.text || 'Focus session'}: ${
          log.startedAt && log.endedAt
            ? `${formatTime(log.startedAt)} to ${formatTime(log.endedAt)}`
            : formatTime(log.timestamp)
        }${durationText ? `, ${durationText}` : ''}${shortBreakText ? `, ${shortBreakText}` : ''}`}
        onMouseEnter={() => onHover(log.id)}
        onMouseLeave={() => onHover(null)}
        onFocus={() => onHover(log.id)}
        onBlur={() => onHover(null)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onSelect(log.id)
          }
        }}
        className={cn(
          'relative rounded-lg py-1.5 pl-4 pr-2 transition-colors hover:bg-surface',
          isSelected && 'bg-surface'
        )}
      >
        <span
          className={cn('absolute bottom-2.5 left-0 top-2.5 w-[3px] rounded-full', config.bar)}
          aria-hidden="true"
        />
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-[12px] tabular-nums text-muted-foreground shrink-0">
              {log.startedAt && log.endedAt
                ? `${formatTime(log.startedAt)} – ${formatTime(log.endedAt)}`
                : formatTime(log.timestamp)}
            </span>
            {durationText && (
              <span className="text-[12px] text-muted-foreground tabular-nums inline-flex items-center gap-1.5">
                {durationText}
                {multiGoals.length > 1 && (
                  <span className="text-[11px] font-medium text-emerald-400 bg-emerald-950/40 px-1.5 py-0.5 rounded border border-emerald-800/40">
                    {multiGoals.length} tasks
                  </span>
                )}
              </span>
            )}
          </div>
          {shortBreakText && (
            <span className="ml-auto shrink-0 text-[12px] tabular-nums text-muted-foreground">
              {shortBreakText}
            </span>
          )}
          {config.label !== 'Task' && !isBreak && (
            <span className="min-w-0 truncate text-[12px] text-muted-foreground">
              {config.label}
            </span>
          )}
        </div>

        {isBreak && (
          <div className="mt-0.5 select-text">
            <span className="text-[14px] font-medium text-foreground tracking-[-0.015em] leading-snug">
              {breakLabel}
            </span>
            {log.note && (
              <p className="mt-0.5 text-[12px] text-muted-foreground leading-relaxed tracking-[-0.005em] line-clamp-2">
                {log.note}
              </p>
            )}
          </div>
        )}

        {isTask && (
          <div className="mt-0.5 select-text">
            {multiGoals.length > 1 ? (
              <div className="flex flex-col gap-1.5 mt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {multiGoals.map((g) => (
                    <span
                      key={g.id}
                      className="inline-flex items-center gap-1.5 rounded-md bg-surface-raised px-2.5 py-1 text-[13px] font-medium text-foreground border border-border/50 shadow-sm"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                      <span>{g.title}</span>
                    </span>
                  ))}
                </div>
                {log.note && (
                  <p className="mt-0.5 text-[12px] text-muted-foreground leading-relaxed tracking-[-0.005em] line-clamp-2">
                    {log.note}
                  </p>
                )}
              </div>
            ) : (
              <div>
                <span className="text-[14px] font-medium text-foreground tracking-[-0.015em] leading-snug">
                  {log.goalTitle || log.text || 'Task'}
                </span>
                {(log.note || (log.goalTitle && log.text && log.text !== log.goalTitle)) && (
                  <p className="mt-0.5 text-[12px] text-muted-foreground leading-relaxed tracking-[-0.005em] line-clamp-2">
                    {log.note || log.text}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {!isBreak && !isTask && (
          <div className="mt-0.5 select-text">
            <p className="text-[14px] font-medium text-foreground tracking-[-0.015em] leading-snug line-clamp-2">
              {(log.note || log.text || 'Other').replace(/^Other:\s*/i, '')}
            </p>
          </div>
        )}
      </div>
    </div>
  )
})
