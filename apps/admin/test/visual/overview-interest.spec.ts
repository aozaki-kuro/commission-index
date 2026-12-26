import type { AdminBootstrapData, AdminCommissionSearchRow, CommissionRow } from '@commission-index/domain'
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { mockAdminApi } from './helpers'

function row(id: number, links: string, commissionDate: string): AdminCommissionSearchRow {
  return {
    id,
    publicId: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
    characterId: 1,
    characterName: 'Aster',
    commissionDate,
    creatorName: `Artist ${id}`,
    workGroupId: null,
    partNumber: null,
    fileName: `asset-${id}`,
    links,
    hidden: false,
  }
}

const rows = [
  row(1, '[]', '2026-05-01'),
  row(2, '', '2026-06-01'),
  row(3, '["https://example.com/work/3"]', '2026-07-01'),
  row(4, '[]', '2026-04-01'),
  row(5, '[]', '2026-08-01'),
]

const bootstrap: AdminBootstrapData = {
  characters: [
    {
      id: 1,
      name: 'Aster',
      status: 'active',
      sortOrder: 1,
      commissionCount: rows.length,
    },
  ],
  commissionSearchRows: rows,
  creatorAliases: [],
}

const interest = {
  since: '2026-10-31',
  counts: {
    [rows[0].publicId]: 2,
    [rows[1].publicId]: 2,
    [rows[2].publicId]: 9,
    [rows[3].publicId]: 7,
    'deleted-public-id': 4,
  },
}

const linkClicks = {
  since: '2026-01-01',
  until: '2026-10-31',
  clicks: [
    { url: 'http://www.Example.com/work/3/', count: 40 },
    { url: 'https://odaibako.net/u/someone', count: 99 },
  ],
}

const responses = {
  'ok': { status: 200, json: interest },
  'not-configured': {
    status: 503,
    json: { status: 'error', message: 'RYBBIT_API_KEY is not configured on the worker.' },
  },
  'rybbit-down': {
    status: 502,
    json: { status: 'error', message: 'Rybbit request failed.' },
  },
}

// Registered after mockAdminApi: later Playwright routes take precedence.
async function mockOverview(page: Page, mode: keyof typeof responses) {
  await mockAdminApi(page)
  await page.route('**/api/admin/bootstrap', route => route.fulfill({ json: bootstrap }))
  const control = { mode, interestRequests: 0, linkClicksMode: 'ok' as 'ok' | 'rybbit-down' }
  await page.route('**/api/admin/interest', async (route) => {
    control.interestRequests++
    await route.fulfill(responses[control.mode])
  })
  await page.route('**/api/admin/link-clicks', route => route.fulfill(control.linkClicksMode === 'ok'
    ? { json: linkClicks }
    : responses['rybbit-down']))
  return control
}

// The three lists share one tabbed panel; only the selected one is exposed.
async function openList(page: Page, name: 'Latest' | 'Most wanted' | 'Popular') {
  await page.getByRole('tab', { name, exact: true }).click()
  return page.getByRole('tabpanel', { name, exact: true })
}

