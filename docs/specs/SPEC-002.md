# SPEC-002: Recall Question at Check-In

- **Status**: `APPROVED`
- **Priority**: `P1`
- **Depends On**: _None_
- **Related ADR**: _None_

> Remove this spec file and its row from `docs/specs/OVERVIEW.md` once merged (git history preserves completed specs).

## 1. Problem & Context

After a focus block, the check-in asks `What did you do on "<title>"?` and saves an optional note. After a learning task, that moment is better spent recalling what was learned: pulling ideas from memory helps people remember more than rereading does. The change is wording only, and it works without MAD.

## 2. User Types & Scope

- **Affected windows/surfaces**: Check-in prompt (`prompt.html`)
- **Goals (in scope)**: On learning tasks, ask for the main ideas from memory.
- **Non-goals (explicitly out of scope)**:
  - Making the note required, grading it, or changing any due date. A same-day answer doesn't show that something was remembered later.
  - Changing the check-in for work tasks, breaks or `Something else`.

## 3. Functional Requirements

- **FR-1**: When the selected task is a learning task, the heading is `What do you remember?` and the placeholder is `From memory, what were the main ideas?`
- **FR-2**: The note stays optional, with the helper text `Optional, but worth 20 seconds. Don't look it up.`
- **FR-3**: Recall and fix tasks from [SPEC-001](SPEC-001.md) and mission tasks from [SPEC-006](SPEC-006.md) keep the normal wording. Lesson tasks from SPEC-006 use the recall wording, because something new was just learned.
- **FR-4**: The text is saved to `logs.note`, exactly as today. SPEC-001 later shows it on the recall screen, labelled as the user's own notes.
- **FR-5**: Choosing several tasks at once still saves without asking for a note, as today.

## 4. Non-Functional Requirements & Constraints

- **Performance**: No added work when the prompt opens.
- **Offline / Local-first**: No network access.
- **Cross-platform**: The text fits the prompt at 100% to 200% display scaling.
- **No backward compatibility**: None needed.

## 5. Security, Privacy & Data Integrity

- **IPC sender authority**: Unchanged.
- **Input validation**: Unchanged.
- **Data permanence / sync impact**: None. These notes are general logs and are never shared with MAD (see [SPEC-003](SPEC-003.md)).
- **Secrets / external network / filesystem**: None.

## 6. Design & Contracts (LLD)

- **Schema changes**: _None_
- **Shared types & IPC contract**: _None_. The prompt already receives the full task.
- **File placement**: `src/renderer/src/components/prompt/PromptDetailInput.tsx`, using `isLearningTask` from `src/renderer/src/lib/taskEdit.ts`.
- **Key trade-offs / edge cases**: A task counts as learning through its type or its `learning` group; `isLearningTask` covers both. Tasks with a `recallTaskKind` other than `lesson` keep the normal wording, as do tasks with a `learningStage` until SPEC-001 lands. The task's title stays visible above the field, so the new placeholder doesn't need it.

## 7. Implementation Slices

1. `feat/recall-at-check-in` — the whole change.

## 8. Acceptance Criteria & Verification Plan

- [ ] **AC-1**: A learning task shows the recall heading and placeholder; a work task shows today's text.
- [ ] **AC-2**: Saving with an empty note still works.
- [ ] **AC-3**: A recall, fix or mission task shows today's text. A lesson task shows the recall text.
- **Unit tests** (`tests/unit/`): a small pure helper that returns the wording for a selected option.
- **E2E tests** (`tests/e2e/`, hidden by default): check the wording for one learning task.
- **Checks**: `npm run verify` passes with zero errors and meets coverage thresholds.

## 9. Open Decisions (Human Sign-Off Required)

_None._
