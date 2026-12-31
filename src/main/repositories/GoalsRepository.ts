import type Database from 'better-sqlite3'
import { mapGoalRow } from './goalRow'
import { type Task, type GoalType, type TaskTier } from '@shared/types/task'
import { localDateStr } from '@shared/date'
import type { PurgedRecord } from './types'
import type { SyncApplyResult } from '../sync/syncUtils'
import { type SettingsRepository } from './SettingsRepository'
import { type LogsRepository } from './LogsRepository'
import { DailyGoalsRepository } from './DailyGoalsRepository'
import { TrashArchiveRepository } from './TrashArchiveRepository'

interface GoalsDirtyCallbacks {
  markDirtyGoalDate: (date: string) => void
  markDirtyPurged: () => void
  markDirtyLearning?: () => void
  invalidateMinutesCache?: () => void
}

/**
 * Composite GoalsRepository orchestrating daily goals and the trash archive.
 */
export class GoalsRepository {
  public daily: DailyGoalsRepository
  public trash: TrashArchiveRepository

  constructor(
    db: Database.Database,
    settingsRepo: SettingsRepository,
    logsRepo: LogsRepository,
    callbacks?: GoalsDirtyCallbacks
  ) {
    this.daily = new DailyGoalsRepository(
      db,
      settingsRepo,
      logsRepo,
      callbacks
        ? {
            markDirtyGoalDate: callbacks.markDirtyGoalDate,
            markDirtyLearning: callbacks.markDirtyLearning,
            invalidateMinutesCache: callbacks.invalidateMinutesCache
          }
        : undefined,
      (ids) => this.trash.getPurgedAmong(ids)
    )

    this.trash = new TrashArchiveRepository(db, logsRepo, callbacks)
  }

  // --- Daily Goals Delegation ---

  public upsertGoal(goal: Task): void {
    this.daily.upsertDailyGoal(goal)
  }

  public getTodayDate(): string {
    return localDateStr(new Date())
  }

  public mapGoalRow(r: Task & { sortOrder: number | null }): Task {
    return mapGoalRow(r)
  }

  public getAllGoalDates(includeDeleted = false): Promise<string[]> {
    return this.daily.getAllGoalDates(includeDeleted)
  }

  public getGoals(date: string, includeDeleted = false): Promise<Task[]> {
    return this.daily.getGoals(date, includeDeleted)
  }

  public getDayReviewGoals(date: string): Promise<Task[]> {
    return this.daily.getDayReviewGoals(date)
  }

  public getBoardGoals(todayDate: string, includeScheduled = false): Promise<Task[]> {
    return this.daily.getBoardGoals(todayDate, includeScheduled)
  }

  public getGoalById(goalId: string, includeDeleted = false): Promise<Task | null> {
    return this.daily.getGoalById(goalId, includeDeleted)
  }

  public getGoalsByIds(goalIds: string[]): Promise<Task[]> {
    return this.daily.getGoalsByIds(goalIds)
  }

  public setGoals(date: string, goals: Task[], isSyncApply = false): Promise<SyncApplyResult> {
    return this.daily.setGoals(date, goals, isSyncApply)
  }

  public addGoal(
    date: string,
    title: string,
    deadline?: string,
    note?: string,
    groupTag?: string,
    groupColor?: string,
    sortOrder?: number,
    status?: Task['status'],
    recallTopicId?: string,
    recallTaskKind?: Task['recallTaskKind'],
    goalType?: GoalType,
    id?: string,
    horizonGoalId?: string,
    badVersion?: string,
    worstVersion?: string,
    activeTier?: TaskTier
  ): Promise<Task> {
    return this.daily.addGoal(
      date,
      title,
      deadline,
      note,
      groupTag,
      groupColor,
      sortOrder,
      status,
      recallTopicId,
      recallTaskKind,
      goalType,
      id,
      horizonGoalId,
      badVersion,
      worstVersion,
      activeTier
    )
  }

  public updateGoal(date: string, goal: Task): Promise<Task> {
    return this.daily.updateGoal(date, goal)
  }

  public updateGoals(goals: Task[]): Promise<Task[]> {
    return this.daily.updateGoals(goals)
  }

  public deleteGoal(goalId: string): Promise<string | null> {
    return this.daily.deleteGoal(goalId)
  }

  public getGoalDatesInMonth(month: string): string[] {
    return this.daily.getGoalDatesInMonth(month)
  }

  public deleteGoals(goalIds: string[]): Promise<{ dates: string[]; count: number }> {
    return this.daily.deleteGoals(goalIds)
  }

  public reopenGoal(goalId: string, toDate: string, title?: string): Promise<Task> {
    return this.daily.reopenGoal(goalId, toDate, title)
  }

  public carryGoal(fromDate: string, toDate: string, goalId: string): Promise<Task> {
    return this.daily.carryGoal(fromDate, toDate, goalId)
  }

  public carryGoals(fromDate: string, toDate: string, goalIds?: string[]): Promise<Task[]> {
    return this.daily.carryGoals(fromDate, toDate, goalIds)
  }

  public updateGroupColorAcrossGoals(
    groupTag: string,
    groupColor: string,
    recolorTasks: boolean
  ): Promise<string[]> {
    return this.daily.updateGroupColorAcrossGoals(groupTag, groupColor, recolorTasks)
  }

  public renameGroupAcrossGoals(
    oldTag: string,
    newTag: string,
    groupColor?: string
  ): Promise<string[]> {
    return this.daily.renameGroupAcrossGoals(oldTag, newTag, groupColor)
  }

  // --- Trash & Purged Records Delegation ---

  public getDeletedGoals(limit = 100, offset = 0, query?: string): Promise<Task[]> {
    return this.trash.getDeletedGoals(limit, offset, query)
  }

  public getDeletedGoalsCount(query?: string): Promise<number> {
    return this.trash.getDeletedGoalsCount(query)
  }

  public restoreGoal(goalId: string): Promise<Task | null> {
    return this.trash.restoreGoal(goalId)
  }

  public restoreGoals(goalIds: string[]): Promise<Task[]> {
    return this.trash.restoreGoals(goalIds)
  }

  public hardDeleteGoal(goalId: string): Promise<{ success: boolean; date?: string }> {
    return this.trash.hardDeleteGoal(goalId)
  }

  public emptyTrash(): Promise<{ count: number; affectedDates: string[] }> {
    return this.trash.emptyTrash()
  }

  public getPurgedAmong(ids: Iterable<string>): Set<string> {
    return this.trash.getPurgedAmong(ids)
  }

  public getPurgedRecords(): Promise<PurgedRecord[]> {
    return this.trash.getPurgedRecords()
  }

  public setPurgedRecords(records: PurgedRecord[], fromSync = false): Promise<number> {
    return this.trash.setPurgedRecords(records, fromSync)
  }

  public purgeSoftDeletedRecordsOlderThan(days = 30): Promise<{ dailyGoals: number }> {
    return this.trash.purgeSoftDeletedRecordsOlderThan(days)
  }
}
