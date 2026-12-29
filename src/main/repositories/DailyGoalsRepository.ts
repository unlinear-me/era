import type Database from 'better-sqlite3'
import { type Task, type GoalType, type TaskTier } from '@shared/types/task'
import { type SettingsRepository } from './SettingsRepository'
import { type LogsRepository } from './LogsRepository'
import { type SyncApplyResult } from '../sync/syncUtils'
import {
  createDailyGoalsStatements,
  goalParams as buildGoalParams,
  type DailyGoalsDirtyCallbacks,
  type DailyGoalsStatements
} from './dailyGoals/statements'
import {
  getAllGoalDates,
  getBoardGoals,
  getDayReviewGoals,
  getGoalById,
  getGoalDatesInMonth,
  getGoals,
  getGoalsByIds
} from './dailyGoals/queries'
import {
  addGoal,
  deleteGoal,
  deleteGoals,
  relinkCarriedGoals,
  setGoals,
  updateGoal,
  updateGoals,
  type MutationsContext
} from './dailyGoals/mutations'
import { carryGoal, carryGoals, reopenGoal } from './dailyGoals/carry'
import {
  renameGroupAcrossGoals,
  updateGroupColorAcrossGoals,
  type GroupsContext
} from './dailyGoals/groups'

export class DailyGoalsRepository {
  private db: Database.Database
  private settingsRepo: SettingsRepository
  public logsRepo: LogsRepository
  private callbacks?: DailyGoalsDirtyCallbacks
  private getPurgedAmong?: (ids: Iterable<string>) => Set<string>
  public stmts: DailyGoalsStatements

  constructor(
    db: Database.Database,
    settingsRepo: SettingsRepository,
    logsRepo: LogsRepository,
    callbacks?: DailyGoalsDirtyCallbacks,
    getPurgedAmong?: (ids: Iterable<string>) => Set<string>
  ) {
    this.db = db
    this.settingsRepo = settingsRepo
    this.logsRepo = logsRepo
    this.callbacks = callbacks
    this.getPurgedAmong = getPurgedAmong
    this.stmts = createDailyGoalsStatements(this.db)
  }

  private get mutationsCtx(): MutationsContext {
    return {
      db: this.db,
      stmts: this.stmts,
      settingsRepo: this.settingsRepo,
      callbacks: this.callbacks,
      getPurgedAmong: this.getPurgedAmong
    }
  }

  private get groupsCtx(): GroupsContext {
    return {
      db: this.db,
      stmts: this.stmts,
      settingsRepo: this.settingsRepo,
      callbacks: this.callbacks
    }
  }

  public goalParams(goal: Task): Record<string, unknown> {
    return buildGoalParams(goal)
  }

  /** Every date of a month (`YYYY-MM`) with a task on it, deleted ones included, as sync needs. */
  public getGoalDatesInMonth(month: string): string[] {
    return getGoalDatesInMonth(this.db, this.stmts, month)
  }

  public async getAllGoalDates(includeDeleted = false): Promise<string[]> {
    return getAllGoalDates(this.db, this.stmts, includeDeleted)
  }

  public async getGoals(date: string, includeDeleted = false): Promise<Task[]> {
    return getGoals(this.db, this.stmts, date, includeDeleted)
  }

  public async getDayReviewGoals(date: string): Promise<Task[]> {
    return getDayReviewGoals(this.db, this.stmts, date)
  }

  /** Today's tasks; `includeScheduled` adds planned tasks that are due on a later day. */
  public async getBoardGoals(todayDate: string, includeScheduled = false): Promise<Task[]> {
    return getBoardGoals(this.db, this.stmts, todayDate, includeScheduled)
  }

  public async getGoalById(goalId: string, includeDeleted = false): Promise<Task | null> {
    return getGoalById(this.db, this.stmts, goalId, includeDeleted)
  }

  public async getGoalsByIds(goalIds: string[]): Promise<Task[]> {
    return getGoalsByIds(this.db, this.stmts, goalIds)
  }

  public async setGoals(
    date: string,
    goals: Task[],
    isSyncApply = false
  ): Promise<SyncApplyResult> {
    return setGoals(this.mutationsCtx, date, goals, isSyncApply)
  }

  /** Restores carry-over links that were skipped because the original was applied later. */
  public relinkCarriedGoals(goals: Task[]): void {
    relinkCarriedGoals(this.stmts, goals)
  }

  public upsertDailyGoal(goal: Task): void {
    this.stmts.upsertDailyGoal.run(this.goalParams(goal))
  }

  public async addGoal(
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
    return addGoal(
      this.mutationsCtx,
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

  public async updateGoal(date: string, goal: Task): Promise<Task> {
    return updateGoal(this.mutationsCtx, date, goal)
  }

  public async updateGoals(goals: Task[]): Promise<Task[]> {
    return updateGoals(this.mutationsCtx, goals)
  }

  public async deleteGoal(goalId: string): Promise<string | null> {
    return deleteGoal(this.mutationsCtx, goalId)
  }

  /** Moves tasks to the trash. `count` is how many were deleted now, not how many were asked for. */
  public async deleteGoals(goalIds: string[]): Promise<{ dates: string[]; count: number }> {
    return deleteGoals(this.mutationsCtx, goalIds)
  }

  public async carryGoal(fromDate: string, toDate: string, goalId: string): Promise<Task> {
    return carryGoal(this.mutationsCtx, fromDate, toDate, goalId)
  }

  public async carryGoals(fromDate: string, toDate: string, goalIds?: string[]): Promise<Task[]> {
    return carryGoals(this.mutationsCtx, fromDate, toDate, goalIds)
  }

  /**
   * Reopens a task to go on with it on `toDate`. A task from another day stays done on that day,
   * which keeps its completion in that day's review and the heatmap; a copy carried from it goes
   * on in progress, under `title` when the user refined it. Returns the task now in progress.
   */
  public async reopenGoal(goalId: string, toDate: string, title?: string): Promise<Task> {
    return reopenGoal(this.mutationsCtx, goalId, toDate, title)
  }

  /**
   * Saves a group's color. With `recolorTasks`, tasks that carry another color take this one; a
   * group that only gets its first color leaves its tasks, and their sync files, as they are.
   */
  public async updateGroupColorAcrossGoals(
    groupTag: string,
    groupColor: string,
    recolorTasks: boolean
  ): Promise<string[]> {
    return updateGroupColorAcrossGoals(this.groupsCtx, groupTag, groupColor, recolorTasks)
  }

  public async renameGroupAcrossGoals(
    oldTag: string,
    newTag: string,
    groupColor?: string
  ): Promise<string[]> {
    return renameGroupAcrossGoals(this.groupsCtx, oldTag, newTag, groupColor)
  }
}
