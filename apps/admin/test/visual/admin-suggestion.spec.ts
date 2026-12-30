import { expect, test } from '@playwright/test'
import { mockAdminApi, prepareStablePage } from './helpers'

test('featured keyword editor stays visually stable', async ({ page }) => {
  await mockAdminApi(page)
  await page.goto('/featured')
  const form = page.locator('form[aria-labelledby="featured-suggestions-title"]')
  await form.waitFor()
  await expect(
    page.getByRole('list', { name: 'Featured keyword order' }).getByRole('listitem').first(),
  ).toBeVisible()
  await prepareStablePage(page)

  await expect(form).toHaveScreenshot('admin-suggestion-dashboard.png', {
    animations: 'disabled',
    caret: 'hide',
  })
})
