# Architecture & Product Reference

Overview of the product, process boundaries, domain layout, and technical invariants. For workflow rules and commands, see [AGENTS.md](../AGENTS.md). For durable design trade-offs, see [docs/adr/README.md](adr/README.md).

## Product Overview

**era** is an Electron + React + TypeScript + SQLite (`better-sqlite3`) desktop app for logging actual time spent and tracking goals. It runs 3 renderer windows:

- **Main app** (`index.html`) — daily goals/tasks board, horizon goals, focus timer, day review & heatmap, learning revisions, settings.
- **Check-in prompt** (`prompt.html`) — periodic prompt window for logging what you worked on and managing breaks.
- **Taskbar widget** (`widget.html`) — lightweight always-accessible focus timer widget.

## Domain Routing Map

| Domain                 | Main Process                                                                                                                                                                                                                           | Shared                                                                                     | Renderer                                                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Database & schema      | `src/main/db/` (`dataManager.ts`, `databaseSchema.ts`, `databaseRecovery.ts`, `databaseWipe.ts`, `appPaths.ts`)                                                                                                                        | `src/shared/date.ts`                                                                       | —                                                                                                                                  |
| Goals / tasks          | `src/main/repositories/DailyGoalsRepository.ts`, `src/main/repositories/dailyGoals/`, `GoalsRepository.ts`, `TrashArchiveRepository.ts`, `src/main/ipc/GoalsIpcController.ts`                                                          | `src/shared/types/task.ts`                                                                 | `src/renderer/src/components/GoalsPanel.tsx`, `src/renderer/src/components/goals/`, `src/renderer/src/hooks/useGoalOperations.ts`  |
| Horizon goals          | `src/main/repositories/HorizonGoalsRepository.ts`, `horizonGoalRow.ts`, `src/main/ipc/HorizonGoalsIpcController.ts`, `src/main/sync/entities/horizonGoalsSync.ts`                                                                      | `src/shared/types/horizonGoal.ts`, `src/shared/horizonPeriod.ts`                           | `src/renderer/src/features/horizon-goals/`                                                                                         |
| Mindset / conditioning | `src/main/repositories/ConditioningRepository.ts`, `src/main/ipc/ConditioningIpcController.ts`                                                                                                                                         | `src/shared/types/conditioning.ts`                                                         | `src/renderer/src/features/mindset/`                                                                                               |
| Logs & review          | `src/main/repositories/LogsRepository.ts`, `src/main/services/AnalyticsService.ts`, `src/main/ipc/LogsIpcController.ts`                                                                                                                | `src/shared/types/log.ts`, `src/shared/logMinutes.ts`                                      | `src/renderer/src/components/ReviewTab.tsx`, `DayReviewPanel.tsx`, `Heatmap.tsx`, `src/renderer/src/hooks/useReviewMetrics.ts`     |
| Learning / recall      | `src/main/repositories/LearningRepository.ts`, `LearningOffersRepository.ts`, `src/main/services/LearningService.ts`, `RecallScheduler.ts`, `src/main/ipc/LearningIpcController.ts`                                                    | `src/shared/types/learning.ts`, `src/shared/recallSchedule.ts`, `src/shared/stillKnown.ts` | `src/renderer/src/features/recall/`, `src/renderer/src/features/still-known/`                                                      |
| MAD link & paste       | `src/main/mad-link/` (`parseLog.ts`, `parsePaste.ts`, `importLog.ts`, `writeBack.ts`, `copyText.ts`, `MadLinkService.ts`), `src/main/ipc/MadLinkIpcController.ts`                                                                      | `src/shared/types/madLink.ts`                                                              | `src/renderer/src/features/mad-link/`                                                                                              |
| Delayed study          | `src/main/services/StudyService.ts`, `src/main/ipc/StudyIpcController.ts`                                                                                                                                                              | `src/shared/types/study.ts`                                                                | `src/renderer/src/features/study/`                                                                                                 |
| Session & timer        | `src/main/services/SessionService.ts`, `src/main/ipc/SessionIpcController.ts`                                                                                                                                                          | `src/shared/types/session.ts`, `src/shared/sessionWork.ts`, `src/shared/breaks.ts`         | `src/renderer/src/context/` (`FocusSessionProvider.tsx`, `focusSessionStore.ts`, `hooks/`)                                         |
| Scheduler & prompts    | `src/main/scheduler/` (`scheduler.ts`, `blockEnrichment.ts`, `breakNudges.ts`, `powerMonitorWatch.ts`, `promptBridge.ts`, `resumeLogic.ts`, `sessionState.ts`), `src/main/ipc/ReminderIpcController.ts`, `src/main/windows/prompt.ts`  | `src/shared/types/session.ts`                                                              | `src/renderer/src/components/PromptWindow.tsx`, `src/renderer/src/components/prompt/`                                              |
| Settings & shortcuts   | `src/main/repositories/SettingsRepository.ts`, `src/main/services/SettingsService.ts`, `GlobalShortcutManager.ts`, `src/main/ipc/SettingsIpcController.ts`                                                                             | `src/shared/types/settings.ts`, `src/shared/shortcuts.ts`, `src/shared/shortcutCatalog.ts` | `src/renderer/src/components/SettingsPanel.tsx`, `src/renderer/src/components/settings/`, `src/renderer/src/components/shortcuts/` |
| Cloud sync & Drive     | `src/main/sync/` (`SyncEngine.ts`, `SyncManager.ts`, `driveSync.ts`, `driveClient.ts`, `driveOAuthServer.ts`, `syncUtils.ts`, `entities/`, `providers/`), `src/main/ipc/SyncIpcController.ts`                                          | `src/shared/types/sync.ts`, `src/shared/config.ts`                                         | `src/renderer/src/components/settings/CloudSyncSection.tsx`                                                                        |
| Backups                | `src/main/backup/` (`DriveBackupService.ts`, `dataBackup.ts`, `recover.ts`, `retention.ts`, `snapshot.ts`, `snapshotWorker.ts`)                                                                                                        | `src/shared/types/sync.ts`                                                                 | `src/renderer/src/components/settings/RestoreBackupModal.tsx`                                                                      |
| Updater                | `src/main/services/UpdateService.ts`, `updateChecker.ts`, `updateCleanup.ts`, `updateDownloader.ts`, `updateInstaller.ts`, `updateReleaseUtils.ts`, `updateTypes.ts`, `updateVerification.ts`, `src/main/ipc/UpdateIpcController.ts`   | `src/shared/types/updater.ts`                                                              | `src/renderer/src/components/settings/UpdateSettingsSection.tsx`                                                                   |
| Windows & widget       | `src/main/windows/` (`WindowManager.ts`, `prompt.ts`, `widget.ts`, `widgetControls.ts`, `widgetGeometry.ts`, `widgetIpc.ts`, `widgetMainWindow.ts`, `widgetPosition.ts`, `widgetState.ts`, `fullScreenDetector.ts`, `trayDetector.ts`) | `src/shared/taskbar.ts`                                                                    | `src/renderer/src/components/TaskbarWidget.tsx`, `src/renderer/src/components/widget/`                                             |
| Platform / security    | `src/main/platform/` (`logger.ts`, `notifications.ts`, `tray.ts`, `taskbarManager.ts`, `sleepWitness.ts`, `settingsSanitizer.ts`, `settingTimes.ts`, `ipcSecurity.ts`), `src/main/ipc/SystemIpcController.ts`                          | `src/shared/types/logging.ts`                                                              | `src/renderer/src/lib/logger.ts`                                                                                                   |
| IPC bridge             | `src/main/index.ts`, `src/main/ipc/`                                                                                                                                                                                                   | `src/shared/types/ipc.ts`, `src/shared/ipcContract.ts`, `src/shared/api.ts`                | `src/preload/index.ts`                                                                                                             |

