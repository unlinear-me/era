# ADR-0004: Hidden, Isolated End-to-End Test Harness

- **Status**: `ACCEPTED`
- **Date**: 2026-12-19
- **Related Spec / Issue**: _None_

## Context

`era` integrates deeply with the host operating system: persistent user SQLite data, global keyboard shortcuts, tray icon, taskbar widget, desktop notifications, login items, protocol handlers, audio, and Google Drive network calls. Running Playwright E2E tests directly against the built Electron entrypoint would mutate a developer's real data, steal window focus, register global hotkeys, emit sounds, or hit live networks — making both local human work and autonomous coding-agent verification unsafe and disruptive.

## Decision

1. **Pre-entry guard module**: Launch all Playwright E2E runs through `tests/e2e/guard.cjs` instead of `out/main/index.js` directly. The guard runs before the app initializes and requires `ERA_E2E_USER_DATA` to redirect `userData`, `appData`, and `sessionData` to a disposable temp directory per test (`tests/e2e/app.ts`).
2. **OS and network isolation**: Override `globalThis.fetch` to reject all network calls; neutralize `shell.beep`, `shell.writeShortcutLink`, `shell.openExternal`, `app.setLoginItemSettings`, `app.setAsDefaultProtocolClient`, `app.setAppUserModelId`, and `app.setUserTasks`; replace `globalShortcut` and `Notification` via `Module._load`.
3. **Hidden by default**: Suppress window visibility (`opacity: 0`, `skipTaskbar: true`, `hasShadow: false`, `show: false`, no `alwaysOnTop`/`moveTop`/`flashFrame`, muted audio, ignored mouse events, `SilentTray`) unless a developer explicitly sets `ERA_E2E_VISIBLE=1` for local debugging.
4. **Deterministic timezone**: Pass `ERA_E2E_TZ` into `process.env.TZ` before Electron initializes (and run Vitest unit/integration tests with `TZ=America/New_York` in `scripts/test.mjs`) so DST and day-boundary behavior are consistent across machines and CI.

## Alternatives Considered

- **Running against real OS windows with mock flags inside `src/main/`**: Rejected because adding test-mode branches into production code increases attack surface, risks divergence from shipped behavior, and still leaks OS side effects if a code path forgets to check the flag.
- **Skipping E2E tests locally and running them only in CI**: Rejected because coding agents and engineers need fast, safe end-to-end verification before merging UI, IPC, or window changes.

## Consequences

- **Positive**: E2E runs never corrupt user data, steal focus, register hotkeys, or make network calls; production code stays free of test-only bypass flags; agents can run `npm run build && npm run test:e2e` autonomously.
- **Negative / Risks**: `tests/e2e/guard.cjs` relies on Electron internals (`Module._load` interception and `BrowserWindow` proxy), so major Electron upgrades must be validated against the E2E suite. Native tray rendering and global OS shortcut behavior still require periodic manual QA.
- **Follow-ups / Guardrails**: CI runs Playwright E2E on `windows-latest` and `ubuntu-latest` (`xvfb-run`) with failure trace uploads; `AGENTS.md` forbids setting `ERA_E2E_VISIBLE=1` unless explicitly requested.
