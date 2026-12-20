# SPEC-004: Delayed Recall Comparison

- **Status**: `APPROVED`
- **Priority**: `P2`
- **Depends On**: `SPEC-001`, `SPEC-003`
- **Related ADR**: _None_

> Remove this spec file and its row from `docs/specs/OVERVIEW.md` once merged (git history preserves completed specs).

## 1. Problem & Context

None of the nine open-source study projects whose READMEs we read (December 2026) reports a measured learning result. MAD's plan forbids any retention or speed claim until a delayed quiz has measured it. That test is hard to run by hand: study time must be equal, and the quiz must happen a week later with no AI. era can do both.

**Question to answer:** after equal study time, do people recall more a week later from ideas learned with MAD and era than from ideas learned with the same AI and no method?

## 2. User Types & Scope

- **Affected windows/surfaces**: Main app (`index.html`)
- **Goals (in scope)**: Let a volunteer run the comparison on themselves, then export files they choose to send.
- **Non-goals (explicitly out of scope)**: Uploading results, recruiting people, or comparing named AI products. Plain era users never see this feature unless they import a study file.

## 3. Functional Requirements

- **FR-1 (Study file)**: The volunteer imports a study file with 16 unrelated ideas. Each has a one-line description, two quiz questions and their keys. The file is written before anyone studies.
- **FR-2 (Random split)**: era assigns half the ideas to **MAD** and half to **plain AI** at random, and stores the split before the first session. It can't be changed afterwards.
- **FR-3 (Equal time)**: Every idea gets the same total study time (default 10 minutes, with any reviews included). era times it and stops at the limit.
- **FR-4 (No leaks)**: Quiz questions and keys are never shown during study and never written to the MAD folder.
- **FR-5 (Delayed quiz)**: Each idea's quiz opens 7 days after that idea was last studied or reviewed, so both groups get the same delay. Ideas open on the same day appear in random order without their group. Answers are typed with no key shown.
- **FR-6 (Export)**: era exports the ideas, answers, minutes used and quiz delay under a random ID. The groups go into a separate key file, so answers can be marked blind. The volunteer sees the whole content before saving.
- **FR-7 (Order)**: Which group is studied first alternates at random, so tiredness and practice don't favor one method.
- **FR-8 (Dropouts)**: An unfinished study can still be exported and is marked as unfinished, so dropouts are counted.

## 4. Non-Functional Requirements & Constraints

- **Performance**: No effect on era when no study is imported.
- **Offline / Local-first**: No network. The volunteer sends the files themselves.
- **Cross-platform**: Same as the rest of era.
- **No backward compatibility**: Study data may be reset between versions.

## 5. Security, Privacy & Data Integrity

- **IPC sender authority**: `main`
- **Input validation**: A study file is untrusted: 1 MB limit, fixed fields, plain text only.
- **Data permanence / sync impact**: Stored locally and not synced.
- **Secrets / external network / filesystem**: Exports hold no name, email, device name, general logs or task titles. Save locations come from a main-process dialog.

## 6. Design & Contracts (LLD)

- **Schema changes**: A `studies` table that holds each study's file, split, timing and answers.
- **Shared types & IPC contract**: `src/shared/types/study.ts`; channels to import, read, answer and export a study.
- **File placement**: `src/main/services/StudyService.ts`, `src/main/ipc/StudyIpcController.ts` and `src/renderer/src/features/study/`.
- **Key trade-offs / edge cases**:
  - **Splitting ideas within each person** removes differences between people, so it needs fewer volunteers than comparing two groups. The ideas must be unrelated, or learning one teaches another.
  - **How many ideas**: telling 60% recall from 80% takes about 82 ideas per group, 164 in total (5% significance, 80% power), or 11 people with 16 ideas each. That treats every answer as independent, so it is a minimum.
  - **The delay counts from the last review, not the first lesson.** MAD and era spread their 10 minutes over several days. Counting from the first lesson would give those ideas a shorter gap before the quiz and flatter the result.
  - Volunteers know which method they are using. Only the marking can be blind, and the published result must say so.

## 7. Implementation Slices

1. `feat/study-runner` — import, split, timing and quiz.
2. `feat/study-export` — export with a preview.

## 8. Acceptance Criteria & Verification Plan

- [ ] **AC-1**: The split is always 8 and 8, and reopening era doesn't change it.
- [ ] **AC-2**: Study time per idea never exceeds the limit by more than 5 seconds.
- [ ] **AC-3**: No idea's quiz can be opened before its own day 7.
- [ ] **AC-4**: No quiz question or key appears in the MAD folder.
- [ ] **AC-5**: The answers file doesn't reveal any idea's group.
- **Unit tests** (`tests/unit/`): split, timing limit and export content.
- **Integration tests** (`tests/integration/`): a full study with a simulated clock.
- **E2E tests** (`tests/e2e/`, hidden by default): import and start a study.
- **Checks**: `npm run verify` passes with zero errors and meets coverage thresholds.

## 9. Open Decisions (Human Sign-Off Required)

| Question                                             | Options                                                          | Decision                               |
| ---------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------- |
| Build this into era, or run the first study by hand? | Build it / Run it with a spreadsheet and era's focus timer       | By hand first, then build (2026-12-20) |
| Who writes the study file?                           | Us / An outside teacher                                          | An outside teacher (2026-12-20)        |
| Who marks the answers?                               | Two people who don't know the groups / An AI model plus a person | Two people (2026-12-20)                |
