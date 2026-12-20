import type { Locator, Page } from '@playwright/test'
import { IpcChannels } from '@shared/types/ipc'
import { expect, test, today, type EraApp } from './app'

const session = (era: EraApp): Locator => era.page.getByRole('region', { name: 'Current session' })
const status = (era: EraApp, text: string): Locator => session(era).getByText(text, { exact: true })

async function start(era: EraApp, ...titles: string[]): Promise<void> {
  await era.skipOnboarding()
  for (const title of titles) await era.addTask(title)
  await session(era).getByRole('button', { name: 'Start focusing' }).click()
  await expect(status(era, 'Focusing')).toBeVisible()
}

/** Reopens the app as if the session had run for `minutes` more. */
async function passTime(era: EraApp, minutes: number): Promise<void> {
  await era.close()
  era.ageStoredSession(minutes)
  await era.open()
}

const logs = (era: EraApp): Promise<{ text: string; minutes?: number; type?: string }[]> =>
  era.page.evaluate(
    async (date) =>
      (await window.api.logs.get(date)).map((l) => ({
        text: l.text,
        minutes: l.productiveMinutes,
        type: l.activityType
      })),
    today()
  )

/** Opens a check-in. */
async function openPrompt(era: EraApp): Promise<Page> {
  await era.page.evaluate(() => window.api.scheduler.showPrompt?.())
  const prompt = await era.window('prompt.html')
  await expect(prompt.getByText('What did you do?')).toBeVisible()
  // The prompt ignores keys for a moment, in case the user was typing when it appeared
  await prompt.waitForTimeout(600)
  return prompt
}

test('when the timer runs out, answering the check-in logs it and starts the next session', async ({
  era
}) => {
  await start(era, 'Write report.md')
  await passTime(era, 44.9)
  await expect(status(era, 'Session complete')).toBeVisible({ timeout: 15_000 })

  const prompt = await era.window('prompt.html')
  await expect(prompt.getByText('What did you do?')).toBeVisible()
  await prompt.getByRole('button', { name: 'Write report.md' }).click()
  await prompt.getByPlaceholder('What did you do on "Write report.md"?').fill('Wrote the summary')
  await prompt.getByRole('button', { name: /^Save/ }).click()

  await expect(status(era, 'Focusing')).toBeVisible()
  await expect(session(era).getByRole('timer')).toHaveText(/^4[45]:/)
  await expect
    .poll(() => logs(era))
    .toEqual([{ text: 'Write report.md: Wrote the summary', minutes: 45, type: 'productive' }])
})

test('snoozing a finished session goes on with it for five minutes', async ({ era }) => {
  await start(era, 'Write report.md')
  await passTime(era, 44.9)
  await expect(status(era, 'Session complete')).toBeVisible({ timeout: 15_000 })
  const prompt = await era.window('prompt.html')
  await prompt.getByRole('button', { name: /Snooze/ }).click()
  await expect(status(era, 'Focusing')).toBeVisible()
  await expect(session(era).getByRole('heading', { name: 'Write report.md' })).toBeVisible()
  await expect(session(era).getByRole('timer')).toHaveText(/^0[45]:/)
  expect(await logs(era)).toEqual([])

  await session(era).getByRole('button', { name: 'Complete task' }).click()
  await expect.poll(() => logs(era)).toMatchObject([{ text: 'Write report.md', minutes: 45 }])
})

test('a session is kept when its time cannot be saved', async ({ era }) => {
  await start(era, 'Write first.ts', 'Write second.ts')
  await passTime(era, 10)
  const failing = (fail: boolean): Promise<void> =>
    era.app.evaluate(
      ({ ipcMain }, { channel, fail }) => {
        type Handler = (...args: unknown[]) => Promise<unknown>
        const main = ipcMain as unknown as {
          _invokeHandlers: Map<string, Handler>
          _original?: Handler
        }
        main._original ??= main._invokeHandlers.get(channel)!
        const broken: Handler = async () => {
          throw new Error('disk full')
        }
        main._invokeHandlers.set(channel, fail ? broken : main._original)
      },
      { channel: IpcChannels.AppendLog, fail }
    )

  await failing(true)
  await session(era).getByRole('button', { name: 'Complete task' }).click()
  await expect(era.page.getByText('Time Not Saved')).toBeVisible()
  await expect(session(era).getByRole('heading', { name: 'Write first.ts' })).toBeVisible()
  await expect(session(era).getByRole('timer')).toHaveText(/^3[45]:/)

  await failing(false)
  await session(era).getByRole('button', { name: 'Complete task' }).click()
  await expect.poll(() => logs(era)).toMatchObject([{ text: 'Write first.ts', minutes: 10 }])
})

