/**
 * Fills the local database with sample data covering every screen. All of it belongs to one
 * fictional software project, "Atlas" (an order and inventory platform).
 *
 * Every seeded record has an id starting with "seed-". Re-running replaces those records (and
 * whatever the app derived from them) and never touches other tasks, logs or sign-in state.
 */
import Database from 'better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { initDatabaseSchema, LOGS_PERMANENT_TRIGGER } from '../src/main/db/databaseSchema'
import { LearningRevisionStatus, LearningTrack } from '@shared/types/learning'
import { LogEntry } from '@shared/types/log'
import { Task } from '@shared/types/task'
import { localDateStr, parseLocalDate, shiftDate } from '@shared/date'

type LogOptions = Partial<LogEntry> & { goal?: Task }

const HISTORY_DAYS = 180
const MINUTE = 60_000

const now = new Date()
const nowIso = now.toISOString()
const today = localDateStr(now)
const day = (offset: number): string => shiftDate(today, offset)

/** Local wall-clock time on a day, never in the future. */
function at(date: string, hour: number): string {
  const ms = parseLocalDate(date).setHours(hour, 0, 0, 0)
  return new Date(Math.min(ms, now.getTime())).toISOString()
}

// Fixed seed: the same day always produces the same data
let randomState = 42
function random(): number {
  randomState = (randomState + 0x6d2b79f5) | 0
  let t = Math.imul(randomState ^ (randomState >>> 15), 1 | randomState)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)]

const GROUPS: Record<string, string> = {
  planning: 'violet',
  design: 'pink',
  backend: 'cobalt',
  frontend: 'cyan',
  testing: 'orange',
  devops: 'teal',
  docs: 'slate'
}

// Delivered in this order over the seeded history, three at a time
const FEATURES = [
  'user accounts',
  'role permissions',
  'product catalog',
  'product search',
  'stock levels',
  'warehouse locations',
  'supplier directory',
  'purchase orders',
  'order import',
  'order timeline',
  'barcode scanning',
  'stock transfers',
  'low-stock alerts',
  'pick lists',
  'shipment tracking',
  'carrier integration',
  'returns workflow',
  'invoice export',
  'pricing rules',
  'discount codes',
  'customer portal',
  'email notifications',
  'webhook delivery',
  'public API',
  'audit log',
  'CSV import',
  'sales dashboard',
  'inventory reports',
  'demand forecast',
  'offline mode',
  'multi-currency support',
  'localization'
]

const STEPS: [title: (feature: string) => string, group: string, minutes: number][] = [
  [(f) => `Write requirements for ${f}`, 'planning', 45],
  [(f) => `Scope and split ${f}`, 'planning', 30],
  [(f) => `Sketch user flow for ${f}`, 'design', 60],
  [(f) => `Design data model for ${f}`, 'backend', 60],
  [(f) => `Add database migration for ${f}`, 'backend', 45],
  [(f) => `Design high-fidelity screens for ${f}`, 'design', 90],
  [(f) => `Implement service layer for ${f}`, 'backend', 120],
  [(f) => `Build API endpoints for ${f}`, 'backend', 90],
  [(f) => `Add input validation to ${f}`, 'backend', 45],
  [(f) => `Build UI for ${f}`, 'frontend', 120],
  [(f) => `Connect UI to API for ${f}`, 'frontend', 60],
  [(f) => `Handle empty and error states in ${f}`, 'frontend', 45],
  [(f) => `Write unit tests for ${f}`, 'testing', 60],
  [(f) => `Write end-to-end tests for ${f}`, 'testing', 75],
  [(f) => `Fix review findings in ${f}`, 'backend', 45],
  [(f) => `Profile and optimize ${f}`, 'backend', 60],
  [(f) => `Check accessibility of ${f}`, 'testing', 30],
  [(f) => `Add metrics and alerts for ${f}`, 'devops', 45],
  [(f) => `Document ${f}`, 'docs', 40],
  [(f) => `Release ${f} to staging`, 'devops', 30],
  [(f) => `Roll out ${f} to production`, 'devops', 30]
]

