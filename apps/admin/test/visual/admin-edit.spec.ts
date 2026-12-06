import { expect, test } from '@playwright/test'
import {
  ADMIN_PROJECT_NAME,
  getAdminPageContainer,
  mockAdminApi,
  prepareStablePage,
  skipUnlessProject,
} from './helpers'

test('edit page stays visually stable', async ({ page }, testInfo) => {
  skipUnlessProject(testInfo, ADMIN_PROJECT_NAME)
  await mockAdminApi(page)
  await page.goto('/edit')
  await page.getByRole('heading', { level: 1, name: 'Create & Edit' }).waitFor()
  // Fixture data renders after the heading; capture only once a character row is present.
  await expect(page.locator('[data-character-section]').filter({ hasText: 'Aster' })).toBeVisible()
  await prepareStablePage(page)

  await expect(getAdminPageContainer(page)).toHaveScreenshot('admin-edit-page.png', {
    animations: 'disabled',
    caret: 'hide',
  })
})

test('edit manager stays visually stable', async ({ page }, testInfo) => {
  skipUnlessProject(testInfo, ADMIN_PROJECT_NAME)
  await mockAdminApi(page)
  await page.goto('/edit')
  const managerSection = page.getByRole('searchbox', { name: 'Search commissions' })
    .locator('xpath=ancestor::section[1]')

  await page.getByRole('heading', { level: 1, name: 'Create & Edit' }).waitFor()
  await expect(page.locator('[data-character-section]').filter({ hasText: 'Aster' })).toBeVisible()
  await prepareStablePage(page)

  await expect(managerSection).toHaveScreenshot('admin-edit-manager.png', {
    animations: 'disabled',
    caret: 'hide',
  })
})