test('a restored session that is completed stays completed', async ({ era }) => {
  await start(era, 'Write report.md')
  await passTime(era, 10)
  await session(era).getByRole('button', { name: 'Pause' }).click()
  await passTime(era, 0)
  await expect(status(era, 'Paused')).toBeVisible()
  await session(era).getByRole('button', { name: 'Complete task' }).click()
  await expect.poll(() => logs(era)).toMatchObject([{ text: 'Write report.md', minutes: 10 }])
  await expect(status(era, 'On a break')).toBeVisible()

  await era.close()
  await era.open()
  await expect(status(era, 'On a break')).toBeVisible()
  expect(await logs(era)).toHaveLength(1)
})

test('starting the next session twice in a row logs the last one once', async ({ era }) => {
  await start(era, 'Write report.md')
  await passTime(era, 44.9)
  await expect(status(era, 'Session complete')).toBeVisible({ timeout: 15_000 })
  await session(era).getByRole('button', { name: 'Start next session' }).dblclick()
  await expect(status(era, 'Focusing')).toBeVisible()
  await era.page.waitForTimeout(1000)
  expect(await logs(era)).toMatchObject([{ text: 'Write report.md', minutes: 45 }])
})

test('the next session goes on with the task of the last one', async ({ era }) => {
  await start(era, 'Write second.ts', 'Write first.ts')
  await era.page.evaluate(async (date) => {
    const goals = await window.api.goals.get(date)
    const first = goals.find((g) => g.title === 'Write first.ts')!
    await window.api.goals.update(date, { ...first, status: 'in_progress', sortOrder: -9000 })
  }, today())
  await expect(era.page.getByText('2 tasks in progress')).toBeVisible()
  await passTime(era, 44.9)
  await expect(status(era, 'Session complete')).toBeVisible({ timeout: 15_000 })
  await session(era).getByRole('button', { name: 'Start next session' }).click()
  await expect(status(era, 'Focusing')).toBeVisible()
  await expect(session(era).getByRole('heading', { name: 'Write second.ts' })).toBeVisible()
})

test('the check-in keeps the chosen task when the list changes', async ({ era }) => {
  await era.skipOnboarding()
  for (const title of ['Write alpha.ts', 'Write beta.ts']) await era.addTask(title)
  const prompt = await openPrompt(era)
  await prompt.getByRole('button', { name: 'Write beta.ts' }).click()
  const remove = (title: string): Promise<void> =>
    era.page.evaluate(
      async ([date, title]) => {
        const goals = await window.api.goals.get(date)
        await window.api.goals.delete(goals.find((g) => g.title === title)!.id)
      },
      [today(), title]
    )
  await remove('Write alpha.ts')
  await era.page.waitForTimeout(800)
  await expect(prompt.getByPlaceholder('What did you do on "Write beta.ts"?')).toBeVisible()

  // Without the chosen task it asks again
  await remove('Write beta.ts')
  await expect(prompt.getByText('What did you do?')).toBeVisible()
})

test('the taskbar keeps the app logo during a session', async ({ era }) => {
  await era.app.evaluate(({ BrowserWindow }) => {
    const seen = globalThis as unknown as { badges: number }
    seen.badges = 0
    for (const win of BrowserWindow.getAllWindows()) {
      win.setOverlayIcon = (image) => void (seen.badges += image ? 1 : 0)
    }
  })
  await start(era, 'Write report.md')
  await expect(status(era, 'Focusing')).toBeVisible()
  await era.page.waitForTimeout(1500)
  expect(await era.app.evaluate(() => (globalThis as unknown as { badges: number }).badges)).toBe(0)
})

