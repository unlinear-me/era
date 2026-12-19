/** Stands in for Electron in unit and integration tests. Only what the main process touches. */
import { EventEmitter } from 'events'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const userData = mkdtempSync(join(tmpdir(), 'era-test-app-'))

export const app = Object.assign(new EventEmitter(), {
  isPackaged: false,
  getPath: (): string => userData,
  getVersion: (): string => '1.0.0',
  getName: (): string => 'era',
  exit: (): void => undefined,
  setLoginItemSettings: (): void => undefined,
  setAsDefaultProtocolClient: (): boolean => true
})

export const BrowserWindow = { getAllWindows: (): unknown[] => [] }

type Handler = (event: unknown, ...args: unknown[]) => unknown

/** Keeps the registered handlers, so that tests can send requests to them. */
class IpcMain extends EventEmitter {
  public readonly handlers = new Map<string, Handler>()

  public handle(channel: string, handler: Handler): void {
    if (this.handlers.has(channel)) throw new Error(`Second handler for ${channel}`)
    this.handlers.set(channel, handler)
  }

  public removeHandler(channel: string): void {
    this.handlers.delete(channel)
  }
}
export const ipcMain = new IpcMain()

/** Sends a request the way a window does. */
export async function invoke(
  channel: string,
  event: unknown,
  ...args: unknown[]
): Promise<unknown> {
  const handler = ipcMain.handlers.get(channel)
  if (!handler) throw new Error(`No handler for ${channel}`)
  return handler(event, ...args)
}

// Someone is at the computer unless a test says otherwise
export const powerMonitor = Object.assign(new EventEmitter(), {
  getSystemIdleTime: (): number => 0,
  getSystemIdleState: (): string => 'active'
})

export const shell = {
  openExternal: async (): Promise<void> => undefined,
  openPath: async (): Promise<string> => '',
  trashItem: async (): Promise<void> => undefined,
  showItemInFolder: (): void => undefined
}

export const dialog = {
  showSaveDialog: async (): Promise<unknown> => ({ canceled: true }),
  showOpenDialog: async (): Promise<unknown> => ({ canceled: true })
}

export const clipboard = { writeText: (): void => undefined }

export const globalShortcut = {
  register: (): boolean => true,
  unregister: (): void => undefined
}

/** Not secure, but as with the real one the stored text differs from the plain one. */
export const safeStorage = {
  isEncryptionAvailable: (): boolean => true,
  encryptString: (text: string): Buffer => Buffer.from(`enc:${[...text].reverse().join('')}`),
  decryptString: (data: Buffer): string => {
    const text = data.toString()
    if (!text.startsWith('enc:')) throw new Error('Cannot decrypt')
    return [...text.slice(4)].reverse().join('')
  }
}

const display = {
  id: 1,
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1040 }
}
export const screen = Object.assign(new EventEmitter(), {
  getAllDisplays: () => [display],
  getPrimaryDisplay: () => display,
  getDisplayMatching: () => display,
  getDisplayNearestPoint: () => display,
  getCursorScreenPoint: () => ({ x: 0, y: 0 })
})
