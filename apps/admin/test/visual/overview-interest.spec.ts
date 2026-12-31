import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { fixtureCharacters, fixtureCommissions, mockAdminApi } from './helpers'

async function openList(page: Page, name: 'Latest' | 'Most wanted' | 'Popular') {
  await page.getByRole('tab', { name, exact: true }).click()
  return page.getByRole('tabpanel', { name, exact: true })
}

test('overview rankings render without horizontal overflow at 320px dark and keep tablist Y stable on desktop 503', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 1000 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await mockAdminApi(page)
  await page.goto('/')

  const mostWanted = await openList(page, 'Most wanted')
  await expect(mostWanted.getByRole('listitem')).toHaveCount(1)
  await expect(mostWanted.getByRole('listitem').first()).toContainText('3 votes')
  await expect(mostWanted).toHaveAttribute('aria-busy', 'false')

  const popular = await openList(page, 'Popular')
  await expect(popular.getByRole('listitem').first()).toContainText('42 clicks')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)

  // Desktop 503 calm state keeps Commissions heading & tablist Y stationary across tab switches.
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.route('**/api/admin/interest', route => route.fulfill({
    status: 503,
    json: { status: 'error', message: 'Not configured.' },
  }))
  await page.goto('/')

  const heading = page.getByRole('heading', { level: 2, name: 'Commissions', exact: true })
  const tablist = page.getByRole('tablist', { name: 'Commission lists', exact: true })
  await expect(heading).toBeVisible()
  const baseHeadingY = (await heading.boundingBox())!.y
  const baseTablistY = (await tablist.boundingBox())!.y

  for (const tab of ['Most wanted', 'Popular', 'Latest'] as const) {
    const panel = await openList(page, tab)
    if (tab === 'Most wanted') {
      await expect(panel).toContainText('Visitor analytics is not connected.')
      await expect(panel.getByRole('alert')).toHaveCount(0)
    }
    expect(Math.abs((await heading.boundingBox())!.y - baseHeadingY)).toBeLessThanOrEqual(1)
    expect(Math.abs((await tablist.boundingBox())!.y - baseTablistY)).toBeLessThanOrEqual(1)
  }
})

test('overview card edits and deletes inline in real drawer without navigating away and restores focus', async ({ page }) => {
  const liveCommissions = fixtureCommissions.slice(0, 2).map(item => ({
    ...item,
    links: [...item.links],
  }))
  let interestRequests = 0

  await mockAdminApi(page, {
    bootstrap: () => ({
      characters: [
        { ...fixtureCharacters[0]!, commissionCount: liveCommissions.length },
      ],
      commissionSearchRows: liveCommissions.map(item => ({
        ...item,
        links: JSON.stringify(item.links),
      })),
      creatorAliases: [],
    }),
    onRoute: async (route, pathname, method) => {
      if (method === 'GET' && pathname.endsWith('/interest')) {
        interestRequests += 1
        return false
      }
      const match = /\/commissions\/(\d+)$/.exec(pathname)
      if (match && method === 'PATCH') {
        const target = liveCommissions.find(item => item.id === Number(match[1]))!
        const body = route.request().postDataJSON() as { creatorName?: string | null, links?: string }
        if (body.creatorName !== undefined)
          target.creatorName = body.creatorName
        if (typeof body.links === 'string')
          target.links = body.links.split('\n').map(l => l.trim()).filter(Boolean)
        await route.fulfill({
          json: { status: 'success', message: 'Commission updated.' },
        })
        return true
      }
      if (match && method === 'DELETE') {
        const idx = liveCommissions.findIndex(item => item.id === Number(match[1]))
        if (idx !== -1)
          liveCommissions.splice(idx, 1)
        await route.fulfill({
          json: { status: 'success', message: 'Commission deleted.' },
        })
        return true
      }
      return false
    },
  })

  await page.goto('/')
  const mostWanted = await openList(page, 'Most wanted')
  const wantedCard = mostWanted.getByRole('button', { name: /^Edit 2026-08-15 · Nanashi/ })
  const dialog = page.locator('[role="dialog"]:not([data-slot="toast-root"])')

  await wantedCard.click()
  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL(/\/$/)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(wantedCard).toBeFocused()

  const interestBefore = interestRequests
  await wantedCard.click()
  await dialog.getByLabel(/^Creator/).fill('Updated Artist')
  await dialog.getByLabel(/^Links/).fill('https://example.com/work/2')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(dialog.getByRole('heading', { level: 2 })).toContainText('2026-08-15 · Updated Artist')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Most wanted', exact: true })).toBeFocused()

  const latest = await openList(page, 'Latest')
  await latest.getByRole('button', { name: /^Edit 2026-08-15 · Updated Artist/ }).click()
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(latest.getByRole('button', { name: /^Edit 2026-08-15 · Updated Artist/ })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Latest', exact: true })).toBeFocused()
  expect(interestRequests).toBe(interestBefore)
})
