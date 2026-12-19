# ADR-0001: Permanent Logs Trigger and Single Baseline Schema

- **Status**: `ACCEPTED`
- **Date**: 2026-12-19
- **Related Spec / Issue**: _None_

## Context

`era` is a local-first time-logging app whose core product promise is an honest, permanent record of how time was actually spent. At the same time, the application is in early active development with no real-world production user base requiring legacy database upgrades.

Without an explicit decision, future contributors or coding agents might either add accidental `DELETE FROM logs` paths during feature work or introduce incremental SQLite migration frameworks for obsolete pre-release builds.

## Decision

1. **Permanent logs at the database layer**: Enforce `trg_logs_permanent` (`BEFORE DELETE ON logs`) in `src/main/db/databaseSchema.ts`, raising an `ABORT` error for any deletion regardless of application code path. Only explicit full wipe (`src/main/db/databaseWipe.ts`) inside its own transaction — and the developer seed script for its own seeded rows — may lift the trigger temporarily.
2. **Single baseline schema (no incremental migrations)**: Maintain one consolidated schema definition (`SCHEMA_VERSION = 1`) in `src/main/db/databaseSchema.ts`. Update tables, indexes, and triggers directly in place instead of maintaining migration scripts or backward-compatibility shims.
3. **Sync-safe log links via trigger-maintained index table**: Keep `logs.goalId` without a foreign key (so logs arriving via sync before their task still retain links), maintain `log_goals` via `AFTER INSERT` / `AFTER UPDATE` triggers (`UNION`, not `OR IGNORE`, because upsert conflict policies override trigger policies), and unlink hard-deleted goals via `trg_logs_unlink_deleted_goal`.

## Alternatives Considered

- **Application-layer soft deletes / delete guards only**: Rejected because a repository refactor, sync bug, or batch query could bypass TypeScript guards and permanently destroy logged hours.
- **Versioned incremental migration runner**: Rejected during early development because it adds dead code paths, migration test matrices, and backward-compatibility burden with zero production users.
- **Foreign keys from `logs.goalId` to `daily_goals.id`**: Rejected because cloud sync files can apply logs before the referenced task row arrives locally.

## Consequences

- **Positive**: Logged history cannot be silently deleted by any bug or refactor; schema remains compact and easy for humans and agents to reason about; sync order cannot break log-to-task links.
- **Negative / Risks**: Before a public production release with real user databases, this ADR must be superseded with a proper migration strategy. Any schema change during early development requires resetting or wiping local test databases.
- **Follow-ups / Guardrails**: Integration tests in `tests/integration/tasks.test.ts` and `tests/integration/backup.test.ts` exercise SQLite triggers and recovery behavior; `tests/integration/performance.test.ts` guards indexed query latency.
