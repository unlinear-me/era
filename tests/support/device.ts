import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { onTestFinished } from 'vitest'
import { DataManager } from '../../src/main/db/dataManager'
import type { ReminderScheduler } from '../../src/main/scheduler/scheduler'
import { SettingsService } from '../../src/main/services/SettingsService'
import { SyncEngine } from '../../src/main/sync/SyncEngine'
import type {
  RemoteFileInfo,
  RemoteWriteResult,
  SyncStorageProvider
} from '../../src/main/sync/SyncStorageProvider'
import type { SyncTarget } from '@shared/types/sync'
import { computeChecksum } from '../../src/main/sync/syncUtils'

/** A folder that is removed after the test. */
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'era-test-'))
  onTestFinished(() => {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
    } catch {
      // Windows keeps a file that is still open; the system cleans the folder up later
    }
  })
  return dir
}

/** A data manager on a real database file. */
export function openData(dir = tempDir()): DataManager {
  const data = new DataManager(join(dir, 'era.db'))
  onTestFinished(() => data.close())
  return data
}

/** The shared Google Drive folder, in memory. */
export class CloudFolder {
  public readonly files = new Map<string, { id: string; content: string; modifiedTime: string }>()
  public offline = false
  /** The Google account the folder belongs to. */
  public accountId = 'account-1'
  public writes: string[] = []
  /** Runs before a file is read, to let another device act in the middle of a sync. */
  public beforeRead?: (name: string) => void | Promise<void>
  private counter = 0

  public json<T>(name: string): T {
    return JSON.parse(this.files.get(name)!.content) as T
  }

  public provider(): SyncStorageProvider {
    const assertOnline = (): void => {
      if (this.offline) throw new Error('offline')
    }
    return {
      providerId: 'memory',
      name: 'Memory',
      isConfigured: () => true,
      isConnected: () => true,
      connect: async () => true,
      disconnect: async () => undefined,
      getAccountId: async () => {
        assertOnline()
        return this.accountId
      },
      listRemoteFiles: async (): Promise<RemoteFileInfo[]> => {
        assertOnline()
        return [...this.files].map(([name, f]) => ({
          name,
          id: f.id,
          modifiedTime: f.modifiedTime,
          md5Checksum: computeChecksum(f.content)
        }))
      },
      readRemoteFile: async (name) => {
        assertOnline()
        const content = this.files.get(name)?.content ?? null
        await this.beforeRead?.(name)
        return content
      },
      writeRemoteFile: async (name, content): Promise<RemoteWriteResult> => {
        assertOnline()
        this.writes.push(name)
        const id = this.files.get(name)?.id ?? `file-${++this.counter}`
        const modifiedTime = `v${++this.counter}`
        this.files.set(name, { id, content, modifiedTime })
        return { fileId: id, modifiedTime, md5Checksum: computeChecksum(content) }
      },
      deleteRemoteFile: async (name) => {
        assertOnline()
        this.files.delete(name)
      }
    }
  }
}

export interface Device {
  data: DataManager
  engine: SyncEngine
  settings: SettingsService
  /** What the window was told to reload. */
  updates: (SyncTarget | undefined)[]
  /** Runs a sync, and fails the test when it does not succeed. */
  sync: (options?: { incremental?: boolean }) => Promise<void>
}

/** One computer running era, connected to the shared folder. */
export function makeDevice(cloud: CloudFolder): Device {
  const data = openData()
  const settings = new SettingsService(data.settingsRepo)
  const updates: Device['updates'] = []
  const engine = new SyncEngine({
    dataManager: data,
    // The engine only uses the scheduler to read and write settings
    scheduler: {
      getSettings: () => settings.getSettings(),
      setSettings: settings.setSettings.bind(settings),
      getSettingsService: () => settings
    } as unknown as ReminderScheduler,
    provider: cloud.provider(),
    onDataUpdated: (target) => updates.push(target),
    // Follow-up syncs are run by the test, not by a timer
    onPerformSync: async () => ({ success: true })
  })
  onTestFinished(() => engine.destroy())
  return {
    data,
    engine,
    settings,
    updates,
    sync: async (options) => {
      const result = await engine.syncNow(options)
      if (!result.success) throw new Error(result.error)
    }
  }
}