const SESSION_NOTES = [
  'Edge cases covered, ready for review',
  'Blocked on an API decision for part of the session',
  'Split the remaining work into a follow-up',
  'Simpler than expected',
  'Found a regression and added a test for it',
  'Paired on the tricky part',
  'Merged after two review rounds',
  'Performance is within budget'
]

const goals: Task[] = []
const logs: LogEntry[] = []
const tracks: LearningTrack[] = []

function addGoal(id: string, date: string, title: string, extra: Partial<Task> = {}): Task {
  const goal: Task = {
    id: `seed-goal-${id}`,
    date,
    title,
    status: 'planned',
    createdAt: at(date, 8),
    sortOrder: (goals.filter((g) => g.date === date).length + 1) * 1000,
    goalType: 'work',
    groupColor: extra.groupTag ? GROUPS[extra.groupTag] : undefined,
    ...extra
  }
  goals.push(goal)
  return goal
}

function addLog(startMs: number, minutes: number, { goal, ...extra }: LogOptions): void {
  const end = new Date(startMs + minutes * MINUTE).toISOString()
  const isBreak = extra.activityType === 'break'
  logs.push({
    id: `seed-log-${logs.length + 1}`,
    timestamp: end,
    startedAt: new Date(startMs).toISOString(),
    endedAt: end,
    text: goal?.title ?? (isBreak ? 'Break' : 'Other'),
    goalId: goal?.id,
    goalTitle: goal?.title,
    activityType: 'productive',
    durationMinutes: minutes,
    productiveMinutes: isBreak ? 0 : minutes,
    ...extra
  })
}

function projectBacklog(): [title: string, group: string, minutes: number][] {
  const backlog: [string, string, number][] = []
  const PARALLEL = 3
  for (let i = 0; i < FEATURES.length; i += PARALLEL) {
    const batch = FEATURES.slice(i, i + PARALLEL)
    for (const [title, group, minutes] of STEPS) {
      for (const feature of batch) backlog.push([title(feature), group, minutes])
    }
  }
  return backlog
}

function seedHistory(): void {
  const backlog = projectBacklog()
  let next = 0
  for (let back = HISTORY_DAYS; back >= 1; back--) {
    const date = day(-back)
    const weekday = parseLocalDate(date).getDay()
    const isWeekend = weekday === 0 || weekday === 6
    // Days off leave gaps in the heatmap; the last 10 days form an unbroken streak
    if (back > 10 && random() < (isWeekend ? 0.85 : 0.06)) continue

    const count = isWeekend ? 1 + Math.floor(random() * 2) : 4 + Math.floor(random() * 4)
    const work: [title: string, group: string | undefined, minutes: number][] = []
    if (weekday === 1) work.push(['Plan the sprint', 'planning', 45])
    if (weekday === 3) work.push(['Triage reported bugs', 'testing', 30])
    if (weekday === 5) work.push(['Hold the sprint review', 'planning', 45])
    if (random() < 0.15) work.push(['Review open pull requests', undefined, 30])

    let cursor = new Date(at(date, 9)).getTime()
    const dayEnd = parseLocalDate(date).setHours(19, 30, 0, 0)
    for (let i = 0; i < count; i++) {
      const [title, groupTag, baseMinutes] = work[i] ?? backlog[next++ % backlog.length]
      const minutes = Math.max(15, Math.round(baseMinutes * (0.7 + random() * 0.6)))
      const isSplit = minutes >= 60 && random() < 0.5
      const parts = isSplit ? [Math.ceil(minutes / 2), Math.floor(minutes / 2)] : [minutes]
      const goal = addGoal(`history-${date}-${i}`, date, title, {
        groupTag,
        status: 'done',
        note: random() < 0.15 ? 'Acceptance criteria are in the project tracker' : undefined
      })
      for (const part of parts) {
        addLog(cursor, part, {
          goal,
          productiveMinutes: Math.round(part * (0.8 + random() * 0.2)),
          note: random() < 0.3 ? pick(SESSION_NOTES) : undefined
        })
        cursor += part * MINUTE
        goal.completedAt = new Date(cursor).toISOString()
        const breakMinutes = pick([5, 10, 15, 30])
        addLog(cursor, breakMinutes, { activityType: 'break' })
        cursor += breakMinutes * MINUTE
      }
      // Leave room for the longest task with its breaks (up to 216 minutes)
      if (cursor > dayEnd - 216 * MINUTE) break
    }
  }
}

