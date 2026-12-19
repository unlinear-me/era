import { execFileSync, spawn } from 'child_process'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  _electron,
  expect,
  test as base,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import electronPath from 'electron'
import { localDateStr } from '@shared/date'
import type { EraAPI } from '@shared/api'

const GUARD = join(__dirname, 'guard.cjs')

const env = (extra: Record<string, string>): Record<string, string> => {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries({ ...process.env, ...extra })) {
    // Set inside VS Code; it would start Electron as plain Node
    if (value !== undefined && key !== 'ELECTRON_RUN_AS_NODE') result[key] = value
  }
  return result
}

/** The user's current day. */
export const today = (): string => localDateStr(new Date())

/** One user's computer: the app can be closed and opened again with the same data. */
export class EraApp {
  public app!: ElectronApplication
  public page!: Page
  public readonly errors: string[] = []

  constructor(private readonly userData: string) {}

  public async open(): Promise<void> {
    this.app = await _electron.launch({
      args: ['--mute-audio', GUARD],
      timezoneId: process.env.ERA_E2E_TZ,
      env: env({ ERA_E2E_USER_DATA: this.userData })
    })
    this.app.on('window', (page) => this.watch(page))
    this.app.windows().forEach((page) => this.watch(page))
    this.page = await this.window('index.html')
    await expect(this.page.getByRole('tab', { name: 'Today' })).toBeAttached()
  }

  /** Quits the way the user does, so the app saves its state. */
  public async close(): Promise<void> {
    await this.app.close()
  }

  public async window(file: string): Promise<Page> {
    const find = (): Page | undefined =>
      this.app.windows().find((w) => w.url().split(/[?#]/)[0].endsWith(`/${file}`))
    await expect.poll(() => Boolean(find()), { message: `window ${file}` }).toBe(true)
    return find()!
  }

  public async skipOnboarding(): Promise<void> {
    await this.page.getByRole('button', { name: 'Skip setup' }).click()
    await expect(this.page.getByRole('dialog')).toHaveCount(0)
  }

  public async goTo(tab: 'Today' | 'Planner' | 'Horizons' | 'Review' | 'Settings'): Promise<void> {
    await this.page.getByRole('tab', { name: tab }).click()
  }

  public async addTask(title: string, { closeForm = true } = {}): Promise<void> {
    await this.page.getByRole('button', { name: /^Add (a )?task/ }).click()
    const input = this.page.getByRole('textbox', { name: 'Task title' })
    await input.fill(title)
    await input.press('Enter')
    await expect(this.page.getByRole('button', { name: `Edit task "${title}"` })).toBeVisible()
    await expect(input).toHaveValue('')
    if (!closeForm) return
    await input.press('Escape')
    await expect(input).toHaveCount(0)
  }

  /** Changes the stored session while the app is closed, as if it had run for longer. */
  public ageStoredSession(minutes: number): void {
    this.editDatabase(`
      const get = "SELECT value FROM sync_state WHERE key = 'active_session'"
      const session = JSON.parse(db.prepare(get).pluck().get())
      session.startedAt = new Date(Date.parse(session.startedAt) - ${minutes} * 60000).toISOString()
      db.prepare("UPDATE sync_state SET value = ? WHERE key = 'active_session'")
        .run(JSON.stringify(session))`)
  }

  /** Runs `statement` against the stored data of a closed app. */
  public runSql(statement: string): void {
    this.editDatabase(`db.prepare(${JSON.stringify(statement)}).run()`)
  }

  /** Runs `body` with `db` open on the stored data; the app must be closed. */
  private editDatabase(body: string): void {
    const script = `
      const db = new (require('better-sqlite3'))(process.argv[1])
      ${body}
      db.close()`
    execFileSync(
      electronPath as unknown as string,
      ['-e', script, join(this.userData, 'era (dev)', 'database.db')],
      { env: { ...env({}), ELECTRON_RUN_AS_NODE: '1' } }
    )
  }

  /** Starts the app a second time and returns the exit code of that attempt. */
  public launchAgain(): Promise<number | null> {
    // Match Playwright's _electron.launch() behavior on Linux runners (Ubuntu AppArmor restricts userns)
    const args =
      process.platform === 'linux'
        ? ['--no-sandbox', '--mute-audio', GUARD]
        : ['--mute-audio', GUARD]
    const child = spawn(electronPath as unknown as string, args, {
      env: env({ ERA_E2E_USER_DATA: this.userData })
    })
    let stderr = ''
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    return new Promise((resolve) =>
      child.once('exit', (code, signal) => {
        if (code !== 0) {
          console.error(`launchAgain exited with code=${code} signal=${signal}\n${stderr}`)
        }
        resolve(code)
      })
    )
  }

  private watch(page: Page): void {
    page.on('pageerror', (error) => this.errors.push(`${page.url()}: ${error.message}`))
  }
}

async function closeWithTimeout(app: ElectronApplication, timeoutMs = 10_000): Promise<void> {
  const proc = app.process()
  const closePromise = app.close().catch(() => undefined)
  let timer: NodeJS.Timeout | undefined
  const timedOut = await Promise.race([
    closePromise.then(() => false),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(true), timeoutMs)
    })
  ])
  if (timer) clearTimeout(timer)
  if (!timedOut) return
  console.warn(`era.app.close() exceeded ${timeoutMs}ms; sending SIGKILL to pid ${proc.pid}`)
  try {
    proc.kill('SIGKILL')
  } catch {
    // Process may have already exited.
  }
  await Promise.race([closePromise, new Promise<void>((resolve) => setTimeout(resolve, 2_000))])
}

export const test = base.extend<{ era: EraApp }>({
  // eslint-disable-next-line no-empty-pattern
  era: async ({}, provide) => {
    const userData = mkdtempSync(join(tmpdir(), 'era-e2e-'))
    const era = new EraApp(userData)
    try {
      await era.open()
      await provide(era)
    } finally {
      if (era.app) await closeWithTimeout(era.app)
      rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    }
    expect(era.errors).toEqual([])
  }
})

export { expect }

declare global {
  interface Window {
    api: EraAPI
  }
}
