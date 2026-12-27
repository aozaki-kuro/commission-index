import { test } from '@playwright/test'
import {
  expectUnionToMatchSnapshot,
  mockAdminApi,
  prepareStablePage,
} from './helpers'

test('aliases dashboard stays visually stable', async ({ page }) => {
  await mockAdminApi(page)
  await page.goto('/aliases')
  await page.getByRole('heading', { level: 1, name: 'Aliases' }).waitFor()
  await prepareStablePage(page)

  await expectUnionToMatchSnapshot(page, 'admin-aliases-dashboard.png', [
    page.getByRole('heading', { name: 'Character aliases' }),
    page.getByRole('tablist'),
    page.getByRole('button', { name: 'Save character aliases' }),
    page.getByRole('textbox', { name: 'Briar aliases' }),
  ])
})