test('overview lists rank unpublished votes and popular link clicks at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 1000 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await mockOverview(page, 'ok')
  await page.goto('/')

  const mostWanted = await openList(page, 'Most wanted')
  const wantedItems = mostWanted.getByRole('listitem')
  await expect(wantedItems).toHaveCount(3)
  await expect(wantedItems.nth(0)).toContainText('2026-04-01 · Artist 4')
  await expect(wantedItems.nth(0)).toContainText('7 votes')
  await expect(wantedItems.nth(1)).toContainText('2026-06-01 · Artist 2')
  await expect(wantedItems.nth(2)).toContainText('2026-05-01 · Artist 1')
  await expect(mostWanted).toContainText('Votes since 2026-10-31')
  await expect(mostWanted).toHaveAttribute('aria-busy', 'false')

  const popular = await openList(page, 'Popular')
  const popularItems = popular.getByRole('listitem')
  await expect(popular).toContainText('Link clicks since 2026-01-01')
  await expect(popularItems).toHaveCount(4)
  await expect(popularItems.nth(0)).toContainText('2026-07-01 · Artist 3')
  await expect(popularItems.nth(0)).toContainText('40 clicks')
  await expect(popularItems.nth(0)).toContainText('9 votes')
  await expect(popularItems.nth(1)).toContainText('2026-04-01 · Artist 4')
  await expect(popularItems.nth(1)).toContainText('0 clicks')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('most wanted shows a calm not-connected state on 503 and never retries it', async ({ page }) => {
  const control = await mockOverview(page, 'not-configured')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/')
  const heading = page.getByRole('heading', { level: 2, name: 'Commissions', exact: true })
  const tablist = page.getByRole('tablist', { name: 'Commission lists', exact: true })
  await expect(heading).toBeVisible()
  await expect(tablist).toBeVisible()
  const latestHeadingY = (await heading.boundingBox())!.y
  const latestTablistY = (await tablist.boundingBox())!.y
  const section = await openList(page, 'Most wanted')
  await expect(section).toContainText('Visitor analytics is not connected.')
  await expect(section).toHaveAttribute('aria-busy', 'false')
  await expect(section.getByRole('button')).toHaveCount(0)
  await expect(section.getByRole('alert')).toHaveCount(0)
  expect(Math.abs((await heading.boundingBox())!.y - latestHeadingY)).toBeLessThanOrEqual(1)
  expect(Math.abs((await tablist.boundingBox())!.y - latestTablistY)).toBeLessThanOrEqual(1)
  await openList(page, 'Popular')
  expect(Math.abs((await heading.boundingBox())!.y - latestHeadingY)).toBeLessThanOrEqual(1)
  expect(Math.abs((await tablist.boundingBox())!.y - latestTablistY)).toBeLessThanOrEqual(1)
  await expect((await openList(page, 'Latest')).getByRole('listitem')).toHaveCount(rows.length)
  expect(Math.abs((await heading.boundingBox())!.y - latestHeadingY)).toBeLessThanOrEqual(1)
  expect(Math.abs((await tablist.boundingBox())!.y - latestTablistY)).toBeLessThanOrEqual(1)
  // A 503 throws AdminAnalyticsNotConfiguredError immediately instead of scheduling the 250ms retry.
  // Dev mode runs React.StrictMode (2 mount fetches: preload + remount); prod preview runs 1.
  const isDevStrictMode = await page.evaluate(() => document.querySelector('script[src*="/@vite/client"]') !== null)
  expect(control.interestRequests).toBe(isDevStrictMode
    ? 2
    : 1)
})

test('overview analytics isolate 502 failures and recover on retry', async ({ page }) => {
  const control = await mockOverview(page, 'rybbit-down')
  control.linkClicksMode = 'rybbit-down'
  await page.goto('/')

  const mostWanted = await openList(page, 'Most wanted')
  await expect(mostWanted.getByRole('alert')).toContainText('Could not load visitor votes.')
  const failedInterest = control.interestRequests
  control.mode = 'ok'
  await mostWanted.getByRole('button', { name: 'Try again' }).click()
  await expect(mostWanted.getByRole('listitem')).toHaveCount(3)
  expect(control.interestRequests).toBe(failedInterest + 1)

  const popular = await openList(page, 'Popular')
  await expect(popular.getByRole('alert')).toContainText('Could not load visitor link clicks.')
  await expect((await openList(page, 'Most wanted')).getByRole('listitem')).toHaveCount(3)
  await openList(page, 'Popular')
  control.linkClicksMode = 'ok'
  await popular.getByRole('button', { name: 'Try again' }).click()
  await expect(popular.getByRole('listitem')).toHaveCount(4)
})

function createInlineEditFixtures(): CommissionRow[] {
  return [
    {
      id: 1,
      publicId: '00000000-0000-4000-8000-000000000001',
      characterId: 1,
      characterName: 'Aster',
      commissionDate: '2026-09-29',
      creatorName: 'Nanashi',
      workGroupId: 'fixture-group',
      partNumber: 1,
      fileName: '20260929_Nanashi_Aster_1',
      links: ['https://example.com/work/1'],
      design: 'https://example.com/design/1',
      description: 'Full body',
      keyword: 'Summer, Studio, Rain',
      hidden: false,
    },
    {
      id: 2,
      publicId: '00000000-0000-4000-8000-000000000002',
      characterId: 1,
      characterName: 'Aster',
      commissionDate: '2026-08-15',
      creatorName: 'Nanashi',
      workGroupId: 'fixture-group',
      partNumber: 2,
      fileName: '20260815_Nanashi_Aster_2',
      links: [],
      design: null,
      description: null,
      keyword: 'Summer, Winter',
      hidden: false,
    },
  ]
}

async function mockInlineOverviewApi(page: Page) {
  const liveCommissions = createInlineEditFixtures()
  const counts = {
    characterCommissionRequests: 0,
    interestRequests: 0,
    linkClickRequests: 0,
  }

  await mockAdminApi(page, {
    bootstrap: () => ({
      characters: [
        {
          id: 1,
          name: 'Aster',
          status: 'active',
          sortOrder: 1,
          commissionCount: liveCommissions.length,
        },
      ],
      commissionSearchRows: liveCommissions.map(item => ({
        ...item,
        links: JSON.stringify(item.links),
      })),
      creatorAliases: [],
    }),
    commissions: () => liveCommissions,
    onRoute: async (route, pathname, method) => {
      if (method === 'GET' && /\/characters\/\d+\/commissions$/.test(pathname)) {
        counts.characterCommissionRequests += 1
        return false
      }
      if (method === 'GET' && pathname.endsWith('/interest')) {
        counts.interestRequests += 1
        return false
      }
      if (method === 'GET' && pathname.endsWith('/link-clicks')) {
        counts.linkClickRequests += 1
        return false
      }
      const commissionMatch = /\/commissions\/(\d+)$/.exec(pathname)
      if (commissionMatch && method === 'PATCH') {
        const id = Number(commissionMatch[1])
        const body = route.request().postDataJSON() as {
          creatorName?: string | null
          links?: string
        }
        const target = liveCommissions.find(item => item.id === id)!
        if (body.creatorName !== undefined) {
          target.creatorName = body.creatorName
        }
        if (typeof body.links === 'string') {
          target.links = body.links.split('\n').map(line => line.trim()).filter(Boolean)
        }
        await route.fulfill({
          json: { status: 'success', message: 'Commission updated.' },
        })
        return true
      }
      if (commissionMatch && method === 'DELETE') {
        const id = Number(commissionMatch[1])
        const index = liveCommissions.findIndex(item => item.id === id)
        if (index !== -1) {
          liveCommissions.splice(index, 1)
        }
        await route.fulfill({
          json: { status: 'success', message: 'Commission deleted.' },
        })
        return true
      }
      return false
    },
  })

  return counts
}

test('an overview card edits inline without navigating away, updates lists, and flags pending rebuild', async ({ page }) => {
  const counts = await mockInlineOverviewApi(page)

  await page.goto('/')
  await page.getByRole('heading', { level: 1, name: 'Admin Overview' }).waitFor()

  // Opening and closing from Most wanted stays on `/`, preserves the active tab, and restores focus to the card.
  const mostWanted = await openList(page, 'Most wanted')
  const wantedCard = mostWanted.getByRole('button', { name: /^Edit 2026-08-15 · Nanashi/ })
  await wantedCard.click()

  const dialog = page.locator('[role="dialog"]:not([data-slot="toast-root"])')
  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('h1')).toHaveText('Admin Overview')
  await expect(dialog.getByLabel(/^Keywords/)).toHaveValue('Summer, Winter')

  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Admin Overview' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Most wanted', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(wantedCard).toBeVisible()
  await expect(wantedCard).toBeFocused()

  await expect(page.locator('#overview-panel-wanted')).toHaveAttribute('aria-busy', 'false')
  await expect(page.locator('#overview-panel-popular')).toHaveAttribute('aria-busy', 'false')
  const interestBeforeSave = counts.interestRequests
  const linkClicksBeforeSave = counts.linkClickRequests

  // Editing inline updates Overview lists without re-querying analytics, flags pending rebuild, and falls back focus to the active tab.
  await wantedCard.click()
  await expect(dialog).toBeVisible()
  await dialog.getByLabel(/^Creator/).fill('Updated Artist')
  await dialog.getByLabel(/^Links/).fill('https://example.com/work/2')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()

  await expect(dialog.getByRole('heading', { level: 2 })).toContainText('2026-08-15 · Updated Artist')
  await expect(page.getByText('Saved changes are waiting to be published.')).toBeVisible()

  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('tab', { name: 'Most wanted', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(mostWanted).toContainText('No votes yet.')
  await expect(page.getByRole('tab', { name: 'Most wanted', exact: true })).toBeFocused()
  expect(counts.characterCommissionRequests).toBe(0)
  expect(counts.interestRequests).toBe(interestBeforeSave)
  expect(counts.linkClickRequests).toBe(linkClicksBeforeSave)

  const latest = await openList(page, 'Latest')
  await expect(latest.getByRole('button', { name: /^Edit 2026-08-15 · Updated Artist/ })).toBeVisible()
})

test('an overview card deletes inline, refreshes the list, flags pending rebuild, and restores focus to the active tab', async ({ page }) => {
  const counts = await mockInlineOverviewApi(page)

  await page.goto('/')
  await page.getByRole('heading', { level: 1, name: 'Admin Overview' }).waitFor()

  const latest = page.getByRole('tabpanel', { name: 'Latest', exact: true })
  const targetCard = latest.getByRole('button', { name: /^Edit 2026-08-15 · Nanashi/ })
  await targetCard.waitFor()

  await expect(page.locator('#overview-panel-wanted')).toHaveAttribute('aria-busy', 'false')
  await expect(page.locator('#overview-panel-popular')).toHaveAttribute('aria-busy', 'false')
  const interestBeforeDelete = counts.interestRequests
  const linkClicksBeforeDelete = counts.linkClickRequests

  await targetCard.click()
  const dialog = page.locator('[role="dialog"]:not([data-slot="toast-root"])')
  await expect(dialog).toBeVisible()

  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  const confirmDialog = page.getByRole('alertdialog')
  await expect(confirmDialog).toBeVisible()
  await confirmDialog.getByRole('button', { name: 'Delete', exact: true }).click()

  await expect(confirmDialog).toBeHidden()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(/\/$/)
  await expect(latest.getByRole('button', { name: /^Edit 2026-08-15 · Nanashi/ })).toHaveCount(0)
  await expect(latest.getByRole('button', { name: /^Edit 2026-09-29 · Nanashi/ })).toBeVisible()
  await expect(page.getByText('Saved changes are waiting to be published.')).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Latest', exact: true })).toBeFocused()
  expect(counts.characterCommissionRequests).toBe(0)
  expect(counts.interestRequests).toBe(interestBeforeDelete)
  expect(counts.linkClickRequests).toBe(linkClicksBeforeDelete)
})
