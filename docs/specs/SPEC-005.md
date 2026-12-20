# SPEC-005: Import From MAD (Paste Box)

- **Status**: `APPROVED`
- **Priority**: `P2`
- **Depends On**: `SPEC-001`, `SPEC-003`
- **Related ADR**: The ADR written for SPEC-003, extended with the paste format in section 6.

> Remove this spec file and its row from `docs/specs/OVERVIEW.md` once merged (git history preserves completed specs).

## 1. Problem & Context

[SPEC-003](SPEC-003.md) links era and MAD through a shared folder. A web page can't open that folder, so people who use MAD in ChatGPT, Claude or Gemini on the web, or in a cloud coding agent, get no link at all. This is also true when they upload MAD there as a skill: the skill runs on the provider's side.

They can still copy and paste. MAD's web prompt prints a block when the learner says **save for era**, and era turns it into scheduled reviews. When an idea keeps being missed, era gives them text to paste back into the chat.

## 2. User Types & Scope

- **Affected windows/surfaces**: Main app (`index.html`)
- **Goals (in scope)**:
  - Paste a MAD block and get its concepts and questions into the SPEC-001 schedule.
  - Copy what was missed back to MAD in one click.
- **Non-goals (explicitly out of scope)**:
  - Reading the clipboard without being asked, browser extensions, or signing in to chat services.
  - Importing ordinary chat text, or calling an AI to make sense of it.
  - Importing files. One paste box is enough.
  - Next lessons, missions and do-it questions ([SPEC-006](SPEC-006.md)). MAD's web prompt has no room for them.

## 3. Functional Requirements

- **FR-1 (Where)**: **Import from MAD** is in Settings next to **Connect MAD**, and in the command palette. It works whether or not a folder is connected. Closing the preview without importing saves nothing.
- **FR-2 (Preview)**: After a paste, era shows the topic, the study date, and how many concepts, questions and answers it found. Nothing is saved until the user presses **Import**.
- **FR-3 (Study date)**: The date comes from the block's first line. The user can change it in the preview, because a web chat can get today's date wrong. A date in the future can't be imported.
- **FR-4 (Same rules)**: Imported concepts, questions and answers become the same records as SPEC-003's log lines. They follow the same schedule, recall screen, limits and fix rules.
- **FR-5 (Same topic)**: A block joins an existing MAD topic with the same slug, whether that topic came from a folder or an earlier paste. A concept's box and due date count only the first time era sees it. A removed concept comes back, because pasting is a clear request.
- **FR-6 (Repeats)**: Pasting the same block twice adds nothing, and the preview says `Already imported`. The same is true for single lines that a chat prints again in a later block.
- **FR-7 (Bad lines)**: Lines era can't use are listed in the preview with a reason, and the rest can still be imported. Without a valid first line, era explains how to get a block: `In your MAD chat, type "save for era"`.
- **FR-8 (Copy for MAD)**: MAD topics have a **Copy for MAD** button, also shown on their fix task. It copies the topic's current concepts, up to 5 recent misses, and a request for new questions where every question has been asked, ready to paste into a web chat.
- **FR-9 (Fix task wording)**: For a topic that has only ever been pasted, the fix task's note says to use **Copy for MAD** instead of `/mad learn <topic-slug>`.

## 4. Non-Functional Requirements & Constraints

- **Performance**: The preview for the largest allowed block appears in under 200 ms.
- **Offline / Local-first**: No network access. Parsing uses fixed rules.
- **Cross-platform**: Accepts LF and CRLF line ends, and blocks copied with or without their code fence.
- **No backward compatibility**: Only `MAD v1` is read. Any other version shows `This block needs a newer era`.

## 5. Security, Privacy & Data Integrity

- **Untrusted input**: A pasted block is untrusted. It has SPEC-003's field limits, plus at most 100 KB and 500 lines. Text is shown as plain text, never as HTML or a link.
- **IPC sender authority**: `main`
- **Input validation**: The main process parses the text again on import, so it never trusts the renderer's preview.
- **What is copied out**: Only that MAD topic's concepts, questions, keys and answers. Never logs, work tasks or other topics. era writes to the clipboard only when the button is pressed.
- **Data permanence / sync impact**: Same as SPEC-003.
- **Secrets / external network / filesystem**: None.

## 6. Design & Contracts (LLD)

### The block MAD prints

```text
MAD v1 | sql-analytics | SQL Joins for Analytics | 2026-12-20
| ID | Concept | Uses | State | Box | Next Review | Gap |
| --- | --- | --- | --- | --- | --- | --- |
| C4 | LEFT JOIN | C1, C2 | Exposed | 1 | 2026-12-21 | — |
Q | C4 | A customer has no orders. What does LEFT JOIN return for them? | One row, with NULL in the order columns. | LEFT JOIN never drops a left row.
R | C2 | miss | = NULL
```