## Process Architecture

```mermaid
flowchart LR
  subgraph Main["Main Process (src/main)"]
    Index["index.ts (composition root)"]
    IPC["ipc/* controllers"]
    DB["db/ + repositories/"]
    Services["services/ + scheduler/"]
    Sync["sync/ + backup/"]
    Win["windows/ + platform/"]
  end
  Preload["Preload Bridge (src/preload/index.ts)"]
  subgraph Renderer["Renderer Windows (src/renderer/src)"]
    App["Main App (index.html)"]
    Prompt["Check-in Prompt (prompt.html)"]
    Widget["Taskbar Widget (widget.html)"]
  end
  Shared["Shared Contracts (@shared/*)"]

  App <--> Preload
  Prompt <--> Preload
  Widget <--> Preload
  Preload <--> IPC
  Index --> IPC
  Index --> Services
  Index --> Sync
  Index --> Win
  IPC --> DB
  IPC --> Services
  Shared -.-> Main
  Shared -.-> Preload
  Shared -.-> Renderer
```

## Directory Layout

### `src/shared/` (`@shared/*`)

Pure TypeScript contracts and framework-agnostic helpers shared across main, preload, and renderer:

- `types/` — domain-split types (`task.ts`, `horizonGoal.ts`, `log.ts`, `learning.ts`, `session.ts`, `settings.ts`, `sync.ts`, `updater.ts`, `logging.ts`, `ipc.ts`).
- `ipcContract.ts` — `IpcInvokeMap`, `IpcSendMap`, and `IpcEventMap` binding every `IpcChannels` key to typed arguments and return values.
- `api.ts` — `EraAPI` interface exposed on `window.api`.
- `date.ts` — `localDateStr`, `parseLocalDate`, `shiftDate`.
- `horizonPeriod.ts` — horizon period key parsing, formatting, and navigation helpers.
- `shortcuts.ts` — accelerator parsing, normalization, conflict checks, `CONFIGURABLE_SHORTCUTS`, `FIXED_SHORTCUTS`.
- `shortcutCatalog.ts` — full shortcut guide catalog built from `shortcuts.ts` (single source of truth for both shortcut modals).
- `breaks.ts`, `config.ts`, `logMinutes.ts`, `sessionWork.ts`, `taskbar.ts` — pure domain helpers.

