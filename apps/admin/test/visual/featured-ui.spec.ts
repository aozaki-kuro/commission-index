import { expect, test } from '@playwright/test'
import { fixtureBootstrap, fixtureSearchRows, mockAdminApi } from './helpers'

test('legacy /suggestion redirects to /featured, Opening Plate renders 1280/525 preview + canvas frost veil, and saves/resets cleanly', async ({ page }) => {
  const capture = await mockAdminApi(page, {
    bootstrap: {
      ...fixtureBootstrap,
      homeOpeningPlate: undefined,
      commissionSearchRows: [
        ...fixtureSearchRows,
        {
          ...fixtureSearchRows[0]!,
          id: 4,
          publicId: '00000000-0000-4000-8000-000000000004',
          commissionDate: '2026-10-10',
          creatorName: 'HiddenArtist',
          fileName: '20261010_HiddenArtist_Aster',
          hidden: true,
        },
        {
          ...fixtureSearchRows[0]!,
          id: 5,
          publicId: '00000000-0000-4000-8000-000000000005',
          commissionDate: '2026-10-12',
          creatorName: 'NoImageArtist',
          fileName: '20261012_NoImageArtist_Aster',
          sourceImageHash: null,
        },
      ],
    },
  })

  await page.goto('/suggestion')
  await expect(page).toHaveURL(/\/featured$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Featured' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Admin sections' }).locator('[aria-current="page"]')).toHaveText('Featured')

  const plateSection = page.locator('section[aria-labelledby="featured-opening-plate-title"]')
  await expect(plateSection.locator('[data-opening-plate-status]')).toHaveText('Auto')
  await expect(plateSection.locator('[data-opening-plate-candidate]')).toHaveCount(3)

  // Real-browser 1280/525 aspect ratio on Desktop & Mobile viewports.
  const preview = plateSection.locator('[data-opening-plate-preview]')
  const desktopBox = await preview.locator('img').boundingBox()
  expect(desktopBox).not.toBeNull()
  expect(Math.abs(desktopBox!.width / desktopBox!.height - 1280 / 525)).toBeLessThan(0.05)

  await plateSection.getByRole('button', { name: 'Mobile preview (390 by 160)' }).click()
  const mobileBox = await preview.locator('img').boundingBox()
  expect(mobileBox).not.toBeNull()
  expect(mobileBox!.width).toBeLessThanOrEqual(392)
  expect(Math.abs(mobileBox!.width / mobileBox!.height - 1280 / 525)).toBeLessThan(0.05)

  // Real-browser 18+ Veil canvas #rgb frost palette sampling.
  const veil = preview.locator('[data-opening-plate-veil]')
  await expect(veil).toHaveAttribute('data-veil-active', 'false')
  await plateSection.getByRole('button', { name: '18+ Veil' }).click()
  await expect(veil).toHaveAttribute('data-veil-active', 'true')
  await expect.poll(async () => veil.getAttribute('data-frost-palette')).toMatch(/^#[\da-f]{3},#[\da-f]{3},#[\da-f]{3},#[\da-f]{3}$/)

  // Select two works, drag the second to the top using the desktop drag handle, then save & reset.
  await plateSection.locator('[data-opening-plate-candidate="3"]').click()
  await plateSection.locator('[data-opening-plate-candidate="1"]').click()

  const poolItems = plateSection.locator('[data-opening-plate-pool-item]')
  await expect(poolItems).toHaveCount(2)
  await plateSection.locator('[data-opening-plate-pool-item="1"] button[aria-label^="Drag "]').dragTo(poolItems.first(), {
    targetPosition: { x: 24, y: 6 },
  })
  await expect.poll(async () => poolItems.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-opening-plate-pool-item')))).toEqual(['1', '3'])

  await plateSection.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => capture.mutations.length).toBe(1)
  expect(capture.mutations[0]).toEqual({
    path: '/api/admin/home-opening-plate',
    body: {
      commissionIds: [1, 3],
      expectedCommissionIds: [],
    },
  })
  await expect(plateSection.locator('[data-opening-plate-status]')).toHaveText('Pool (2 / 5)')
  await expect(page.getByRole('button', { name: 'Rebuild', exact: true })).toBeVisible()

  await plateSection.getByRole('button', { name: 'Reset to auto' }).click()
  await expect.poll(() => capture.mutations.length).toBe(2)
  await expect(plateSection.locator('[data-opening-plate-status]')).toHaveText('Auto')
  await expect(page.getByRole('list', { name: 'Featured keyword order' }).getByRole('listitem')).toHaveCount(3)
})
