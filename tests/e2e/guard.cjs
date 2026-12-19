/**
 * Entry point for end-to-end tests: starts the built app without letting it touch this computer.
 * The user's data, shortcuts, hotkeys, link handlers, taskbar, tray, and network are all off limits.
 *
 * Windows run hidden by default (transparent, off-taskbar, no shadow, no tray icon, no topmost/flash)
 * so E2E runs never disturb the person using this computer. Set ERA_E2E_VISIBLE=1 to opt in to visible
 * windows when debugging locally.
 */
// On Windows, Electron only takes over a zone that is set while it runs
process.env.TZ = process.env.ERA_E2E_TZ

const EventEmitter = require('events')
const Module = require('module')
const electron = require('electron')
const { join } = require('path')

const { app, shell } = electron
const hideWindows = process.env.ERA_E2E_VISIBLE !== '1'

const userData = process.env.ERA_E2E_USER_DATA
if (!userData) throw new Error('ERA_E2E_USER_DATA is not set')

function replace(target, name, value) {
  target[name] = value
  if (target[name] !== value) throw new Error(`Cannot isolate the app from ${name}`)
}

app.setPath('userData', userData)
app.setPath('appData', userData)
app.setPath('sessionData', userData)

app.commandLine.appendSwitch('mute-audio')

replace(shell, 'beep', () => undefined)
replace(shell, 'writeShortcutLink', () => false)
replace(shell, 'openExternal', async () => undefined)
replace(app, 'setLoginItemSettings', () => undefined)
replace(app, 'setAsDefaultProtocolClient', () => false)
replace(app, 'setAppUserModelId', () => undefined)
replace(app, 'setUserTasks', () => false)
replace(globalThis, 'fetch', async () => {
  throw new Error('The network is disabled in end-to-end tests')
})

function suppressWindow(win) {
  win.setOpacity(0)
  replace(win, 'setOpacity', () => undefined)
  win.setSkipTaskbar(true)
  replace(win, 'setSkipTaskbar', () => undefined)
  win.setHasShadow?.(false)
  replace(win, 'setHasShadow', () => undefined)
  win.setAlwaysOnTop(false)
  replace(win, 'setAlwaysOnTop', () => undefined)
  replace(win, 'setVisibleOnAllWorkspaces', () => undefined)
  replace(win, 'moveTop', () => undefined)
  replace(win, 'flashFrame', () => undefined)
}

// The person at this computer and the tests must not get in each other's way
app.on('browser-window-created', (_, win) => {
  win.webContents.setAudioMuted(true)
  win.setIgnoreMouseEvents(true)
  replace(win, 'setIgnoreMouseEvents', () => undefined)
  replace(win, 'show', () => win.showInactive())
  replace(win, 'focus', () => undefined)
  if (hideWindows) suppressWindow(win)
})

const HiddenBrowserWindow = new Proxy(electron.BrowserWindow, {
  construct(Target, args) {
    const options = args[0] ?? {}
    return new Target(
      hideWindows
        ? {
            ...options,
            opacity: 0,
            skipTaskbar: true,
            hasShadow: false,
            show: false
          }
        : options
    )
  }
})

class SilentTray extends EventEmitter {
  setToolTip() {}
  setTitle() {}
  setContextMenu() {}
  setImage() {}
  displayBalloon() {}
  popUpContextMenu() {}
  destroy() {}
}

class Notification extends EventEmitter {
  static isSupported() {
    return true
  }
  constructor(options) {
    super()
    this.options = options
  }
  show() {}
  close() {}
}

// Cannot be changed in place, so the app gets another one
const globalShortcut = {
  register: () => true,
  isRegistered: () => false,
  unregister: () => undefined,
  unregisterAll: () => undefined
}
const isolated = Object.create(electron, {
  globalShortcut: { value: globalShortcut },
  Notification: { value: Notification },
  ...(hideWindows
    ? {
        BrowserWindow: { value: HiddenBrowserWindow },
        Tray: { value: SilentTray }
      }
    : {})
})
const load = Module._load
replace(Module, '_load', (request, ...rest) =>
  request === 'electron' ? isolated : load(request, ...rest)
)

require(join(__dirname, '../../out/main/index.js'))