function seedBoard(): void {
  addGoal('planned', today, 'Plan the Atlas 2.0 release checklist', {
    groupTag: 'planning'
  })
  addGoal('investigate', today, 'Investigate slow warehouse query')
  addGoal('note', today, 'Prepare the Atlas 2.0 kickoff agenda', {
    groupTag: 'planning',
    note: 'Cover scope, milestones and risks\nShare the architecture notes beforehand'
  })
  addGoal('due-today', today, 'Publish the release candidate', {
    groupTag: 'devops',
    deadline: `${today}T18:00`
  })
  addGoal('overdue', day(-3), 'Rotate staging API keys', {
    groupTag: 'devops',
    deadline: day(-1)
  })
  addGoal('stale', day(-6), 'Remove the legacy order endpoint', {
    groupTag: 'backend'
  })
  addGoal('upcoming', today, 'Freeze the public API contract', {
    groupTag: 'backend',
    deadline: day(5)
  })
  addGoal(
    'long-title',
    today,
    'Reconcile reserved, available and in-transit stock across every warehouse when a partially shipped order is cancelled and returned',
    { groupTag: 'backend' }
  )
  addGoal('study', today, 'Study SQL window functions', {
    goalType: 'learning',
    groupTag: 'learning',
    groupColor: 'learning-red'
  })

  const backlog: [title: string, group: string, dayOffset: number][] = [
    ['Add bulk edit to the product catalog', 'frontend', 0],
    ['Design the returns analytics screen', 'design', 0],
    ['Add retry limits to webhook delivery', 'backend', 0],
    ['Cover stock transfers with load tests', 'testing', 0],
    ['Write the API migration guide', 'docs', 0],
    ['Cache the sales dashboard totals', 'backend', 0],
    ['Set up preview deployments', 'devops', 1],
    ['Add keyboard navigation to pick lists', 'frontend', 1],
    ['Review the permissions matrix', 'planning', 1],
    ['Test barcode scanning on low-end devices', 'testing', 2],
    ['Design the mobile order timeline', 'design', 2],
    ['Document disaster recovery steps', 'docs', 3],
    ['Automate database restore drills', 'devops', 4],
    ['Draft the Atlas 2.1 roadmap', 'planning', 7]
  ]
  backlog.forEach(([title, groupTag, dayOffset], i) =>
    addGoal(`backlog-${i + 1}`, day(dayOffset), title, { groupTag })
  )

  const active = addGoal('in-progress', today, 'Build the warehouse settings screen', {
    groupTag: 'frontend',
    status: 'in_progress'
  })
  const flaky = addGoal('flaky-test', today, 'Debug the flaky checkout test', {
    groupTag: 'testing',
    status: 'in_progress'
  })
  const done = addGoal('done', today, 'Review the carrier integration pull request', {
    groupTag: 'backend',
    status: 'done',
    completedAt: nowIso
  })
  const doneDocs = addGoal('done-docs', today, 'Update the changelog', {
    groupTag: 'docs',
    status: 'done',
    completedAt: nowIso
  })

  // A carried task: the original is hidden from the board, its minutes still count
  const original = addGoal('carried-from', day(-1), 'Write the database upgrade guide', {
    groupTag: 'docs',
    carriedToDate: today,
    deletedAt: nowIso
  })
  addGoal('carried-to', today, original.title, {
    groupTag: 'docs',
    carriedFromDate: original.date,
    carriedFromGoalId: original.id
  })
  addLog(parseLocalDate(original.date).setHours(20, 0, 0, 0), 35, { goal: original })

  // Today's sessions run back from now, so they never lie in the future
  const sessions: [minutes: number, options: LogOptions][] = [
    [25, { goal: active, note: 'Layout finished, validation is next' }],
    [10, { activityType: 'break' }],
    [35, { goal: flaky, productiveMinutes: 28 }],
    [15, { text: 'Answered code review comments' }],
    [20, { text: 'Unclassified time', activityType: undefined, productiveMinutes: undefined }],
    [30, { goal: done }],
    [18, { goal: doneDocs }]
  ]
  const midnight = parseLocalDate(today).setHours(0, 0, 0, 0)
  let end = now.getTime() - 5 * MINUTE
  for (const [minutes, options] of sessions) {
    const start = end - minutes * MINUTE
    if (start < midnight) break
    addLog(start, minutes, options)
    end = start - 2 * MINUTE
  }
}

