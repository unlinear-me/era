import { expect, test } from './app'

test('creates linked year and week goals, links a daily task, checks rollup, carries forward, and restores from trash', async ({
  era
}) => {
  await era.skipOnboarding()
  await era.addTask('Ship horizon rollup')
  const { page } = era

  // Navigate to Horizons and create a Year goal
  await era.goTo('Horizons')
  await expect(page.getByRole('tab', { name: '30 Years', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Half-year', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Quarter', exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Year', exact: true }).click()
  await page.getByRole('button', { name: 'New goal' }).click()
  await page.getByRole('textbox', { name: 'Goal title' }).fill('Ship era v2')
  await page.getByRole('button', { name: 'Add goal' }).click()
  await expect(page.getByRole('heading', { name: 'Ship era v2' })).toBeVisible()

  // Switch to Week and create a Week goal linked to the Year goal
  await page.getByRole('tab', { name: 'Week' }).click()
  await page.getByRole('button', { name: 'New goal' }).click()
  await page.getByRole('textbox', { name: 'Goal title' }).fill('Finish multi-horizon UI')
  const parentSelect = page.getByRole('combobox', { name: 'Parent goal' })
  const parentOptionValue = await parentSelect
    .locator('option', { hasText: 'Ship era v2' })
    .getAttribute('value')
  expect(parentOptionValue).toBeTruthy()
  await parentSelect.selectOption(parentOptionValue!)
  await page.getByRole('button', { name: 'Add goal' }).click()
  await expect(page.getByRole('heading', { name: 'Finish multi-horizon UI' })).toBeVisible()
  await expect(page.getByRole('button', { name: /↑ Year: Ship era v2/ })).toBeVisible()

  // Link the daily task from Planner context menu
  await era.goTo('Planner')
  await page.getByRole('article', { name: 'Task: Ship horizon rollup' }).click({ button: 'right' })
  const menu = page.getByRole('menu', { name: 'Task Actions' })
  await menu.getByRole('button', { name: 'Link to horizon goal' }).click()
  await menu.getByRole('button', { name: /Finish multi-horizon UI/ }).click()

  // Confirm rollup count updates in Horizons
  await era.goTo('Horizons')
  await expect(page.getByRole('button', { name: /0\/1 tasks/ })).toBeVisible()

  // Expand linked task list
  await page.getByRole('button', { name: /0\/1 tasks/ }).click()
  await expect(page.getByText('Ship horizon rollup')).toBeVisible()

  // Verify Review tab shows Horizon alignment card
  await era.goTo('Review')
  const alignment = page.getByRole('region', { name: 'Horizon alignment' })
  await expect(alignment.getByText('Finish multi-horizon UI')).toBeVisible()

  // Navigate to next week and carry forward via rollover banner
  await era.goTo('Horizons')
  await page.getByRole('button', { name: 'Next week' }).click()
  await expect(page.getByText(/1 unfinished goal/)).toBeVisible()
  await page.getByRole('button', { name: 'Carry forward' }).click()
  await expect(page.getByRole('heading', { name: 'Finish multi-horizon UI' })).toBeVisible()

  // Soft delete and restore from trash
  await page.getByRole('heading', { name: 'Finish multi-horizon UI' }).hover()
  await page.getByRole('button', { name: 'Delete Finish multi-horizon UI' }).click()
  await expect(page.getByRole('heading', { name: 'Finish multi-horizon UI' })).toHaveCount(0)

  await page.getByRole('button', { name: /Trash/ }).click()
  const trashDialog = page.getByRole('dialog', { name: 'Horizon goals trash' })
  await trashDialog.getByRole('button', { name: 'Restore' }).click()
  await trashDialog.getByRole('button', { name: 'Close trash' }).click()
  await expect(page.getByRole('heading', { name: 'Finish multi-horizon UI' })).toBeVisible()
})
