import type Database from 'better-sqlite3'

export const SCHEMA_VERSION = 2

export class UnsupportedSchemaVersionError extends Error {
  constructor(foundVersion: number) {
    super(
      `This database was made by an older development version (schema v${foundVersion}, expected v${SCHEMA_VERSION}). Delete the local database file and Drive data to start fresh.`
    )
    this.name = 'UnsupportedSchemaVersionError'
  }
}

/** Rejects existing databases created under an older baseline schema version without modifying them. */
export function assertCompatibleSchemaVersion(db: Database.Database): void {
  const version = Number(db.pragma('user_version', { simple: true }) ?? 0)
  if (version >= SCHEMA_VERSION) return
  if (version > 0) {
    throw new UnsupportedSchemaVersionError(version)
  }
  const existing = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' LIMIT 1"
    )
    .get()
  if (existing) {
    throw new UnsupportedSchemaVersionError(0)
  }
}

/**
 * Refuses every DELETE on logs. Only deleting all data lifts it, within its own transaction, and
 * the developer seed script, for its own records.
 */
export const LOGS_PERMANENT_TRIGGER = 'trg_logs_permanent'

/** Logged time is permanent: nothing in the app may delete it, whatever the code path */
export const CREATE_LOGS_PERMANENT_TRIGGER = `
    CREATE TRIGGER IF NOT EXISTS ${LOGS_PERMANENT_TRIGGER}
    BEFORE DELETE ON logs
    BEGIN
      SELECT RAISE(ABORT, 'Logs are permanent and cannot be deleted');
    END;`

/**
 * Initializes the full database schema for era.
 * Single consolidated baseline schema without incremental migration overhead.
 */
