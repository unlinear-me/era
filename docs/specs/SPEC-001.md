# SPEC-001: Recall Schedule That Keeps Going and Reacts to Misses

- **Status**: `APPROVED`
- **Priority**: `P0`
- **Depends On**: _None_
- **Related ADR**: `docs/adr/0001-permanent-logs-and-baseline-schema.md` (slice 3 changes its `SCHEMA_VERSION` to 2)

> Remove this spec file and its row from `docs/specs/OVERVIEW.md` once merged (git history preserves completed specs).

## 1. Problem & Context

Finishing a learning task creates a track with revisions on days 1, 7 and 30. Three things limit it:

1. **It stops.** After day 30 the track is `mastered` and is never asked about again.
2. **It never tests anything.** Marking `Revise: <title>` as done counts as remembering it, and there is no way to record a miss.
3. **It blocks its own tasks.** era creates `Revise: database`, then shows the "too vague" dialog when the user starts it, because no start path exempts revisions.

In a simulation using FSRS's published default model of forgetting, 1-7-30 left about 69% recall after a year. The schedule below left about 92%, for roughly 7 reviews in the first year instead of 3. That is a model, not user data, and it assumes every review is a real attempt to recall.

This spec is useful without MAD. [SPEC-003](SPEC-003.md) builds on it.

### What the research supports

