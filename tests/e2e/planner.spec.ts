import type { Locator } from '@playwright/test'
import { expect, test, today, type EraApp } from './app'

const cards = (era: EraApp, column: string): Locator =>
  era.page.locator(`[data-goal-id][data-column="${column}"]`)
const card = (era: EraApp, title: string): Locator =>
  era.page.getByRole('article', { name: `Task: ${title}` })

async function openBoard(era: EraApp, ...titles: string[]): Promise<void> {
  await era.skipOnboarding()
  for (const title of titles) await era.addTask(title)
  await era.goTo('Planner')
  await expect(era.page.locator('[data-goal-id]')).toHaveCount(titles.length)
}

async function drag(era: EraApp, from: Locator, to: Locator, offsetY = 0): Promise<void> {
  const { mouse } = era.page
  const a = (await from.boundingBox())!
  const b = (await to.boundingBox())!
  await mouse.move(a.x + a.width / 2, a.y + 8)
  await mouse.down()
  await mouse.move(a.x + a.width / 2 + 20, a.y + 20, { steps: 4 })
  await mouse.move(b.x + b.width / 2, b.y + b.height / 2 + offsetY, { steps: 10 })
  await mouse.up()
}

test('a card is dragged to another column', async ({ era }) => {
  await openBoard(era, 'Drag me', 'Stay')
  const done = era.page.locator('section[data-column="done"]')
  await drag(era, card(era, 'Drag me'), done)
  await expect(cards(era, 'done')).toHaveText(/Drag me/)
  await expect(cards(era, 'planned')).toHaveText(/Stay/)
  const goals = await era.page.evaluate((d) => window.api.goals.get(d), today())
  const moved = goals.find((g) => g.title === 'Drag me')
  expect(moved).toMatchObject({ status: 'done', completedAt: expect.any(String) })
})

test('dragging a card across columns does not show group drop zones or change its group', async ({
  era
}) => {
  await openBoard(era, 'Write untagged.ts', 'Write grouped.ts')
  await era.page.evaluate(async (d) => {
    const grouped = (await window.api.goals.get(d)).find((g) => g.title === 'Write grouped.ts')!
    await window.api.goals.update(d, { ...grouped, groupTag: 'Work', groupColor: 'blue' })
  }, today())
  await expect(era.page.getByText('Work').first()).toBeVisible()

  const { mouse } = era.page
  const from = (await card(era, 'Write untagged.ts').boundingBox())!
  const inProgress = (await era.page.locator('section[data-column="in_progress"]').boundingBox())!
  await mouse.move(from.x + from.width / 2, from.y + 8)
  await mouse.down()
  await mouse.move(from.x + from.width / 2 + 20, from.y + 20, { steps: 4 })
  await mouse.move(inProgress.x + inProgress.width / 2, inProgress.y + inProgress.height / 2, {
    steps: 10
  })
  await expect(era.page.locator('[data-group-drop-zone="true"]')).toHaveCount(0)
  await expect(era.page.getByText('Drop into "Work"')).toHaveCount(0)
  await mouse.up()

  await expect(cards(era, 'in_progress')).toHaveText(/Write untagged.ts/)
  const goals = await era.page.evaluate((d) => window.api.goals.get(d), today())
  const moved = goals.find((g) => g.title === 'Write untagged.ts')
  expect(moved?.status).toBe('in_progress')
  expect(moved?.groupTag).toBeUndefined()
})

test('cards are reordered by dragging, and stay so after a restart', async ({ era }) => {
  await openBoard(era, 'One', 'Two', 'Three')
  const order = async (): Promise<string[]> =>
    (await cards(era, 'planned').all()).reduce<Promise<string[]>>(
      async (all, c) => [...(await all), (await c.getAttribute('aria-label'))!.slice(6)],
      Promise.resolve([])
    )
  const before = await order()
  const last = card(era, before[2])
  const first = card(era, before[0])
  await drag(era, last, first, -10)
  const expected = [before[2], before[0], before[1]]
  await expect.poll(order).toEqual(expected)
  await era.close()
  await era.open()
  await era.goTo('Planner')
  await expect.poll(order).toEqual(expected)
})

