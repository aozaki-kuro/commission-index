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

  test('injecting lazy-ui styles on desktop preserves sidebar lg:block, hides mobile capsule lg:hidden, and styles Spotlight', async ({ page }) => {
    await page.goto('/')

    // Verify pre-injection desktop responsive display values.
    const before = await page.evaluate(() => ({
      controls: getComputedStyle(document.getElementById('home-controls')!).display,
      characterList: getComputedStyle(document.getElementById('character-list')!).display,
      mobileRoot: getComputedStyle(document.querySelector('[data-mobile-hamburger="true"]')!).display,
      lazyStylePresent: Boolean(document.head.querySelector('style[data-lazy-css="web-lazy-ui"]')),
    }))
    expect(before.controls).toBe('block')
    expect(before.characterList).toBe('block')
    expect(before.mobileRoot).toBe('none')
    expect(before.lazyStylePresent).toBe(false)

    // Open Spotlight to trigger lazy-ui stylesheet injection.
    await page.locator('#search-browse-trigger').click()
    await expect(page.locator('#search-browse-popover')).toBeVisible()

    const after = await page.evaluate(() => {
      const popover = document.getElementById('search-browse-popover')!
      const footer = popover.querySelector<HTMLElement>('[data-search-panel-footer="true"]')!
      const mobileCloseWrap = popover.querySelector<HTMLElement>('[data-browse-close="true"]')!.parentElement!
      return {
        controls: getComputedStyle(document.getElementById('home-controls')!).display,
        characterList: getComputedStyle(document.getElementById('character-list')!).display,
        mobileRoot: getComputedStyle(document.querySelector('[data-mobile-hamburger="true"]')!).display,
        spotlightFooter: getComputedStyle(footer).display,
        spotlightMobileCloseWrap: getComputedStyle(mobileCloseWrap).display,
        lazyStylePresent: Boolean(document.head.querySelector('style[data-lazy-css="web-lazy-ui"]')),
      }
    })
    expect(after.lazyStylePresent).toBe(true)
    expect(after.controls).toBe('block')
    expect(after.characterList).toBe('block')
    expect(after.mobileRoot).toBe('none')
    expect(after.spotlightFooter).toBe('flex')
    expect(after.spotlightMobileCloseWrap).toBe('none')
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

    const root = page.locator('#--------Commissions--------')
    await expect(root).not.toHaveAttribute('data-commission-list-hydrated', 'true')

    // Exercise an unrecorded interest button to trigger lazy catalog loading, then expand archived before it resolves.
    const earlyInterestButton = page.locator('button[data-commission-interest-key]:not([disabled]):visible').first()
    await expect(earlyInterestButton).toBeVisible()
    const earlyInterestKey = await earlyInterestButton.getAttribute('data-commission-interest-key')
    expect(earlyInterestKey).toBeTruthy()
    await earlyInterestButton.click()
    await catalogRequested
    await expect(root).not.toHaveAttribute('data-commission-list-hydrated', 'true')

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
    const timelineLink = page.locator('a[data-view-mode="timeline"]:visible').first()
    await expect(timelineLink).toBeVisible()
    // Hovering a sidebar trigger wakes lazy list hydration without navigating so we can verify the 404 fallback.
    await timelineLink.hover()
    await expect(root).toHaveAttribute('data-commission-list-hydrated', 'failed')

    const initialEntryCount = await page.locator('[data-commission-entry="true"]').count()
    expect(initialEntryCount).toBeGreaterThan(0)

    // Native <a href> view switch to /timeline/ must still work when catalog hydration fails.
    await Promise.all([
      page.waitForURL(url => url.pathname === '/timeline/'),
      timelineLink.click(),
    ])
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    expect(await page.locator('[data-commission-entry="true"]').count()).toBeGreaterThan(0)

    expect(pageErrors).toEqual([])
    expect(hydrationWarnings).toEqual([])
  })

  test('desktop sidebar view switch preserves shallow scroll (<=1px drift), lands deep switches at search entry, and Back restores deep position', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    const root = page.locator('#--------Commissions--------')
    const dateToggle = page.locator('[data-sidebar-view-mode-toggle="true"][data-view-mode="timeline"]')
    const charToggle = page.locator('[data-sidebar-view-mode-toggle="true"][data-view-mode="character"]')
    const searchRoot = page.locator('#commission-search')
    // Hovering the sidebar toggle wakes both DesktopSidebarNavIsland and lazy list hydration.
    await dateToggle.hover()
    await expect(page.locator('#home-controls')).toHaveAttribute('data-sidebar-nav-ready', 'true')
    await expect(root).toHaveAttribute('data-commission-list-hydrated', 'true')

    // 1. Shallow scroll (shared chrome + list top still visible): switching Character <-> Date has <= 1px drift.
    const shallowY = await page.evaluate(() => {
      const listTop = document.getElementById('--------Commissions--------')!.getBoundingClientRect().top + window.scrollY
      return Math.max(80, Math.round(listTop - 160))
    })
    await page.evaluate(y => window.scrollTo(0, y), shallowY)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    const searchTopBeforeShallow = (await searchRoot.boundingBox())!.y
    const scrollBeforeShallow = await page.evaluate(() => window.scrollY)

    await dateToggle.click()
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeShallow)).toBeLessThanOrEqual(1)
    expect(Math.abs((await searchRoot.boundingBox())!.y - searchTopBeforeShallow)).toBeLessThanOrEqual(1)

    await charToggle.click()
    await expect(characterPanel(page)).toBeVisible()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeShallow)).toBeLessThanOrEqual(1)
    expect(Math.abs((await searchRoot.boundingBox())!.y - searchTopBeforeShallow)).toBeLessThanOrEqual(1)

    // 2. Deep scroll (well past list start): switching to Date lands cleanly at #commission-search entry (~24px top gap), NOT y = 0.
    const deepY = await page.evaluate(() => Math.min(2200, Math.max(1200, Math.round(document.documentElement.scrollHeight * 0.4))))
    await page.evaluate(y => window.scrollTo(0, y), deepY)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    const scrollBeforeDeep = await page.evaluate(() => window.scrollY)
    expect(scrollBeforeDeep).toBeGreaterThan(800)

    await dateToggle.click()
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    const searchBoxAfterDeep = (await searchRoot.boundingBox())!
    const scrollAfterDeep = await page.evaluate(() => window.scrollY)
    expect(scrollAfterDeep).toBeGreaterThan(0)
    expect(searchBoxAfterDeep.y).toBeGreaterThanOrEqual(16)
    expect(searchBoxAfterDeep.y).toBeLessThanOrEqual(36)

    // 3. Browser Back restores the deep Character reading position via per-entry history snapshot.
    await page.goBack()
    await expect(characterPanel(page)).toBeVisible()
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeDeep)).toBeLessThanOrEqual(40)
  })

  test('pre-hydration desktop sidebar click (delayed island JS) lands deep switch at search entry and reload ignores stale view-switch intent', async ({ page }) => {
    // Block DesktopSidebarNavIsland JS on the initial route so the click exercises the SSR inline script.
    let blockSidebarJs = true
    await page.route('**/*DesktopSidebarNavIsland*', route =>
      blockSidebarJs
        ? route.abort()
        : route.continue())

    await page.goto('/')
    await expectFixtureData(page)
    await expect(page.locator('#home-controls')).not.toHaveAttribute('data-sidebar-nav-ready', 'true')

    const deepY = await page.evaluate(() => Math.min(2200, Math.max(1200, Math.round(document.documentElement.scrollHeight * 0.4))))
    await page.evaluate(y => window.scrollTo(0, y), deepY)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))

    blockSidebarJs = false
    const dateToggle = page.locator('#home-controls a[data-sidebar-view-mode-toggle="true"][data-view-mode="timeline"]')
    await Promise.all([
      page.waitForURL(url => url.pathname === '/timeline/'),
      dateToggle.click(),
    ])
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))

    const searchBox = (await page.locator('#commission-search').boundingBox())!
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    expect(searchBox.y).toBeGreaterThanOrEqual(16)
    expect(searchBox.y).toBeLessThanOrEqual(36)

    // Inject a stale view-switch intent targeting /timeline/ at y=0, then reload from deep scroll:
    // Reload Tier 3 must win and clean up the stale intent without jumping to y=0.
    await page.evaluate(y => window.scrollTo(0, y), deepY)
    await page.evaluate(() => {
      window.sessionStorage.setItem('home:view-switch-scroll-intent', JSON.stringify({
        pathname: window.location.pathname,
        search: window.location.search,
        mode: 'preserve',
        y: 120,
        createdAt: Date.now(),
      }))
    })
    const scrollBeforeReload = await page.evaluate(() => window.scrollY)
    expect(scrollBeforeReload).toBeGreaterThan(800)

    await page.reload()
    await expectFixtureData(page)
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeReload)).toBeLessThanOrEqual(40)
    expect(await page.evaluate(() => window.sessionStorage.getItem('home:view-switch-scroll-intent'))).toBeNull()
  })

  test('preserves ?q= on pre-hydration desktop sidebar click even when sessionStorage.setItem throws', async ({ page }) => {
    let blockSidebarJs = true
    await page.route('**/*DesktopSidebarNavIsland*', route =>
      blockSidebarJs
        ? route.abort()
        : route.continue())

    await page.addInitScript(() => {
      const origSetItem = Storage.prototype.setItem
      Storage.prototype.setItem = function setItem(this: Storage, key: string, value: string) {
        if (this === window.sessionStorage) {
          throw new DOMException('Blocked', 'SecurityError')
        }
        return origSetItem.call(this, key, value)
      }
    })

    await page.goto('/?q=test')
    await expectFixtureData(page)
    await expect(page.locator('#home-controls')).not.toHaveAttribute('data-sidebar-nav-ready', 'true')

    blockSidebarJs = false
    const dateToggle = page.locator('#home-controls a[data-sidebar-view-mode-toggle="true"][data-view-mode="timeline"]')
    await Promise.all([
      page.waitForURL(url => url.pathname === '/timeline/' && url.search === '?q=test'),
      dateToggle.click(),
    ])
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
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

  test('mobile inline tabs switch Character <-> Date with <=1px viewport drift, and hamburger switch closes menu and lands at search entry when deep', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    const root = page.locator('#--------Commissions--------')
    const tabsWrap = page.locator('[data-mobile-view-tabs="true"]')
    const dateTab = tabsWrap.locator('[data-view-mode="timeline"]')
    const charTab = tabsWrap.locator('[data-view-mode="character"]')
    const searchRoot = page.locator('#commission-search')
    // Focusing a tab wakes both MobileViewModeTabsIsland and lazy list hydration without navigating.
    await dateTab.focus()
    await expect(page.locator('[data-mobile-view-tabs="true"] astro-island')).not.toHaveAttribute('ssr')
    await expect(root).toHaveAttribute('data-commission-list-hydrated', 'true')

    // 1. Scroll so the inline tabs sit near the upper third of the viewport, then toggle Date <-> Chara.
    const tabsScrollY = await page.evaluate(() => {
      const tabs = document.querySelector<HTMLElement>('[data-mobile-view-tabs="true"]')!
      return Math.max(120, Math.round(tabs.getBoundingClientRect().top + window.scrollY - 120))
    })
    await page.evaluate(y => window.scrollTo(0, y), tabsScrollY)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    const tabsTopBefore = (await tabsWrap.boundingBox())!.y
    const scrollBefore = await page.evaluate(() => window.scrollY)
    expect(scrollBefore).toBeGreaterThan(100)

    await dateTab.click()
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThanOrEqual(1)
    expect(Math.abs((await tabsWrap.boundingBox())!.y - tabsTopBefore)).toBeLessThanOrEqual(1)

    await charTab.click()
    await expect(characterPanel(page)).toBeVisible()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThanOrEqual(1)
    expect(Math.abs((await tabsWrap.boundingBox())!.y - tabsTopBefore)).toBeLessThanOrEqual(1)

    // 2. Deep scroll -> open floating hamburger menu -> tap By Date: menu closes, scroll unlocks, lands cleanly at search entry.
    await page.evaluate(() => window.scrollTo(0, Math.min(2000, Math.max(1200, Math.round(document.documentElement.scrollHeight * 0.4)))))
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    // Reveal floating capsule via brief upward scroll if auto-hidden.
    await page.evaluate(() => window.scrollBy(0, -40))
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))

    const hamburgerRoot = page.locator('[data-mobile-hamburger="true"]')
    const hamburgerToggle = page.locator('[data-mobile-hamburger-toggle="true"]')
    await hamburgerToggle.click()
    await expect(hamburgerRoot).toHaveAttribute('data-mobile-hamburger-open', 'true')

    const menuDateLink = page.locator('[data-mobile-hamburger-view-mode-toggle="true"][data-view-mode="timeline"]')
    await menuDateLink.click()

    await expect(hamburgerRoot).toHaveAttribute('data-mobile-hamburger-open', 'false')
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    const searchBoxAfterMenuSwitch = (await searchRoot.boundingBox())!
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    expect(searchBoxAfterMenuSwitch.y).toBeGreaterThanOrEqual(16)
    expect(searchBoxAfterMenuSwitch.y).toBeLessThanOrEqual(36)
  })

  test('pre-hydration mobile inline tab click (404 catalog fallback) preserves scroll pre-paint without jumping to top', async ({ page }) => {
    await page.route('**/catalog/home-display-catalog.*.json', route => route.fulfill({
      status: 404,
      body: 'Not Found',
    }))

    await page.goto('/')
    await expectFixtureData(page)
    const tabsWrap = page.locator('[data-mobile-view-tabs="true"]')
    const dateTab = tabsWrap.locator('[data-view-mode="timeline"]')
    // Focusing the tab wakes lazy list hydration without navigating so we can verify the 404 fallback.
    await dateTab.focus()
    await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'failed')

    const tabsScrollY = await page.evaluate(() => {
      const tabs = document.querySelector<HTMLElement>('[data-mobile-view-tabs="true"]')!
      return Math.max(120, Math.round(tabs.getBoundingClientRect().top + window.scrollY - 120))
    })
    await page.evaluate(y => window.scrollTo(0, y), tabsScrollY)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    const scrollBefore = await page.evaluate(() => window.scrollY)
    expect(scrollBefore).toBeGreaterThan(100)

    await Promise.all([
      page.waitForURL(url => url.pathname === '/timeline/'),
      dateTab.click(),
    ])
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThanOrEqual(4)
  })
})

