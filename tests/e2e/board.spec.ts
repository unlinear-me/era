import type { Locator } from '@playwright/test'
import { localDateStr } from '@shared/date'
import { type Task } from '@shared/types/task'
import { expect, test, today, type EraApp } from './app'

/** Tasks are named briefly here; on the board they need concrete titles to be started. */
const title = (name: string): string => `Write ${name}.ts`
const nameOf = (title: string): string => title.replace(/^Write (.+)\.ts$/, '$1')

const card = (era: EraApp, name: string): Locator =>
  era.page.getByRole('article', { name: `Task: ${title(name)}` })
const toolbar = (era: EraApp): Locator =>
  era.page.getByRole('toolbar', { name: 'Bulk task actions' })
const menu = (era: EraApp): Locator => era.page.getByRole('menu', { name: 'Task Actions' })
const item = (era: EraApp, name: string): Locator =>
  menu(era).getByRole('button', { name, exact: true })

const tasks = async (era: EraApp): Promise<Record<string, Task>> => {
  const goals = await era.page.evaluate((d) => window.api.goals.get(d), today())
  return Object.fromEntries(goals.map((g) => [nameOf(g.title), g]))
}

const titlesIn = (era: EraApp, column: string): Promise<string[]> =>
  era.page
    .locator(`[data-goal-id][data-column="${column}"]`)
    .evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')!.slice(6)))
    .then((titles) => titles.map(nameOf))

const inDays = (days: number): string => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return localDateStr(date)
}

/** Opens the board with these tasks, from top to bottom. Returns a way to press keys on it. */
async function openBoard(
  era: EraApp,
  board: Record<string, Partial<Task>>
): Promise<(...keys: string[]) => Promise<void>> {
  await era.skipOnboarding()
  for (const name of Object.keys(board)) await era.addTask(title(name))
  const byTitle = Object.fromEntries(Object.entries(board).map(([n, t]) => [title(n), t]))
  await era.page.evaluate(
    async ({ date, board }) => {
      const titles = Object.keys(board)
      for (const goal of await window.api.goals.get(date)) {
        await window.api.goals.update(date, {
          ...goal,
          sortOrder: 1000 * (titles.indexOf(goal.title) + 1),
          ...board[goal.title]
        })
      }
    },
    { date: today(), board: byTitle }
  )
  await era.goTo('Planner')
  for (const column of ['planned', 'in_progress', 'done']) {
    const expected = Object.keys(board).filter((t) => (board[t].status ?? 'planned') === column)
    await expect.poll(() => titlesIn(era, column)).toEqual(expected)
  }
  // The keys of the tab itself would change the page
  await era.page.evaluate(() => (document.activeElement as HTMLElement).blur())
  return async (...keys) => {
    for (const key of keys) await era.page.keyboard.press(key)
  }
}

async function selectAll(era: EraApp, count: number): Promise<void> {
  await era.page.keyboard.press('Control+a')
  await expect(toolbar(era)).toContainText(`${count}tasks selected`)
}

test('the keys move between cards and columns, and stop at the ends', async ({ era }) => {
  const press = await openBoard(era, {
    One: {},
    Two: {},
    Doing: { status: 'in_progress' },
    Finished: { status: 'done' }
  })
  const steps = [
    ['j', 'One'],
    ['ArrowUp', 'One'],
    ['ArrowDown', 'Two'],
    ['k', 'One'],
    ['End', 'Finished'],
    ['ArrowDown', 'Finished'],
    ['h', 'Doing'],
    ['ArrowLeft', 'One'],
    ['ArrowRight', 'Doing'],
    ['l', 'Finished'],
    ['Home', 'One']
  ]
  for (const [key, title] of steps) {
    await press(key)
    await expect(card(era, title), key).toBeFocused()
  }
})

test('the keys move a card between columns', async ({ era }) => {
  const press = await openBoard(era, { One: {}, Two: {} })
  await press('Home', '2')
  await expect.poll(() => titlesIn(era, 'in_progress')).toEqual(['One'])
  await press('m')
  await expect.poll(() => titlesIn(era, 'done')).toEqual(['One'])
  await expect.poll(async () => Boolean((await tasks(era)).One.completedAt)).toBe(true)
  await press('m')
  await expect.poll(() => titlesIn(era, 'planned')).toHaveLength(2)
  await expect.poll(async () => Boolean((await tasks(era)).One.completedAt)).toBe(false)
  await press('d')
  await expect.poll(() => titlesIn(era, 'done')).toEqual(['One'])
})