function seedTrash(): void {
  const titles: [title: string, group?: string][] = [
    ['Evaluate the old message queue', 'backend'],
    ['Build a print-only catalog view', 'frontend'],
    ['Duplicate: fix invoice rounding'],
    ['Support legacy browser layouts', 'frontend'],
    ['Draft the retired pricing page', 'design'],
    ['Migrate the abandoned prototype', 'devops'],
    ['Test the discontinued carrier', 'testing'],
    ['Plan the cancelled plugin store', 'planning']
  ]
  titles.forEach(([title, groupTag], i) => {
    const date = day(-(i + 1))
    addGoal(`trash-${i + 1}`, date, title, { groupTag, deletedAt: at(date, 12) })
  })
}

function seedLearning(): void {
  const evening = new Map<string, number>()
  /** Logs a study session in the day's next free evening slot and returns when it ended. */
  const study = (date: string, minutes: number, goal: Task): string => {
    const start = evening.get(date) ?? parseLocalDate(date).setHours(20, 40, 0, 0)
    const end = start + minutes * MINUTE
    evening.set(date, end)
    goal.completedAt = new Date(end).toISOString()
    addLog(start, minutes, { goal })
    return goal.completedAt
  }
  // Completed stages get a finished revision task; due ones stay pending for the app to schedule
  const add = (
    id: string,
    title: string,
    originOffset: number,
    completed: 0 | 1 | 2 | 3,
    extra: Partial<LearningTrack> = {}
  ): void => {
    const trackId = `seed-track-${id}`
    const originDate = day(originOffset)
    const learning = { goalType: 'learning', groupTag: 'learning', status: 'done' } as const
    const origin = addGoal(`learn-${id}`, originDate, title, {
      ...learning,
      groupColor: 'learning-red'
    })
    const createdAt = study(originDate, 60, origin)

    const dates = [1, 7, 30].map((n) => shiftDate(originDate, n))
    const colors = ['learning-red', 'learning-yellow', 'learning-green']
    const stages = dates.map(
      (date, i): { status: LearningRevisionStatus; goalId?: string; completedAt?: string } => {
        if (i >= completed) return { status: 'pending' }
        const goal = addGoal(`learn-${id}-${i + 1}`, date, `Revise: ${title}`, {
          ...learning,
          groupColor: colors[i],
          learningTrackId: trackId,
          learningStage: (i + 1) as 1 | 2 | 3
        })
        const completedAt = study(date, 30, goal)
        return { status: 'completed', goalId: goal.id, completedAt }
      }
    )

    tracks.push({
      id: trackId,
      title,
      originalGoalId: origin.id,
      originDate,
      currentStage: completed + 1,
      status: completed === 3 ? 'mastered' : 'active',
      day1Date: dates[0],
      day1Status: stages[0].status,
      day1GoalId: stages[0].goalId,
      day1CompletedAt: stages[0].completedAt,
      day7Date: dates[1],
      day7Status: stages[1].status,
      day7GoalId: stages[1].goalId,
      day7CompletedAt: stages[1].completedAt,
      day30Date: dates[2],
      day30Status: stages[2].status,
      day30GoalId: stages[2].goalId,
      day30CompletedAt: stages[2].completedAt,
      createdAt,
      ...extra
    })
  }
  add('day1-due', 'TypeScript generics', -1, 0)
  add('day1-overdue', 'HTTP caching', -4, 0)
  add('day7-upcoming', 'Docker networking', -3, 1)
  add('day7-soon', 'OAuth 2.0 flows', -5, 1)
  add('day7-due', 'Database indexing', -7, 1)
  add('day7-overdue', 'Event-driven architecture', -9, 1)
  add('day30-upcoming', 'CSS grid', -15, 2)
  add('day30-later', 'GraphQL schema design', -20, 2)
  add('day30-soon', 'Load testing', -27, 2)
  add('day30-due', 'Demand forecasting basics', -30, 2, { note: 'Needed for the forecast model' })
  add('mastered', 'Git internals', -45, 3)
  add('mastered-sql', 'SQL transactions', -60, 3)
  add('mastered-a11y', 'Accessible forms', -75, 3)
  add('mastered-react', 'React rendering', -95, 3)
  add('mastered-rest', 'REST API design', -120, 3)
  add('mastered-ci', 'CI pipelines', -150, 3)
  add('paused', 'Kubernetes operators', -10, 1, { status: 'paused' })
}

