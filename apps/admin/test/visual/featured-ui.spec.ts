import type { AdminBootstrapData, AdminCommissionSearchRow, CharacterRow, HomeOpeningPlateAdminData } from '@commission-index/domain'
import { expect, test } from '@playwright/test'
import { mockAdminApi } from './helpers'

const featuredCharacters: CharacterRow[] = [
  {
    id: 1,
    name: 'Aster',
    status: 'active',
    sortOrder: 1,
    commissionCount: 3,
  },
  {
    id: 2,
    name: 'Briar',
    status: 'archived',
    sortOrder: 2,
    commissionCount: 2,
  },
]

const featuredRows: AdminCommissionSearchRow[] = [
  {
    id: 1,
    publicId: '00000000-0000-4000-8000-000000000001',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-09-29',
    creatorName: 'Nanashi',
    workGroupId: null,
    partNumber: null,
    fileName: '20260929_Nanashi_Aster',
    links: '["https://example.com/work/1"]',
    design: 'https://example.com/design/1',
    description: 'Latest visible work',
    keyword: 'Summer, Studio',
    hidden: false,
    sourceImageHash: 'hash-1',
  },
  {
    id: 2,
    publicId: '00000000-0000-4000-8000-000000000002',
    characterId: 2,
    characterName: 'Briar',
    commissionDate: '2026-07-01',
    creatorName: 'Kumo',
    workGroupId: null,
    partNumber: null,
    fileName: '20260701_Kumo_Briar',
    links: '["https://example.com/work/2"]',
    design: null,
    description: 'Archived character work',
    keyword: 'Winter, Snow',
    hidden: false,
    sourceImageHash: 'hash-2',
  },
  {
    id: 3,
    publicId: '00000000-0000-4000-8000-000000000003',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-10-10',
    creatorName: 'HiddenArtist',
    workGroupId: null,
    partNumber: null,
    fileName: '20261010_HiddenArtist_Aster',
    links: '[]',
    design: null,
    description: null,
    keyword: 'Hidden',
    hidden: true,
    sourceImageHash: 'hash-3',
  },
  {
    id: 4,
    publicId: '00000000-0000-4000-8000-000000000004',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-10-12',
    creatorName: 'NoImageArtist',
    workGroupId: null,
    partNumber: null,
    fileName: '20261012_NoImageArtist_Aster',
    links: '[]',
    design: null,
    description: null,
    keyword: 'NoImage',
    hidden: false,
    sourceImageHash: null,
  },
  {
    id: 5,
    publicId: '00000000-0000-4000-8000-000000000005',
    characterId: 2,
    characterName: 'Briar',
    commissionDate: '2026-08-20',
    creatorName: 'Sora',
    workGroupId: null,
    partNumber: null,
    fileName: '20260820_Sora_Briar',
    links: '["https://example.com/work/5"]',
    design: null,
    description: null,
    keyword: 'Autumn',
    hidden: false,
    sourceImageHash: 'hash-5',
  },
]

