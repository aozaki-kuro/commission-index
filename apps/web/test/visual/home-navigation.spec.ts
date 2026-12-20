import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { expectFixtureData } from './fixtureGuard'

// Characterization spec: pins the user-visible hash / archived / restore navigation of the home page.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (location.origin === 'null')
      return
    localStorage.setItem('hasConfirmedAge', String(Date.now()))
  })
})

const publicId = (n: number) => `${n.toString(16).padStart(4, '0')}0000-0000-4000-8000-${String(n).padStart(12, '0')}`

async function sectionId(page: Page, displayName: string) {
  const href = await page
    .locator('#character-list a')
    .filter({ hasText: displayName })
    .first()
    .getAttribute('href')
  expect(href, `sidebar link for ${displayName}`).toMatch(/^#/)
  return (href as string).slice(1)
}

async function entryHash(page: Page, displayName: string, commissionId: number) {
  return `#${await sectionId(page, displayName)}-${publicId(commissionId).replaceAll('-', '').slice(0, 7)}`
}

async function legacyEntryHash(page: Page, displayName: string, commissionId: number) {
  return `#${await sectionId(page, displayName)}-commission-${publicId(commissionId)}`
}

async function expectNearTop(locator: Locator) {
  await expect(locator).toBeVisible()
  await expect.poll(async () => (await locator.boundingBox())?.y ?? Number.NaN).toBeGreaterThanOrEqual(-1)
  await expect.poll(async () => (await locator.boundingBox())?.y ?? Number.NaN).toBeLessThanOrEqual(250)
}

async function gotoFreshDocument(page: Page, url: string) {
  await page.goto('about:blank')
  const response = await page.goto(url)
  expect(response, `fresh document load for ${url}`).not.toBeNull()
}

const characterPanel = (page: Page) => page.locator('[data-commission-view-panel="character"]')

async function expandArchived(page: Page) {
  await characterPanel(page).locator('[data-load-archived-characters="true"]').click()
  await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'visible')
}

test.describe('desktop deep links and sidebar', () => {
  test.use({
    viewport: { width: 1440, height: 1000 },
  })

  test('deep link to a deferred active entry lands on it', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    const updateHrefs = await page.locator('[data-home-update-link="true"]').evaluateAll(links => links.map(link => link.getAttribute('href') ?? ''))
    expect(updateHrefs.length).toBeGreaterThan(0)
    for (const href of updateHrefs) {
      expect(href).toMatch(/^#[^#]+-[\da-f]{7}$/)
      expect(href).not.toContain('-commission-')
    }
    const entryDateHrefs = await characterPanel(page).locator('[data-commission-entry="true"] a[href^="#"]').evaluateAll(links => links.map(link => link.getAttribute('href') ?? ''))
    expect(entryDateHrefs.length).toBeGreaterThan(0)
    for (const href of entryDateHrefs) {
      expect(href).toMatch(/^#[^#]+-[\da-f]{7}$/)
      expect(href).not.toContain('-commission-')
    }
    const hash = await entryHash(page, '枫霜 Kaede', 202)
    await gotoFreshDocument(page, `/${hash}`)
    await expectFixtureData(page)
    await expectNearTop(characterPanel(page).locator(hash))
  })

  test('legacy UUID deep link expands archived pre-paint and lands on the entry', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    const shortHash = await entryHash(page, 'Orion Vale', 302)
    const legacyHash = await legacyEntryHash(page, 'Orion Vale', 302)

    await page.route('**/*', route => route.request().resourceType() === 'script'
      ? route.abort()
      : route.continue())
    await gotoFreshDocument(page, `/${legacyHash}`)
    await expectFixtureData(page)
    const inlineOnly = await page.evaluate(() => ({
      visibility: document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')
        ?.dataset
        .archivedVisibility,
      scrollY: window.scrollY,
    }))
    expect(inlineOnly.visibility).toBe('visible')
    expect(inlineOnly.scrollY).toBeGreaterThan(0)
    await expectNearTop(characterPanel(page).locator(shortHash))
    await page.unrouteAll()

    await gotoFreshDocument(page, `/${legacyHash}`)
    await expectFixtureData(page)
    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'visible')
    await expectNearTop(characterPanel(page).locator(shortHash))
  })

  test('deep link to an archived entry expands archived and lands on it', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    const hash = await entryHash(page, 'Orion Vale', 302)

    // Block script requests to isolate pre-paint expand in StaticCommissionSections.astro.
    await page.route('**/*', route => route.request().resourceType() === 'script'
      ? route.abort()
      : route.continue())
    await gotoFreshDocument(page, `/${hash}`)
    await expectFixtureData(page)
    const inlineOnly = await page.evaluate(() => ({
      visibility: document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')
        ?.dataset
        .archivedVisibility,
      scrollY: window.scrollY,
    }))
    expect(inlineOnly.visibility).toBe('visible')
    expect(inlineOnly.scrollY).toBeGreaterThan(0)
    await expectNearTop(characterPanel(page).locator(hash))
    await page.unrouteAll()

    await gotoFreshDocument(page, `/${hash}`)
    await expectFixtureData(page)
    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'visible')
    await expectNearTop(characterPanel(page).locator(hash))
  })

  test('sidebar jumps to deferred character, reveals back-to-top in viewport, and toggles archived', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)

    const backToTop = page.locator('[data-sidebar-back-to-top-button="true"]')
    await expect(backToTop).toBeDisabled()

    await page.locator('#character-list a').filter({ hasText: '枫霜 Kaede' }).first().click()
    await expectNearTop(page.locator('h2').filter({ hasText: '枫霜 Kaede' }).first())

    await page.evaluate(() => window.scrollTo(0, 500))
    await expect(backToTop).toBeEnabled()
    await expect.poll(async () => {
      const box = await backToTop.boundingBox()
      return box !== null && box.x >= 0 && box.y >= 0 && box.x + box.width <= 1440 && box.y + box.height <= 1000
    }).toBe(true)

    const title = page.locator('h2').filter({ hasText: 'Orion Vale' })
    await expandArchived(page)
    await expect(title.first()).toBeVisible()

    const details = page.locator('details[data-sidebar-archived-details]')
    await details.locator('summary').click()
    await expect(details).not.toHaveAttribute('open', '')
    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'hidden')
    await expect(title.first()).toBeHidden()
  })
})

