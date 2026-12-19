import { expect, test, today, type EraApp } from './app'

const addLog = (era: EraApp, minutesAgo: number, minutes: number): Promise<void> =>
  era.page.evaluate(
    ({ date, minutesAgo, minutes }) => {
      const start = Date.now() - minutesAgo * 60_000
      const iso = (ms: number): string => new Date(ms).toISOString()
      return window.api.logs.append(
        date,
        {
          id: crypto.randomUUID(),
          timestamp: iso(start + minutes * 60_000),
          startedAt: iso(start),
          endedAt: iso(start + minutes * 60_000),
          text: 'Write report.md',
          goalTitle: 'Write report.md',
          activityType: 'productive',
          durationMinutes: minutes,
          productiveMinutes: minutes
        },
        false
      )
    },
    { date: today(), minutesAgo, minutes }
  )

test('the review shows the focus of the day', async ({ era }) => {
  await era.skipOnboarding()
  await addLog(era, 50, 30)
  await era.goTo('Review')
  await expect(era.page.getByRole('list', { name: 'Day in facts' })).toContainText('30m focused')
})

test('settings are kept after a restart', async ({ era }) => {
  await era.skipOnboarding()
  await era.goTo('Settings')
  await era.page.getByRole('button', { name: 'Dark', exact: true }).click()
  await era.page.getByRole('button', { name: '30m', exact: true }).click()
  await expect(era.page.locator('html')).toHaveClass(/dark/)
  await expect
    .poll(() => era.page.evaluate(() => window.api.settings.get()))
    .toMatchObject({ theme: 'dark', sessionDurationMinutes: 30 })

  await era.close()
  await era.open()
  await expect(era.page.locator('html')).toHaveClass(/dark/)
  await expect(era.page.getByRole('timer')).toBeVisible()
  await era.goTo('Settings')
  await expect(era.page.getByLabel('Session duration in minutes')).toHaveValue('30')
})

test('data is deleted completely', async ({ era }) => {
  await era.skipOnboarding()
  await era.addTask('Precious')
  await era.goTo('Settings')

  const { page } = era
  const goals = (): Promise<string[]> =>
    page.evaluate(async (d) => (await window.api.goals.get(d)).map((g) => g.title), today())
  await page.getByRole('button', { name: 'Delete Data' }).click()
  await page.getByRole('button', { name: 'Delete my data' }).click()
  await page.getByRole('button', { name: 'I understand, continue' }).click()
  expect(await goals()).toEqual(['Precious'])
  await page.getByRole('button', { name: 'Delete everything' }).click()
  await expect.poll(goals).toEqual([])
})

test('cancelling the deletion keeps everything', async ({ era }) => {
  await era.skipOnboarding()
  await era.addTask('Precious')
  await era.goTo('Settings')
  await era.page.getByRole('button', { name: 'Delete Data' }).click()
  await era.page.getByRole('button', { name: 'Delete my data' }).click()
  await era.page.getByRole('button', { name: 'I understand, continue' }).click()
  await era.page.getByRole('button', { name: 'Keep my data' }).click()
  await era.goTo('Today')
  await expect(era.page.getByRole('button', { name: 'Edit task "Precious"' })).toBeVisible()
})

test('starting the app twice leaves one running', async ({ era }) => {
  await era.skipOnboarding()
  await era.addTask('Only once')
  expect(await era.launchAgain()).toBe(0)
  await expect(era.page.getByRole('button', { name: 'Edit task "Only once"' })).toBeVisible()
})
