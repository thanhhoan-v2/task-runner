import { expect, test } from '@playwright/test'

test('add a task, run it, send it back, then approve it', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Repo').selectOption('team/app')
  await page.getByLabel('New task').fill('COMMIT the change')
  await page.getByRole('button', { name: 'Add task' }).click()
  await page.getByRole('button', { name: 'Run next task' }).click()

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
  await expect(page.getByRole('region', { name: 'Done' }).getByRole('button', { name: /COMMIT the change.*app/ })).toBeVisible()

  await page.reload()
  await expect(page.getByLabel('Repo').locator('option:checked')).toHaveText('team/app')
})