export function initDatabaseSchema(db: Database.Database): void {
  assertCompatibleSchemaVersion(db)
  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_state (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS learning_items (
      id TEXT PRIMARY KEY NOT NULL,
      source TEXT NOT NULL CHECK(source IN ('era', 'mad')),
      topicId TEXT NOT NULL,
      topicTitle TEXT NOT NULL,
      conceptRef TEXT,
      title TEXT NOT NULL,
      originalGoalId TEXT,
      note TEXT,
      startAt TEXT NOT NULL,
      startStep INTEGER NOT NULL DEFAULT 1 CHECK(startStep BETWEEN 1 AND 5),
      startDue TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'paused')),
      step INTEGER NOT NULL,
      dueDate TEXT NOT NULL,
      missStreak INTEGER NOT NULL DEFAULT 0,
      lastMissDay TEXT,
      sureMiss INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      deletedAt TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_learning_items_due
      ON learning_items(status, dueDate) WHERE deletedAt IS NULL;
    CREATE INDEX IF NOT EXISTS idx_learning_items_topic ON learning_items(topicId);

    CREATE TABLE IF NOT EXISTS learning_questions (
      id TEXT PRIMARY KEY NOT NULL,
      itemId TEXT NOT NULL,
      question TEXT NOT NULL,
      answerKey TEXT NOT NULL,
      why TEXT,
      mode TEXT NOT NULL DEFAULT 'type' CHECK(mode IN ('type', 'do')),
      seconds INTEGER,
      flaggedAt TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_learning_questions_item ON learning_questions(itemId);

    CREATE TABLE IF NOT EXISTS learning_reviews (
      id TEXT PRIMARY KEY NOT NULL,
      itemId TEXT NOT NULL,
      questionId TEXT,
      question TEXT,
      answerKey TEXT,
      at TEXT NOT NULL,
      day TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('direct', 'retry', 'implied', 'taught', 'regrade')),
      result TEXT CHECK(result IN ('pass', 'miss')),
      regradeOf TEXT,
      said TEXT,
      hints INTEGER,
      sure INTEGER CHECK(sure IN (0, 1)),
      mode TEXT NOT NULL DEFAULT 'type' CHECK(mode IN ('type', 'do')),
      seconds REAL,
      source TEXT NOT NULL CHECK(source IN ('era', 'mad'))
    );
    CREATE INDEX IF NOT EXISTS idx_learning_reviews_item ON learning_reviews(itemId, at);
    CREATE INDEX IF NOT EXISTS idx_learning_reviews_day ON learning_reviews(day);

    CREATE TABLE IF NOT EXISTS learning_offers (
      id TEXT PRIMARY KEY NOT NULL,
      topicId TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('lesson', 'mission')),
      title TEXT NOT NULL,
      task TEXT,
      ask TEXT,
      minutes INTEGER,
      goalId TEXT,
      hiddenOn TEXT,
      report TEXT,
      doneAt TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      deletedAt TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_learning_offers_topic ON learning_offers(topicId, kind);

    CREATE TABLE IF NOT EXISTS studies (
      id TEXT PRIMARY KEY NOT NULL,
      data TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS horizon_goals (
      id TEXT PRIMARY KEY NOT NULL,
      horizon TEXT NOT NULL CHECK(horizon IN ('week', 'month', 'quarter', 'half_year', 'year', 'decade', 'thirty_years', 'life')),
      periodKey TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      note TEXT,
      status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned', 'in_progress', 'done')),
      parentGoalId TEXT REFERENCES horizon_goals(id) ON DELETE SET NULL,
      groupTag TEXT COLLATE NOCASE,
      groupColor TEXT,
      sortOrder REAL,
      carriedFromPeriod TEXT,
      carriedToPeriod TEXT,
      carriedFromGoalId TEXT REFERENCES horizon_goals(id) ON DELETE SET NULL,
      createdAt TEXT NOT NULL DEFAULT '',
      completedAt TEXT,
      reopenedAt TEXT,
      restoredAt TEXT,
      updatedAt TEXT,
      deletedAt TEXT,
      CHECK(deletedAt IS NULL OR length(deletedAt) > 0)
    );

    CREATE INDEX IF NOT EXISTS idx_horizon_goals_scope
      ON horizon_goals(horizon, periodKey, sortOrder, createdAt)
      WHERE deletedAt IS NULL;
    CREATE INDEX IF NOT EXISTS idx_horizon_goals_parent
      ON horizon_goals(parentGoalId)
      WHERE deletedAt IS NULL;
    CREATE INDEX IF NOT EXISTS idx_horizon_goals_status_deleted
      ON horizon_goals(status, deletedAt);
    CREATE INDEX IF NOT EXISTS idx_horizon_goals_updatedAt
      ON horizon_goals(updatedAt);
    CREATE INDEX IF NOT EXISTS idx_horizon_goals_carriedFrom
      ON horizon_goals(carriedFromGoalId);

    CREATE TABLE IF NOT EXISTS daily_goals (
      id TEXT PRIMARY KEY NOT NULL,
      date TEXT NOT NULL DEFAULT '',
      effectiveDate TEXT,
      title TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned', 'in_progress', 'done')),
      deadline TEXT,
      createdAt TEXT NOT NULL DEFAULT '',
      completedAt TEXT,
      carriedFromDate TEXT,
      carriedToDate TEXT,
      carriedFromGoalId TEXT REFERENCES daily_goals(id) ON DELETE SET NULL,
      note TEXT,
      groupTag TEXT COLLATE NOCASE,
      groupColor TEXT,
      sortOrder REAL,
      goalType TEXT DEFAULT 'work' CHECK(goalType IN ('work', 'learning') OR goalType IS NULL),
      recallTopicId TEXT,
      recallTaskKind TEXT CHECK(recallTaskKind IN ('recall', 'fix', 'lesson', 'mission')),
      horizonGoalId TEXT REFERENCES horizon_goals(id) ON DELETE SET NULL,
      badVersion TEXT,
      worstVersion TEXT,
      activeTier TEXT CHECK(activeTier IN ('ideal', 'bad', 'worst') OR activeTier IS NULL),
      restoredAt TEXT,
      reopenedAt TEXT,
      updatedAt TEXT,
      deletedAt TEXT,
      CHECK(deletedAt IS NULL OR length(deletedAt) > 0)
    );

    CREATE INDEX IF NOT EXISTS idx_daily_goals_date ON daily_goals(date);
    CREATE INDEX IF NOT EXISTS idx_daily_goals_effectiveDate ON daily_goals(effectiveDate);
    CREATE INDEX IF NOT EXISTS idx_daily_goals_updatedAt ON daily_goals(updatedAt);
    CREATE INDEX IF NOT EXISTS idx_daily_goals_deletedAt ON daily_goals(deletedAt);
    CREATE INDEX IF NOT EXISTS idx_daily_goals_groupTag ON daily_goals(groupTag) WHERE deletedAt IS NULL;
    CREATE INDEX IF NOT EXISTS idx_daily_goals_status_deleted ON daily_goals(status, deletedAt);
    CREATE INDEX IF NOT EXISTS idx_daily_goals_board ON daily_goals(deletedAt, status, date);
    CREATE INDEX IF NOT EXISTS idx_daily_goals_heatmap ON daily_goals(status, deletedAt, completedAt, date);
    CREATE INDEX IF NOT EXISTS idx_daily_goals_effective_done ON daily_goals(effectiveDate, status, deletedAt);
    CREATE INDEX IF NOT EXISTS idx_daily_goals_carriedToDate ON daily_goals(carriedToDate);
    CREATE INDEX IF NOT EXISTS idx_daily_goals_carriedFromGoalId ON daily_goals(carriedFromGoalId);
    CREATE INDEX IF NOT EXISTS idx_daily_goals_active_board ON daily_goals(date, sortOrder, createdAt) WHERE deletedAt IS NULL AND status IN ('planned', 'in_progress');
    CREATE INDEX IF NOT EXISTS idx_daily_goals_done_board ON daily_goals(date, completedAt) WHERE deletedAt IS NULL AND status = 'done';
    CREATE INDEX IF NOT EXISTS idx_daily_goals_recallTopicId ON daily_goals(recallTopicId);
    CREATE INDEX IF NOT EXISTS idx_daily_goals_horizonGoalId ON daily_goals(horizonGoalId) WHERE deletedAt IS NULL;

    CREATE TABLE IF NOT EXISTS logs (
      id TEXT PRIMARY KEY NOT NULL,
      timestamp TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL DEFAULT '',
      startedAt TEXT,
      endedAt TEXT,
      -- No foreign key: a log can arrive by sync before its task does, and must keep the link
      goalId TEXT,
      goalTitle TEXT,
      goalIds TEXT,
      goalTitles TEXT,
      note TEXT,
      activityType TEXT CHECK(activityType IN ('productive', 'break') OR activityType IS NULL),
      durationMinutes REAL,
      productiveMinutes REAL,
      date TEXT NOT NULL DEFAULT '',
      updatedAt TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_logs_date ON logs(date);
    CREATE INDEX IF NOT EXISTS idx_logs_goalId ON logs(goalId);
    CREATE INDEX IF NOT EXISTS idx_logs_updatedAt ON logs(updatedAt);
    CREATE INDEX IF NOT EXISTS idx_logs_heatmap ON logs(activityType, date);

    ${CREATE_LOGS_PERMANENT_TRIGGER}

    -- Every task a log is for, by its own key, so a task's time is found without reading every
    -- log. Kept by the triggers below from goalId and goalIds; never written by the app itself.
    CREATE TABLE IF NOT EXISTS log_goals (
      goalId TEXT NOT NULL,
      logId TEXT NOT NULL,
      PRIMARY KEY (goalId, logId)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_log_goals_logId ON log_goals(logId);

    CREATE TRIGGER IF NOT EXISTS trg_logs_link_goals_insert
    AFTER INSERT ON logs
    BEGIN
      DELETE FROM log_goals WHERE logId = NEW.id;
      -- UNION, not OR IGNORE: an upsert's own conflict policy overrides the one inside a trigger
      INSERT INTO log_goals (goalId, logId)
        SELECT NEW.goalId, NEW.id WHERE NEW.goalId IS NOT NULL AND TRIM(NEW.goalId) != ''
        UNION
        SELECT value, NEW.id FROM json_each(CASE WHEN json_valid(NEW.goalIds) THEN NEW.goalIds ELSE '[]' END)
        WHERE type = 'text' AND TRIM(value) != '';
    END;
    CREATE TRIGGER IF NOT EXISTS trg_logs_link_goals_update
    AFTER UPDATE OF id, goalId, goalIds ON logs
    BEGIN
      DELETE FROM log_goals WHERE logId = OLD.id;
      -- UNION, not OR IGNORE: an upsert's own conflict policy overrides the one inside a trigger
      INSERT INTO log_goals (goalId, logId)
        SELECT NEW.goalId, NEW.id WHERE NEW.goalId IS NOT NULL AND TRIM(NEW.goalId) != ''
        UNION
        SELECT value, NEW.id FROM json_each(CASE WHEN json_valid(NEW.goalIds) THEN NEW.goalIds ELSE '[]' END)
        WHERE type = 'text' AND TRIM(value) != '';
    END;
    -- A task deleted for good leaves its logs without a link, as a foreign key would. A log for
    -- several tasks keeps the others, with their titles at the same places, and the first of them
    -- becomes its main task. Not synced: every device purges the task and repeats this itself.
    CREATE TRIGGER IF NOT EXISTS trg_logs_unlink_deleted_goal
    AFTER DELETE ON daily_goals
    BEGIN
      UPDATE logs SET
        goalIds = (
          SELECT CASE WHEN count(*) = 0 THEN NULL ELSE json_group_array(value) END FROM (
            SELECT value FROM json_each(CASE WHEN json_valid(logs.goalIds) THEN logs.goalIds ELSE '[]' END)
            WHERE value IS NOT OLD.id ORDER BY key
          )
        ),
        goalTitles = CASE WHEN json_valid(logs.goalIds) AND json_valid(logs.goalTitles) THEN (
          SELECT CASE WHEN count(*) = 0 THEN NULL ELSE json_group_array(value) END FROM (
            SELECT value FROM json_each(logs.goalTitles)
            WHERE json_extract(logs.goalIds, '$[' || key || ']') IS NOT OLD.id ORDER BY key
          )
        ) ELSE logs.goalTitles END,
        goalId = CASE WHEN logs.goalId IS NOT OLD.id THEN logs.goalId ELSE (
          SELECT value FROM json_each(CASE WHEN json_valid(logs.goalIds) THEN logs.goalIds ELSE '[]' END)
          WHERE value IS NOT OLD.id ORDER BY key LIMIT 1
        ) END
      WHERE id IN (SELECT logId FROM log_goals WHERE goalId = OLD.id);
    END;

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS group_colors (
      tag TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
      color TEXT NOT NULL,
      updatedAt TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS purged_records (
      id TEXT PRIMARY KEY NOT NULL,
      entity TEXT NOT NULL,
      purgedAt TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_purged_records_entity ON purged_records (entity);
    CREATE INDEX IF NOT EXISTS idx_purged_records_purgedAt ON purged_records (purgedAt);

    CREATE TABLE IF NOT EXISTS conditioning_entries (
      id TEXT PRIMARY KEY NOT NULL,
      goalLabel TEXT NOT NULL,
      thought TEXT NOT NULL,
      bodySignal TEXT,
      category TEXT NOT NULL CHECK(category IN ('money', 'status', 'belonging', 'identity', 'worthiness', 'other')),
      nextStep TEXT,
      horizonGoalId TEXT REFERENCES horizon_goals(id) ON DELETE SET NULL,
      createdAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_conditioning_entries_createdAt
      ON conditioning_entries(createdAt DESC);
  `)

  db.pragma(`user_version = ${SCHEMA_VERSION}`)
}