test('legacy /suggestion redirects to /featured and Opening Lead Plate curates, previews veil, and resets cleanly', async ({ page }) => {
  let openingPlate: HomeOpeningPlateAdminData = { commissionId: null, updatedAt: null }
  const capture = await mockAdminApi(page, {
    bootstrap: (): AdminBootstrapData => ({
      characters: featuredCharacters,
      commissionSearchRows: featuredRows,
      creatorAliases: [],
      homeOpeningPlate: openingPlate,
    }),
    onRoute: async (route, pathname, method) => {
      if (pathname.endsWith('/home-opening-plate') && method === 'PUT') {
        const body = route.request().postDataJSON() as { commissionId: number | null }
        capture.mutations.push({ path: pathname, body })
        openingPlate = {
          commissionId: body.commissionId,
          updatedAt: body.commissionId === null
            ? null
            : '2026-10-01T00:00:00.000Z',
        }
        await route.fulfill({
          json: {
            status: 'success',
            message: body.commissionId === null
              ? 'Home opening plate reset to automatic.'
              : 'Home opening plate saved.',
            homeOpeningPlate: openingPlate,
          },
        })
        return true
      }
      return false
    },
  })

  // Legacy /suggestion redirects via history.replaceState to /featured.
  await page.goto('/suggestion')
  await expect(page).toHaveURL(/\/featured$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Featured' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Admin sections' }).locator('[aria-current="page"]')).toHaveText('Featured')

  // Opening Lead Plate starts in Auto mode showing the newest eligible work (id 1).
  const plateSection = page.locator('section[aria-labelledby="featured-opening-plate-title"]')
  await expect(plateSection.locator('[data-opening-plate-status]')).toHaveText('Auto')
  await expect(plateSection).toContainText('Auto fallback: 2026-09-29 · Nanashi · Aster')

  // Picker automatically excludes Hidden (3) and image-less (4) rows.
  await expect(plateSection.locator('[data-opening-plate-candidate]')).toHaveCount(3)
  await expect(plateSection.locator('[data-opening-plate-candidate="3"]')).toHaveCount(0)
  await expect(plateSection.locator('[data-opening-plate-candidate="4"]')).toHaveCount(0)

  // Viewport toggle switches between Desktop (640x262.5) and Mobile (390x160) with true 1280/525 aspect ratio.
  const preview = plateSection.locator('[data-opening-plate-preview]')
  await expect(preview).toHaveAttribute('data-preview-viewport', 'desktop')
  await expect(preview).toContainText('640×262.5')
  const desktopPlateBox = await preview.locator('img').boundingBox()
  expect(desktopPlateBox).not.toBeNull()
  expect(Math.abs(desktopPlateBox!.width / desktopPlateBox!.height - 1280 / 525)).toBeLessThan(0.05)

  await plateSection.getByRole('button', { name: 'Mobile preview (390 by 160)' }).click()
  await expect(preview).toHaveAttribute('data-preview-viewport', 'mobile')
  await expect(preview).toContainText('390×160')
  const mobilePlateBox = await preview.locator('img').boundingBox()
  expect(mobilePlateBox).not.toBeNull()
  expect(mobilePlateBox!.width).toBeLessThanOrEqual(392)
  expect(Math.abs(mobilePlateBox!.width / mobilePlateBox!.height - 1280 / 525)).toBeLessThan(0.05)

  // 18+ Veil live toggle activates the 4-quadrant radial-gradient veil with real sampled #rgb frost palette.
  const veil = preview.locator('[data-opening-plate-veil]')
  await expect(veil).toHaveAttribute('data-veil-active', 'false')
  await plateSection.getByRole('button', { name: '18+ Veil' }).click()
  await expect(veil).toHaveAttribute('data-veil-active', 'true')
  await expect.poll(async () => veil.getAttribute('data-frost-palette')).toMatch(/^#[\da-f]{3},#[\da-f]{3},#[\da-f]{3},#[\da-f]{3}$/)
  await plateSection.getByRole('button', { name: 'Unlocked' }).click()
  await expect(veil).toHaveAttribute('data-veil-active', 'false')

  // Filter by search & select Briar's work (id 2), then Save -> Curated.
  await plateSection.getByRole('searchbox', { name: 'Search eligible works' }).fill('Kumo')
  await expect(plateSection.locator('[data-opening-plate-candidate]')).toHaveCount(1)
  await plateSection.locator('[data-opening-plate-candidate="2"]').click()
  await plateSection.getByRole('button', { name: 'Save', exact: true }).click()

  await expect.poll(() => capture.mutations.length).toBe(1)
  expect(capture.mutations[0]).toEqual({
    path: '/api/admin/home-opening-plate',
    body: { commissionId: 2 },
  })
  await expect(plateSection.locator('[data-opening-plate-status]')).toHaveText('Curated')
  await expect(page.getByText('Saved changes are ready to publish.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Rebuild', exact: true })).toBeVisible()

  // Reset to auto sends PUT { commissionId: null } and restores Auto status.
  await plateSection.getByRole('button', { name: 'Reset to auto' }).click()
  await expect.poll(() => capture.mutations.length).toBe(2)
  expect(capture.mutations[1]).toEqual({
    path: '/api/admin/home-opening-plate',
    body: { commissionId: null },
  })
  await expect(plateSection.locator('[data-opening-plate-status]')).toHaveText('Auto')

  // Card 2 (Search suggestions) stays intact directly below Card 1.
  await expect(page.getByRole('heading', { level: 2, name: 'Search suggestions' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Featured keyword order' }).getByRole('listitem')).toHaveCount(3)
})

test('/edit drawer supports quick Set as opening plate and inline Hidden warning for curated plate', async ({ page }) => {
  let openingPlate: HomeOpeningPlateAdminData = { commissionId: null, updatedAt: null }
  const capture = await mockAdminApi(page, {
    bootstrap: (): AdminBootstrapData => ({
      characters: featuredCharacters,
      commissionSearchRows: featuredRows,
      creatorAliases: [],
      homeOpeningPlate: openingPlate,
    }),
    onRoute: async (route, pathname, method) => {
      if (pathname.endsWith('/home-opening-plate') && method === 'PUT') {
        const body = route.request().postDataJSON() as { commissionId: number | null }
        capture.mutations.push({ path: pathname, body })
        openingPlate = {
          commissionId: body.commissionId,
          updatedAt: body.commissionId === null
            ? null
            : '2026-10-01T00:00:00.000Z',
        }
        await route.fulfill({
          json: {
            status: 'success',
            message: 'Home opening plate saved.',
            homeOpeningPlate: openingPlate,
          },
        })
        return true
      }
      return false
    },
  })

  await page.goto('/edit')
  await page.locator('[data-commission-id="1"]').click()
  const dialog = page.locator('[role="dialog"]:not([data-slot="toast-root"])')
  await expect(dialog).toBeVisible()

  // Eligible work shows quick "Set as opening plate" button.
  await dialog.getByRole('button', { name: 'Set as opening plate' }).click()
  await expect.poll(() => capture.mutations.length).toBe(1)
  expect(capture.mutations[0]).toEqual({
    path: '/api/admin/home-opening-plate',
    body: { commissionId: 1 },
  })
  await expect(dialog).toContainText('Curated as the home opening plate.')

  // Toggling Hidden ON while curated displays the inline warning notice.
  await dialog.getByRole('switch', { name: 'Hide commission from public list' }).click()
  const warning = dialog.locator('[data-opening-plate-hidden-warning]')
  await expect(warning).toBeVisible()
  await expect(warning).toContainText('automatically reset the opening plate to Auto')

  // Discard and open image-less work (id 4): Set as opening plate is hidden.
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click()
  await expect(dialog).toBeHidden()

  await page.locator('[data-commission-id="4"]').click()
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-opening-plate-control]')).toHaveCount(0)
})
