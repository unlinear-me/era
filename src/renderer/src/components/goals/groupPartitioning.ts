import { localDateStr } from '@shared/date'
import type { Task } from '@shared/types/task'
import { getGroupTheme, getPreferredGroupColor } from '@/lib/groupTheme'
import type { ColumnGroup } from './types'

export function resolveCanonicalTag(existing: string, incoming: string): string {
  if (!existing) return incoming
  if (!incoming) return existing
  if (existing.toLowerCase() !== incoming.toLowerCase()) return incoming
  if (existing === existing.toLowerCase() && incoming !== incoming.toLowerCase()) {
    return incoming
  }
  return existing
}

export function partitionColumnGroups(goals: Task[]): ColumnGroup[] {
  const groupsMap = new Map<
    string,
    {
      tag: string
      isUntagged: boolean
      goals: Task[]
    }
  >()

  for (const g of goals) {
    const rawTag = g.groupTag?.trim()
    const isUntagged = !rawTag || rawTag.toLowerCase() === 'untagged'
    const key = isUntagged ? '__untagged__' : rawTag.toLowerCase()

    if (!groupsMap.has(key)) {
      groupsMap.set(key, {
        tag: isUntagged ? 'Untagged' : rawTag,
        isUntagged,
        goals: [g]
      })
    } else {
      const entry = groupsMap.get(key)!
      entry.goals.push(g)
      if (!isUntagged) {
        entry.tag = resolveCanonicalTag(entry.tag, rawTag)
      }
    }
  }

  const res: ColumnGroup[] = []
  for (const { tag, isUntagged, goals: groupGoals } of groupsMap.values()) {
    const explicitColor = groupGoals.find((g) => g.groupColor)?.groupColor
    const colorKey = isUntagged
      ? explicitColor || getPreferredGroupColor('Untagged', 'slate')
      : explicitColor || getPreferredGroupColor(tag)
    res.push({
      tag,
      isUntagged,
      goals: groupGoals,
      colorTheme: getGroupTheme(colorKey)
    })
  }
  return res
}

export function getReschedulePresetDates(): {
  today: string
  tomorrow: string
  thisWeekend: string
  nextWeek: string
} {
  const now = new Date()
  const today = localDateStr(now)

  const tom = new Date(now)
  tom.setDate(tom.getDate() + 1)
  const tomorrow = localDateStr(tom)

  const day = now.getDay()
  // On a Saturday the weekend is already here, as typing "weekend" in a date field says
  const daysUntilSat = 6 - day
  const sat = new Date(now)
  sat.setDate(sat.getDate() + daysUntilSat)
  const thisWeekend = localDateStr(sat)

  const daysUntilMon = day === 0 ? 1 : 8 - day
  const mon = new Date(now)
  mon.setDate(mon.getDate() + daysUntilMon)
  const nextWeek = localDateStr(mon)

  return { today, tomorrow, thisWeekend, nextWeek }
}
