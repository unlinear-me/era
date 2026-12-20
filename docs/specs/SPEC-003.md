# SPEC-003: MAD Link (Shared Learning Folder)

- **Status**: `APPROVED`
- **Priority**: `P1`
- **Depends On**: `SPEC-001`
- **Related ADR**: To be written in slice 1 (next free number). It keeps the file contract in section 6 after this spec is deleted.

> Remove this spec file and its row from `docs/specs/OVERVIEW.md` once merged (git history preserves completed specs).

## 1. Problem & Context

**MAD** (Master Anything Deeply, `unlinear-me/mad`) is an AI tutor that runs inside a coding agent or chat app. It teaches and grades well, but its review dates sit in a file until the learner opens the agent. Some chat apps can send a reminder, but a reminder can't see what is due in era or test anyone without AI. era is already open all day, has a clock and a database, and can test someone with no AI in reach.

The split: **MAD does what needs judgment. era does what needs a clock, a database, or a screen without AI.**

| Job                                                          | Owner |
| ------------------------------------------------------------ | ----- |
| Teaching, writing questions and keys, finding misconceptions | MAD   |
| Deciding when a concept is due                               | era   |
| Bringing the learner back                                    | era   |
| Testing with the AI off                                      | era   |
| Focus time, breaks, history, sync                            | era   |

## 2. User Types & Scope

- **Affected windows/surfaces**: Main app (`index.html`), Sync/Backup
- **Goals (in scope)**:
  - Import MAD concepts into the SPEC-001 schedule, so one schedule covers everything.
  - Give MAD the due dates and the learner's unassisted answers.
  - Turn repeated or confident misses into a task that sends the learner back to MAD.
  - Carry MAD's reasons, do-it questions, next lessons and missions, which [SPEC-006](SPEC-006.md) shows.
- **Non-goals (explicitly out of scope)**:
  - A server, deep links or an MCP endpoint. Plain files are enough.
  - Sharing logs, work tasks, or learning items that didn't come from MAD.
  - Syncing the folder itself between computers.
  - Chat websites and cloud agents, which can't reach this folder. [SPEC-005](SPEC-005.md) covers them with copy and paste.

## 3. Functional Requirements

- **FR-1 (Opt-in)**: Settings has **Connect MAD**, off by default. It explains that MAD's AI provider can read what is in the folder, then lets the user accept `~/mad-learning` or choose another folder.
- **FR-2 (Import)**: While connected, era reads changed `log/*.jsonl` files at startup, when the main window gains focus, and every 60 seconds. It never removes anything because a file or line disappeared.
- **FR-3 (Schedule)**: Imported concepts follow SPEC-001's rules. All concepts of one MAD topic share one daily recall task.
- **FR-4 (Questions)**: era asks the concept's least recently used question. Do-it questions are stored, but not usable until SPEC-006's `feat/do-it-recall` is built. A concept with no usable question isn't asked, and era lists it as `noQuestion` so MAD writes one.
- **FR-5 (Bad question)**: The recall screen has a **Bad question** button. It stops that question, records no review, tells MAD, and asks the concept's next question if it has one.
- **FR-6 (Write back)**: After an import, a review, a sync or a change of day, era writes `era/schedule.json` and `era/answers.jsonl`. It also writes them at least once a day while it runs, so `writtenAt` shows that era is alive.
- **FR-7 (Fix task)**: When a MAD concept reaches `needsFix` (missed on two days in a row, or once while **Sure**), era adds one fix task per topic: `Fix <concept> with MAD`, or `Fix <n> ideas with MAD`. Its note holds the learner's last wrong answer and the line to paste: `/mad learn <topic-slug>`. era stops asking about that concept until MAD logs `taught`, or until 7 days after the last miss. When nothing in the topic needs fixing any more, era removes the fix task if it is still planned. The user completes a started one.
- **FR-8 (Learning budget)**: era multiplies the items due within the next 7 days, from all sources, by the minutes one item takes. If that is more than 7 times `Recall time per day`, it sets `acceptNew` to `false`, and MAD holds back new concepts.
- **FR-9 (Bad lines)**: A line era can't use is skipped, listed under `rejected` with a reason, and never blocks the lines after it.
- **FR-10 (Disconnect)**: Turning the link off writes a last `schedule.json` with `linked: false`, so MAD can go on with its own boxes. The user can keep the imported concepts or remove them with their questions, answers and offers. Connecting again brings removed concepts back from the folder.
- **FR-11 (Nothing arriving)**: Settings shows when era last read something from MAD. If a connected folder has no log files, it says `No MAD topics here yet` and explains the usual cause: most AI apps may only write inside the current project. The fix is to give that app access to this folder, or choose the project's `mad-learning` folder here. MAD's README has the steps for each app.
- **FR-12 (Both apps)**: If the learner answers a concept in MAD's chat, era imports it and drops the concept from today's recall task.
- **FR-13 (Delete all data)**: Deleting all data, here or on another device, also deletes the files in `era/` and turns the link off. MAD's own files stay.