test('the keys reorder cards, which stays so after a restart', async ({ era }) => {
  const press = await openBoard(era, { One: {}, Two: {}, Three: {} })
  const order = (): Promise<string[]> => titlesIn(era, 'planned')
  await press('End', 'Alt+ArrowUp')
  await expect.poll(order).toEqual(['One', 'Three', 'Two'])
  await press('Alt+k')
  await expect.poll(order).toEqual(['Three', 'One', 'Two'])
  await press('Alt+ArrowUp') // already at the top
  await press('Alt+j')
  await expect.poll(order).toEqual(['One', 'Three', 'Two'])

  await era.close()
  await era.open()
  await era.goTo('Planner')
  await expect.poll(order).toEqual(['One', 'Three', 'Two'])
})

test('the keys select cards, and move and delete the selection', async ({ era }) => {
  const press = await openBoard(era, { One: {}, Two: {}, Three: {} })
  await press('Home', 'Space')
  await expect(toolbar(era)).toContainText('1task selected')
  await press('Shift+ArrowDown')
  await expect(toolbar(era)).toContainText('2tasks selected')
  await press('3')
  await expect.poll(() => titlesIn(era, 'done')).toEqual(['One', 'Two'])

  await press('Delete')
  const dialog = era.page.getByRole('alertdialog', { name: 'Delete 2 tasks?' })
  await expect(dialog).toBeVisible()
  await press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(Object.keys(await tasks(era)).sort()).toEqual(['One', 'Three', 'Two'])

  await press('Escape')
  await expect(toolbar(era)).toHaveCount(0)
  await press('Home', 'Delete') // only the focused card
  await expect.poll(async () => Object.keys(await tasks(era)).sort()).toEqual(['One', 'Two'])
})

test('Enter edits a card, and typing there does not move it', async ({ era }) => {
  const press = await openBoard(era, { One: {}, Two: {} })
  await press('Home', 'Enter')
  const input = era.page.getByRole('textbox', { name: 'Task title' })
  await expect(input).toHaveValue(title('One'))
  await input.fill('')
  await input.pressSequentially('3 mad ideas')
  await era.page.getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => titlesIn(era, 'planned')).toEqual(['3 mad ideas', 'Two'])
})

test('the keys do nothing on another page', async ({ era }) => {
  const press = await openBoard(era, { One: {} })
  await press('Home')
  await expect(card(era, 'One')).toBeFocused()
  await era.goTo('Review')
  await press('3', 'Delete')
  await era.goTo('Planner')
  await expect.poll(() => titlesIn(era, 'planned')).toEqual(['One'])
  expect((await tasks(era)).One.status).toBe('planned')
})

test('the menu of a card edits, moves and deletes it', async ({ era }) => {
  await openBoard(era, { One: {}, Two: {} })
  await card(era, 'One').click({ button: 'right' })
  await expect(item(era, 'Move to Planned')).toHaveCount(0) // it is there already
  await item(era, 'Move to In progress').click()
  await expect(menu(era)).toHaveCount(0)
  await expect.poll(() => titlesIn(era, 'in_progress')).toEqual(['One'])

  await card(era, 'One').click({ button: 'right' })
  await item(era, 'Mark as Completed').click()
  await expect.poll(() => titlesIn(era, 'done')).toEqual(['One'])
  await card(era, 'One').click({ button: 'right' })
  await item(era, 'Delete task').click()
  await expect.poll(async () => Object.keys(await tasks(era))).toEqual(['Two'])

  await card(era, 'Two').click({ button: 'right' })
  await menu(era)
    .getByRole('button', { name: /^Edit task/ })
    .click()
  await expect(era.page.getByRole('textbox', { name: 'Task title' })).toHaveValue(title('Two'))
})

test('the menu of a card closes without a change', async ({ era }) => {
  await openBoard(era, { One: {} })
  await card(era, 'One').click({ button: 'right' })
  await expect(menu(era)).toBeVisible()
  await era.page.keyboard.press('Escape')
  await expect(menu(era)).toHaveCount(0)
  await card(era, 'One').click({ button: 'right' })
  await expect(menu(era)).toBeVisible()
  await era.page.getByRole('heading', { name: 'Planner' }).first().click()
  await expect(menu(era)).toHaveCount(0)
  expect((await tasks(era)).One.status).toBe('planned')
})

test('the menu of a card changes its due date', async ({ era }) => {
  await openBoard(era, { One: {} })
  const deadline = async (): Promise<string | undefined> =>
    (await tasks(era)).One.deadline || undefined
  await card(era, 'One').click({ button: 'right' })
  await item(era, 'Reschedule ›').click()
  await expect(item(era, 'Clear Due Date')).toHaveCount(0)
  await item(era, 'Today').click()
  await expect.poll(deadline).toBe(today())
  await expect(card(era, 'One')).toContainText('Today')

  await card(era, 'One').click({ button: 'right' })
  await item(era, 'Reschedule ›').click()
  await item(era, 'Clear Due Date').click()
  await expect.poll(deadline).toBeUndefined()
})

