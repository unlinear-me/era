import type React from 'react'
import { memo, useEffect, useMemo, useState } from 'react'
import { type LogEntry } from '@shared/types/log'
import { type Task } from '@shared/types/task'
import { getLogThemeConfig } from '../lib/timelineTheme'
import {
  buildTimelineSegments,
  getLogTime,
  getVisualEnds,
  isUnrecordedGap
} from '../lib/timelineUtils'
import { cn, formatTime, isFocusLog } from '../lib/utils'

const HOUR = 3_600_000
const DEFAULT_FIRST_HOUR = 8
const DEFAULT_LAST_HOUR = 20

interface DayRibbonProps {
  logs: LogEntry[]
  goals: Task[]
}

const formatHourTick = (h: number): string =>
  new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' })

/** When today's focus and breaks happened, on a strip that always covers the working day. */
export const DayRibbon = memo(function DayRibbon({
  logs,
  goals
}: DayRibbonProps): React.JSX.Element {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const { ticks, blocks, nowLeft } = useMemo(() => {
    const midnight = new Date(now)
    midnight.setHours(0, 0, 0, 0)
    const dayStart = midnight.getTime()
    const tomorrow = new Date(dayStart)
    tomorrow.setDate(tomorrow.getDate() + 1)
    const dayEnd = tomorrow.getTime()

    const entries = buildTimelineSegments(logs)
      .map((log) => {
        const { start, end } = getLogTime(log)
        return { log, from: Math.max(start, dayStart), to: Math.min(end, dayEnd) }
      })
      .filter((e) => e.to > e.from)

    const visualEnds = getVisualEnds(entries.map((e) => ({ startMs: e.from, endMs: e.to })))

    let firstHour = DEFAULT_FIRST_HOUR
    let lastHour = DEFAULT_LAST_HOUR
    for (const t of [now, ...entries.flatMap((e) => [e.from, e.to])]) {
      firstHour = Math.min(firstHour, Math.floor((t - dayStart) / HOUR))
      lastHour = Math.max(lastHour, Math.ceil((t - dayStart) / HOUR))
    }
    firstHour = Math.max(0, firstHour)
    lastHour = Math.min(24, lastHour)

    const rangeStart = dayStart + firstHour * HOUR
    const span = (lastHour - firstHour) * HOUR
    const percent = (t: number): number => ((t - rangeStart) / span) * 100
    const step = lastHour - firstHour > 12 ? 2 : 1

    const tickList: { hour: number; left: number }[] = []
    for (let hour = firstHour; hour < lastHour; hour += step) {
      tickList.push({ hour, left: percent(dayStart + hour * HOUR) })
    }

    return {
      ticks: tickList,
      nowLeft: percent(now),
      blocks: entries.map(({ log, from, to }, i) => {
        const touchesPrev = i > 0 && from <= visualEnds[i - 1]
        const touchesNext = i < entries.length - 1 && entries[i + 1].from <= visualEnds[i]
        const name = isFocusLog(log)
          ? log.goalTitle || log.text || 'Focus'
          : isUnrecordedGap(log)
            ? 'No record'
            : 'Break'
        const times = [from, to].map((t) => formatTime(new Date(t).toISOString()))
        return {
          id: log.id,
          bar: getLogThemeConfig(log, goals).bar,
          // Touching blocks run together; only the outer ends of a stretch are rounded.
          // Breaks sit on top so a short one is never covered by its neighbour.
          shape: cn(
            !touchesPrev && 'rounded-l-[3px]',
            !touchesNext && 'rounded-r-[3px]',
            isFocusLog(log) ? !touchesNext && 'min-w-1' : 'z-[1] min-w-0.5'
          ),
          left: percent(from),
          width: percent(visualEnds[i]) - percent(from),
          label: `${name}, ${times.join(' to ')}`
        }
      })
    }
  }, [logs, goals, now])

  return (
    <div className="mt-3 shrink-0">
      <div
        role="img"
        aria-label={
          blocks.length > 0 ? `Today: ${blocks.map((b) => b.label).join('; ')}` : 'No sessions yet'
        }
        className="relative h-6 overflow-hidden rounded-lg bg-surface"
      >
        {ticks.slice(1).map((t) => (
          <span
            key={t.hour}
            className="absolute inset-y-0 w-px bg-border"
            style={{ left: `${t.left}%` }}
          />
        ))}
        {blocks.map((b) => (
          <span
            key={b.id}
            title={b.label}
            className={cn('absolute inset-y-0.5 hover:opacity-80', b.shape, b.bar)}
            style={{ left: `${b.left}%`, width: `${b.width}%` }}
          />
        ))}
        <span
          className="absolute inset-y-0 z-[2] -ml-px w-0.5 bg-foreground"
          style={{ left: `${nowLeft}%` }}
          title="Now"
        />
      </div>
      <div
        className="relative mt-1 h-4 overflow-hidden text-[12px] tabular-nums text-muted-foreground"
        aria-hidden="true"
      >
        {ticks.map((t, i) => (
          <span
            key={t.hour}
            className={cn(
              'absolute whitespace-nowrap',
              i > 0 && '-translate-x-1/2',
              i % 2 === 1 && 'hidden lg:inline'
            )}
            style={{ left: `${t.left}%` }}
          >
            {formatHourTick(t.hour)}
          </span>
        ))}
      </div>
    </div>
  )
})
