# SPEC-XXX: <Concise Feature Title>

- **Status**: `DRAFT` | `APPROVED` | `IN_PROGRESS`
- **Priority**: `P0` | `P1` | `P2`
- **Depends On**: _None_ | `SPEC-XXX`
- **Related ADR**: _None_ | `docs/adr/XXXX-<title>.md`

> Remove this spec file and its row from `docs/specs/OVERVIEW.md` once merged (git history preserves completed specs).

## 1. Problem & Context

What problem are we solving, why now, and what existing behavior or code is affected?

## 2. User Types & Scope

- **Affected windows/surfaces**: Main app (`index.html`), Check-in prompt (`prompt.html`), Taskbar widget (`widget.html`), Sync/Backup, Updater
- **Goals (in scope)**:
  - …
- **Non-goals (explicitly out of scope)**:
  - …

## 3. Functional Requirements

- **FR-1**: …
- **FR-2**: …

## 4. Non-Functional Requirements & Constraints

- **Performance**: (e.g., render/query latency, main-thread blocking limits)
- **Offline / Local-first**: (must work with zero network unless explicitly cloud-sync scoped)
- **Cross-platform**: Windows, macOS, Linux (timezone/DST, DPI, tray, shortcuts)
- **No backward compatibility**: Update baseline schema/contracts directly; no legacy shims

## 5. Security, Privacy & Data Integrity

- **IPC sender authority**: `main` | `main_or_prompt` | `app` (via `handleChannel`)
- **Input validation**: bounds, regex, finite numbers, ID checks in `src/main/platform/ipcSecurity.ts`
- **Data permanence / sync impact**: `trg_logs_permanent`, `DirtyTracker`, backup/recovery compatibility
- **Secrets / external network / filesystem**: confirm no unvalidated URLs, paths, or credential leaks

## 6. Design & Contracts (LLD)

- **Schema changes** (`src/main/db/databaseSchema.ts`): _None_ | details
- **Shared types & IPC contract** (`src/shared/types/`, `src/shared/ipcContract.ts`, `src/shared/api.ts`): _None_ | details
- **File placement**:
  - Main: `src/main/…`
  - Preload: `src/preload/index.ts`
  - Shared: `src/shared/…`
  - Renderer: `src/renderer/src/features/<feature>/…`
- **Key trade-offs / edge cases**: …

## 7. Implementation Slices

1. `feat/<slice-1>` — …
2. `feat/<slice-2>` — …

## 8. Acceptance Criteria & Verification Plan

- [ ] **AC-1**: …
- [ ] **AC-2**: …
- **Unit tests** (`tests/unit/`): …
- **Integration tests** (`tests/integration/`): …
- **E2E tests** (`tests/e2e/`, hidden by default): …
- **Checks**: `npm run verify` passes with zero errors and meets coverage thresholds.

## 9. Open Decisions (Human Sign-Off Required)

| Question | Options | Decision |
| -------- | ------- | -------- |
| …        | …       | Pending  |
