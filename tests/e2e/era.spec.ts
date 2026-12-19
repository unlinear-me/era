import type { Locator } from '@playwright/test'
import { expect, test } from './app'

test('a new user sets up, adds a first task and starts focusing', async ({ era }) => {
  const { page } = era
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: /^25/ }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('textbox', { name: 'Task title' }).fill('Write report')
  await page.getByRole('button', { name: 'Group' }).click()
  const groupInput = page.getByRole('combobox', { name: 'Find or create a group' })
  await groupInput.fill('work')
  await groupInput.press('Enter')
  await page.getByRole('dialog').getByRole('button', { name: 'Start focusing' }).click()

  const session = page.getByRole('region', { name: 'Current session' })
  await expect(session.getByRole('heading', { name: 'Write report' })).toBeVisible()
  await expect(session.getByText('Focusing', { exact: true })).toBeVisible()
  await expect(session.getByRole('timer')).toHaveText(/^24:5\d$/)
  await expect
    .poll(() => page.evaluate(() => window.api.goals.get(new Date().toLocaleDateString('en-CA'))))
    .toMatchObject([{ title: 'Write report', status: 'in_progress', groupTag: 'work' }])

  // Setup is not shown again, and the session is still running
  await era.close()
  await era.open()
  const reopened = era.page.getByRole('region', { name: 'Current session' })
  await expect(reopened.getByText('Focusing', { exact: true })).toBeVisible()
  await expect(era.page.getByRole('dialog')).toHaveCount(0)
})

test('finishing setup without a task does not start a session', async ({ era }) => {
  const { page } = era
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Finish without a task' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const session = page.getByRole('region', { name: 'Current session' })
  await expect(session.getByRole('button', { name: 'Start focusing' })).toBeVisible()
  await expect(session.getByText('Focusing', { exact: true })).toHaveCount(0)
})

test('pausing stops the clock and resuming continues it', async ({ era }) => {
  await era.skipOnboarding()
  await era.addTask('Write deep.ts')
  await era.page.getByRole('button', { name: 'Start focusing' }).click()

  const session = era.page.getByRole('region', { name: 'Current session' })
  const timer = session.getByRole('timer')
  await expect(timer).toHaveText(/^44:5\d$/)
  await session.getByRole('button', { name: 'Pause' }).click()
  await expect(session.getByText('Paused', { exact: true })).toBeVisible()
  const pausedAt = await timer.textContent()
  await era.page.waitForTimeout(2500)
  await expect(timer).toHaveText(pausedAt!)

  await session.getByRole('button', { name: 'Resume' }).click()
  await expect(timer).not.toHaveText(pausedAt!)
  await expect(timer).toHaveText(/^44:\d\d$/)
})

test('focus session starts independently from tasks', async ({ era }) => {
  await era.skipOnboarding()
  await era.page.getByRole('button', { name: 'Start focusing' }).click()
  const session = era.page.getByRole('region', { name: 'Current session' })
  await expect(session.getByText('Focusing', { exact: true })).toBeVisible({ timeout: 3000 })
})

test('focus time is recorded when a session is ended, also after a restart', async ({ era }) => {
  await era.skipOnboarding()
  await era.page.getByRole('button', { name: 'Start focusing' }).click()
  await expect(era.page.getByRole('timer')).toHaveText(/^44:/)
  await era.close()
  era.ageStoredSession(20)
  await era.open()

  const session = era.page.getByRole('region', { name: 'Current session' })
  await expect(session.getByRole('timer')).toHaveText(/^24:/)
  await session.getByRole('button', { name: 'End session' }).click()

  // Ending the session writes its entry after the click returns
  const focusMinutes = async (): Promise<number> =>
    (
      await era.page.evaluate(() =>
        window.api.logs.getDayReview(new Date().toLocaleDateString('en-CA'))
      )
    )?.totalProductiveMinutes ?? 0
  await expect.poll(focusMinutes).toBe(20)
})

test('a task moves across the board, to the trash and back', async ({ era }) => {
  await era.skipOnboarding()
  await era.addTask('Board task')
  await era.goTo('Planner')
  const { page } = era
  const column = (id: string): Locator => page.locator(`[data-goal-id][data-column="${id}"]`)

  await expect(column('planned')).toHaveText(/Board task/)
  await column('planned').click()
  await page.keyboard.press('3')
  await expect(column('done')).toHaveText(/Board task/)

  await column('done').click()
  await page.keyboard.press('Delete')
  await expect(page.locator('[data-goal-id]')).toHaveCount(0)

  await page.getByRole('button', { name: 'Trash and archived tasks' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await expect(column('done')).toHaveText(/Board task/)
})

test('an edited task keeps its changes after a restart', async ({ era }) => {
  await era.skipOnboarding()
  await era.addTask('Draft')
  await era.page.getByRole('button', { name: 'Edit task "Draft"' }).click()
  await era.page.getByRole('textbox', { name: 'Task title' }).fill('Final version')
  await era.page.getByRole('button', { name: 'Save' }).click()
  await expect(era.page.getByRole('button', { name: 'Edit task "Final version"' })).toBeVisible()

  await era.close()
  await era.open()
  await expect(era.page.getByRole('button', { name: 'Edit task "Final version"' })).toBeVisible()
})

test('every page opens without errors', async ({ era }) => {
  await era.skipOnboarding()
  for (const tab of ['Planner', 'Review', 'Settings', 'Today'] as const) {
    await era.goTo(tab)
    await expect(era.page.getByRole('tabpanel', { name: tab })).toBeVisible()
  }
})

test('windows are sandboxed and the prompt cannot change settings', async ({ era }) => {
  await era.skipOnboarding()
  await era.page.evaluate(() => window.api.scheduler.showPrompt?.())
  const prompt = await era.window('prompt.html')
  for (const page of [era.page, prompt]) {
    expect(await page.evaluate(() => [typeof require, typeof process])).toEqual([
      'undefined',
      'undefined'
    ])
  }
  const error = await prompt.evaluate(() =>
    window.api.settings.patch({ theme: 'dark' }).then(
      () => 'allowed',
      (e: Error) => e.message
    )
  )
  expect(error).toContain('Unauthorized IPC sender')
})