function insert(db: Database.Database, table: string, rows: object[]): void {
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))]
  const stmt = db.prepare(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((c) => `@${c}`).join(', ')})`
  )
  for (const row of rows as Record<string, unknown>[]) {
    stmt.run(Object.fromEntries(columns.map((c) => [c, row[c] ?? null])))
  }
}

/** Removes seeded records and everything the app derived from them. */
function clearSeed(db: Database.Database): number {
  // The app creates tasks from revisions, carried copies of tasks, and
  // learning tracks (with revisions of their own) for completed study tasks
  db.exec(`
    CREATE TEMP TABLE seeded AS
      WITH RECURSIVE related(kind, id) AS (
        SELECT 'goal', id FROM daily_goals
          WHERE id LIKE 'seed-%'
        UNION
        SELECT 'track', id FROM learning_tracks WHERE id LIKE 'seed-%'
        UNION
        SELECT 'goal', g.id FROM daily_goals g JOIN related r
          ON (r.kind = 'goal' AND g.carriedFromGoalId = r.id)
          OR (r.kind = 'track' AND g.learningTrackId = r.id)
        UNION
        SELECT 'track', t.id FROM learning_tracks t JOIN related r
          ON r.kind = 'goal' AND t.originalGoalId = r.id
      )
      SELECT kind, id FROM related
  `)
  const usedColors = db
    .prepare(
      `SELECT DISTINCT groupTag AS tag, groupColor AS color FROM daily_goals
       WHERE id LIKE 'seed-%' AND groupTag IS NOT NULL AND groupColor IS NOT NULL`
    )
    .all() as { tag: string; color: string }[]
  let changes = 0
  // Logs are permanent; seeded ones are sample data, so the trigger is lifted just for them
  db.exec(`DROP TRIGGER IF EXISTS ${LOGS_PERMANENT_TRIGGER}`)
  const seededLogs = `SELECT id FROM logs WHERE id LIKE 'seed-%'
       OR goalId IN (SELECT id FROM seeded WHERE kind = 'goal')`
  for (const sql of [
    `DELETE FROM log_goals WHERE logId IN (${seededLogs})`,
    `DELETE FROM logs WHERE id IN (${seededLogs})`,
    "DELETE FROM daily_goals WHERE id IN (SELECT id FROM seeded WHERE kind = 'goal')",
    "DELETE FROM learning_tracks WHERE id IN (SELECT id FROM seeded WHERE kind = 'track')",
    "DELETE FROM purged_records WHERE id LIKE 'seed-%'"
  ]) {
    changes += db.prepare(sql).run().changes
  }
  db.exec('DROP TABLE seeded')
  initDatabaseSchema(db)
  // Keep group colors that were changed or are still in use by other tasks
  const dropColor = db.prepare(
    `DELETE FROM group_colors WHERE tag = @tag AND color = @color
       AND NOT EXISTS (SELECT 1 FROM daily_goals WHERE groupTag = @tag)`
  )
  for (const row of usedColors) changes += dropColor.run(row).changes
  return changes
}

function writeSeed(db: Database.Database): void {
  seedHistory()
  seedBoard()
  seedTrash()
  seedLearning()

  const stamp = { updatedAt: nowIso }
  // Tasks and tracks reference each other, so tasks are linked once both exist
  insert(
    db,
    'daily_goals',
    goals.map((g) => ({
      ...g,
      ...stamp,
      learningTrackId: undefined,
      effectiveDate: g.completedAt ? localDateStr(new Date(g.completedAt)) : g.date
    }))
  )
  insert(
    db,
    'learning_tracks',
    tracks.map((t) => ({ ...t, ...stamp }))
  )
  const link = db.prepare('UPDATE daily_goals SET learningTrackId = ? WHERE id = ?')
  for (const g of goals) if (g.learningTrackId) link.run(g.learningTrackId, g.id)
  insert(
    db,
    'logs',
    logs.map((l) => ({
      ...l,
      ...stamp,
      date: localDateStr(new Date(l.startedAt ?? l.timestamp))
    }))
  )

  const color = db.prepare(
    'INSERT OR IGNORE INTO group_colors (tag, color, updatedAt) VALUES (?, ?, ?)'
  )
  for (const [tag, value] of Object.entries(GROUPS)) color.run(tag, value, nowIso)
  db.prepare(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ('hasCompletedOnboarding', 'true')"
  ).run()
}

function defaultDbPath(): string {
  const appData =
    process.platform === 'win32'
      ? (process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'))
      : process.platform === 'darwin'
        ? path.join(os.homedir(), 'Library', 'Application Support')
        : (process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config'))
  return path.join(appData, 'era (dev)', 'database.db')
}

function main(): void {
  const { values: args } = parseArgs({
    args: process.argv.slice(2),
    options: {
      clear: { type: 'boolean', default: false },
      db: { type: 'string' },
      'allow-sync': { type: 'boolean', default: false }
    }
  })
  const dbPath = path.resolve(args.db ?? defaultDbPath())
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })

  const db = new Database(dbPath)
  try {
    db.pragma('busy_timeout = 5000')
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    initDatabaseSchema(db)

    const token = db
      .prepare("SELECT value FROM settings WHERE key = 'driveRefreshToken'")
      .pluck()
      .get() as string | null | undefined
    const isConnected = Boolean(token) && token !== 'null' && token !== '""'
    if (isConnected && !args['allow-sync']) {
      throw new Error(
        'Google Drive is connected, so sample data could be synced to it. ' +
          'Disconnect it in the app first, or pass --allow-sync.'
      )
    }

    let removed = 0
    db.transaction(() => {
      removed = clearSeed(db)
      if (!args.clear) writeSeed(db)
    }).immediate()

    console.log(`Database: ${dbPath}`)
    console.log(`Removed ${removed} previously seeded records.`)
    if (!args.clear) {
      console.log(
        `Seeded ${goals.length} tasks, ${logs.length} logs and ${tracks.length} learning tracks.`
      )
    }
    console.log('If era is open, quit it from the tray and start it again.')
  } finally {
    db.close()
  }
}

try {
  main()
} catch (err) {
  console.error(`Seeding failed: ${err instanceof Error ? err.message : err}`)
  process.exitCode = 1
}