test('a check-in for something else needs a description', async ({ era }) => {
  await era.skipOnboarding()
  const prompt = await openPrompt(era)
  await prompt.getByRole('button', { name: 'Something else' }).click()
  await prompt.getByRole('button', { name: /^Save/ }).click()
  await expect(prompt.getByRole('alert')).toHaveText('Please describe what you worked on.')
  expect(await logs(era)).toEqual([])
  await prompt.getByPlaceholder('Describe what you worked on').fill('Phone call')
  await prompt.keyboard.press('Enter')
  await expect.poll(() => logs(era)).toMatchObject([{ text: 'Phone call' }])
})

test('answering a check-in while no session runs starts none', async ({ era }) => {
  await era.skipOnboarding()
  await era.addTask('Write report.md')
  await era.page.evaluate(async (date) => {
    const [task] = await window.api.goals.get(date)
    await window.api.goals.update(date, { ...task, status: 'in_progress' })
  }, today())
  const prompt = await openPrompt(era)
  await prompt.getByRole('button', { name: 'Something else' }).click()
  await prompt.getByPlaceholder('Describe what you worked on').fill('Emails')
  await prompt.keyboard.press('Enter')
  await expect.poll(() => logs(era)).toMatchObject([{ text: 'Emails' }])
  // Long enough for a restart to have shown
  await era.page.waitForTimeout(1500)
  await expect(status(era, 'Focusing')).toHaveCount(0)
})

/** Nobody touches the computer, rather than only the prompt, for this long. */
async function setSystemIdle(era: EraApp, seconds: number | null): Promise<void> {
  await era.app.evaluate(({ powerMonitor }, idle) => {
    const saved = globalThis as unknown as { realIdleTime?: () => number }
    saved.realIdleTime ??= powerMonitor.getSystemIdleTime.bind(powerMonitor)
    powerMonitor.getSystemIdleTime = idle === null ? saved.realIdleTime : () => idle
  }, seconds)
}

/** Lets a check-in go unanswered, with nobody at the computer, until it turns into a break. */
async function goAway(era: EraApp): Promise<Page> {
  const prompt = await openPrompt(era)
  await setSystemIdle(era, 310)
  await prompt.evaluate(() => {
    const now = Date.now.bind(Date)
    Date.now = () => now() + 310_000
  })
  await expect(prompt.getByText('You stepped away')).toBeVisible()
  await expect(status(era, 'On a break')).toBeVisible()
  // The user is back
  await setSystemIdle(era, null)
  return prompt
}

test('an unanswered check-in waits while the user is busy in another app', async ({ era }) => {
  await era.skipOnboarding()
  await era.addTask('Write report.md')
  const prompt = await openPrompt(era)
  await setSystemIdle(era, 5)
  await prompt.evaluate(() => {
    const now = Date.now.bind(Date)
    Date.now = () => now() + 310_000
  })
  // Long enough for the prompt to have checked
  await prompt.waitForTimeout(2500)
  await expect(prompt.getByText('You stepped away')).toHaveCount(0)
})

test('answering "Break" late records one break, through the answer', async ({ era }) => {
  await era.skipOnboarding()
  const prompt = await openPrompt(era)
  // The prompt waited two minutes before the user answered
  const answeredAt = await prompt.evaluate(() => {
    const now = Date.now.bind(Date)
    Date.now = () => now() + 120_000
    return Date.now()
  })
  await prompt.getByRole('button', { name: 'Break' }).click()

  await expect.poll(() => logs(era)).toMatchObject([{ type: 'break' }])
  const [entry] = await era.page.evaluate((date) => window.api.logs.get(date), today())
  expect(Math.abs(Date.parse(entry.endedAt!) - answeredAt)).toBeLessThan(5_000)
})

