import type { DataManager } from '../db/dataManager'
import type { SyncTarget } from '@shared/types/sync'
import { logger } from '../platform/logger'

const DAY_CHECK_INTERVAL_MS = 60_000

/**
 * Turns due learning items and MAD fix needs into tasks on today's board.
 * Runs when started, when the day changes, and on request (after sync or MAD import).
 */
export class RecallScheduler {
  private readonly dataManager: DataManager
  private readonly syncAfterWrite: (target: SyncTarget) => void
  private date = ''
  private queue: Promise<void> = Promise.resolve()
  private timer: NodeJS.Timeout | null = null

  constructor(deps: { dataManager: DataManager; syncAfterWrite: (target: SyncTarget) => void }) {
    this.dataManager = deps.dataManager
    this.syncAfterWrite = deps.syncAfterWrite
  }

  public start(): void {
    this.stop()
    void this.materialize()
    this.timer = setInterval(() => void this.checkDay(), DAY_CHECK_INTERVAL_MS)
  }

  public stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  public checkDay(): Promise<void> {
    if (!this.dataManager.isOpen()) return this.queue
    if (this.dataManager.settingsRepo.getTodayDate() === this.date) return this.queue
    return this.materialize()
  }

  public materialize(): Promise<void> {
    this.queue = this.queue.then(async () => {
      try {
        if (!this.dataManager.isOpen()) return
        const today = this.dataManager.settingsRepo.getTodayDate()
        const changedDates = await this.dataManager.learningService.materializeForDate(today)
        this.date = today
        if (changedDates.length > 0) {
          this.syncAfterWrite({ goalDates: changedDates, syncLearning: true })
        }
      } catch (err) {
        logger.error('learning:recall', 'Failed to materialize recall tasks:', err)
      }
    })
    return this.queue
  }
}