## 4. Non-Functional Requirements & Constraints

- **Performance**: era reads only files whose size or time changed, without blocking the window. It reads such a file whole: at the 5 MB limit that is still quick, and it needs no saved position that could go wrong. Importing 1,000 lines takes under 1 second.
- **Offline / Local-first**: Works with no network.
- **Cross-platform**: Windows, macOS and Linux paths; UTF-8 with or without a byte-order mark; LF or CRLF line ends.
- **Windows file locks**: Renaming over a file that another program has open can fail with `EPERM` or `EBUSY`. era tries 5 times within 2 seconds, then waits for the next write. It never falls back to writing in place, because MAD could read half a file.
- **Independence**: era works fully without MAD, and MAD without era. They share a file format and no code, which also keeps the AGPL and MIT code apart.

## 5. Security, Privacy & Data Integrity

- **Untrusted input**: Every line is untrusted, because an AI model writes it.
  - Only regular files inside the chosen folder, checked by real path, so a symbolic link can't lead outside it.
  - At most 200 files, 5 MB per file and 16 KB per line. `question` and `key` are limited to 2,000 characters, `said` to 4,000, `why` to 200, `title` to 80, and `task` and `ask` to 500. `seconds` is a whole number from 30 to 300, and `minutes` from 5 to 60.
  - Topic slugs match `^[a-z0-9]+(-[a-z0-9]+)*$`, and concept IDs match `^C[0-9]{1,4}$`.
  - Text is shown as plain text, never as HTML or a link.
- **What era writes**: Only files inside `era/`, each written to a temporary file and then renamed. era never changes `log/` or MAD's topic files.
- **What era shares**: Only concepts, questions, dates, answers and mission reports from MAD topics.
- **IPC sender authority**: `main`. The folder is chosen in a dialog opened by the main process, so the renderer never sends a path. era refuses a drive's root, the home folder itself, and era's own data folder.
- **Data permanence / sync impact**: Imported concepts, questions and reviews sync like any others in SPEC-001. The folder path and the on/off state are stored in `sync_state`, not in settings. That keeps them on this device and out of backups, and the renderer can't change them through the settings channel.
- **Removing concepts**: era marks the items and their topic's offers as deleted, and deletes their questions and reviews. The deletion syncs, so other devices drop them too. A new line in a connected folder, dated after the deletion, brings a concept back.

## 6. Design & Contracts (LLD)

### Folder

```text
~/mad-learning/
├── <topic-slug>.md          MAD writes   concept notes for people
├── visuals/                 MAD writes
├── log/<topic-slug>.jsonl   MAD appends  what was taught, asked and answered
└── era/
    ├── schedule.json        era writes   steps and due dates
    └── answers.jsonl        era writes   answers given in era (last 90 days)
```

Each file has exactly one writer. MAD's side of this contract is `references/learning-log.md` in the MAD repository. A breaking change raises `v` in both.

### `log/<topic-slug>.jsonl` (MAD appends, one JSON object per line)

