import type { AdminBootstrapData, AdminCommissionSearchRow } from '@commission-index/domain'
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
  await page.goto('/')
  const section = await openList(page, 'Most wanted')
  await expect(section).toContainText('Visitor analytics is not connected.')
  await expect(section).toHaveAttribute('aria-busy', 'false')
  await expect(section.getByRole('button')).toHaveCount(0)
  await expect(section.getByRole('alert')).toHaveCount(0)
  await expect((await openList(page, 'Latest')).getByRole('listitem')).toHaveCount(rows.length)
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

test('an overview card opens its commission in the edit drawer without a full reload', async ({ page }) => {
  await mockAdminApi(page)
  await page.goto('/')
  await page.getByRole('heading', { level: 1, name: 'Admin Overview' }).waitFor()
  const card = page.getByRole('tabpanel', { name: 'Latest' }).getByRole('button', { name: /^Edit 2026-08-15 · Nanashi/ })
  await card.waitFor()

  await page.evaluate(() => {
    sessionStorage.removeItem('__admin-beforeunload')
    window.addEventListener('beforeunload', () => {
      sessionStorage.setItem('__admin-beforeunload', '1')
    }, { once: true })
  })

  await card.click()
  await page.getByRole('heading', { level: 1, name: 'Create & Edit' }).waitFor()
  await expect(page).toHaveURL(/\/edit$/)
  await expect(page.getByRole('dialog').getByLabel(/^Keywords/)).toHaveValue('Summer, Winter')
  await expect.poll(async () => page.evaluate(() => sessionStorage.getItem('__admin-beforeunload'))).toBeNull()
})
