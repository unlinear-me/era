# ADR-0002: Typed IPC Contract, Sender Authority, and Renderer Sandboxing

- **Status**: `ACCEPTED`
- **Date**: 2026-12-19
- **Related Spec / Issue**: _None_

## Context

`era` runs three Electron renderer windows (`index.html`, `prompt.html`, `widget.html`) with different trust scopes. If renderers could call arbitrary IPC channels, load remote scripts, or pass unvalidated payloads across the process boundary, a renderer bug or XSS flaw could escalate to arbitrary main-process actions (file access, DB wipe, sync/OAuth, or updates).

## Decision

1. **Single typed contract**: Bind every channel in `src/shared/types/ipc.ts` through `IpcInvokeMap`, `IpcSendMap`, and `IpcEventMap` in `src/shared/ipcContract.ts`. `src/shared/api.ts` defines `EraAPI`, and `src/preload/index.ts` exposes only typed `invoke`, `send`, and `subscribe` wrappers via `contextBridge.exposeInMainWorld('api', api)`.
2. **Mandatory sender-authority wrapper**: Register invoke handlers in `src/main/ipc/` controllers via `handleChannel` (`src/main/platform/ipcSecurity.ts`), which enforces main-frame identity against one of three roles (`main`, `main_or_prompt`, or `app`) before executing the handler and logs unexpected failures cleanly.
3. **Runtime payload validation**: Validate untrusted IPC payloads (IDs, date strings, finite numbers, payload sizes) in `src/main/platform/ipcSecurity.ts` — compile-time types do not protect the main process at runtime.
4. **Hardened BrowserWindows and CSP**: All three windows (`src/main/windows/WindowManager.ts`, `src/main/windows/prompt.ts`, `src/main/windows/widget.ts`) launch with `sandbox: true` and strict Content Security Policy headers (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:`) in `src/renderer/index.html`, `src/renderer/prompt.html`, and `src/renderer/widget.html`.

## Alternatives Considered

- **Direct `ipcMain.handle` calls per controller with ad-hoc checks**: Rejected because it makes it easy to forget sender checks or drift channel argument/return types across preload, main, and renderer.
- **Disabling Electron sandbox for convenience**: Rejected because the preload bridge only needs `contextBridge` and `ipcRenderer`, so full Chromium sandboxing has minimal friction and much stronger isolation.
- **Sharing a single untyped `invoke(channel, ...args)` helper on `window.api`**: Rejected because it defeats least privilege and lets any renderer call any channel regardless of window role.

## Consequences

- **Positive**: Type drift fails at compile time (`npm run typecheck`); unauthorized windows or subframes are rejected consistently; PR reviews can focus on `ipcSecurity.ts`, `ipcContract.ts`, and `src/preload/index.ts`.
- **Negative / Risks**: Adding a new IPC endpoint requires updating 7 coordinated files (documented in `docs/architecture.md`).
- **Follow-ups / Guardrails**: `tests/unit/ipcSecurity.test.ts` verifies sender-authority and validation helpers; `tests/integration/ipc.test.ts` and `tests/integration/horizonIpc.test.ts` cover IPC controller behavior; `.github/pull_request_template.md` flags sensitive IPC/window files for human review.