test.describe('non-modal frosted age gate', () => {
  test('locks artwork and adult links by default, nudges bar on plate click, unlocks with 0 CLS, and preloads on confirmed reload', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: 'light',
      locale: 'en-US',
    })
    const page = await context.newPage()
    const unexpectedRequests: string[] = []
    const lockedArtworkRequests: string[] = []
    let confirmed = false

    page.on('request', (request) => {
      const url = request.url()
      if (/SearchSpotlightIsland|home-display-catalog/i.test(url)) {
        unexpectedRequests.push(url)
      }
      if (!confirmed && /\/_astro\/.+\.webp(?:\?|$)/i.test(url)) {
        lockedArtworkRequests.push(url)
      }
    })

    try {
      await page.addInitScript(() => {
        const win = window as unknown as { __clsScore: number }
        win.__clsScore = 0
        if (typeof PerformanceObserver === 'function') {
          try {
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries() as Array<PerformanceEntry & { value?: number, hadRecentInput?: boolean }>) {
                if (!entry.hadRecentInput && typeof entry.value === 'number') {
                  win.__clsScore += entry.value
                }
              }
            }).observe({ type: 'layout-shift', buffered: true })
          }
          catch {
            // Ignore unsupported entry type.
          }
        }
      })

      await page.goto('/')
      const bar = page.locator('[data-age-gate-bar="true"]')
      const confirmBtn = page.locator('[data-age-gate-confirm]')
      const firstVeil = page.locator('[data-commission-veil="true"]').first()

      await expect(bar).toBeVisible()
      if (await firstVeil.count() > 0) {
        await expect(firstVeil).toBeVisible()
      }
      expect(lockedArtworkRequests).toEqual([])
      expect(unexpectedRequests).toEqual([])

      // Verify default-locked DOM isolation: no raw <img src> or external link href before confirm.
      const lockedState = await page.evaluate(() => {
        const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('[data-commission-image="true"] img'))
        const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[data-locked-href]'))
        return {
          ageConfirmed: document.documentElement.dataset.ageConfirmed ?? null,
          imgsWithSrc: imgs.filter(img => img.hasAttribute('src') || img.hasAttribute('srcset')).length,
          linksWithHref: links.filter(link => link.hasAttribute('href')).length,
          staticPreloads: document.querySelectorAll('link[rel="preload"][as="image"]').length,
        }
      })
      expect(lockedState.ageConfirmed).toBeNull()
      expect(lockedState.imgsWithSrc).toBe(0)
      expect(lockedState.linksWithHref).toBe(0)
      expect(lockedState.staticPreloads).toBe(0)

      // Clicking a frosted plate shows the CTA nudge ring without stealing keyboard focus, and
      // repeat programmatic/pointer clicks cleanly restart `age-gate-cta-ring` in Chromium.
      if (await firstVeil.count() > 0) {
        await firstVeil.click()
        const firstClickState = await page.evaluate(() => {
          const dock = document.querySelector<HTMLElement>('[data-age-gate-bar="true"]')
          const btn = document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')
          return {
            nudge: dock?.dataset.nudge ?? null,
            activeIsConfirm: document.activeElement === btn,
            confirmFocusVisible: btn?.matches(':focus-visible') ?? false,
            ageConfirmed: document.documentElement.dataset.ageConfirmed ?? null,
          }
        })
        expect(firstClickState.nudge).toBe('true')
        expect(firstClickState.activeIsConfirm).toBe(false)
        expect(firstClickState.confirmFocusVisible).toBe(false)
        expect(firstClickState.ageConfirmed).toBeNull()

        // Programmatic repeat click after 450ms (no Playwright mouse hit-test) must restart the ring.
        await page.waitForTimeout(450)
        await page.evaluate(() => {
          document.querySelector<HTMLElement>('[data-commission-veil="true"]')?.click()
        })
        await page.waitForTimeout(50)
        const restartTime = await page.evaluate(() => {
          const btn = document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')
          const ring = btn?.getAnimations({ subtree: true }).find(
            animation => (animation as CSSAnimation).animationName === 'age-gate-cta-ring',
          )
          return typeof ring?.currentTime === 'number'
            ? ring.currentTime
            : null
        })
        expect(restartTime).not.toBeNull()
        expect(restartTime!).toBeLessThan(200)
      }

      // Clicking Confirm unlocks in-place with 0 CLS and promotes images & external links.
      confirmed = true
      await confirmBtn.click()
      await expect(bar).toBeHidden()

      const unlockedState = await page.evaluate(() => {
        const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('[data-commission-image="true"] img'))
        const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[data-locked-href]'))
        const win = window as unknown as { __clsScore: number }
        return {
          ageConfirmed: document.documentElement.dataset.ageConfirmed ?? null,
          ageGateOpen: document.documentElement.dataset.ageGateOpen ?? null,
          imgsTotal: imgs.length,
          imgsWithSrc: imgs.filter(img => Boolean(img.getAttribute('src'))).length,
          linksTotal: links.length,
          linksWithHref: links.filter(link => Boolean(link.getAttribute('href'))).length,
          clsScore: win.__clsScore,
        }
      })
      expect(unlockedState.ageConfirmed).toBe('true')
      expect(unlockedState.ageGateOpen).toBe('false')
      expect(unlockedState.imgsWithSrc).toBe(unlockedState.imgsTotal)
      expect(unlockedState.linksWithHref).toBe(unlockedState.linksTotal)
      expect(unlockedState.clsScore).toBeLessThanOrEqual(0.001)

      // Confirmed reload: bar & veils stay `display: none` from Frame 0 (0 CLS) and head-start
      // injects the hero preload link when artworks are present.
      await page.reload()
      const reloadState = await page.evaluate(() => {
        const win = window as unknown as { __clsScore: number }
        const barAnchor = document.querySelector<HTMLElement>('[data-age-gate-bar-anchor="true"]')
        const imgsCount = document.querySelectorAll('[data-commission-image="true"] img').length
        return {
          ageConfirmedInitial: document.documentElement.dataset.ageConfirmedInitial ?? null,
          barDisplay: barAnchor
            ? getComputedStyle(barAnchor).display
            : null,
          preloadCount: document.querySelectorAll('link[rel="preload"][as="image"]').length,
          imgsCount,
          clsScore: win.__clsScore,
        }
      })
      expect(reloadState.ageConfirmedInitial).toBe('true')
      expect(reloadState.barDisplay).toBe('none')
      if (reloadState.imgsCount > 0) {
        expect(reloadState.preloadCount).toBe(1)
      }
      expect(reloadState.clsScore).toBeLessThanOrEqual(0.001)
      expect(unexpectedRequests).toEqual([])
    }
    finally {
      await context.close()
    }
  })
})
