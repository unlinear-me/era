# SPEC-006: Next Lessons, Quick Fixes and Proof of Learning

- **Status**: `APPROVED`
- **Priority**: `P1`
- **Depends On**: `SPEC-001`, `SPEC-003`
- **Related ADR**: The ADR written for SPEC-003, extended with the new fields in section 6.

> Remove this spec file and its row from `docs/specs/OVERVIEW.md` once merged (git history preserves completed specs).

## 1. Problem & Context

SPEC-001 and SPEC-003 bring the learner back for reviews and for ideas that keep failing. Six things are still missing:

1. **era never offers the next lesson.** Reviews alone keep what is known and add nothing.
2. **A small slip has no explanation.** The recall screen shows the key but not why it is right. The learner's only way to find out is a full AI session.
3. **A confident mistake is treated like a guess.** It waits for a second miss, although confident mistakes tend to come back.
4. **Answers must be typed.** Guitar, cooking or a hard conversation can't be checked that way.
5. **Questions run out.** An idea gets about 7 reviews in its first year and has 2 questions, so people may learn the wording instead of the idea.
6. **Nobody can see what was learned.** era records every recall but shows no result.

Signed off on 2026-12-20, before any of these specs was built. The parts that touch the schema, the recall screen and the MAD folder are therefore written into SPEC-001, SPEC-002, SPEC-003 and SPEC-005. Section 6 says what is built where.

### What the research supports

