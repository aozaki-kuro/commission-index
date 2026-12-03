import { expect, test } from '@playwright/test'
import {
  ADMIN_PROJECT_NAME,
  createTestSourceImage,
  getAdminPageContainer,
  mockAdminApi,
  prepareStablePage,
  rotateCropImage,
  skipUnlessProject,
} from './helpers'

test('replacement source image is cropped before upload', async ({ page }, testInfo) => {
  skipUnlessProject(testInfo, ADMIN_PROJECT_NAME)
  const upload = await mockAdminApi(page)

  await page.goto('/edit')
  await page.getByRole('heading', { level: 1, name: 'Create & Edit' }).waitFor()
  const character = page
    .locator('[data-character-section][data-total-commissions]:not([data-total-commissions="0"])')
    .first()
  await character.locator('button[aria-controls$="-panel"]').click()
  const commission = character.locator('button:has(img)').first()
  await commission.waitFor()
  await commission.click()

  const editDialog = page.getByRole('dialog')
  await editDialog.locator('input[type="file"]').setInputFiles({
    buffer: await createTestSourceImage(page),
    mimeType: 'image/png',
    name: 'replacement.png',
  })
  await page.getByRole('heading', { name: 'Crop source image' }).waitFor()
  await expect(page.getByRole('button', { name: 'Use image' })).toBeEnabled()
  await expect(page.locator('[data-dialog-overlay="crop"]')).toHaveCSS(
    'backdrop-filter',
    /blur\(20px\)/,
  )
  await rotateCropImage(page, 37)
  await expect(page.getByLabel('Image rotation')).toHaveText('37°')
  await page.getByRole('button', { name: 'Use image' }).click()
  await expect(page.getByText('Test source image replaced.')).toBeVisible()

  expect(upload.sourceImageContentType).toContain('multipart/form-data; boundary=')
  expect(upload.sourceImageBody?.toString('latin1')).toContain('filename="replacement.jpg"')
  expect(upload.sourceImageBody?.toString('latin1')).toContain('Content-Type: image/jpeg')
})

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