test('an overdue card can be carried to today from its menu', async ({ era }) => {
  await openBoard(era, { Late: { deadline: inDays(-1) }, Fine: {} })
  await card(era, 'Fine').click({ button: 'right' })
  await expect(menu(era)).toBeVisible()
  await expect(item(era, 'Carry to today')).toHaveCount(0)
  await era.page.keyboard.press('Escape')
  await card(era, 'Late').click({ button: 'right' })
  await item(era, 'Carry to today').click()
  await expect.poll(async () => (await tasks(era)).Late.deadline).toBe(today())
})

test('the menu of a card creates, changes and removes its group', async ({ era }) => {
  await openBoard(era, { One: {}, Two: { groupTag: 'Home', groupColor: 'blue' } })
  const group = async (): Promise<string | undefined> =>
    (await tasks(era)).One.groupTag || undefined
  await card(era, 'One').click({ button: 'right' })
  await item(era, 'Group ›').click()
  await item(era, 'Add New Group').click()
  const name = menu(era).getByPlaceholder('New group name...')
  await expect(item(era, 'Create & Assign')).toBeDisabled()
  await name.fill('Errands')
  await name.press('Enter')
  await expect.poll(group).toBe('Errands')

  await card(era, 'One').click({ button: 'right' })
  await item(era, 'Group ›').click()
  await item(era, 'Home').click()
  await expect.poll(group).toBe('Home')
  await card(era, 'One').click({ button: 'right' })
  await item(era, 'Group ›').click()
  await item(era, 'Remove from group').click()
  await expect.poll(group).toBeUndefined()
})

test('the menu of a selection sets the due date and the group of all', async ({ era }) => {
  const due = { deadline: today(), groupTag: 'Home', groupColor: 'blue' }
  await openBoard(era, { One: due, Two: due, Three: { groupTag: 'Home', groupColor: 'blue' } })
  const values = async (key: 'deadline' | 'groupTag'): Promise<unknown[]> => {
    const all = await tasks(era)
    return ['One', 'Two', 'Three'].map((t) => all[t][key] || undefined)
  }
  await selectAll(era, 3)

  // Opening the choices must not change anything yet
  await card(era, 'One').click({ button: 'right' })
  await item(era, 'Reschedule 3 tasks ›').click()
  await item(era, 'Group 3 tasks ›').click()
  await era.page.keyboard.press('Escape')
  await expect(menu(era)).toHaveCount(0)
  expect(await values('deadline')).toEqual([today(), today(), undefined])
  expect(await values('groupTag')).toEqual(['Home', 'Home', 'Home'])

  await card(era, 'One').click({ button: 'right' })
  await item(era, 'Group 3 tasks ›').click()
  await item(era, 'Add New Group').click()
  await menu(era).getByPlaceholder('New group name...').fill('Work')
  await item(era, 'Create & Assign').click()
  await expect.poll(() => values('groupTag')).toEqual(['Work', 'Work', 'Work'])

  await card(era, 'One').click({ button: 'right' })
  await item(era, 'Reschedule 3 tasks ›').click()
  await item(era, 'Tomorrow').click()
  await expect.poll(() => values('deadline')).toEqual([inDays(1), inDays(1), inDays(1)])
})

test('the menu of a selection moves all, and deletes only after asking', async ({ era }) => {
  await openBoard(era, { One: {}, Two: {} })
  await selectAll(era, 2)
  await card(era, 'Two').click({ button: 'right' })
  await item(era, 'Move 2 to In Progress').click()
  await expect.poll(() => titlesIn(era, 'in_progress')).toEqual(['One', 'Two'])

  await card(era, 'Two').click({ button: 'right' })
  await item(era, 'Delete 2 tasks').click()
  const dialog = era.page.getByRole('alertdialog', { name: 'Delete 2 tasks?' })
  await expect(dialog).toBeVisible()
  expect(Object.keys(await tasks(era))).toHaveLength(2)
  await dialog.getByRole('button', { name: 'Delete 2 tasks' }).click()
  await expect.poll(async () => Object.keys(await tasks(era))).toEqual([])
})

test('the menu fits into the smallest window with its choices open', async ({ era }) => {
  await era.app.evaluate(({ BrowserWindow }) => {
    const main = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index'))
    main?.setSize(780, 560)
  })
  await openBoard(era, { One: {} })
  await card(era, 'One').click({ button: 'right' })
  await item(era, 'Reschedule ›').click()
  await expect(item(era, 'Reschedule ▾')).toBeVisible()
  await expect(menu(era)).toBeInViewport({ ratio: 1 })
})