test.describe('mobile navigation and restore', () => {
  test.use({
    viewport: { width: 390, height: 844 },
  })

  test('timeline deep link lands on the timeline copy', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    const hash = await entryHash(page, 'Lumi Verde', 101)
    const timelineCopy = page.locator('[data-commission-view-panel="timeline"]').locator(hash)

    await page.route('**/*', route => route.request().resourceType() === 'script'
      ? route.abort()
      : route.continue())
    await page.goto('about:blank')
    await page.goto(`/?view=timeline${hash}`, { waitUntil: 'domcontentloaded' })
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    await expectFixtureData(page)
    await expectNearTop(timelineCopy)
    await page.unrouteAll()

    await gotoFreshDocument(page, `/?view=timeline${hash}`)
    await expectFixtureData(page)
    await expectNearTop(timelineCopy)

    const legacyHash = await legacyEntryHash(page, 'Lumi Verde', 101)
    await gotoFreshDocument(page, `/?view=timeline${legacyHash}`)
    await expectFixtureData(page)
    await expectNearTop(timelineCopy)
  })

  test('reload restores expanded archived position', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    const hash = await entryHash(page, 'Orion Vale', 301)
    await expandArchived(page)
    const entry = characterPanel(page).locator(hash)
    await entry.evaluate(el => el.scrollIntoView({ block: 'start' }))
    await expectNearTop(entry)
    const before = await page.evaluate(() => window.scrollY)
    expect(before).toBeGreaterThan(0)

    await page.reload()
    await expectFixtureData(page)
    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'visible')
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThanOrEqual(40)
    await expectNearTop(entry)
  })

  test('expanding archived from the bottom expands downward without scroll-anchoring to the footer', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)

    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight)
    })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))

    const scrollBefore = await page.evaluate(() => window.scrollY)
    expect(scrollBefore).toBeGreaterThan(0)

    await expandArchived(page)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))

    const scrollAfter = await page.evaluate(() => window.scrollY)
    expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThanOrEqual(2)

    const firstArchivedHeading = characterPanel(page)
      .locator('[data-archived-sections-container="true"] h2')
      .first()
    await expect(firstArchivedHeading).toBeVisible()
    const headingBox = await firstArchivedHeading.boundingBox()
    expect(headingBox).not.toBeNull()
    expect(headingBox!.y).toBeGreaterThanOrEqual(0)
    expect(headingBox!.y).toBeLessThan(844)
  })
})
