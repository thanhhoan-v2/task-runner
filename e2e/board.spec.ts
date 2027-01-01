import { expect, type Page, test } from '@playwright/test'

const picker = (page: Page) => page.getByLabel('Repo', { exact: false }).and(page.locator('button'))

async function pickRepo(page: Page, search: string, name: string) {
  await picker(page).click()
  await page.getByPlaceholder('Search repos').fill(search)
  await page.getByRole('option', { name }).click()
  await expect(picker(page)).toContainText(name)
}

test('add a task, run it, send it back, then approve it', async ({ page }) => {
  await page.goto('/')
  await pickRepo(page, 'app', 'team/app')
  await page.getByLabel('New task').fill('COMMIT the change')
  await page.getByRole('button', { name: 'Add task' }).click()
  await page.getByRole('button', { name: 'Run task: COMMIT the change' }).click()

  const review = page.getByRole('region', { name: 'Review' })
  await review.getByRole('button', { name: /COMMIT the change/ }).click()
  const panel = page.getByRole('dialog')
  await expect(panel.getByText('+changed')).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Send back' })).toBeDisabled()

  await panel.getByLabel('What should change').fill('be brief')
  await panel.getByRole('button', { name: 'Send back' }).click()
  await expect(panel.getByText('+note: be brief')).toBeVisible()

  await panel.getByRole('button', { name: 'Approve and merge into main' }).click()
  await expect(panel.getByText('Done', { exact: true })).toBeVisible()
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('region', { name: 'Done' }).getByRole('article')).toContainText(/COMMIT the change.*app/)

  await page.reload()
  await expect(picker(page)).toContainText('team/app')
})

test('an agent question is shown as formatted text and can be answered', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('New task').fill('NO-CHANGE ASK improve ui')
  await page.getByRole('button', { name: 'Add task' }).click()
  await page.getByRole('button', { name: 'Run task: NO-CHANGE ASK' }).click()

  const card = page.getByRole('region', { name: 'Review' }).getByRole('article').filter({ hasText: 'improve ui' })
  await expect(card).toContainText('No changes')
  await card.getByRole('button').click()
  const panel = page.getByRole('dialog')
  await expect(panel.locator('strong', { hasText: 'Which screen:' })).toBeVisible()
  await expect(panel.getByRole('listitem').first()).toHaveText('plans')
  await expect(panel.locator('blockquote')).toHaveText('Paste this')

  await panel.getByLabel('Your reply').fill('the plans page')
  await panel.getByRole('button', { name: 'Send reply' }).click()
  await expect(panel.getByText('+note: the plans page')).toBeVisible()
})

test('one task can change several repos', async ({ page }) => {
  await page.goto('/')
  await pickRepo(page, 'all', 'team, all 2 repos')
  await page.getByLabel('New task').fill('TWO-REPOS rename a field')
  await page.getByRole('button', { name: 'Add task' }).click()
  await page.getByRole('button', { name: 'Run task: TWO-REPOS' }).click()
  await page.getByRole('region', { name: 'Review' }).getByRole('button', { name: /TWO-REPOS/ }).click()
  const panel = page.getByRole('dialog')
  await expect(panel.getByText('api/a.txt')).toBeVisible()
  await panel.getByRole('button', { name: 'Approve and merge 2 repos' }).click()
  await expect(panel.getByText('Done', { exact: true })).toBeVisible()
})
