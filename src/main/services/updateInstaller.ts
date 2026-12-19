import fs from 'fs'
import path from 'path'
import { spawn, type SpawnOptions } from 'child_process'
import { shell } from 'electron'
import { type InstallUpdateOptions } from '@shared/types/updater'

export interface LaunchInstallerOptions {
  file: string
  platform: NodeJS.Platform
  options: InstallUpdateOptions
  isPortable?: boolean
  execPath?: string
  spawnProcess?: typeof spawn
}

/** The app bundle era runs from, when an update may replace it in place, or null. */
export function replaceableAppBundle(execPath?: string): string | null {
  const exe = execPath ?? process.execPath
  const bundle = /^(.+\.app)\/Contents\/MacOS\/[^/]+$/.exec(exe)?.[1]
  // A translocated app runs from a read-only copy, which cannot be replaced
  if (
    !bundle ||
    !path.isAbsolute(bundle) ||
    bundle.includes('\0') ||
    bundle.includes('/AppTranslocation/')
  ) {
    return null
  }
  try {
    fs.accessSync(path.dirname(bundle), fs.constants.W_OK)
    return bundle
  } catch {
    return null
  }
}

/** Runs a command and resolves when it has exited successfully. */
export function runToEnd(
  command: string,
  args: string[],
  spawnFn: typeof spawn = spawn
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawnFn(command, args, { stdio: 'ignore' })
    child.once('error', reject)
    child.once('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} exited with code ${code}`))
    )
  })
}

/** Resolves once the process runs; launch failures are only reported by an event. */
export function spawnDetached(
  command: string,
  args: string[],
  options: SpawnOptions = {},
  spawnFn: typeof spawn = spawn
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawnFn(command, args, { ...options, detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

/** Starts the platform's update. Returns whether era has to exit for it to continue. */
export async function launchInstaller(params: LaunchInstallerOptions): Promise<boolean> {
  const { file, platform, options } = params
  const spawnFn = params.spawnProcess ?? spawn

  if (platform === 'win32') {
    const isPortable = params.isPortable ?? Boolean(process.env.PORTABLE_EXECUTABLE_FILE)
    const portableExe = process.env.PORTABLE_EXECUTABLE_FILE
    if (isPortable && portableExe && fs.existsSync(portableExe)) {
      // The running executable is locked: replace it once era has exited, however long its
      // shutdown takes. Paths travel in the environment, so no quoting can break the script.
      const script = [
        'Wait-Process -Id $env:ERA_UPDATE_PID -Timeout 120 -ErrorAction SilentlyContinue',
        'for ($i = 0; $i -lt 50; $i++) { try { Move-Item -LiteralPath $env:ERA_UPDATE_FILE -Destination $env:ERA_UPDATE_TARGET -Force -ErrorAction Stop; break } catch { Start-Sleep -Milliseconds 200 } }',
        'Start-Process -FilePath $env:ERA_UPDATE_TARGET'
      ].join('; ')
      await spawnDetached(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
        {
          windowsHide: true,
          env: {
            ...process.env,
            ERA_UPDATE_PID: String(process.pid),
            ERA_UPDATE_FILE: file,
            ERA_UPDATE_TARGET: portableExe
          }
        },
        spawnFn
      )
    } else {
      await spawnDetached(file, options.silent ? ['/S'] : [], {}, spawnFn)
    }
    return true
  }
  if (platform === 'linux' && file.endsWith('.AppImage')) {
    fs.chmodSync(file, 0o755)
    const current = process.env.APPIMAGE
    if (!current || !path.isAbsolute(current) || current.includes('\0')) {
      shell.showItemInFolder(file)
      return false
    }
    // Only one era can run, so the new one takes over once this one has exited.
    // Paths travel in the environment, so no quoting can break the script.
    const script =
      'while kill -0 "$ERA_UPDATE_PID" 2>/dev/null; do sleep 0.2; done; mv -f -- "$ERA_UPDATE_FILE" "$ERA_UPDATE_TARGET"; exec "$ERA_UPDATE_TARGET"'
    await spawnDetached(
      'sh',
      ['-c', script],
      {
        env: {
          ...process.env,
          ERA_UPDATE_PID: String(process.pid),
          ERA_UPDATE_FILE: file,
          ERA_UPDATE_TARGET: current
        }
      },
      spawnFn
    )
    return true
  }
  if (platform === 'darwin' && file.endsWith('.zip')) {
    const bundle = replaceableAppBundle(params.execPath)
    if (!bundle) {
      // The user moves the new app into place; era keeps running until then
      shell.showItemInFolder(file)
      return false
    }
    // Unpacked before era exits, so a broken archive leaves it running
    const staged = path.join(path.dirname(file), 'staged')
    fs.rmSync(staged, { recursive: true, force: true })
    await runToEnd('ditto', ['-x', '-k', file, staged], spawnFn)
    const appName = fs.readdirSync(staged).find((name) => name.endsWith('.app'))
    if (!appName || path.basename(appName) !== appName || appName.includes('\0')) {
      throw new Error('The update holds no app')
    }
    const stagedApp = path.join(staged, appName)
    // Swapped once era has exited; the old app comes back if the new one cannot be moved in.
    // Paths travel in the environment, so no quoting can break the script.
    const script = [
      'while kill -0 "$ERA_UPDATE_PID" 2>/dev/null; do sleep 0.2; done',
      'rm -rf -- "$ERA_UPDATE_TARGET.old"',
      'if mv -- "$ERA_UPDATE_TARGET" "$ERA_UPDATE_TARGET.old"; then if mv -- "$ERA_UPDATE_FILE" "$ERA_UPDATE_TARGET"; then rm -rf -- "$ERA_UPDATE_TARGET.old"; else mv -- "$ERA_UPDATE_TARGET.old" "$ERA_UPDATE_TARGET"; fi; fi',
      'rm -rf -- "$ERA_UPDATE_STAGED"',
      'open -- "$ERA_UPDATE_TARGET"'
    ].join('; ')
    await spawnDetached(
      'sh',
      ['-c', script],
      {
        env: {
          ...process.env,
          ERA_UPDATE_PID: String(process.pid),
          ERA_UPDATE_FILE: stagedApp,
          ERA_UPDATE_TARGET: bundle,
          ERA_UPDATE_STAGED: staged
        }
      },
      spawnFn
    )
    return true
  }
  if (platform === 'darwin' && !file.endsWith('.dmg')) {
    shell.showItemInFolder(file)
    return false
  }
  const error = await shell.openPath(file)
  if (error) throw new Error(error)
  return platform === 'darwin'
}