test('several tasks are selected, finished together and deleted together', async ({ era }) => {
  await openBoard(era, 'One', 'Two', 'Three')
  for (const title of ['One', 'Two']) {
    await card(era, title).hover()
    await era.page.getByRole('checkbox', { name: `Select task "${title}"` }).click()
  }
  await era.page.getByRole('button', { name: 'Move selected tasks to Completed (3)' }).click()
  await expect(cards(era, 'done')).toHaveCount(2)
  await expect(cards(era, 'planned')).toHaveText(/Three/)

  await era.page.getByTitle('Delete selected tasks (Del)').click()
  await era.page.getByRole('alertdialog').getByRole('button', { name: 'Delete 2 tasks' }).click()
  await expect(era.page.locator('[data-goal-id]')).toHaveText(/Three/)
  const { totalCount } = await era.page.evaluate(() => window.api.goals.getDeleted())
  expect(totalCount).toBe(2)
})

test('the actions for a selection fit into the smallest window', async ({ era }) => {
  await era.app.evaluate(({ BrowserWindow }) => {
    const main = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index'))
    main?.setSize(780, 560)
  })
  await openBoard(era, 'One')
  await card(era, 'One').hover()
  await era.page.getByRole('checkbox', { name: 'Select task "One"' }).click()
  for (const button of await era.page
    .locator('#goals-bulk-actions-toolbar')
    .getByRole('button')
    .all()) {
    await expect(button).toBeInViewport({ ratio: 1 })
  }
})

test('the trash is emptied for good only after confirming', async ({ era }) => {
  await openBoard(era, 'Gone')
  await card(era, 'Gone').click()
  await era.page.keyboard.press('Delete')
  await era.page.getByRole('button', { name: 'Trash and archived tasks' }).click()
  await era.page.getByRole('button', { name: 'Permanently delete "Gone"' }).click()
  const count = (): Promise<number> =>
    era.page.evaluate(async () => (await window.api.goals.getDeleted()).totalCount)
  expect(await count()).toBe(1)
  await era.page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete permanently', exact: true })
    .click()
  await expect.poll(count).toBe(0)
})

test('a task can set due date and group', async ({ era }) => {
  await era.skipOnboarding()
  await era.page.getByRole('button', { name: /^Add (a )?task/ }).click()
  const input = era.page.getByRole('textbox', { name: 'Task title' })
  await input.fill('Ship beta')
  await era.page.getByRole('button', { name: 'Due date' }).click()
  const dueInput = era.page.getByRole('combobox', { name: 'Type a due date' })
  await dueInput.fill('tomorrow 5pm')
  await dueInput.press('Enter')
  await era.page.getByRole('button', { name: 'Group' }).click()
  const groupInput = era.page.getByRole('combobox', { name: 'Find or create a group' })
  await groupInput.fill('launch')
  await groupInput.press('Enter')
  await era.page.getByRole('button', { name: 'Add task', exact: true }).click()
  await expect(input).toHaveValue('')
  await era.goTo('Planner')
  await expect(card(era, 'Ship beta')).toContainText('Tomorrow, 5:00 PM')
  await expect(era.page.getByText('launch').first()).toBeVisible()
})

test('a form with changes is not closed by accident', async ({ era }) => {
  await era.skipOnboarding()
  await era.page.getByRole('button', { name: /^Add (a )?task/ }).click()
  const input = era.page.getByRole('textbox', { name: 'Task title' })
  await input.fill('Half typed')
  await era.page.getByRole('heading', { name: 'Tasks' }).click()
  await expect(input).toHaveValue('Half typed')
  await input.press('Escape')
  await expect(era.page.getByText('Press Esc again to discard')).toBeVisible()
  await input.press('Escape')
  await expect(input).toHaveCount(0)
})

