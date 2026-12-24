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
  // Fixture data renders expanded character sections and thumbnails immediately; wait until images finish loading.
  await expect(page.locator('[data-character-section]').filter({ hasText: 'Aster' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Filter by character', exact: true })).toHaveText('All characters (3)')
  await expect(page.locator('[data-commission-id] img')).toHaveCount(3)
  await expect.poll(() => page.locator('[data-commission-id] img').evaluateAll(images => images.every(image => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0))).toBe(true)
  await prepareStablePage(page)

  await expect(getAdminPageContainer(page)).toHaveScreenshot('admin-edit-page.png', {
    animations: 'disabled',
    caret: 'hide',
  })
})
