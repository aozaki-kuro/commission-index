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

  test('short and legacy UUID deep links to an archived entry expand archived pre-paint and land on it', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    const shortHash = await entryHash(page, 'Orion Vale', 302)
    const legacyHash = await legacyEntryHash(page, 'Orion Vale', 302)

    for (const targetHash of [shortHash, legacyHash]) {
      // Block script requests to isolate pre-paint expand in StaticCommissionSections.astro.
      await page.route('**/*', route => route.request().resourceType() === 'script'
        ? route.abort()
        : route.continue())
      await gotoFreshDocument(page, `/${targetHash}`)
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

      await gotoFreshDocument(page, `/${targetHash}`)
      await expectFixtureData(page)
      await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'visible')
      await expectNearTop(characterPanel(page).locator(shortHash))
    }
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

    const archivedDisclosure = page.locator('[data-sidebar-archived-details="true"]')
    const archivedTrigger = archivedDisclosure.locator('[data-load-archived-characters="true"]')
    await archivedTrigger.click()
    await expect(archivedTrigger).toHaveAttribute('aria-expanded', 'false')
    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'hidden')
    await expect(title.first()).toBeHidden()
  })

  test('preserves early pre-hydration clicks during slow catalog loading without hydration errors', async ({ page }) => {
    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    const hydrationWarnings: string[] = []
    const hydrationWarningPattern = /hydration|did not match|recoverable error|suppresshydrationwarning/i

    page.on('pageerror', error => pageErrors.push(error.message))
    page.on('console', (message) => {
      const text = message.text()
      if (message.type() === 'error')
        consoleErrors.push(text)
      if ((message.type() === 'error' || message.type() === 'warning') && hydrationWarningPattern.test(text))
        hydrationWarnings.push(text)
    })

    let releaseCatalog!: () => void
    const catalogGate = new Promise<void>((resolve) => {
      releaseCatalog = resolve
    })
    let catalogRequestSeen!: () => void
    const catalogRequested = new Promise<void>((resolve) => {
      catalogRequestSeen = resolve
    })

    await page.route('**/catalog/home-display-catalog.*.json', async (route) => {
      catalogRequestSeen()
      await catalogGate
      await route.continue()
    })

    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await expectFixtureData(page)
    await catalogRequested

    const root = page.locator('#--------Commissions--------')
    await expect(root).not.toHaveAttribute('data-commission-list-hydrated', 'true')

    // Exercise an unrecorded interest button and the archived expand trigger before catalog hydration resolves.
    const earlyInterestButton = page.locator('button[data-commission-interest-key]:not([disabled]):visible').first()
    await expect(earlyInterestButton).toBeVisible()
    const earlyInterestKey = await earlyInterestButton.getAttribute('data-commission-interest-key')
    expect(earlyInterestKey).toBeTruthy()
    await earlyInterestButton.click()

    await expandArchived(page)

    releaseCatalog()
    await expect(root).toHaveAttribute('data-commission-list-hydrated', 'true')
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))

    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'visible')
    const hydratedInterestButton = page.locator(`button[data-commission-interest-key="${earlyInterestKey}"]`).first()
    await expect(hydratedInterestButton).toHaveAttribute('aria-pressed', 'true')
    await expect(hydratedInterestButton).toBeDisabled()

    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
    expect(hydrationWarnings).toEqual([])
  })

  test('falls back cleanly when catalog fetch returns 404 and preserves native view navigation', async ({ page }) => {
    const pageErrors: string[] = []
    const hydrationWarnings: string[] = []
    const hydrationWarningPattern = /hydration|did not match|recoverable error|suppresshydrationwarning/i

    page.on('pageerror', error => pageErrors.push(error.message))
    page.on('console', (message) => {
      const text = message.text()
      if ((message.type() === 'error' || message.type() === 'warning') && hydrationWarningPattern.test(text))
        hydrationWarnings.push(text)
    })

    await page.route('**/catalog/home-display-catalog.*.json', route => route.fulfill({
      status: 404,
      body: 'Not Found',
    }))

    await page.goto('/')
    await expectFixtureData(page)
    const root = page.locator('#--------Commissions--------')
    await expect(root).toHaveAttribute('data-commission-list-hydrated', 'failed')

    const initialEntryCount = await page.locator('[data-commission-entry="true"]').count()
    expect(initialEntryCount).toBeGreaterThan(0)

    // Native <a href> view switch to /timeline/ must still work when catalog hydration fails.
    const timelineLink = page.locator('a[data-view-mode="timeline"]:visible').first()
    await expect(timelineLink).toBeVisible()
    await Promise.all([
      page.waitForURL(url => url.pathname === '/timeline/'),
      timelineLink.click(),
    ])
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    expect(await page.locator('[data-commission-entry="true"]').count()).toBeGreaterThan(0)

    expect(pageErrors).toEqual([])
    expect(hydrationWarnings).toEqual([])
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
    await page.evaluate(async () => {
      if ('fonts' in document) {
        await document.fonts.ready
      }
    })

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