test('search finds a task and can add one', async ({ era }) => {
  await era.skipOnboarding()
  await era.addTask('Needle')
  await era.page.keyboard.press('Control+k')
  const search = era.page.getByRole('combobox', { name: 'Search tasks and actions' })
  await search.fill('need')
  await expect(era.page.getByRole('option', { name: /Needle/ })).toBeVisible()
  await search.fill('Brand new')
  await era.page.getByRole('option', { name: 'Add task "Brand new"' }).click()
  await expect(era.page.getByRole('button', { name: 'Edit task "Brand new"' })).toBeVisible()
})

test('tasks hidden after they were selected are left alone', async ({ era }) => {
  await openBoard(era, 'Shown', 'Hidden')
  await era.page.evaluate(async (d) => {
    const hidden = (await window.api.goals.get(d)).find((g) => g.title === 'Hidden')!
    await window.api.goals.update(d, { ...hidden, status: 'in_progress' })
  }, today())
  await expect(cards(era, 'in_progress')).toHaveText(/Hidden/)
  await era.page.keyboard.press('Control+a')
  const toolbar = era.page.locator('#goals-bulk-actions-toolbar')
  await expect(toolbar).toContainText('2')
  await era.page.keyboard.press('Shift+S') // collapses the column in progress
  await expect(cards(era, 'in_progress')).toHaveCount(0)
  await expect(toolbar).toContainText('1task selected')
  await era.page.keyboard.press('Delete')
  await expect(cards(era, 'planned')).toHaveCount(0)
  const titles = await era.page.evaluate(
    async (d) => (await window.api.goals.get(d)).map((g) => g.title),
    today()
  )
  expect(titles).toEqual(['Hidden'])
})

test('a shortcut needs a modifier, and fixed ones cannot be changed', async ({ era }) => {
  await era.skipOnboarding()
  await era.goTo('Settings')
  await era.page.getByRole('button', { name: 'Customize' }).click()
  const dialog = era.page.getByRole('dialog')
  await expect(dialog.getByText('Quick Add Task', { exact: true })).toBeVisible()
  await expect(
    dialog.getByRole('button', { name: 'Rebind shortcut for Quick Add Task' })
  ).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Rebind shortcut for Quick Log Prompt' }).click()
  await era.page.keyboard.press('a')
  await expect(dialog.getByRole('alert')).toContainText('with the key')
  await era.page.keyboard.press('Control+Alt+j')
  await expect
    .poll(() => era.page.evaluate(async () => (await window.api.settings.get()).customShortcuts))
    .toEqual({ 'global-log': 'CommandOrControl+Alt+J' })
})

test('in planner and with ctrl + / it opens the shortcut guide', async ({ era }) => {
  await era.skipOnboarding()
  await era.goTo('Planner')
  await era.page.keyboard.press('Control+/')
  const guide = era.page.getByRole('dialog')
  await expect(guide.getByRole('heading', { name: 'Keyboard shortcuts guide' })).toBeVisible()
  await expect(guide.getByText('Next card', { exact: true })).toBeVisible()
  await expect(guide.getByText('Move to Completed', { exact: true })).toBeVisible()
  await era.page.keyboard.press('Escape')
  await expect(guide).toHaveCount(0)
})