### `src/main/`

- `index.ts` — composition root: initializes DB, sleep witness, scheduler, windows, sync, taskbar, updater, and registers/destroys every IPC controller.
- `db/` — `appPaths.ts`, `databaseSchema.ts` (single baseline SQLite schema with `trg_logs_permanent`), `databaseRecovery.ts`, `databaseWipe.ts`, `dataManager.ts`.
- `repositories/` — SQLite accessors (`DailyGoalsRepository`, `dailyGoals/`, `GoalsRepository`, `HorizonGoalsRepository`, `horizonGoalRow`, `TrashArchiveRepository`, `LearningRepository`, `LogsRepository`, `SettingsRepository`, `goalRow`, `types`).
- `ipc/` — one controller per domain, no barrel file:
  - `GoalsIpcController.ts`
  - `HorizonGoalsIpcController.ts`
  - `ConditioningIpcController.ts`
  - `LearningIpcController.ts`
  - `MadLinkIpcController.ts`
  - `StudyIpcController.ts`
  - `LogsIpcController.ts`
  - `ReminderIpcController.ts`
  - `SessionIpcController.ts`
  - `SettingsIpcController.ts`
  - `SyncIpcController.ts`
  - `SystemIpcController.ts`
  - `UpdateIpcController.ts`
- `services/` — `AnalyticsService`, `GlobalShortcutManager`, `LearningService`, `RecallScheduler`, `StudyService`, `SessionService`, `SettingsService`, `UpdateService` (plus `updateChecker`, `updateCleanup`, `updateDownloader`, `updateInstaller`, `updateReleaseUtils`, `updateTypes`, `updateVerification`), `WindowLayoutService`.
- `scheduler/` — `scheduler.ts` (`ReminderScheduler`), `blockEnrichment.ts`, `breakNudges.ts`, `powerMonitorWatch.ts`, `promptBridge.ts`, `resumeLogic.ts`, `sessionState.ts`.
- `sync/` — `SyncEngine`, `SyncManager`, `SyncStorageProvider`, `DirtyTracker`, `driveClient`, `driveOAuthServer`, `driveSync`, `syncUtils`, `entities/` (`datedFileSync`, `horizonGoalsSync`, `learningSync`, `purgedSync`, `settingsSync`, `SyncContext`), `providers/`.
- `backup/` — `DriveBackupService`, `dataBackup`, `recover`, `retention`, `snapshot`, `snapshotWorker`.
- `windows/` — `WindowManager`, `prompt`, `widget*`, `appIcon`, `crashRecovery`, `fullScreenDetector`, `trayDetector`.
- `platform/` — `logger`, `notifications`, `tray`, `taskbarManager`, `sleepWitness`, `settingsSanitizer`, `settingTimes`, `ipcSecurity`.