test('an unanswered check-in becomes a break until the user is back', async ({ era }) => {
  await era.skipOnboarding()
  await era.addTask('Write report.md')
  await era.page.evaluate(async (date) => {
    const [task] = await window.api.goals.get(date)
    await window.api.goals.update(date, { ...task, status: 'in_progress' })
  }, today())
  const prompt = await goAway(era)

  await prompt.getByRole('button', { name: /I.m back/ }).click()
  await expect(status(era, 'Focusing')).toBeVisible()
})

test('coming back starts no session on a task the user did not pick', async ({ era }) => {
  await era.skipOnboarding()
  await era.addTask('Write report.md')
  const prompt = await goAway(era)

  await prompt.getByRole('button', { name: /I.m back/ }).click()
  await expect(era.page.getByText('Move a task to in progress to start focusing.')).toBeVisible()
  await expect(status(era, 'Focusing')).toHaveCount(0)
  const [task] = await era.page.evaluate((date) => window.api.goals.get(date), today())
  expect(task.status).toBe('planned')
})

test('switching to another task logs the time of the first', async ({ era }) => {
  await start(era, 'Write first.ts', 'Write second.ts')
  await passTime(era, 10)
  await expect(session(era).getByRole('timer')).toHaveText(/^3[45]:/)
  // Putting another task in progress is not a switch; taking the first one out is
  await era.page.evaluate(async (date) => {
    const goals = await window.api.goals.get(date)
    const first = goals.find((g) => g.title === 'Write first.ts')!
    const second = goals.find((g) => g.title === 'Write second.ts')!
    await window.api.goals.update(date, { ...second, status: 'in_progress' })
    await window.api.goals.update(date, { ...first, status: 'planned' })
  }, today())
  await expect(session(era).getByRole('heading', { name: 'Write second.ts' })).toBeVisible()
  await expect(session(era).getByRole('timer')).toHaveText(/^4[45]:/)
  await expect.poll(() => logs(era)).toMatchObject([{ text: 'Write first.ts', minutes: 10 }])
})

test('five more minutes can be added', async ({ era }) => {
  await start(era, 'Write report.md')
  await session(era).getByRole('button', { name: '+5 min' }).click()
  await expect(session(era).getByRole('timer')).toHaveText(/^(49|50):/)
})

test('finishing one task goes on with the next one in progress', async ({ era }) => {
  await start(era, 'Write first.ts', 'Write second.ts')
  await era.page.evaluate(async (date) => {
    const second = (await window.api.goals.get(date)).find((g) => g.title === 'Write second.ts')!
    await window.api.goals.update(date, { ...second, status: 'in_progress' })
  }, today())
  await expect(era.page.getByText('2 tasks in progress')).toBeVisible()
  await session(era).getByRole('button', { name: 'Complete task' }).click()
  await expect(session(era).getByRole('heading', { name: 'Write second.ts' })).toBeVisible()
  await expect(status(era, 'Focusing')).toBeVisible()
})

test('the widget shows the session and can pause it', async ({ era }) => {
  await start(era, 'Write report.md')
  const widget = await era.window('widget.html')
  await expect(widget.getByText(/^4[45]/)).toBeVisible()
  await widget.getByRole('button', { name: /pause/i }).last().click()
  await expect(status(era, 'Paused')).toBeVisible()
})

test('the widget does not count the time the app was closed as a pause', async ({ era }) => {
  await start(era, 'Write report.md')
  await era.close()
  // As if it was closed 15 hours ago
  const closedMs = 15 * 60 * 60_000
  era.runSql(
    `UPDATE sync_state SET value = json_set(value,
      '$.savedAt', json_extract(value, '$.savedAt') - ${closedMs},
      '$.startedAt', strftime('%Y-%m-%dT%H:%M:%fZ', json_extract(value, '$.startedAt'), '-15 hours'))
    WHERE key = 'active_session'`
  )
  await era.open()
  await expect(status(era, 'Paused')).toBeVisible()
  const widget = await era.window('widget.html')
  await expect(widget.getByRole('button', { name: 'Resume Focus' })).toBeVisible()
  await expect(widget.getByText(/^0?0:\d\d$/)).toBeVisible()
})