test('a group can manually reuse a color already used by another group, without crosses or color names', async ({
  era
}) => {
  await openBoard(era, 'One', 'Two')
  await era.page.evaluate(async (d) => {
    for (const g of await window.api.goals.get(d)) {
      const patch =
        g.title === 'One'
          ? { groupTag: 'Home', groupColor: 'blue' }
          : { groupTag: 'Work', groupColor: 'pink' }
      await window.api.goals.update(d, { ...g, ...patch })
    }
  }, today())
  await expect(era.page.getByTitle('Filter by "Home"')).toBeVisible()

  await era.page.getByTitle('Create a new group').click()
  const dialog = era.page.getByRole('dialog', { name: 'Create New Group' })
  await expect(dialog.getByText(/Crossed = Already used/i)).toHaveCount(0)
  await expect(dialog.getByText('Ocean Blue')).toHaveCount(0)
  await expect(dialog.getByText('Blush Pink')).toHaveCount(0)

  const blueSwatch = dialog.getByRole('button', { name: 'Ocean Blue' })
  await expect(blueSwatch).toBeEnabled()
  await expect(blueSwatch.locator('svg')).toHaveCount(0)
  await blueSwatch.click()

  await dialog.getByRole('textbox').fill('Errands')
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(era.page.getByTitle('Filter by "Errands"')).toBeVisible()

  await expect
    .poll(() =>
      era.page.evaluate(async () => (await window.api.settings.get()).createdGroups?.Errands)
    )
    .toBe('blue')
})

test('a group without tasks is still there after a restart', async ({ era }) => {
  await openBoard(era, 'Task')
  await era.page.getByTitle('Create a new group').click()
  const dialog = era.page.getByRole('dialog', { name: 'Create New Group' })
  await dialog.getByRole('textbox').fill('Errands')
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(era.page.getByTitle('Filter by "Errands"')).toBeVisible()
  await era.close()
  await era.open()
  await era.goTo('Planner')
  await expect(era.page.getByTitle('Filter by "Errands"')).toBeVisible()
})

test('renaming a group to another one asks before joining them', async ({ era }) => {
  await openBoard(era, 'Alpha', 'Beta')
  const groups = (): Promise<(string | undefined)[]> =>
    era.page.evaluate(
      async (d) => (await window.api.goals.get(d)).map((g) => g.groupTag).sort(),
      today()
    )
  await era.page.evaluate(async (d) => {
    for (const g of await window.api.goals.get(d)) {
      const groupTag = g.title === 'Alpha' ? 'Work' : 'Home'
      await window.api.goals.update(d, { ...g, groupTag })
    }
  }, today())
  await era.page.getByTitle('Double-click to rename group').filter({ hasText: 'Home' }).dblclick()
  await era.page.getByRole('textbox').last().fill('Work')
  await era.page.keyboard.press('Enter')
  const dialog = era.page.getByRole('dialog', { name: 'Edit Group' })
  await expect(dialog.getByRole('alert')).toContainText('already exists')
  expect(await groups()).toEqual(['Home', 'Work'])
  await dialog.getByRole('button', { name: 'Merge' }).click()
  await expect.poll(groups).toEqual(['Work', 'Work'])
})

test('planner has a single New task button above Planned that adds a planned task', async ({
  era
}) => {
  await era.skipOnboarding()
  await era.goTo('Planner')
  const newTaskButton = era.page.getByRole('button', { name: 'New task' })
  await expect(newTaskButton).toHaveCount(1)
  await expect(era.page.getByRole('button', { name: /Add task to/ })).toHaveCount(0)

  const plannedRegion = era.page.locator('section[data-column="planned"]')
  const buttonBox = (await newTaskButton.boundingBox())!
  const plannedBox = (await plannedRegion.boundingBox())!
  expect(buttonBox.y + buttonBox.height).toBeLessThanOrEqual(plannedBox.y + 1)
  expect(buttonBox.x + buttonBox.width / 2).toBeGreaterThan(plannedBox.x + plannedBox.width / 2)

  await newTaskButton.click()
  const input = plannedRegion.getByRole('textbox', { name: 'Task title' })
  await input.fill('From planned header')
  await input.press('Enter')
  await expect(cards(era, 'planned')).toHaveText(/From planned header/)
})

