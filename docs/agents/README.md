# Agent Roles, Context Isolation & Handoff Guide

Practical multi-agent and context-engineering guide for working in **era**. For universal project rules and commands, see [AGENTS.md](../../AGENTS.md). For architectural boundaries and domain routing, see [docs/architecture.md](../architecture.md).

## Specialized Roles (Context Isolation)

When delegating work to subagents or splitting a spec into parallel slices, assign one focused role per task so each agent loads only the files it needs:

| Role                  | Primary Scope                                                      | Load First                                                                                      | May Edit                                                                                                                                           | Verification                                                                     |
| --------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **Planner / Spec**    | Requirements, scope, FR/NFR, security checks, slice breakdown      | `docs/specs/TEMPLATE.md`, `docs/adr/README.md`, relevant `docs/architecture.md` row             | `docs/specs/`, `docs/adr/`, `docs/issues/TRACKER.md`                                                                                               | Human sign-off (`APPROVED`) before coding                                        |
| **Main / DB**         | Schema, repositories, services, sync, backup                       | `docs/adr/0001-permanent-logs-and-baseline-schema.md`, matching `src/main/` domain files        | `src/main/db/`, `src/main/repositories/`, `src/main/services/`, `src/main/sync/`, `src/main/backup/`, `src/shared/`                                | `npm run typecheck`, `npm run test:integration`, `npm run check:cycles`          |
| **IPC / Security**    | IPC contracts, sender authority, preload, windows, updater signing | `docs/adr/0002-ipc-contract-and-sender-authority.md`, `docs/adr/0003-ed25519-signed-updates.md` | `src/shared/ipcContract.ts`, `src/shared/api.ts`, `src/preload/index.ts`, `src/main/ipc/`, `src/main/platform/ipcSecurity.ts`, `src/main/windows/` | `npm run verify`, `npm run build && npm run test:e2e`, security checklist review |
| **Renderer / UI**     | Views, hooks, state stores, co-located feature folders             | Matching `docs/architecture.md` row, `src/shared/api.ts`                                        | `src/renderer/src/` (prefer `src/renderer/src/features/<name>/`)                                                                                   | `npm run verify`, `npm run build && npm run test:e2e`                            |
| **Testing / QA**      | Unit, integration, performance smoke, and hidden E2E suites        | `docs/adr/0004-hidden-isolated-e2e-harness.md`, `tests/support/`                                | `tests/unit/`, `tests/integration/`, `tests/e2e/`                                                                                                  | `npm run test:coverage`, `npm run build && npm run test:e2e`                     |
| **Security Reviewer** | Audit diffs touching sensitive paths and CI workflows              | `.github/pull_request_template.md`, `docs/adr/README.md`                                        | Read-only (report findings)                                                                                                                        | `npm run security:audit`, `npm run check:secrets`, CodeQL alerts                 |

## Context Compression (Session Handoff Template)

Before ending a long agent session or handing a branch to another agent, summarize state concisely using this template (keep it in the PR/handoff message — do not leave stale handoff files committed on `main`):

```markdown
### Session Handoff — <branch> (<SPEC-XXX / ERA-XXX>)

- **Completed**: <merged/committed slices & key files>
- **In progress**: <exact file/function and remaining edits>
- **Decisions / Constraints**: <ADRs or human choices made this session>
- **Verification**: <last exact command run and pass/fail summary>
- **Next step**: <single concrete action to resume>
```

## Least-Privilege & Tool Boundaries

- **Local data isolation**: Never run `era` tests against real OS user data; use `scripts/test.mjs` (isolated temp dirs) and `tests/e2e/guard.cjs` (hidden, no network, no tray/shortcuts).
- **Secrets**: Never read, print, commit, or fabricate `.env`, `*.pem`, OAuth credentials, or `UPDATE_SIGNING_KEY`. Run `npm run check:secrets` before pushing.
- **No direct pushes to `main` or production tags**: All changes land via feature/fix/chore branches and PR review; release publishing (`v*.*.*` tags) requires human approval on the GitHub `release` environment.
- **Sensitive paths**: Changes to `src/main/platform/ipcSecurity.ts`, `src/preload/index.ts`, `src/main/windows/`, `src/main/services/updateVerification.ts`, `src/main/db/databaseSchema.ts`, `src/main/sync/driveOAuthServer.ts`, or `.github/workflows/` require explicit human security review per `.github/pull_request_template.md`.
