import type { AdminBootstrapData, AdminCommissionSearchRow, CharacterRow, HomeOpeningPlateAdminData } from '@commission-index/domain'
import { expect, test } from '@playwright/test'
import { mockAdminApi } from './helpers'

type HomeOpeningPlateFixture = HomeOpeningPlateAdminData & { commissionIds: number[] }

function makeOpeningPlate(
  commissionIds: readonly number[],
  updatedAt: string | null,
): HomeOpeningPlateFixture {
  const normalized = [
    ...new Set(commissionIds),
  ].slice(0, 5)
  return {
    commissionId: normalized[0] ?? null,
    commissionIds: normalized,
    updatedAt: normalized.length === 0
      ? null
      : updatedAt,
  }
}

const featuredCharacters: CharacterRow[] = [
  {
    id: 1,
    name: 'Aster',
    status: 'active',
    sortOrder: 1,
    commissionCount: 6,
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
  {
    id: 6,
    publicId: '00000000-0000-4000-8000-000000000006',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-06-15',
    creatorName: 'Mina',
    workGroupId: null,
    partNumber: null,
    fileName: '20260615_Mina_Aster',
    links: '["https://example.com/work/6"]',
    design: null,
    description: null,
    keyword: 'Spring',
    hidden: false,
    sourceImageHash: 'hash-6',
  },
  {
    id: 7,
    publicId: '00000000-0000-4000-8000-000000000007',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-05-10',
    creatorName: 'Ren',
    workGroupId: null,
    partNumber: null,
    fileName: '20260510_Ren_Aster',
    links: '["https://example.com/work/7"]',
    design: null,
    description: null,
    keyword: 'Night',
    hidden: false,
    sourceImageHash: 'hash-7',
  },
  {
    id: 8,
    publicId: '00000000-0000-4000-8000-000000000008',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-04-01',
    creatorName: 'Yuki',
    workGroupId: null,
    partNumber: null,
    fileName: '20260401_Yuki_Aster',
    links: '["https://example.com/work/8"]',
    design: null,
    description: null,
    keyword: 'Dawn',
    hidden: false,
    sourceImageHash: 'hash-8',
  },
]

test('legacy /suggestion redirects to /featured and Opening Lead Plate pool curates, reorders, caps at 5, previews veil, and resets cleanly', async ({ page }) => {
  let openingPlate: HomeOpeningPlateFixture = makeOpeningPlate([], null)
  const capture = await mockAdminApi(page, {
    bootstrap: (): AdminBootstrapData => ({
      characters: featuredCharacters,
      commissionSearchRows: featuredRows,
      creatorAliases: [],
      homeOpeningPlate: openingPlate,
    }),
    onRoute: async (route, pathname, method) => {
      if (pathname.endsWith('/home-opening-plate') && method === 'PUT') {
        const body = route.request().postDataJSON() as { commissionIds: number[] }
        capture.mutations.push({ path: pathname, body })
        openingPlate = makeOpeningPlate(
          body.commissionIds,
          body.commissionIds.length === 0
            ? null
            : '2026-10-01T00:00:00.000Z',
        )
        await route.fulfill({
          json: {
            status: 'success',
            message: openingPlate.commissionIds.length === 0
              ? 'Home opening plate reset to automatic.'
              : 'Home opening plate saved.',
            commissionId: openingPlate.commissionId,
            commissionIds: openingPlate.commissionIds,
            updatedAt: openingPlate.updatedAt,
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
  await expect(plateSection.locator('[data-opening-plate-pool-count]')).toHaveText('0 / 5')
  await expect(plateSection).toContainText('Auto fallback: 2026-09-29 · Nanashi · Aster')

  // Picker automatically excludes Hidden (3) and image-less (4) rows.
  await expect(plateSection.locator('[data-opening-plate-candidate]')).toHaveCount(6)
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

  // Filter by search & select Briar's work (id 2).
  const search = plateSection.getByRole('searchbox', { name: 'Search eligible works' })
  await search.fill('Kumo')
  await expect(plateSection.locator('[data-opening-plate-candidate]')).toHaveCount(1)
  await plateSection.locator('[data-opening-plate-candidate="2"]').click()
  await expect(plateSection.locator('[data-opening-plate-pool-count]')).toHaveText('1 / 5')
  await expect(plateSection.locator('[data-opening-plate-candidate="2"]')).toHaveAttribute('data-opening-plate-slot', '1')

  // Clear search and fill the pool to 5 works -> 6th unselected candidate becomes disabled.
  await search.fill('')
  await expect(plateSection.locator('[data-opening-plate-candidate]')).toHaveCount(6)
  for (const id of [5, 1, 6, 7]) {
    await plateSection.locator(`[data-opening-plate-candidate="${id}"]`).click()
  }
  await expect(plateSection.locator('[data-opening-plate-pool-count]')).toHaveText('5 / 5')
  await expect(plateSection.locator('[data-opening-plate-candidate="8"]')).toBeDisabled()
  await expect(plateSection.locator('[data-opening-plate-preview-slot]')).toHaveCount(5)

  // Preview slot tabs switch live preview to slot 1 (Kumo).
  await plateSection.locator('[data-opening-plate-preview-slot="1"]').click()
  await expect(preview).toContainText('Kumo')

  // Remove 3 works (6, 7 via queue remove; 1 via candidate toggle), then reorder [2, 5] -> [5, 2].
  await plateSection.locator('[data-pool-remove-id="6"]').click()
  await plateSection.locator('[data-pool-remove-id="7"]').click()
  await plateSection.locator('[data-opening-plate-candidate="1"]').click()
  await expect(plateSection.locator('[data-opening-plate-candidate="8"]')).toBeEnabled()
  await expect(plateSection.locator('[data-opening-plate-pool-count]')).toHaveText('2 / 5')

  await plateSection.locator('[data-pool-move-id="5"][data-pool-move-direction="up"]').click()
  const orderedIds = await plateSection.locator('[data-opening-plate-pool-item]').evaluateAll(
    elements => elements.map(element => element.getAttribute('data-opening-plate-pool-item')),
  )
  expect(orderedIds).toEqual(['5', '2'])

  // Save ordered pool -> PUT { commissionIds: [5, 2], expectedCommissionIds: [] }, status badge becomes Pool (2 / 5).
  await plateSection.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => capture.mutations.length).toBe(1)
  expect(capture.mutations[0]).toEqual({
    path: '/api/admin/home-opening-plate',
    body: {
      commissionIds: [5, 2],
      expectedCommissionIds: [],
    },
  })
  await expect(plateSection.locator('[data-opening-plate-status]')).toHaveText('Pool (2 / 5)')
  await expect(page.getByText('Saved changes are ready to publish.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Rebuild', exact: true })).toBeVisible()

  // Reset to auto sends PUT { commissionIds: [], expectedCommissionIds: [5, 2] } and restores Auto status.
  await plateSection.getByRole('button', { name: 'Reset to auto' }).click()
  await expect.poll(() => capture.mutations.length).toBe(2)
  expect(capture.mutations[1]).toEqual({
    path: '/api/admin/home-opening-plate',
    body: {
      commissionIds: [],
      expectedCommissionIds: [5, 2],
    },
  })
  await expect(plateSection.locator('[data-opening-plate-status]')).toHaveText('Auto')
  await expect(plateSection.locator('[data-opening-plate-pool-count]')).toHaveText('0 / 5')

  // Card 2 (Search suggestions) stays intact directly below Card 1.
  await expect(page.getByRole('heading', { level: 2, name: 'Search suggestions' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Featured keyword order' }).getByRole('listitem')).toHaveCount(3)
})

test('/edit drawer supports pool-aware opening plate quick action and inline Hidden warning', async ({ page }) => {
  let openingPlate: HomeOpeningPlateFixture = makeOpeningPlate([], null)
  const capture = await mockAdminApi(page, {
    bootstrap: (): AdminBootstrapData => ({
      characters: featuredCharacters,
      commissionSearchRows: featuredRows,
      creatorAliases: [],
      homeOpeningPlate: openingPlate,
    }),
    onRoute: async (route, pathname, method) => {
      if (pathname.endsWith('/home-opening-plate') && method === 'PUT') {
        const body = route.request().postDataJSON() as { commissionIds: number[] }
        capture.mutations.push({ path: pathname, body })
        openingPlate = makeOpeningPlate(
          body.commissionIds,
          body.commissionIds.length === 0
            ? null
            : '2026-10-01T00:00:00.000Z',
        )
        await route.fulfill({
          json: {
            status: 'success',
            message: 'Home opening plate saved.',
            commissionId: openingPlate.commissionId,
            commissionIds: openingPlate.commissionIds,
            updatedAt: openingPlate.updatedAt,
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

  // Eligible work shows quick "Set as opening plate" button when pool is empty.
  await dialog.getByRole('button', { name: 'Set as opening plate' }).click()
  await expect.poll(() => capture.mutations.length).toBe(1)
  expect(capture.mutations[0]).toEqual({
    path: '/api/admin/home-opening-plate',
    body: {
      commissionIds: [1],
      expectedCommissionIds: [],
    },
  })
  await expect(dialog).toContainText('Curated as the home opening plate.')

  // Toggling Hidden ON while sole curated plate displays the reset-to-Auto inline warning.
  await dialog.getByRole('switch', { name: 'Hide commission from public list' }).click()
  const warning = dialog.locator('[data-opening-plate-hidden-warning]')
  await expect(warning).toBeVisible()
  await expect(warning).toContainText('automatically reset the opening plate to Auto')

  // Discard and open a second eligible work (id 2): offers "Add to opening plate pool" without clobbering [1].
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click()
  await expect(dialog).toBeHidden()

  await page.locator('[data-commission-id="2"]').click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Add to opening plate pool' }).click()
  await expect.poll(() => capture.mutations.length).toBe(2)
  expect(capture.mutations[1]).toEqual({
    path: '/api/admin/home-opening-plate',
    body: {
      commissionIds: [1, 2],
      expectedCommissionIds: [1],
    },
  })
  await expect(dialog).toContainText('In opening plate pool (slot 2 of 2).')

  // Toggling Hidden ON while in a 2-work pool warns about pool removal.
  await dialog.getByRole('switch', { name: 'Hide commission from public list' }).click()
  await expect(dialog.locator('[data-opening-plate-hidden-warning]')).toContainText('automatically remove it from the pool')

  // Discard and open image-less work (id 4): opening plate control is hidden.
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click()
  await expect(dialog).toBeHidden()

  await page.locator('[data-commission-id="4"]').click()
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-opening-plate-control]')).toHaveCount(0)
})