### `src/preload/`

- `index.ts` — binds `IpcChannels` to `EraAPI` via `contextBridge.exposeInMainWorld('api', api)`. Uses typed `invoke`, `send`, and `subscribe` helpers constrained by `@shared/ipcContract`.

### `src/renderer/src/` (`@/*`)

- Entrypoints: `main.tsx`, `main-prompt.tsx`, `main-widget.tsx`.
- `App.tsx`, `components/`, `context/`, `hooks/`, `lib/`.
- `features/` — co-located multi-module features:
  - `src/renderer/src/features/horizon-goals/` — UI, hooks, tree helpers, and types for multi-horizon goals and alignment.
  - `src/renderer/src/features/mindset/` — conditioning label check modal for Capped dissonance and introjection labeling.
  - `src/renderer/src/features/recall/` — recall session screen, do-it timer, offers, and mission report debrief.
  - `src/renderer/src/features/mad-link/` — optional shared folder link settings and web paste import modal.
  - `src/renderer/src/features/still-known/` — _What you still know_ delayed-recall proof page.
  - `src/renderer/src/features/study/` — local-only delayed recall comparison runner and blind export.

## Adding or Changing an IPC Endpoint

1. Add/update the channel enum entry in `src/shared/types/ipc.ts`.
2. Add/update request/response types in the relevant `src/shared/types/<domain>.ts`.
3. Add/update the channel entry in `src/shared/ipcContract.ts` (`IpcInvokeMap`, `IpcSendMap`, or `IpcEventMap`).
4. Update `EraAPI` in `src/shared/api.ts`.
5. Wire the call in `src/preload/index.ts` using typed `invoke`, `send`, or `subscribe`.
6. Register/clean up the handler in the matching controller under `src/main/ipc/` via `handleChannel` (which enforces sender authority via `ipcSecurity.ts`).
7. Cover with tests in `tests/integration/ipc.test.ts` (or domain integration test such as `tests/integration/horizonIpc.test.ts`).

## Security & Process Isolation Invariants

- All 3 `BrowserWindow` instances run with `sandbox: true` and strict Content Security Policy headers in `src/renderer/index.html`, `src/renderer/prompt.html`, and `src/renderer/widget.html`.
- `src/main/platform/ipcSecurity.ts` enforces main-frame sender identity (`main`, `main_or_prompt`, or `app`) and runtime payload validation.
- `src/main/services/updateVerification.ts` requires Ed25519 signatures and matching SHA-256/SHA-512 hashes before installing updates.
- `tests/e2e/guard.cjs` isolates E2E runs from real user data, OS shortcuts/tray/taskbar, audio, focus, and network access.

## Database & Sync Notes

- SQLite is accessed via `better-sqlite3` (rebuilt for Electron's ABI via `postinstall`).
- Unit/integration tests run Vitest inside Electron's Node runtime (`scripts/test.mjs`) with `TZ=America/New_York`.
- `logs` rows cannot be deleted during normal operation (`trg_logs_permanent`); only explicit full wipe lifts the trigger inside its own transaction.
- Single baseline schema: update `src/main/db/databaseSchema.ts` directly — no incremental migrations.
- `PurgedRecord` lives in `src/main/repositories/types.ts` so repositories never import from `dataManager.ts`.
- `snapshot.ts` accepts a narrow `SnapshotSource` interface so backup code does not couple to `DataManager`.
- `src/main/backup/snapshotWorker.ts` runs directly in a worker thread from TS source during tests — keep it limited to Node built-ins and `better-sqlite3`.
