import type { DataManager } from '../db/dataManager'
import type { SyncTarget } from '../sync/syncUtils'
import { logger } from '../platform/logger'

const DAY_CHECK_INTERVAL_MS = 60_000

/**
 * Turns learning revisions that are due into tasks on today's board. Runs when started, when the
 * day changes, and on request (after a sync brings learning changes), never when the board is read.
 */
export class RevisionScheduler {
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

  /** Brings up the revisions of a new day, once it has begun. */
  public checkDay(): Promise<void> {
    if (!this.dataManager.isOpen()) return this.queue
    if (this.dataManager.settingsRepo.getTodayDate() === this.date) return this.queue
    return this.materialize()
  }

  /**
   * One run at a time, so two never create the same revision. A failed run is logged and the
   * day is left unmarked, so the next check tries again; the queue itself never rejects.
   */
  public materialize(): Promise<void> {
    this.queue = this.queue.then(async () => {
      try {
        if (!this.dataManager.isOpen()) return
        const today = this.dataManager.settingsRepo.getTodayDate()
        const created = await this.dataManager.learningService.materializeRevisionsForDate(today)
        this.date = today
        if (created.length > 0) this.syncAfterWrite({ goalDates: [today], syncLearning: true })
      } catch (err) {
        logger.error('learning:revisions', 'Failed to create due learning revisions:', err)
      }
    })
    return this.queue
  }
}