test('a session restored with no task in progress stays in the widget and pauses from it', async ({
  era
}) => {
  await start(era, 'Write report.md')
  await era.close()
  era.runSql('DELETE FROM daily_goals')
  era.runSql(
    "UPDATE sync_state SET value = json_remove(value, '$.goalId', '$.goalTitle') WHERE key = 'active_session'"
  )
  await era.open()
  await expect(status(era, 'Focusing')).toBeVisible()

  const widget = await era.window('widget.html')
  const button = widget.getByRole('button', { name: /focus/i }).last()
  // While the board loads, nothing may end the session in the main process
  const seen = await era.page.evaluate(async () => {
    const states: boolean[] = []
    for (let i = 0; i < 30; i++) {
      states.push((await window.api.session.getState()).isActive)
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    return states
  })
  expect(seen).not.toContain(false)
  await expect(button).toHaveAccessibleName('Pause Focus')

  await button.click()
  await expect(status(era, 'Paused')).toBeVisible()
  await expect(button).toHaveAccessibleName('Resume Focus')
})

test('the widget is first placed beside the notification area, not over it', async ({ era }) => {
  test.skip(process.platform !== 'win32', 'The notification area is measured on Windows')
  await start(era, 'Write report.md')
  await era.window('widget.html')
  // This process is not DPI aware, so Windows reports the same units the app uses
  const { default: koffi } = await import('koffi')
  const user32 = koffi.load('user32.dll')
  koffi.struct('E2E_RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' })
  const findWindowEx = user32.func(
    'void * __stdcall FindWindowExW(void *p, void *a, const char16_t *c, const char16_t *n)'
  )
  const getWindowRect = user32.func('bool __stdcall GetWindowRect(void *h, _Out_ E2E_RECT *r)')
  const taskbar = findWindowEx(null, null, 'Shell_TrayWnd', null)
  const tray = { left: 0, top: 0, right: 0, bottom: 0 }
  test.skip(!taskbar || !getWindowRect(findWindowEx(taskbar, null, 'TrayNotifyWnd', null), tray))

  // How far the widget's far edge is in front of the notification area; it may still be moving
  const isHorizontal = tray.right - tray.left > tray.bottom - tray.top
  const gap = async (): Promise<number | null> => {
    const widget = await era.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().includes('widget.html'))
        ?.getBounds()
    )
    if (!widget) return null
    return isHorizontal
      ? tray.left - (widget.x + widget.width)
      : tray.top - (widget.y + widget.height)
  }
  await expect.poll(gap).toBeGreaterThanOrEqual(0)
  await expect.poll(gap).toBeLessThan(40)
})

test('a refresh that was already running does not undo starting a task', async ({ era }) => {
  await era.skipOnboarding()
  // A refresh reads the tasks, then the review. Holds it there until the task has been started.
  await era.app.evaluate(
    ({ ipcMain }, { review, update }) => {
      type Handler = (...args: unknown[]) => Promise<unknown>
      const { _invokeHandlers: handlers } = ipcMain as unknown as {
        _invokeHandlers: Map<string, Handler>
      }
      const getReview = handlers.get(review)!
      const updateGoal = handlers.get(update)!
      let release = (): void => undefined
      const started = new Promise<void>((resolve) => (release = resolve))
      handlers.set(review, async (...args) => {
        await started
        return getReview(...args)
      })
      handlers.set(update, async (...args) => {
        setTimeout(release, 30)
        return updateGoal(...args)
      })
    },
    { review: IpcChannels.GetDayReview, update: IpcChannels.UpdateGoal }
  )
  await era.addTask('Write report.md')
  await era.page.waitForTimeout(500) // the refresh after adding is running by now
  await session(era).getByRole('button', { name: 'Start focusing' }).click()
  await era.page.waitForTimeout(1500)
  await expect(status(era, 'Focusing')).toBeVisible()
})

test('time without a task is a break, which ends when a task starts', async ({ era }) => {
  await era.skipOnboarding()
  await era.addTask('Write report.md')
  await expect(status(era, 'On a break')).toBeVisible()
  await session(era).getByRole('button', { name: 'Start focusing' }).click()
  await expect(status(era, 'Focusing')).toBeVisible()
})
