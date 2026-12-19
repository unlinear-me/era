import type React from 'react'
import { useMemo } from 'react'
import { type Task } from '@shared/types/task'
import { type LogEntry } from '@shared/types/log'
import { cn, formatMinutes } from '../lib/utils'
import { getGroupTheme, getPreferredGroupColor } from '../lib/groupTheme'

interface BreakdownItem {
  key: string
  title: string
  minutes: number
  percentage: number
  percentageWidth: number
  colorClass: string
  dotClass: string
  isBreak: boolean
}

interface TodayActivityBreakdownProps {
  logs: LogEntry[]
  goals: Task[]
}

export function TodayActivityBreakdown({
  logs,
  goals
}: TodayActivityBreakdownProps): React.JSX.Element | null {
  const items = useMemo<BreakdownItem[]>(() => {
    if (logs.length === 0) return []

    const goalsById = new Map<string, Task>()
    const goalsByTitle = new Map<string, Task>()
    for (const g of goals) {
      if (g.id) goalsById.set(g.id, g)
      if (g.title) goalsByTitle.set(g.title.trim().toLowerCase(), g)
    }

    const map = new Map<
      string,
      {
        title: string
        minutes: number
        groupTag?: string
        groupColor?: string
        isBreak: boolean
        isTask: boolean
      }
    >()

    let totalMins = 0

    for (const log of logs) {
      const isBreak =
        log.activityType === 'break' ||
        (log.activityType !== 'productive' && /\bbreak\b/i.test(log.text || ''))
      const effectiveMins = isBreak
        ? Math.max(0, Math.round(log.durationMinutes || 0))
        : typeof log.productiveMinutes === 'number'
          ? Math.max(0, Math.round(log.productiveMinutes))
          : log.activityType === 'productive'
            ? Math.max(0, Math.round(log.durationMinutes || 0))
            : 0

      if (effectiveMins <= 0) continue
      totalMins += effectiveMins

      let key: string
      let matchedGoal: Task | undefined

      if (isBreak) {
        key = '__break__'
      } else {
        matchedGoal =
          (log.goalId ? goalsById.get(log.goalId) : undefined) ||
          (log.goalTitle ? goalsByTitle.get(log.goalTitle.trim().toLowerCase()) : undefined) ||
          (log.text ? goalsByTitle.get(log.text.trim().toLowerCase()) : undefined)
        key =
          matchedGoal?.id ||
          log.goalId ||
          (log.goalTitle
            ? log.goalTitle.trim().toLowerCase()
            : log.text?.trim().toLowerCase() || 'Other')
      }

      const existing = map.get(key)
      if (existing) {
        existing.minutes += effectiveMins
        if (!existing.isTask && (matchedGoal || log.goalId || log.goalTitle)) {
          existing.isTask = true
          if (matchedGoal?.title || log.goalTitle) {
            existing.title = matchedGoal?.title || log.goalTitle!
          }
          if (matchedGoal?.groupTag) existing.groupTag = matchedGoal.groupTag
          if (matchedGoal?.groupColor) existing.groupColor = matchedGoal.groupColor
        }
      } else {
        const groupTag = matchedGoal?.groupTag
        const groupColor =
          matchedGoal?.groupColor || (groupTag ? getPreferredGroupColor(groupTag) : undefined)

        const isTask = !isBreak && Boolean(matchedGoal || log.goalId || log.goalTitle)
        map.set(key, {
          title: isBreak ? 'Breaks' : matchedGoal?.title || log.goalTitle || log.text || 'Other',
          minutes: effectiveMins,
          groupTag,
          groupColor,
          isBreak,
          isTask
        })
      }
    }

    if (totalMins === 0) return []

    const result: BreakdownItem[] = []

    for (const [key, val] of map.entries()) {
      const percentageWidth = totalMins > 0 ? (val.minutes / totalMins) * 100 : 0
      const percentage = Math.round(percentageWidth)

      if (val.isBreak) {
        result.push({
          key,
          title: val.title,
          minutes: val.minutes,
          percentage,
          percentageWidth,
          colorClass: 'bg-apple-red',
          dotClass: 'bg-apple-red',
          isBreak: true
        })
        continue
      }

      if (!val.isTask) {
        // Something Else -> Yellow (Amber)
        result.push({
          key,
          title: val.title,
          minutes: val.minutes,
          percentage,
          percentageWidth,
          colorClass: 'bg-apple-amber',
          dotClass: 'bg-apple-amber',
          isBreak: false
        })
        continue
      }

      const color =
        val.groupColor || (val.groupTag ? getPreferredGroupColor(val.groupTag) : undefined)
      if (color || val.groupTag) {
        const theme = getGroupTheme(color || getPreferredGroupColor(val.groupTag!))
        result.push({
          key,
          title: val.title,
          minutes: val.minutes,
          percentage,
          percentageWidth,
          colorClass: theme.barBg,
          dotClass: theme.dotClass,
          isBreak: false
        })
      } else {
        result.push({
          key,
          title: val.title,
          minutes: val.minutes,
          percentage,
          percentageWidth,
          colorClass: 'bg-apple-green',
          dotClass: 'bg-apple-green',
          isBreak: false
        })
      }
    }

    return result.sort((a, b) => b.minutes - a.minutes)
  }, [logs, goals])

  if (items.length === 0) return null

  return (
    <div className="shrink-0 pt-3">
      <div
        className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full"
        role="img"
        aria-label={items.map((i) => `${i.title}: ${formatMinutes(i.minutes)}`).join(', ')}
      >
        {items.map((item) => (
          <div
            key={item.key}
            className={cn('h-full', item.colorClass)}
            style={{ width: `${item.percentageWidth}%` }}
            title={`${item.title}: ${formatMinutes(item.minutes)} (${item.percentage}%)`}
          />
        ))}
      </div>

      <ul className="custom-scrollbar mt-3 max-h-36 space-y-1.5 overflow-y-auto">
        {items.map((item) => (
          <li key={item.key} className="flex items-center gap-2 text-[13px]">
            <span className={cn('h-2 w-2 shrink-0 rounded-full', item.dotClass)} />
            <span className="min-w-0 flex-1 truncate text-foreground" title={item.title}>
              {item.title}
            </span>
            <span className="tabular-nums text-muted-foreground">
              {formatMinutes(item.minutes)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