test('the group menu renames a group, ungroups tasks safely, and omits Add New Group', async ({
  era
}) => {
  await openBoard(era, 'Alpha', 'Beta')
  await era.page.evaluate(async (d) => {
    for (const g of await window.api.goals.get(d)) {
      if (g.title === 'Alpha') {
        await window.api.goals.update(d, { ...g, groupTag: 'Work', groupColor: 'blue' })
      }
    }
  }, today())

  const workHeader = era.page.locator(
    '[data-group-container][data-group-tag="Work"] [data-group-header="true"]'
  )
  await expect(workHeader).toBeVisible()
  await workHeader.click({ button: 'right' })

  const groupMenu = era.page.getByRole('menu', { name: 'Group options' })
  await expect(groupMenu).toBeVisible()
  await expect(
    groupMenu.getByRole('button', { name: 'Change Group Name', exact: true })
  ).toBeVisible()
  await expect(groupMenu.getByRole('button', { name: 'Edit Group', exact: true })).toHaveCount(0)
  await expect(groupMenu.getByRole('button', { name: 'Add New Group', exact: true })).toHaveCount(0)
  await expect(
    groupMenu.getByRole('button', { name: 'Ungroup & Keep Tasks', exact: true })
  ).toBeVisible()
  await expect(
    groupMenu.getByRole('button', { name: 'Ungroup Tasks (Keep tasks)', exact: true })
  ).toHaveCount(0)

  await groupMenu.getByRole('button', { name: 'Change Group Name', exact: true }).click()
  const renameDialog = era.page.getByRole('dialog', { name: 'Change Group Name' })
  await expect(renameDialog).toBeVisible()
  await expect(renameDialog.getByText('Color Theme')).toHaveCount(0)
  await expect(renameDialog.getByRole('button', { name: 'Delete group' })).toHaveCount(0)
  await renameDialog.getByRole('textbox').fill('Focus')
  await renameDialog.getByRole('button', { name: 'Save' }).click()

  const focusHeader = era.page.locator(
    '[data-group-container][data-group-tag="Focus"] [data-group-header="true"]'
  )
  await expect(focusHeader).toBeVisible()

  await focusHeader.click({ button: 'right' })
  await groupMenu.getByRole('button', { name: 'Ungroup & Keep Tasks', exact: true }).click()
  await expect
    .poll(async () =>
      era.page.evaluate(
        async (d) =>
          (await window.api.goals.get(d)).map((g) => ({ title: g.title, groupTag: g.groupTag })),
        today()
      )
    )
    .toEqual(
      expect.arrayContaining([
        { title: 'Alpha', groupTag: undefined },
        { title: 'Beta', groupTag: undefined }
      ])
    )

  // Test Delete Group deletes group directly without opening a confirmation dialog
  await era.page.evaluate(async (d) => {
    for (const g of await window.api.goals.get(d)) {
      if (g.title === 'Alpha') {
        await window.api.goals.update(d, { ...g, groupTag: 'TempGroup', groupColor: 'purple' })
      }
    }
  }, today())

  const tempHeader = era.page.locator(
    '[data-group-container][data-group-tag="TempGroup"] [data-group-header="true"]'
  )
  await expect(tempHeader).toBeVisible()
  await tempHeader.click({ button: 'right' })
  await groupMenu.getByRole('button', { name: 'Delete Group', exact: true }).click()

  // Must not open any dialog asking what to do
  await expect(era.page.getByRole('dialog', { name: /Delete TempGroup/ })).toHaveCount(0)
  await expect(era.page.getByText('What would you like to do?')).toHaveCount(0)
  await expect(tempHeader).toHaveCount(0)

  const untaggedHeader = era.page.locator(
    '[data-group-container][data-group-is-untagged="true"] [data-group-header="true"]'
  )
  await untaggedHeader.click({ button: 'right' })
  await expect(
    groupMenu.getByRole('button', { name: 'Name Untagged Group', exact: true })
  ).toBeVisible()
  await expect(groupMenu.getByRole('button', { name: 'Add New Group', exact: true })).toHaveCount(0)
})
