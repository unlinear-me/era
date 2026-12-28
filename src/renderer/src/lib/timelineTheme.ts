import { type LogEntry } from '@shared/types/log'
import { type Task } from '@shared/types/task'
import { cn, isBreakLog } from './utils'
import { getGroupTheme, getPreferredGroupColor } from './groupTheme'

interface LogThemeConfig {
  bar: string
  badge: string
  dot: string
  label: string
}

export const getLogThemeConfig = (log: LogEntry, goals?: Task[]): LogThemeConfig => {
  if (isBreakLog(log)) {
    return {
      bar: 'bg-apple-red',
      badge: 'text-apple-red bg-apple-red/10 border-apple-red/20',
      dot: 'bg-apple-red',
      label: 'Break'
    }
  }

  const taskGoal = log.goalId ? goals?.find((g) => g.id === log.goalId) : undefined

  const groupTag = taskGoal?.groupTag
  const groupColor =
    taskGoal?.groupColor || (groupTag ? getPreferredGroupColor(groupTag) : undefined)

  if (groupColor || groupTag) {
    const theme = getGroupTheme(groupColor || getPreferredGroupColor(groupTag!))
    return {
      bar: theme.barBg,
      badge: cn(theme.badgeText, theme.badgeBg, theme.badgeBorder),
      dot: theme.dotClass,
      label: groupTag || 'Task'
    }
  }

  // If associated with a goal/task but without custom group tag -> Default task green
  if (log.goalTitle || log.goalId) {
    return {
      bar: 'bg-apple-green',
      badge: 'text-apple-green bg-apple-green/10 border-apple-green/20',
      dot: 'bg-apple-green',
      label: 'Task'
    }
  }

  // 3. Something else (unassigned session, general logged time) -> Yellow (Amber)
  return {
    bar: 'bg-apple-amber',
    badge: 'text-apple-amber bg-apple-amber/10 border-apple-amber/20',
    dot: 'bg-apple-amber',
    label: 'Other'
  }
}
