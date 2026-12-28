import type { SyncDirtyTargets, SyncTarget } from '@shared/types/sync'

export class DirtySet {
  public readonly logDates: Set<string>
  public readonly goalDates: Set<string>
  public readonly reviewDates: Set<string>
  public settings: boolean
  public purged: boolean
  public learning: boolean
  public horizonGoals: boolean

  constructor(source?: DirtySet) {
    this.logDates = new Set(source?.logDates)
    this.goalDates = new Set(source?.goalDates)
    this.reviewDates = new Set(source?.reviewDates)
    this.settings = source?.settings ?? false
    this.purged = source?.purged ?? false
    this.learning = source?.learning ?? false
    this.horizonGoals = source?.horizonGoals ?? false
  }

  public add(target: SyncTarget): void {
    target.logDates?.forEach((d) => this.logDates.add(d))
    target.goalDates?.forEach((d) => this.goalDates.add(d))
    target.reviewDates?.forEach((d) => this.reviewDates.add(d))
    if (target.syncSettings) this.settings = true
    if (target.syncPurged) this.purged = true
    if (target.syncLearning) this.learning = true
    if (target.syncHorizonGoals) this.horizonGoals = true
  }

  public clear(): void {
    this.logDates.clear()
    this.goalDates.clear()
    this.reviewDates.clear()
    this.settings = false
    this.purged = false
    this.learning = false
    this.horizonGoals = false
  }

  public toTargets(): SyncDirtyTargets {
    return {
      logDates: Array.from(this.logDates),
      goalDates: Array.from(this.goalDates),
      reviewDates: Array.from(this.reviewDates),
      syncSettings: this.settings,
      syncPurged: this.purged,
      syncLearning: this.learning,
      syncHorizonGoals: this.horizonGoals
    }
  }
}

/**
 * Tracks what changed locally since the last sync.
 * Each provider gets its own copy, seeded on first access from the shared set, which collects
 * changes only until then: a provider set up later starts with a full first sync anyway.
 */
export class DirtyTracker extends DirtySet {
  private readonly providers = new Map<string, DirtySet>()

  public mark(target: SyncTarget): void {
    if (this.providers.size === 0) this.add(target)
    for (const provider of this.providers.values()) provider.add(target)
  }

  public get(provider?: string): SyncDirtyTargets {
    return this.resolve(provider).toTargets()
  }

  public consume(provider?: string): SyncDirtyTargets {
    const set = this.resolve(provider)
    const targets = set.toTargets()
    set.clear()
    return targets
  }

  public reset(): void {
    this.clear()
    this.providers.clear()
  }

  private resolve(provider?: string): DirtySet {
    if (!provider) return this
    let set = this.providers.get(provider)
    if (!set) {
      set = new DirtySet(this)
      this.providers.set(provider, set)
      this.clear()
    }
    return set
  }
}
