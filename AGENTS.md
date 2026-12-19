# Project Instructions & Guidelines

## Development Stage & Compatibility

- **No Backward Compatibility**: Do NOT write backward-compatibility shims, legacy migration code, obsolete fallbacks, or legacy cleanup handlers for older builds.
- **Early Development Stage**: This application is in active development with no real-world production users.
- **Isolated Testing Environment**: All testing and QA are done strictly in a local testing environment.
- **Clean Design**: When updating schemas, APIs, props, or installer configurations, clean up and remove obsolete or unused code directly rather than preserving legacy compatibility.

## Docs Layout & Context Loading

- `docs/architecture.md` — Product and codebase architecture reference (read the relevant domain row first instead of scanning the whole repo).
- `docs/specs/` — Feature specs and planning (`docs/specs/OVERVIEW.md`, template at `docs/specs/TEMPLATE.md`). Once a spec is merged, remove its row from `OVERVIEW.md` and delete its file.
- `docs/adr/` — Durable Architecture Decision Records (`docs/adr/README.md`, template at `docs/adr/TEMPLATE.md`). Keep accepted ADRs until superseded.
- `docs/agents/README.md` — Specialized agent roles, context-isolation boundaries, session handoff template, and least-privilege rules.
- `docs/issues/` — Active issue tracking only (`docs/issues/TRACKER.md`; deep issues get `docs/issues/<id>.md`). Once an issue is resolved and merged, remove its row from `TRACKER.md` and delete its `docs/issues/<id>.md` file — never keep stale `DONE` rows or resolved issue files.

## Git Workflow (Required)

For every feature, refactor, or bug fix:

1. **Branch from `main`**: Create a focused branch (`feat/<name>`, `fix/<name>`, `refactor/<name>`, or `chore/<name>`). Never commit directly on `main`.
2. **Plan & Track**: For multi-step features, draft from `docs/specs/TEMPLATE.md` and get sign-off before coding. Record durable trade-offs in `docs/adr/`. Track active work in `docs/issues/TRACKER.md`.
3. **Implement**: Keep changes scoped to the task. Update `docs/architecture.md` whenever you add/remove an IPC controller, renderer feature directory, or architectural invariant.
4. **Test & Verify**: Run `npm run verify` before merging (matches CI: lint, format check, typecheck, circular-import check, doc-sync check, secret scan, and Vitest tests with v8 coverage thresholds). For UI, IPC, or window changes, also run `npm run build && npm run test:e2e`.
   - E2E tests (`tests/e2e/guard.cjs`) run **hidden by default** (transparent, off-taskbar, no shadow, no tray icon, no topmost/flash). Do not pass `ERA_E2E_VISIBLE=1` unless explicitly asked to show windows.
5. **Merge**: Merge the tested branch back into `main`.
6. **Clean up**: Delete the local (and remote, if pushed) branch, remove the resolved issue/spec row, and delete its file.

## Commands

- Full verification (matches CI): `npm run verify`
- Typecheck: `npm run typecheck`
- Lint: `npm run lint` (`npm run lint:fix` to autofix)
- Format check: `npm run format:check` (`npm run format` to write)
- Circular import check: `npm run check:cycles`
- Doc integrity check: `npm run check:docs`
- Secret scan: `npm run check:secrets`
- Dependency audit: `npm run security:audit`
- Unit tests: `npm run test:unit`
- Integration tests: `npm run test:integration`
- All Vitest tests: `npm test`
- Coverage with thresholds: `npm run test:coverage`
- E2E tests (requires build first): `npm run build && npm run test:e2e`
- Enable local git hooks: `npm run hooks:install`

## Engineering & Safety Rules

- **Use path aliases**: Import shared code via `@shared/*` and renderer code via `@/*`. Do not use deep `../../../` imports.
- **Keep layers clean & acyclic**: `src/main/` must never import from `src/renderer/` or `@/*`. Avoid import cycles by placing shared types in dedicated `types.ts` files (`npm run check:cycles` enforces this).
- **Co-locate new features**: Place new renderer feature UI, hooks, and helpers together under `src/renderer/src/features/<name>/`.
- **Context hygiene**: Prefer reading targeted files from the `docs/architecture.md` domain map over broad repo dumps. Delegate independent large explorations or audits cleanly so the active working context stays focused.
- **Security-sensitive paths (require extra review)**: Covered by `.github/CODEOWNERS` — changes to `src/main/platform/ipcSecurity.ts`, `src/preload/index.ts`, `src/shared/ipcContract.ts`, `src/main/windows/`, `src/renderer/*.html`, `src/main/services/updateVerification.ts`, `src/main/db/databaseSchema.ts`, `src/main/sync/driveOAuthServer.ts`, `.github/workflows/`, or `.github/CODEOWNERS` must preserve sandboxing, sender authority checks, CSP, Ed25519 verification, and least-privilege workflow permissions.