| Finding                                                                                                                                                                                                                                                               | What it means here                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Over 94 tests, deciding in advance when and where to act made people clearly more likely to do it, d = 0.65 ([Gollwitzer & Sheeran, 2006](https://cancercontrol.cancer.gov/brp/research/constructs/goal_intent_attain.pdf), summary only)                             | The learner picks the day of the next lesson                                    |
| With 1,179 students, AI tutoring beat hints and videos at fixing mistakes (about 57% vs 43%), but students finished 25% fewer units, and a broad maths test showed no gain ([Google / Eedi trial, 2026](https://services.google.com/fh/files/misc/learnlm_oct26.pdf)) | Full tutoring is worth its time for ideas that keep failing, not for every slip |
| Practice questions help with new problems most when feedback explains why ([Pan & Rickard, 2018](https://sc-pan.github.io/pdf/PR_2018.pdf))                                                                                                                           | A miss shows a reason, not only the key                                         |
| Confident mistakes are easy to correct at first but tend to return within a week ([Butler, Fazio & Marsh, 2011](https://pubmed.ncbi.nlm.nih.gov/21989771/), abstract only)                                                                                            | A confident miss goes to MAD after one miss                                     |
| In four experiments, different questions on an idea led to better use in new situations than repeating one ([Butler et al., 2017](https://scholars.duke.edu/publication/1292911), abstract only). A 2026 classroom study was mixed                                    | era tells MAD when an idea has no unused question left                          |
| Students in active classes learned more but felt that they learned less ([Deslauriers et al., 2019](https://pubmed.ncbi.nlm.nih.gov/31484770/), abstract only)                                                                                                        | Show what was really recalled, because the feeling of learning can mislead      |

None of these studies tested era or MAD.

## 2. User Types & Scope

- **Affected windows/surfaces**: Main app (`index.html`), Check-in prompt (`prompt.html`), Sync/Backup
- **Goals (in scope)**:
  - Offer MAD's next lesson and real-world missions as tasks on a day the learner picks.
  - Fix small slips on the recall screen and save MAD for ideas that need it.
  - Support practice that is done instead of typed.
  - Show the learner what they still know, with the evidence behind it.
- **Non-goals (explicitly out of scope)**:
  - Writing lessons, reasons or questions in era. MAD writes them all.
  - Judging do-it practice with a camera or microphone.
  - Streaks, points, or a count of overdue ideas.
  - Lessons, missions and do-it questions for pasted topics ([SPEC-005](SPEC-005.md)). MAD's web prompt has no room for them.

## 3. Functional Requirements

**Recall order**

- **FR-1 (Oldest first)**: When more items are due than fit in the day, era asks the oldest due date first, then the lower step. Built in SPEC-001.

**Recall screen**

- **FR-2 (Sure or not)**: **Sure** and **Not sure** replace the Submit button, and either one submits the answer. **I don't know** stays and records a miss. Extra tries in the same session have one **Submit** button.
- **FR-3 (The reason)**: After a miss, era shows the question's reason under the key, labelled `Why`. Without a reason, era shows the key alone, as today.
- **FR-4 (Confident miss)**: A MAD concept needs fixing after misses on two different days in a row, or after one miss that was marked **Sure**. Both create SPEC-003's fix task. A single miss marked **Not sure**, or **I don't know**, only brings the idea back the next day.
- **FR-5 (Do-it questions)**: A do-it question shows the task and a **Start** button that runs its timer. When it ends, or after **Done early**, era shows the one sign to check for and asks `Did you get it?` with **Yes** (pass) and **No** (miss). The screen always says `Stop if it hurts`. These questions have no text field and no **Sure** button, and the schedule treats them like any other.
- **FR-6 (Can't do it here)**: A do-it question has a **Can't do this now** button. It records no review, and the item stays due. era asks the concept's next typed question instead, if it has one.
- **FR-7 (Daily limit)**: A do-it question counts toward `Recall time per day` as its timer length, but at least as long as a typed item. It is left out of SPEC-001's median of typed recalls.

**Next lessons and missions**

- **FR-8 (Offer)**: When a topic's recall task is finished, era offers at most one thing: the topic's open mission, or else its next lesson. The choices are **Today**, **Tomorrow**, **Pick a day** and **Not now**. **Not now** hides the offer until the next day.
- **FR-9 (When not to offer a lesson)**: There is no lesson offer while `acceptNew` is `false`, while the topic has an unfinished fix or lesson task, or while the topic is paused. Missions are still offered, except for paused topics.
- **FR-10 (Lesson task)**: Choosing a day adds `Learn: <title> with MAD` to that day. Its note holds `/mad learn <topic-slug>`. A newer `next` line from MAD updates a planned lesson task and never a started one.
- **FR-11 (Mission task)**: Choosing a day adds `Try it: <title>`, with the task as its note. When the mission is completed, era asks MAD's debrief question and offers **Skip**. The report goes back to MAD. It never changes a step or due date, because only MAD can judge it.
- **FR-12 (No new items)**: Completing a lesson or mission task creates no learning item. MAD's own lines bring in the new concepts.
- **FR-13 (Deleting)**: Deleting a planned lesson or mission task brings its offer back after the topic's next recall. Completing the task ends the offer for good.
- **FR-14 (Check-in)**: Lesson tasks use SPEC-002's recall wording at check-in, because something was just learned. Mission tasks use the normal wording.

**Fresh questions**

- **FR-15 (Used-up questions)**: era tells MAD how many of a concept's questions have never been asked. At 0, MAD writes another one at its next save. Until then era goes on asking the least recently used question.

**What you still know**

- **FR-16 (The page)**: A **What you still know** page lists ideas by topic, from MAD and from era's own learning tasks. An idea is listed when its latest counted recall in era was a pass, at least 14 days after the idea was last asked, used or taught.
- **FR-17 (Evidence)**: Opening an idea shows that recall's date, the gap in days, the question, the key and the learner's own answer.
- **FR-18 (Numbers)**: Each topic shows how many ideas are listed, the time spent on it, and two rates. Each rate needs at least 10 recalls, and until then era shows `Not enough recalls yet`:
  - **Recalled after 14+ days**: passes out of all direct recalls with a gap that long.
  - **When you were sure**: how often a **Sure** answer was right.
- **FR-19 (Honest labels)**: The page says `You marked these answers yourself, with no AI in era. era can't see whether you had help elsewhere.` It shows misses in the rates and never hides a bad result. A passed recall that MAD later regraded to a miss counts as a miss.
- **FR-20 (Offers on the page)**: A topic with an open lesson or mission offer shows it here too, so it can be found when no recall is due for weeks.

## 4. Non-Functional Requirements & Constraints

- **Performance**: The page loads in under 100 ms with 2,000 items and 20,000 reviews. Offers are stored, not worked out from the log on each read.
- **Offline / Local-first**: No network access.
- **Cross-platform**: A do-it timer uses elapsed time, so sleep or a hidden window can't stretch it. A gap in days uses `learning_reviews.day`.
- **Accessibility**: **Sure**, **Not sure** and **I don't know** have keyboard shortcuts shown on the buttons. The end of a timer is announced to screen readers and never signalled by sound or colour alone.
- **No backward compatibility**: None needed. SPEC-001 creates the whole schema.

## 5. Security, Privacy & Data Integrity

- **IPC sender authority**: `main` for every channel in this spec.
- **Untrusted input**: New fields come from an AI model and follow SPEC-003's rules: plain text only, never HTML or a link. `why` is limited to 200 characters, `title` to 80, `task` and `ask` to 500, `seconds` to whole numbers from 30 to 300, and `minutes` from 5 to 60. A lesson's command is built from the checked topic slug and never copied from the file.
- **Input validation**: Mission reports up to 4,000 characters. `sure` must be `true`, `false` or left out. `recallTaskKind` is set only by the main process.
- **What era shares**: `answers.jsonl` gains `sure`, `mode` and mission reports, all from MAD topics. The **What you still know** page, study time and check-in notes are never written to the folder.
- **Data permanence / sync impact**: Offers and reports sync with `learning.json`, merged by `updatedAt`. `sure` syncs with its review. **Delete all data** and SPEC-003's removal of imported concepts also delete offers and reports.
- **Secrets / external network / filesystem**: None beyond SPEC-003's folder.

## 6. Design & Contracts (LLD)

### What is built where

| Part                                                                                            | Built in                                |
| ----------------------------------------------------------------------------------------------- | --------------------------------------- |
| FR-1 to FR-4: recall order, **Sure** and **Not sure**, the reason, `sureMiss`, the whole schema | SPEC-001, with the fix task in SPEC-003 |
| FR-14: check-in wording                                                                         | SPEC-002                                |
| FR-15, and the new log lines and fields                                                         | SPEC-003                                |
| Reasons, `sure` and new questions for pasted topics                                             | SPEC-005                                |
| FR-5 to FR-7: do-it questions                                                                   | This spec                               |
| FR-8 to FR-13: offers, lesson and mission tasks                                                 | This spec                               |
| FR-16 to FR-20: **What you still know**                                                         | This spec                               |

The requirements stay here as the reason behind those parts. If the two ever differ, the spec that builds a part wins.

### Schema (`src/main/db/databaseSchema.ts`)

_None_ beyond SPEC-001, which already has `learning_offers` and every new column.

### Schedule rules

- The steps and waits of SPEC-001 don't change. `sure` never changes a due date, so a learner gains nothing by pressing the wrong button.
- `needsFix` means a miss streak of 2 or more, or `sureMiss = 1`. A counted `direct` pass, `taught`, or a `regrade` that turns the miss into a pass clears `sureMiss`. `needsFix` creates tasks only for MAD concepts, as before.
- SPEC-003's pause still applies: era stops asking until `taught`, or until 7 days after the last miss.

### Offers

- A lesson offer's ID comes from topic, title and the line's time. A mission's ID comes from topic, title and task, so a repeated line adds nothing. Only the newest `next` line of a topic is open.
- Task IDs come from the offer's ID and the chosen day, so two devices create the same task.
- A task carried to another day still belongs to its offer, found through the root of its carry chain, as SPEC-001 does for items.
- `recallTopicId` is set on lesson and mission tasks too, so their logged time counts for the topic.

### Folder format

SPEC-003 section 6 defines every line and field, and `v` stays 1 because neither product has shipped. This is a do-it question with its lesson and mission:

```text
{"v":1,"type":"question","at":"2026-12-21T18:20:11+05:30","concept":"C3","question":"Set your thumb behind the neck first. Play a slow F barre chord, 6 strings one by one.","key":"Strings 2 and 3 ring clear.","why":"A flat finger mutes them. Roll it onto its bony side.","mode":"do","seconds":120}
{"v":1,"type":"next","at":"2026-12-21T18:30:00+05:30","title":"Switching from G to F in time","minutes":15}
{"v":1,"type":"mission","at":"2026-12-21T18:30:05+05:30","title":"Play it for one person","task":"Play the verse for a friend without stopping.","ask":"Where did you slow down?"}
```

### Shared types & IPC contract

Extend `src/shared/types/learning.ts` and `madLink.ts`. `GetRecallSession` also returns each question's `mode` and `seconds`, and `SubmitRecall` accepts a do-it answer without `said`. New invoke channels:

| Channel                                  | Returns                                                  |
| ---------------------------------------- | -------------------------------------------------------- |
| `GetLearningOffer(topicId)`              | The one offer to show, or nothing                        |
| `PlanLearningOffer({ offerId, day })`    | The new task. `day` is today or later                    |
| `HideLearningOffer(offerId)`             | Success                                                  |
| `SaveMissionReport({ offerId, report })` | Success                                                  |
| `GetStillKnown()`                        | Topics with their ideas, rates, study time and offers    |
| `GetStillKnownEvidence(itemId)`          | Date, gap, question, key and answer of the latest recall |

### File placement

- **Main**: SPEC-001's `LearningOffersRepository.ts`, `LearningService.ts` and `LearningIpcController.ts`; `src/main/mad-link/writeBack.ts` for mission reports
- **Shared**: `stillKnown.ts`, a pure function that works out gaps and rates
- **Renderer**: `src/renderer/src/features/recall/` (timer and offer) and the new `src/renderer/src/features/still-known/`
- **Elsewhere**: `scripts/seed.ts`, `README.md`, `docs/architecture.md`

### Key trade-offs

- **Sure is a feeling.** Some people will press **Sure** every time and get more fix tasks. One task per topic limits the cost, and the page shows them how often they were right.
- **Do-it practice is marked by the learner** from one sign. That is weaker evidence than a typed answer, so the evidence view labels it `Practised, marked by you`. No study we read tested the 1, 4, 14, 45, 180 day steps on physical skills. We use them because one schedule is simpler.
- **One offer at a time** hides other topics' lessons. A list of everything that could be learned would feel like a backlog.

## 7. Implementation Slices

1. `feat/learning-offers` — offers, lesson and mission tasks, and mission reports.
2. `feat/do-it-recall` — the timer, the sign check and the time budget.
3. `feat/still-known` — the page and its evidence view.

## 8. Acceptance Criteria & Verification Plan

- [ ] **AC-1**: A 120-second do-it question uses 2 minutes of the daily limit, can be finished early, and is saved without text.
- [ ] **AC-2**: **Can't do this now** records no review and leaves the due date as it was.
- [ ] **AC-3**: After a finished recall, choosing **Tomorrow** creates one lesson task for tomorrow, and the offer isn't shown again while that task exists.
- [ ] **AC-4**: No lesson is offered while `acceptNew` is `false` or the topic has an unfinished fix task.
- [ ] **AC-5**: Completing a lesson or mission task creates no learning item, also after it was carried to another day.
- [ ] **AC-6**: A mission report appears once in `answers.jsonl` and changes no step or due date.
- [ ] **AC-7**: Two devices that plan the same offer for the same day offline have one task after both sync.
- [ ] **AC-8**: An idea passed 13 days after its last review isn't on the page. Passed after 14 days, it is. After a later miss, it is gone.
- [ ] **AC-9**: With 9 recalls after 14+ days, the page shows `Not enough recalls yet`. With 10, of which 7 passed, it shows 70%.
- [ ] **AC-10**: `<img src=x onerror=…>` in `why`, `title`, `task` or `ask` is shown as text. A `title` can't change the command in a lesson's note.
- **Unit tests** (`tests/unit/`): gaps and rates in `stillKnown.test.ts`, and the do-it time budget.
- **Integration tests** (`tests/integration/`): offers through import, planning, carrying and sync; write-back; `performance` for the page.
- **E2E tests** (`tests/e2e/`, hidden by default): finish a recall with one do-it question, and plan the next lesson for tomorrow.
- **Checks**: `npm run verify` passes with zero errors and meets coverage thresholds, then `npm run build && npm run test:e2e`.

## 9. Open Decisions (Human Sign-Off Required)

| Question                                           | Options                                      | Decision                              |
| -------------------------------------------------- | -------------------------------------------- | ------------------------------------- |
| When do the changes to SPEC-001 to SPEC-005 go in? | Before SPEC-001 is built / Afterwards        | Before SPEC-001 is built (2026-12-20) |
| How many confident misses send an idea to MAD?     | One / Two, as for other misses               | One (2026-12-20)                      |
| How long a gap counts as "still know"?             | 14 days / 30 days                            | 14 days (2026-12-20)                  |
| Where does **What you still know** live?           | Its own page / A section on an existing page | Its own page (2026-12-20)             |