| Finding                                                                                                                                                                                                                                                                          | What it means here                                                             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| The best gap grows with how long you want to remember: 1 day for a test a week later, 21 days for one a year later. Too long a gap costs much less than too short a one ([Cepeda et al., 2008](https://escholarship.org/uc/item/0kp5q19x))                                       | Waits start at 1 day and grow. A late review is not a disaster                 |
| Growing gaps and equal gaps did about equally well, g = 0.034 ([meta-analysis](https://link.springer.com/article/10.1007/s10648-020-09572-8), abstract only)                                                                                                                     | The exact numbers matter less than spacing at all, so one simple table is fine |
| Adults counted 55% of their wrong answers as right without feedback, and 25% when shown the full definition (Rawson & Dunlosky, 2007, as reported in [Van Loon & Roebers, 2017](https://boris.unibe.ch/108582/8/Van%20Loon%20%26%20Roebers%202017%20ACP.pdf); original not read) | Always show something to check against, and never treat self-marking as exact  |
| Practice questions help with new problems (d = 0.40), but less when early answers are mostly wrong ([Pan & Rickard, 2018](https://sc-pan.github.io/pdf/PR_2018.pdf))                                                                                                             | A missed idea is asked again before the session ends                           |

## 2. User Types & Scope

- **Affected windows/surfaces**: Main app (`index.html`), Sync/Backup
- **Goals (in scope)**:
  - One schedule for everything learned, with no end date, that shortens after a miss.
  - Recall tasks that ask a question and record the answer.
  - A daily limit, so a backlog never becomes a wall.
- **Non-goals (explicitly out of scope)**:
  - FSRS or per-person tuning. In the same simulation it did no better than these fixed steps. Revisit it if users need a different recall target per goal.
  - AI grading, or any network call.
  - Writing flashcards inside era.

## 3. Functional Requirements

**Schedule**

- **FR-1 (Steps)**: Each item sits on one of five steps, with waits of 1, 4, 14, 45 and 180 days. Section 6 has the exact rules. The last step repeats, so an item is never finished.
- **FR-2 (New item)**: Completing a learning task creates one item, first due the next day. Copies of the task carried to other days count as the same task. Completing a recall, fix, lesson or mission task never creates an item. [SPEC-006](SPEC-006.md) adds the last two.
- **FR-3 (Reopening)**: Reopening the original task removes its item and the item's planned recall task, if nothing has been answered yet. Otherwise the item stays. Editing a completed task's title or note updates its item.

**Recall tasks**

- **FR-4 (Creation)**: Each day, era creates at most one recall task per topic with due items. An item from a learning task is its own topic. Titles are `Recall: <title>` for one item and `Recall <n> ideas from <topic>, <m> min` for several.
- **FR-5 (Unfinished tasks)**: If an unfinished recall task for the topic is already on the board, from any day, era uses it and updates its title while it is still planned. If nothing in a planned task is due any more, era removes it.
- **FR-6 (Deleting)**: Deleting a recall task skips its topic for today only.
- **FR-7 (Stop asking)**: A recall task has a **Stop asking about this** action that pauses its topic, with **Undo** in the toast. Settings lists paused topics with a **Resume** button. A resumed topic keeps its steps.
- **FR-8 (Daily limit)**: `Recall time per day` (default 15 minutes, from 5 to 60) caps how many items are asked across all topics. The oldest due date goes first, then the lower step. Items answered today count toward the cap. Items that don't fit stay due, and era never shows an overdue count.
- **FR-9 (Vagueness dialog)**: Recall, fix, lesson and mission tasks skip the vagueness check on every path that starts a task: drag, menu, bulk move, promote and reopen.

**Recall screen**

- **FR-10 (Opening)**: Starting a recall task starts its focus session as usual and opens the recall screen. A task that starts because of a sync doesn't open it. Closing the screen keeps the answers so far, and the card's **Continue recall** button reopens it.
- **FR-11 (Answer first)**: era shows the question and takes a typed answer. **Sure** and **Not sure** take the place of a Submit button, and either one submits. **I don't know** records a miss. The answer key appears only after one of the three.
- **FR-12 (Marking)**: The answer and the key appear together, with **Got it** and **Missed it** and the line `Got it means you had every main idea.` After a miss, era also shows the question's reason, labelled `Why`, if it has one. The last mark can be changed until the session ends.
- **FR-13 (Items from learning tasks)**: The question is `From memory, what were the main ideas of "<title>"?` The key is the task's note, followed by the user's check-in notes for it, labelled `Your notes at the time`.
- **FR-14 (No key)**: If there is no note at all, era says `You have no notes on this. Check your source, then mark yourself.` and offers one field to write down the main ideas. The text is saved as the item's note and becomes its key next time.
- **FR-15 (Try again)**: A missed item comes back at the end of the same session until it is recalled once, at most two extra times. These tries have one **Submit** button. They are stored but never change the schedule.
- **FR-16 (Finishing)**: The task completes when every item has been marked and its extra tries are done. Marking the task done by hand records no reviews, and unanswered items are asked again the next day.
- **FR-17 (Repeated misses)**: An item is marked `needsFix` after misses on two different days in a row, or after one miss marked **Sure**. SPEC-003 uses this; here the item is simply asked again the next day.

## 4. Non-Functional Requirements & Constraints

- **Performance**: Finding due items uses an index on the stored due date. Recomputing one item after a review takes under 5 ms with 200 reviews.
- **Offline / Local-first**: No network access.
- **Cross-platform**: Days come from `getTodayDate()` and `shiftDate()`, so a daylight-saving change never moves a due date.
- **Accessibility**: The whole recall screen works from the keyboard, and the result of each answer is announced to screen readers.
- **No backward compatibility**: Existing databases are wiped, not upgraded, as ADR-0001 says. They hold only test data.

## 5. Security, Privacy & Data Integrity

- **IPC sender authority**: `main` for every channel in this spec.
- **Input validation**: IDs through `isValidId`; answers and notes up to 4,000 characters; `result` must be `pass` or `miss`; `sure` must be `true`, `false` or left out; `seconds` must be finite and from 0 to 300. `AddGoal` and `UpdateGoal` ignore `recallTopicId` and `recallTaskKind` from the renderer: only the main process sets them.
- **Data permanence / sync impact**: Reviews are append-only: the repository has no update method, and a changed mark is a new row. There is no delete trigger like `trg_logs_permanent`, because SPEC-003 lets the user remove imported learning data.
- **Deleting all data** also clears the four new tables.
- **Secrets / external network / filesystem**: None.

## 6. Design & Contracts (LLD)

### Schema (`src/main/db/databaseSchema.ts`)

- Remove `learning_tracks`, and `daily_goals.learningTrackId` and `learningStage` with their index.
- Add `daily_goals.recallTopicId TEXT` and `daily_goals.recallTaskKind TEXT CHECK(recallTaskKind IN ('recall', 'fix', 'lesson', 'mission'))`, with an index on `recallTopicId`.
- Add four tables, including the columns and the `learning_offers` table that SPEC-003 and SPEC-006 fill, so the schema changes only once. None has a foreign key, for the reason ADR-0001 gives for `logs.goalId`: sync can deliver rows in any order.

```sql
CREATE TABLE IF NOT EXISTS learning_items (
  id TEXT PRIMARY KEY NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('era', 'mad')),
  topicId TEXT NOT NULL,        -- the item's own id, or 'mad:<topic-slug>'
  topicTitle TEXT NOT NULL,
  conceptRef TEXT,              -- MAD concept ID such as 'C4'
  title TEXT NOT NULL,
  originalGoalId TEXT,
  note TEXT,
  startAt TEXT NOT NULL,        -- reviews before this moment don't move the schedule
  startStep INTEGER NOT NULL DEFAULT 1 CHECK(startStep BETWEEN 1 AND 5),
  startDue TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'paused')),
  -- Computed from learning_reviews, stored only to find due items quickly. Never synced
  step INTEGER NOT NULL,
  dueDate TEXT NOT NULL,
  missStreak INTEGER NOT NULL DEFAULT 0,
  lastMissDay TEXT,
  sureMiss INTEGER NOT NULL DEFAULT 0, -- 1 if the last counted direct review is a miss marked Sure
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
  why TEXT,                     -- shown only after a miss
  mode TEXT NOT NULL DEFAULT 'type' CHECK(mode IN ('type', 'do')),
  seconds INTEGER,              -- timer length, only for 'do'
  flaggedAt TEXT,               -- the user marked the question as bad; never asked again
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_learning_questions_item ON learning_questions(itemId);

CREATE TABLE IF NOT EXISTS learning_reviews (
  id TEXT PRIMARY KEY NOT NULL,
  itemId TEXT NOT NULL,
  questionId TEXT,
  question TEXT,                -- as asked, so the record survives later edits
  answerKey TEXT,
  at TEXT NOT NULL,
  day TEXT NOT NULL,            -- local day when it happened; never recalculated
  kind TEXT NOT NULL CHECK(kind IN ('direct', 'retry', 'implied', 'taught', 'regrade')),
  result TEXT CHECK(result IN ('pass', 'miss')),
  regradeOf TEXT,
  said TEXT,                    -- the user's own words
  hints INTEGER,
  sure INTEGER CHECK(sure IN (0, 1)), -- empty when era didn't ask
  mode TEXT NOT NULL DEFAULT 'type' CHECK(mode IN ('type', 'do')),
  seconds REAL,
  source TEXT NOT NULL CHECK(source IN ('era', 'mad'))
);
CREATE INDEX IF NOT EXISTS idx_learning_reviews_item ON learning_reviews(itemId, at);
CREATE INDEX IF NOT EXISTS idx_learning_reviews_day ON learning_reviews(day);

CREATE TABLE IF NOT EXISTS learning_offers ( -- next lessons and missions, see SPEC-006
  id TEXT PRIMARY KEY NOT NULL,
  topicId TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('lesson', 'mission')),
  title TEXT NOT NULL,
  task TEXT,                    -- missions only
  ask TEXT,                     -- missions only
  minutes INTEGER,              -- lessons only
  goalId TEXT,                  -- first task made from this offer
  hiddenOn TEXT,                -- local day of "Not now"
  report TEXT,
  doneAt TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  deletedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_learning_offers_topic ON learning_offers(topicId, kind);
```

**Existing databases are wiped.** `CREATE TABLE IF NOT EXISTS` doesn't add columns, so this code can't use an older database. There is no upgrade code:

- `SCHEMA_VERSION` becomes 2. era refuses an existing database or backup with a lower version and says it was made by an older development version, instead of failing with `no such column`. It leaves the file untouched. Automatic recovery skips such backups.
- Before running slice 3, on each development device: use **Delete all data** in the old build, including Drive data and backups, then quit era and delete its database file. The button empties the tables but keeps their old structure, so both steps are needed. Without clearing Drive, old `Revise: …` tasks would sync back.

### Schedule rules (`src/shared/recallSchedule.ts`)

A pure function that replays an item's reviews, ordered by the moment in `at` and then by `id`. `wait(step)` is 1, 4, 14, 45 or 180 days. `window(step)` is half the wait, rounded down: 0, 2, 7, 22 or 90. The "last counted event" is the last `direct`, `implied` or `taught` event that had an effect.

| Event             | Condition                                                                                                          | Effect                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Start             | Always                                                                                                             | `step = startStep`, `due = startDue`                                    |
| Any               | `at` is before `startAt`                                                                                           | Kept as evidence, no effect                                             |
| `direct` + `pass` | Later day than the last counted event, and no earlier than `due - window(step)`                                    | `step` + 1 (max 5), `due = day + wait(step)`, miss streak reset         |
| `direct` + `pass` | Otherwise (same day, or too early)                                                                                 | Kept as evidence, no effect                                             |
| `direct` + `miss` | Always                                                                                                             | `step = 1`, `due = day + 1`, miss streak + 1 (once per day)             |
| `retry`           | Always                                                                                                             | Kept as evidence, no effect                                             |
| `implied`         | Later day than the last counted event, inside the window, no open misses, and no `implied` since the last `direct` | `due` = the later of `due` and `day + wait(step)`. The step never rises |
| `taught`          | Always                                                                                                             | `step = 1`, `due = day + 1`, miss streak reset                          |
| `regrade`         | Points to an existing review                                                                                       | Replaces that review's result before the replay; the latest one wins    |

`needsFix` means a miss streak of 2 or more, or `sureMiss = 1`. A counted `direct` pass, `taught`, or a `regrade` that turns the miss into a pass clears `sureMiss`. `sure` never changes a step or due date, so pressing the wrong button gains nothing.

### Creating and matching recall tasks

- **IDs**: an item's ID comes from the root of the learning task's carry chain, as the track's ID does today. A recall task's ID comes from topic and day, so two devices create the same task.
- **No task is created** if the topic has an unfinished recall task, if today's ID already exists in `daily_goals` or `purged_records`, or if a recall task of the topic was completed or moved to the trash today.
- **Carrying and reopening** copy `recallTopicId` and `recallTaskKind` to the new task.
- **Duplicates after a sync**: the rule that now removes duplicate revisions applies per topic and kind. Planned copies go to the trash, and started or completed tasks are never removed.
- **Reopening a completed recall task** keeps its answers. The screen asks whatever is still due, or says `Nothing left to recall today`.
- **Learning tasks completed again**: if the item exists, nothing changes. If it was removed by a reopen, it comes back with an `updatedAt` at least 61 seconds after its deletion, so the deletion doesn't win the next sync.
- **Minutes**: 1 minute per item until 20 timed typed recalls exist, then the median of the last 50. Time is measured from showing the question to submitting, up to 5 minutes.

### Sync and backup

- **`learning.json`** replaces `learning-tracks.json` and holds items, questions and offers, merged by `updatedAt` with the existing deletion rules. Computed columns are left out.
- **`reviews-YYYY-MM.json`** holds reviews by month, through the existing `syncDatedEntity`. One file for everything would be downloaded and uploaded again after every answer, and it would grow forever.
- Order: items, questions and offers, then goals, then reviews. Afterwards era recomputes every item whose reviews changed, so two devices can't disagree.
- Reviews and questions of a deleted item are dropped when merging, and so are the offers of a topic whose items are all deleted.
- `DirtyTracker`, `SyncTarget` and `SyncDirtyTargets` gain `reviewDates`.
- The old `learning-tracks.json` in Drive is ignored. **Delete all data** removes it with the other files.
- Backup recovery restores missing items like other records, missing questions and reviews like logs, then recomputes. `BackupRecoveryCounts.learningTracks` becomes `learningItems`.

### Shared types & IPC contract

Replace `src/shared/types/learning.ts`. Add these invoke channels:

| Channel                                                                                | Returns                                                                           |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `GetRecallSession(goalId)`                                                             | Items to ask, with questions and keys, and answers so far                         |
| `SubmitRecall({ id, goalId, itemId, questionId, said, sure, result, seconds, retry })` | How many items are left. `id` is made by the screen, so a double click saves once |
| `ChangeRecallMark({ reviewId, result })`                                               | How many items are left                                                           |
| `SaveRecallNote({ itemId, note })`                                                     | The updated item                                                                  |
| `SetRecallTopicPaused({ topicId, paused })`                                            | Success                                                                           |
| `GetPausedRecallTopics()`                                                              | Topic IDs and titles                                                              |

The renderer completes the task through the normal update path, so the timer and check-in behave as for any other task. `Recall time per day` is the synced setting `recallMinutesPerDay`, added to `settingsSanitizer.ts`.

### File placement

- **Main, rewritten**: `LearningRepository.ts`, `LearningService.ts`, `RevisionScheduler.ts` (renamed `RecallScheduler.ts`), `sync/entities/learningSync.ts`
- **Main, new**: `src/main/ipc/LearningIpcController.ts`, and `LearningOffersRepository.ts` for storing and syncing offers
- **Main, changed**:
  - Database: `databaseSchema.ts`, `databaseWipe.ts`, `dataManager.ts`
  - Tasks: `goalRow.ts`, `GoalsRepository.ts`, `DailyGoalsRepository.ts`, `dailyGoals/{carry,mutations,statements}.ts`, `TrashArchiveRepository.ts` (purging no longer moves stages), `GoalsIpcController.ts`
  - Sync and backup: `SyncEngine.ts`, `DirtyTracker.ts`, `datedFileSync.ts`, `dataBackup.ts`, `recover.ts`, `snapshotWorker.ts`
  - Other: `settingsSanitizer.ts`, `index.ts`
- **Preload**: `src/preload/index.ts`
- **Shared**: `recallSchedule.ts`, `ipcContract.ts`, `api.ts`, `types/{learning,task,sync,settings,ipc}.ts`
- **Renderer, new**: `src/renderer/src/features/recall/`
- **Renderer, changed**: `GoalCard.tsx`, `DailyGoalsPanel.tsx`, `GoalGroupSection.tsx`, `AddTaskCard.tsx`, `lib/{groupTheme,taskEdit}.ts`, `RestoreBackupModal.tsx`, the Settings panel
- **Elsewhere**: `scripts/seed.ts`, `README.md` (section 5), `docs/architecture.md`

### Key trade-offs

- **Oldest first is a simulation result, not user data.** With 4 new ideas and 15 recalls a day, asking lower steps first and asking the oldest first both ended near 94% recall. The longest wait past a due date fell from 17 days to 4.
- **Sure is a feeling.** Someone who always presses **Sure** gets more fix tasks in SPEC-003. One fix task per topic limits the cost.
- **Self-marking is generous.** Showing the key reduces this but doesn't remove it. SPEC-003 lets MAD recheck its own topics; for other items era accepts the user's judgment.
- **One question for a whole task** is coarse. It costs the user nothing to set up, and anyone who wants finer questions gets them from MAD.
- **A title the user edits** on a planned recall task is overwritten at the next update. Recall tasks belong to era.

## 7. Implementation Slices

1. `fix/recall-skips-vagueness-gate` — one shared `needsAmbiguityCheck(task)` helper for the places that start a task: `commitDrop.ts`, `useGoalsBulkOperations.ts`, `useGoalsCrudHandlers.ts` and `useGoalOperations.ts`. `AmbiguityModal.tsx` keeps its own check of the refined title. It works with today's `learningStage`, so it can ship first.
2. `feat/recall-schedule-rules` — the pure schedule function and its tests. Nothing uses it yet.
3. `feat/recall-tasks` — schema, repository, service, scheduler, sync, backup, IPC and the recall screen. These replace the old stages together, because recall tasks without a screen couldn't record anything.
4. `feat/recall-controls` — the daily limit setting, pause and resume, changing a mark, and saving a missing note.

## 8. Acceptance Criteria & Verification Plan

- [ ] **AC-1**: An item first due on 2 January 2026 and passed on each due date is next due on 6 January, 20 January, 6 March, then 2 September.
- [ ] **AC-2**: A miss on step 4 puts the item on step 1, due the next day.
- [ ] **AC-3**: A second pass on the same day changes nothing, and neither does a `retry`.
- [ ] **AC-4**: An `implied` event never raises a step, and a second one in a row has no effect.
- [ ] **AC-5**: Two devices that review the same item offline show the same step and due date after both sync, whichever syncs first.
- [ ] **AC-6**: With 40 items due and a 15-minute limit, era asks 15 and shows no overdue count.
- [ ] **AC-7**: `Recall: database` starts from every start path without the vagueness dialog, while `Work on billing` still triggers it.
- [ ] **AC-8**: Marking a recall task done by hand leaves its unanswered items due the next day.
- [ ] **AC-9**: A recall task deleted on Tuesday isn't recreated that day, even if it was created on Monday, and is back on Wednesday.
- [ ] **AC-10**: Completing a recall task, or a copy carried to another day, creates no new item.
- [ ] **AC-11**: A version 1 database or backup is refused with a clear message and left untouched. A new database opens normally.
- [ ] **AC-12**: An item with no notes asks for the main ideas, and shows them as its key next time.
- [ ] **AC-13**: After finishing, reopening and finishing a learning task again, its item survives a sync with a second device.
- [ ] **AC-14**: An `UpdateGoal` call that sets `recallTopicId` doesn't change it.
- [ ] **AC-15**: With room for 2 items and three due on 1, 3 and 5 March at steps 4, 1 and 1, era asks the items due on 1 and 3 March.
- [ ] **AC-16**: One miss marked **Sure** sets `needsFix`. One miss marked **Not sure**, or **I don't know**, doesn't. All three give the same step and due date.
- [ ] **AC-17**: A question's reason appears after a miss, and never before an answer or after a pass.
- **Unit tests** (`tests/unit/`): `recallSchedule.test.ts` covers every row of the rules table; extend `ambiguityGate.test.ts`, `groupTheme.test.ts` and `taskEdit.test.ts`.
- **Integration tests** (`tests/integration/`): rewrite `learning.test.ts`; extend `tasks`, `sync`, `backup`, `ipc` and `performance`.
- **E2E tests** (`tests/e2e/`, hidden by default): start with two items due today, answer one, miss the other and pass its retry.
- **Checks**: `npm run verify` passes with zero errors and meets coverage thresholds, then `npm run build && npm run test:e2e`.

## 9. Open Decisions (Human Sign-Off Required)

| Question                                            | Options                                                        | Decision                                             |
| --------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------- |
| What happens to existing learning tracks?           | Reset them / Write a one-off conversion                        | Reset them (2026-12-20); era is still in development |
| Default `Recall time per day`                       | 10 / 15 / 20 minutes                                           | 15 minutes (2026-12-20)                              |
| What should deleting a recall task do?              | Skip today only / Pause the topic                              | Skip today only (2026-12-20)                         |
| How do existing databases get the new task columns? | One-time upgrade step / Wipe local databases, as ADR-0001 says | Wipe them (2026-12-20); they hold only test data     |