| Line                                        | Becomes (SPEC-003 record)                                                                                      |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `MAD v1 \| slug \| title \| date`           | The topic and the study date. Must come first                                                                  |
| Table row                                   | `concept`, with `box` and `due`. era takes the name up to the first `—`, without `**`. `Vault` counts as box 5 |
| `Q \| concept \| question \| key \| why`    | `question`. The reason is optional                                                                             |
| `R \| concept \| pass or miss \| own words` | `review`                                                                                                       |
| `R \| concept \| fixed \| own words`        | `taught`                                                                                                       |

- Blank lines, code fences and other text are ignored. `\|` stands for a `|` inside a field.
- `Uses`, `State` and `Gap` are for the learner and the chat. era ignores them. It also ignores a `~` after a date, which is MAD's mark for a postponed review.
- **IDs never use the date**, so a changed date or a line printed again can't create duplicates. A question uses SPEC-003's question ID. An answer's ID comes from topic, concept, result and the learner's words. Only an answer without words uses the date from the first line as pasted.
  - The cost: the same words on two different days count once. The concept is then asked again too early, which does no harm. Counting a reprinted answer as a new pass would.
- `R` lines all use the study date, at 12:00 local time, in the order of the block. The log's `question`, `key` and `hints` are missing, so era stores the answer without them.

### The text era copies back

```text
Resume my MAD topic. Start with the newest miss.
MAD v1 | sql-analytics | SQL Joins for Analytics | 2026-12-23
| ID | Concept | Uses | State | Box | Next Review | Gap |
| --- | --- | --- | --- | --- | --- | --- |
| C4 | LEFT JOIN | — | Gap | 1 | 2026-12-24 | — |
Miss | C4 | Why did customers with no orders vanish? | Key: the WHERE test drops NULLs | I wrote: only matches stay | sure
Please write 1 new question each for: C2, C5
```

`| sure` is added only when the learner was sure. The last line appears only when a concept has no unused question left. era ignores both lines if they are pasted back.

`Uses` and `Gap` are `—`, because era doesn't store them. `State` is `Gap` after a miss, `Proven` after a pass on a later day, and `Exposed` otherwise.

- **Schema changes**: _None_ beyond SPEC-001.
- **Shared types & IPC contract**: extend `src/shared/types/madLink.ts`; channels `PreviewMadPaste(text)`, `ImportMadPaste({ text, day })` and `GetMadCopyText(topicId)`.
- **File placement**:
  - Main: `src/main/mad-link/parsePaste.ts` and `copyText.ts`. Import goes through SPEC-003's `importLog.ts`.
  - Renderer: `ImportMadModal.tsx` in `src/renderer/src/features/mad-link/`
- **Key trade-offs / edge cases**:
  - **Plain lines over JSON**: the web prompt has under 4,000 characters in total, and chat models write short lines more reliably than escaped JSON.
  - **The learner sees the answer keys** when copying the block. Nothing can hide them in a web chat. The first recall is at least a day later, which limits the harm.
  - **Forgetting to paste** means no new reviews. Desktop users are better served by the folder link, and the dialog says so.

## 7. Implementation Slices

1. `feat/mad-paste-import` — the parser, preview and import.
2. `feat/mad-copy-back` — **Copy for MAD** and the fix task wording.

## 8. Acceptance Criteria & Verification Plan

- [ ] **AC-1**: The example block imports one concept, one question and reports one bad line, because `C2` isn't in the table or in era.
- [ ] **AC-2**: Pasting the same block twice, with a different date chosen the second time, adds nothing.
- [ ] **AC-3**: A block wrapped in a code fence, with CRLF line ends and chat text around it, imports the same as a clean one.
- [ ] **AC-4**: A topic imported from the folder and then pasted has one set of concepts, and its boxes don't jump back.
- [ ] **AC-5**: A block dated tomorrow can't be imported until the date is changed.
- [ ] **AC-6**: `<img src=x onerror=…>` in a question is shown as text.
- [ ] **AC-7**: Copied text contains nothing from outside its topic.
- [ ] **AC-8**: Pasting the copied text back into era changes no box, due date or review.
- [ ] **AC-9**: A second block from the next day that repeats yesterday's `Q` and `R` lines adds only what is new.
- [ ] **AC-10**: A `Q` line with and without a reason imports. Both make the same question.
- **Unit tests** (`tests/unit/`): every line type, escaping, limits, record IDs and the copied text.
- **Integration tests** (`tests/integration/`): import, repeat import, and a topic shared with a folder.
- **E2E tests** (`tests/e2e/`, hidden by default): paste a block, import it and answer the recall.
- **Checks**: `npm run verify` passes with zero errors and meets coverage thresholds.

## 9. Open Decisions (Human Sign-Off Required)

_None._
