import type Database from 'better-sqlite3'
import { type SettingsRepository } from '../SettingsRepository'
import { type DailyGoalsDirtyCallbacks, type DailyGoalsStatements } from './statements'

export interface GroupsContext {
  db: Database.Database
  stmts: DailyGoalsStatements
  settingsRepo: SettingsRepository
  callbacks?: DailyGoalsDirtyCallbacks
}

/**
 * Saves a group's color. With `recolorTasks`, tasks that carry another color take this one; a
 * group that only gets its first color leaves its tasks, and their sync files, as they are.
 */
export function updateGroupColorAcrossGoals(
  ctx: GroupsContext,
  groupTag: string,
  groupColor: string,
  recolorTasks: boolean
): string[] {
  const cleanTag = groupTag.trim().toLowerCase()
  if (!cleanTag || cleanTag === 'untagged') return []

  const now = new Date().toISOString()
  const updateTx = ctx.db.transaction(() => {
    ctx.settingsRepo.setGroupColor(cleanTag, groupColor)
    if (!recolorTasks) return []
    const rows = ctx.stmts.updateGroupColorAcrossGoals.all(
      groupColor,
      now,
      cleanTag,
      groupColor
    ) as { date: string }[]
    return [...new Set(rows.map((r) => r.date))]
  })

  const affectedDates = updateTx()
  for (const d of affectedDates) {
    ctx.callbacks?.markDirtyGoalDate(d)
  }
  return affectedDates
}

/** Open goals leave the group, also those that are not on today's board; history keeps it. */
function ungroupOpenGoals(ctx: GroupsContext, tag: string): string[] {
  const ungroup = ctx.db.transaction(() => {
    ctx.settingsRepo.deleteGroupColor(tag)
    return ctx.stmts.ungroupOpenGoals.all(new Date().toISOString(), tag, tag) as { date: string }[]
  })
  const dates = [...new Set(ungroup().map((r) => r.date))]
  dates.forEach((d) => ctx.callbacks?.markDirtyGoalDate(d))
  return dates
}

export function renameGroupAcrossGoals(
  ctx: GroupsContext,
  oldTag: string,
  newTag: string,
  groupColor?: string
): string[] {
  const cleanOld = oldTag.trim().toLowerCase()
  const cleanNew = newTag.trim()
  if (!cleanOld) return []
  if (!cleanNew) return ungroupOpenGoals(ctx, cleanOld)

  const now = new Date().toISOString()
  const renameTx = ctx.db.transaction(() => {
    const affectedDates = (
      ctx.stmts.getDatesForGroupRename.all(cleanOld) as { date: string }[]
    ).map((r) => r.date)

    const colors = ctx.settingsRepo.getGroupColors()
    const target = cleanNew.toLowerCase()
    // Merging into a group that has a color keeps it, unless the user picked another one
    const targetColor = target === cleanOld ? undefined : colors[target]
    const color = groupColor || targetColor || colors[cleanOld]
    ctx.settingsRepo.deleteGroupColor(cleanOld)
    if (color) ctx.settingsRepo.setGroupColor(target, color)
    ctx.stmts.renameGroupAcrossGoals.run({
      newTag: cleanNew,
      oldTag: cleanOld,
      color: groupColor || null,
      mergedColor: targetColor ?? null,
      oldColor: colors[cleanOld] ?? null,
      now
    })
    return affectedDates
  })

  const affectedDates = renameTx()
  for (const d of affectedDates) {
    ctx.callbacks?.markDirtyGoalDate(d)
  }
  return affectedDates
}