Every line has `v` (1), `type`, `at` (ISO 8601 with offset, in the learner's local time) and `concept`. `next` and `mission` belong to the whole topic and have no `concept`.

| `type`     | Other fields                                                                                    | Meaning for era                                                                             |
| ---------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `concept`  | `title` (topic), `name`, optional `box` (1–5), `due`, `retired`                                 | Creates or renames an item. `box` and `due` count only the first time. `retired` deletes it |
| `question` | `question`, `key`, `why`; for a do-it question also `"mode": "do"` and `seconds`                | Adds a question. `why` is optional. The key of a do-it question is 1 sign to check for      |
| `review`   | `question`, `key`, `said`, `result` (`pass` or `miss`), `hints`, `source` (`chat` or `mission`) | A `direct` review. `result` is for the first, unassisted answer                             |
| `implied`  | None                                                                                            | The concept was used inside a harder one that passed                                        |
| `taught`   | None                                                                                            | MAD taught it again after misses                                                            |
| `regrade`  | `review` (an ID from `answers.jsonl`), `result`, `reason`                                       | MAD disagrees with how the learner marked an answer                                         |
| `next`     | `title`, `minutes`                                                                              | Replaces the topic's open lesson offer                                                      |
| `mission`  | `title`, `task`, `ask`                                                                          | Adds a mission offer                                                                        |

```text
{"v":1,"type":"concept","at":"2026-12-20T18:04:05+05:30","concept":"C4","title":"SQL Joins for Analytics","name":"LEFT JOIN"}
{"v":1,"type":"question","at":"2026-12-20T18:20:11+05:30","concept":"C4","question":"A customer has no orders. What does LEFT JOIN return for them, and why?","key":"One row, with NULL in the order columns, because every left row is kept.","why":"LEFT JOIN never drops a left row. With no match, it fills the right side with NULL."}
{"v":1,"type":"next","at":"2026-12-20T18:21:00+05:30","title":"Why a filter in WHERE undoes a LEFT JOIN","minutes":15}
{"v":1,"type":"mission","at":"2026-12-20T18:21:05+05:30","title":"Check one real report","task":"Find a LEFT JOIN in a query you use at work and count the rows before and after it.","ask":"Did the row count change, and why?"}
{"v":1,"type":"review","at":"2026-12-21T09:12:40+05:30","concept":"C4","question":"Which rows can a LEFT JOIN never lose?","key":"Rows from the left table.","said":"the left ones","result":"pass","hints":0,"source":"chat"}
```

- The topic is the file name. era builds a review's ID from the topic, type, time, concept and the line's other fields, after parsing. Reading a file twice, a repeated line, or different JSON spacing changes nothing.
- A question's ID comes from topic, concept, question, key and mode, without the time or the reason. A question logged twice is one question, and the newest reason wins.
- A lesson offer's ID comes from topic, title and time. A mission's ID comes from topic, title and task.
- **Starting point**: `box` and `due` already include everything that happened before that line. So the line's `at` becomes the item's `startAt`, and earlier reviews don't move the schedule. Without `box`, the item starts on step 1, due the day after the line, and the whole log is replayed.
- A line for a concept with no `concept` line yet is held back and reported, then imported once the concept arrives.
- A last line without a line break may still be being written. If it doesn't parse, era waits for the next read instead of reporting it.
- The day is the date part of `at`. Lines dated more than one day ahead are rejected.

### `era/schedule.json`

```json
{
  "v": 1,
  "linked": true,
  "writtenAt": "2026-12-21T09:15:00+05:30",
  "acceptNew": true,
  "concepts": [
    {
      "topic": "sql-analytics",
      "concept": "C4",
      "box": 2,
      "due": "2026-12-25",
      "misses": 0,
      "needsFix": false,
      "noQuestion": false,
      "fresh": 1
    }
  ],
  "rejected": [
    { "file": "log/sql-analytics.jsonl", "line": 14, "reason": "result must be pass or miss" }
  ]
}
```

`box` is SPEC-001's step. `fresh` counts the concept's usable questions that have no review yet, from era or from MAD's log. At 0, MAD writes a new one. A concept in a paused topic has `"paused": true`; the field is left out otherwise. MAD treats the link as off when the file is missing, `linked` is `false`, `v` is unknown, or `writtenAt` is more than 14 days old.

### `era/answers.jsonl`

```text
{"v":1,"id":"6f1c…","at":"2026-12-21T09:12:40+05:30","topic":"sql-analytics","concept":"C2","question":"How do you find rows with a missing value?","key":"IS NULL","said":"= NULL","sure":true,"result":"miss","flagged":false}
{"v":1,"id":"9b20…","type":"mission","at":"2026-12-23T18:40:00+05:30","topic":"sql-analytics","title":"Check one real report","said":"Went from 120 to 143 rows","done":true}
```

`sure` is left out when era didn't ask. An answer to a do-it question has `"mode": "do"` and no `said`. A mission report whose debrief was skipped has an empty `said`.

A question marked bad appears with `"flagged": true` and no `result`. An extra try in the same session has `"retry": true`: it shows practice, and MAD must not count it as proof. If the user changed a mark, `result` is the final one. MAD's own `regrade` lines don't change this file.

- **Schema changes**: _None_ beyond SPEC-001.
- **Shared types & IPC contract**: `src/shared/types/madLink.ts`; channels `GetMadLinkStatus`, `ConnectMad({ useDefault })` (opens the dialog unless the default is accepted) and `DisconnectMad({ removeImported })`.
- **File placement**:
  - Main: `src/main/mad-link/` (`parseLog.ts`, `importLog.ts`, `writeBack.ts`, `MadLinkService.ts`) and `src/main/ipc/MadLinkIpcController.ts`
  - Renderer: `src/renderer/src/features/mad-link/`, shown in the Settings panel
- **Key trade-offs / edge cases**:
  - **Files over a server**: nothing to keep running, nothing listening on a port, and the learner can read everything. The cost is up to a minute's delay, which doesn't matter for reviews.
  - **Two computers**: both can connect. Their records merge through era's sync, but MAD's topic notes stay where they were written. If the folder itself is in Dropbox or OneDrive, both write the same `era/` files. After era's own sync their content is the same, so the last one wins without harm.
  - **Fix tasks** have `recallTaskKind = 'fix'`. Their ID comes from the topic and the day the fix became necessary, so a deleted one doesn't come back for the same misses.
  - **Times written by a model** can be wrong. MAD is told to read the clock, and lines dated more than a day ahead are rejected. Other wrong times are accepted: the worst result is a review that comes too early or too late.

## 7. Implementation Slices

1. `feat/mad-link-contract` — the ADR, types, `parseLog.ts` and test fixtures shared as plain files with the MAD repository.
2. `feat/mad-link-import` — connect and disconnect, folder checks, import and Settings UI.
3. `feat/mad-link-write-back` — `schedule.json`, `answers.jsonl`, the fix task, **Bad question** and the learning budget.

## 8. Acceptance Criteria & Verification Plan

- [ ] **AC-1**: With the link off, era never opens the folder.
- [ ] **AC-2**: Importing the same file twice creates no new records.
- [ ] **AC-3**: A file with one broken line imports every other line, and `rejected` names the broken one.
- [ ] **AC-4**: On 2026-12-20, starting from `C1` (box 3, due 2027-01-01), `C2` (box 1, due 2026-12-19), `C3` (box 2, due 2026-12-21) and `C4` (box 1, due 2026-12-19), a `C4` pass plus `implied` lines for the others gives: `C4` box 2 due 2026-12-24, `C2` box 1 due 2026-12-21, `C3` box 2 due 2026-12-24, `C1` unchanged. MAD's Test 6 uses the same rules.
- [ ] **AC-5**: Missing a concept on two days in a row creates one fix task with the learner's last answer, and the concept isn't asked again until `taught` or 7 days later.
- [ ] **AC-6**: A `regrade` to `miss` moves the concept back to box 1.
- [ ] **AC-7**: A symbolic link in `log/` that points outside the folder is ignored.
- [ ] **AC-8**: `<img src=x onerror=…>` in a question is shown as text.
- [ ] **AC-9**: No general log, work task or non-MAD item ever appears in `era/`.
- [ ] **AC-10**: After disconnecting and removing imported concepts, they don't return after a sync.
- [ ] **AC-11**: Connecting an empty folder shows the `No MAD topics here yet` help, which disappears after the first import.
- [ ] **AC-12**: A `concept` line with box 3, written after two older `review` lines, starts on step 3. The older reviews don't move it.
- [ ] **AC-13**: A half-written last line is imported on the next read and never appears in `rejected`.
- [ ] **AC-14**: With `schedule.json` held open by another program on Windows, era keeps running and writes it after the program lets go.
- [ ] **AC-15**: After removing imported concepts and connecting the same folder again, they are back with their MAD history.
- [ ] **AC-16**: Completing a fix task creates no learning item.
- [ ] **AC-17**: One miss marked **Sure** creates a fix task and sets `needsFix` in `schedule.json`. One miss marked **Not sure** does neither.
- [ ] **AC-18**: `fresh` falls from 2 to 1 after one question is asked, and rises when MAD logs a new one.
- [ ] **AC-19**: MAD's fixture lines for `next`, `mission`, `why` and do-it questions import with no rejected line, and a log without any of them imports too.
- **Unit tests** (`tests/unit/`): parser limits and reasons, record IDs, and budget maths.
- **Integration tests** (`tests/integration/`): import, write-back, disconnect and sync, all in temporary folders.
- **E2E tests** (`tests/e2e/`, hidden by default): connect a temporary folder and answer one imported recall. Never use the real `~/mad-learning`.
- **Checks**: `npm run verify` passes with zero errors and meets coverage thresholds. Update `docs/architecture.md` for the new controller and domain row.

## 9. Open Decisions (Human Sign-Off Required)

| Question                                      | Options                            | Decision             |
| --------------------------------------------- | ---------------------------------- | -------------------- |
| How long before MAD treats era as gone?       | 7 / 14 / 30 days                   | 14 days (2026-12-20) |
| Sync imported questions and answers to Drive? | Yes, like other learning data / No | Yes (2026-12-20)     |
