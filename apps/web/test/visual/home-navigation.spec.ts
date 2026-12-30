import type { Locator, Page } from '@playwright/test'
import { Buffer } from 'node:buffer'
import http from 'node:http'
import { expect, test } from '@playwright/test'
import { expectFixtureData } from './fixtureGuard'

// Characterization spec: pins Afterlight navigation, 60px spine, bare mobile corners,
// borderless directory, hash/archived/restore flows, and default-locked 18+ AgeGate.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (location.origin === 'null')
      return
    localStorage.setItem('hasConfirmedAge', String(Date.now()))
  })
})

const publicId = (n: number) => `${n.toString(16).padStart(4, '0')}0000-0000-4000-8000-${String(n).padStart(12, '0')}`

const ARCHIVED_FIXTURE_SECTION_IDS: Record<string, string> = {
  'Orion Vale': 'orion-vale',
}

async function sectionId(page: Page, displayName: string) {
  const dirLink = page
    .locator('#dir-names-character a[data-dir-section-id]')
    .filter({ hasText: displayName })
    .first()
  if (await dirLink.count() > 0) {
    const href = await dirLink.getAttribute('href')
    expect(href, `directory link for ${displayName}`).toMatch(/^#/)
    return (href as string).slice(1)
  }
  const fallback = ARCHIVED_FIXTURE_SECTION_IDS[displayName]
  expect(fallback, `sectionId for ${displayName}`).toBeTruthy()
  return fallback!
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

test.describe('desktop book spine, gallery geometry, and deep links', () => {
  test.use({
    viewport: { width: 1280, height: 800 },
  })

  test('renders 60px left spine, 640px plates with 128px stagger, zero first-screen duplication, and popover updates', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)

    const metrics = await page.evaluate(() => {
      const spine = document.getElementById('home-controls')!
      const spineBox = spine.getBoundingClientRect()
      const spineItems = Array.from(spine.querySelectorAll<HTMLElement>('a, button')).map(el => ({
        tag: el.tagName,
        width: Math.round(el.getBoundingClientRect().width),
        fontSize: Number.parseFloat(getComputedStyle(el).fontSize),
      }))
      const spineCountStyle = getComputedStyle(document.getElementById('spine-count')!)
      const cornerLeftDisplay = getComputedStyle(document.getElementById('corner-left')!).display
      const mobileTopLangDisplay = getComputedStyle(document.getElementById('mobile-top-lang')!).display
      const dirModesDisplay = getComputedStyle(document.querySelector('#directory .dir-modes')!).display
      const hasDirTools = document.querySelector('#directory .dir-tools') !== null
      const leadPlate = document.querySelector<HTMLElement>('#opening-plate .exhibit-plate')
      const openingPlateInnerIds = document.querySelectorAll('#opening-plate [id]').length
      const allDomIds = Array.from(document.querySelectorAll('[id]')).map(el => el.id)
      const duplicateDomIdCount = allDomIds.length - new Set(allDomIds).size
      const leftPlate = document.querySelector<HTMLElement>('#--------Commissions-------- .exhibit-plate[data-side="left"]')!
      const rightPlate = document.querySelector<HTMLElement>('#--------Commissions-------- .exhibit-plate[data-side="right"]')!
      const textParts: string[] = []
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      let currentNode = walker.nextNode()
      while (currentNode) {
        const parentTag = currentNode.parentElement?.tagName
        if (parentTag !== 'SCRIPT' && parentTag !== 'STYLE') {
          textParts.push(currentNode.textContent ?? '')
        }
        currentNode = walker.nextNode()
      }
      const text = textParts.join(' ')

      return {
        spineWidth: Math.round(spineBox.width),
        spineItems,
        spineCountOrientation: spineCountStyle.textOrientation,
        cornerLeftDisplay,
        mobileTopLangDisplay,
        dirModesDisplay,
        hasDirTools,
        leadWidth: leadPlate
          ? Math.round(leadPlate.getBoundingClientRect().width)
          : null,
        openingPlateInnerIds,
        duplicateDomIdCount,
        leftWidth: Math.round(leftPlate.getBoundingClientRect().width),
        rightWidth: Math.round(rightPlate.getBoundingClientRect().width),
        staggerDelta: Math.round(rightPlate.getBoundingClientRect().left - leftPlate.getBoundingClientRect().left),
        h1Count: document.querySelectorAll('h1').length,
        hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
        hasMiddleDot: /[·･・]/.test(text),
        hasArrowGlyph: text.includes('↗'),
      }
    })

    expect(metrics.spineWidth).toBe(60)
    expect(metrics.spineItems.length).toBe(4)
    for (const item of metrics.spineItems) {
      // `border-right: 1px` on the 60px border-box spine yields 59px content width for `width: 100%` items.
      expect(item.width).toBeGreaterThanOrEqual(59)
      expect(item.width).toBeLessThanOrEqual(60)
      expect(item.fontSize).toBeGreaterThanOrEqual(13)
    }
    expect(metrics.spineCountOrientation).toBe('upright')
    expect(metrics.cornerLeftDisplay).toBe('none')
    expect(metrics.mobileTopLangDisplay).toBe('none')
    expect(metrics.dirModesDisplay).toBe('none')
    expect(metrics.hasDirTools).toBe(false)
    if (metrics.leadWidth !== null) {
      expect(metrics.leadWidth).toBe(640)
    }
    expect(metrics.openingPlateInnerIds).toBe(0)
    expect(metrics.duplicateDomIdCount).toBe(0)
    expect(metrics.leftWidth).toBe(640)
    expect(metrics.rightWidth).toBe(640)
    expect(metrics.staggerDelta).toBe(128)
    expect(metrics.h1Count).toBe(1)
    expect(metrics.hasHorizontalOverflow).toBe(false)
    expect(metrics.hasMiddleDot).toBe(false)
    expect(metrics.hasArrowGlyph).toBe(false)

    // Spine active link carries aria-current="page".
    await expect(page.locator('#spine-char')).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('#spine-date')).not.toHaveAttribute('aria-current', 'page')

    // Native Recent updates [popover="auto"] opens cleanly with pure paper border and zero drop shadow.
    const updatesPop = page.locator('#updates-pop')
    await page.locator('#open-recent-btn').click()
    await expect(updatesPop).toBeVisible()
    const popStyle = await updatesPop.evaluate((el) => {
      const cs = getComputedStyle(el)
      return {
        borderRadius: cs.borderRadius,
        boxShadow: cs.boxShadow,
      }
    })
    expect(popStyle.borderRadius).toBe('0px')
    expect(popStyle.boxShadow).toBe('none')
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

  test('short and legacy UUID deep links to an archived entry lazy-load archived sections and land on it', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    // Verify archived sections are omitted from initial collapsed SSR HTML.
    await expect(characterPanel(page).locator('[data-archived-sections-container="true"] [data-character-section="true"]')).toHaveCount(0)

    const shortHash = await entryHash(page, 'Orion Vale', 302)
    const legacyHash = await legacyEntryHash(page, 'Orion Vale', 302)

    for (const targetHash of [shortHash, legacyHash]) {
      await gotoFreshDocument(page, `/${targetHash}`)
      await expectFixtureData(page)
      await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'visible')
      await expectNearTop(characterPanel(page).locator(shortHash))
    }
  })

  test('directory toggles Archived inline without scrolling, lazy-loads archived character on click, and collapses cleanly', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)

    await page.locator('#dir-names-character a[data-dir-section-id]').filter({ hasText: '枫霜 Kaede' }).first().click()
    await expectNearTop(page.locator('h2').filter({ hasText: '枫霜 Kaede' }).first())

    await page.evaluate(() => window.scrollTo(0, 0))
    // Archived toggle sits inline at the end of `#dir-names-character` (single-row editorial directory).
    const archivedToggle = page.locator('#dir-names-character button[data-toggle-archived-dir="true"]')
    const archivedList = page.locator('#dir-archived-list')
    await expect(archivedToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(archivedList).toBeHidden()

    // Clicking Archived expands inline in-place with zero scroll jump and zero focus steal.
    await archivedToggle.click()
    await expect(archivedToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(archivedList).toBeVisible()
    expect(await page.evaluate(() => window.scrollY)).toBe(0)

    // Clicking a specific archived character lazy-loads archived sections and lands directly on that character room.
    const orionLink = archivedList.locator('a[data-archived-directory-char-link="true"]', { hasText: 'Orion Vale' })
    await expect(orionLink).toBeVisible()
    await orionLink.click()

    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'visible')
    const archivedDetails = page.locator('#archived-sec')
    await expect(archivedDetails).toHaveAttribute('open', '')
    const orionHeading = page.locator('h2').filter({ hasText: 'Orion Vale' }).first()
    await expectNearTop(orionHeading)

    // Clicking the bottom `.archived-tail` button collapses and unmounts archived sections cleanly,
    // bringing `#archived-sec` back into view and returning focus to `<summary>`.
    const tailBtn = page.locator('#archived-sec [data-collapse-archived-tail="true"]')
    await expect(tailBtn).toBeVisible()
    await tailBtn.click()
    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'hidden')
    await expect(characterPanel(page).locator('[data-archived-sections-container="true"] [data-character-section="true"]')).toHaveCount(0)
    await expect(archivedDetails.locator('> summary')).toBeFocused()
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

    // Click expand while catalog fetch is still in flight; it queues expansion until catalog hydration commits.
    await characterPanel(page).locator('[data-load-archived-characters="true"]').click()
    await expect(root).toHaveAttribute('data-archived-pending-expand', 'true')

    releaseCatalog()
    await expect(root).toHaveAttribute('data-commission-list-hydrated', 'true')
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))

    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'visible')
    await expect(characterPanel(page).locator('[data-archived-sections-container="true"] [data-character-section="true"]').first()).toBeVisible()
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
    const timelineLink = page.locator('#spine-date')
    await expect(timelineLink).toBeVisible()
    // Hovering a spine trigger wakes lazy list hydration without navigating so we can verify the 404 fallback.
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

  test('desktop spine view switch preserves shallow scroll (<=1px drift), lands deep switches at listing entry, and Back restores deep position', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    const root = page.locator('#--------Commissions--------')
    const dateToggle = page.locator('#spine-date')
    const charToggle = page.locator('#spine-char')

    // Hovering the spine toggle wakes lazy list hydration cleanly.
    await dateToggle.hover()
    await expect(root).toHaveAttribute('data-commission-list-hydrated', 'true')

    // 1. Shallow scroll (list top still visible): switching Character <-> Date has <= 1px drift.
    const shallowY = await page.evaluate(() => {
      const listTop = document.getElementById('--------Commissions--------')!.getBoundingClientRect().top + window.scrollY
      return Math.max(40, Math.round(listTop - 160))
    })
    await page.evaluate(y => window.scrollTo(0, y), shallowY)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    const scrollBeforeShallow = await page.evaluate(() => window.scrollY)

    await dateToggle.click()
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    await expect(dateToggle).toHaveAttribute('aria-current', 'page')
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeShallow)).toBeLessThanOrEqual(1)

    await charToggle.click()
    await expect(characterPanel(page)).toBeVisible()
    await expect(charToggle).toHaveAttribute('aria-current', 'page')
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeShallow)).toBeLessThanOrEqual(1)

    // 2. Deep scroll (well past list start): switching to Date lands cleanly at listing entry (~24px top gap).
    const deepY = await page.evaluate(() => Math.min(2000, Math.max(900, Math.round(document.documentElement.scrollHeight * 0.5))))
    await page.evaluate(y => window.scrollTo(0, y), deepY)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    const scrollBeforeDeep = await page.evaluate(() => window.scrollY)
    expect(scrollBeforeDeep).toBeGreaterThan(600)

    await dateToggle.click()
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    const listBoxAfterDeep = (await root.boundingBox())!
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    expect(listBoxAfterDeep.y).toBeGreaterThanOrEqual(16)
    expect(listBoxAfterDeep.y).toBeLessThanOrEqual(36)

    // 3. Browser Back restores the deep Character reading position via per-entry history snapshot.
    await page.goBack()
    await expect(characterPanel(page)).toBeVisible()
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeDeep)).toBeLessThanOrEqual(40)
  })
})

test.describe('mobile bare corners, directory, and restore', () => {
  test.use({
    viewport: { width: 390, height: 844 },
  })

  test('mobile corners stay bare at top, gain paper wash past 12px, hide downward past 72px, restore upward, and toggle theme', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)

    const cornerLeft = page.locator('#corner-left')
    const cornerRight = page.locator('#corner-right')
    // Top-left Index stays hidden on Screen 1 while #directory is on-screen; Find + theme stay visible.
    await expect(cornerLeft).toHaveClass(/is-directory-visible/)
    await expect(cornerRight).toBeVisible()
    await expect(cornerRight).not.toHaveClass(/is-scrolled/)
    await expect(cornerRight).not.toHaveClass(/is-scroll-hidden/)

    // Scroll to 40px: frosted wash activates while still visible.
    await page.evaluate(() => window.scrollTo(0, 40))
    await expect(cornerRight).toHaveClass(/is-scrolled/)
    await expect(cornerRight).not.toHaveClass(/is-scroll-hidden/)

    // Scroll down past #directory: corners hide cleanly on downward scroll.
    await page.evaluate(() => window.scrollTo(0, 950))
    await expect(cornerLeft).toHaveClass(/is-scroll-hidden/)
    await expect(cornerRight).toHaveClass(/is-scroll-hidden/)

    // Upward scroll deep in gallery restores BOTH Index and Find + theme immediately.
    await page.evaluate(() => window.scrollTo(0, 880))
    await expect(cornerLeft).not.toHaveClass(/is-directory-visible/)
    await expect(cornerLeft).not.toHaveClass(/is-scroll-hidden/)
    await expect(cornerRight).not.toHaveClass(/is-scroll-hidden/)
    await expect(cornerLeft).toBeVisible()

    // Theme toggle persists `'afterlight-theme'` and updates `data-theme`.
    await page.locator('#theme-corner-btn').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect(await page.evaluate(() => localStorage.getItem('afterlight-theme'))).toBe('dark')
  })

  test('timeline deep link lands on the timeline copy', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    const hash = await entryHash(page, 'Lumi Verde', 101)
    const timelineCopy = page.locator('[data-commission-view-panel="timeline"]').locator(hash)

    await gotoFreshDocument(page, `/?view=timeline${hash}`)
    await expectFixtureData(page)
    await expectNearTop(timelineCopy)

    const legacyHash = await legacyEntryHash(page, 'Lumi Verde', 101)
    await gotoFreshDocument(page, `/?view=timeline${legacyHash}`)
    await expectFixtureData(page)
    await expectNearTop(timelineCopy)
  })

  test('reload restores expanded archived position when inside archived, and resets collapsed when scrolled back to top', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    const hash = await entryHash(page, 'Orion Vale', 301)
    await expandArchived(page)

    // Mobile archived plate width must match active plate width (370px, never double-padded 330px).
    const plateWidths = await page.evaluate(() => {
      const activeArt = document.querySelector<HTMLElement>('#--------Commissions-------- .room-section:not([data-character-status="archived"]) .art-surface')
      const archivedArt = document.querySelector<HTMLElement>('[data-archived-sections-container="true"] .art-surface')
      return {
        active: activeArt
          ? Math.round(activeArt.getBoundingClientRect().width)
          : 0,
        archived: archivedArt
          ? Math.round(archivedArt.getBoundingClientRect().width)
          : 0,
      }
    })
    expect(plateWidths.active).toBe(370)
    expect(plateWidths.archived).toBe(370)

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

    // Scroll back up to top (outside archived, focus not in archived) and reload -> archived resets collapsed.
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement)
        document.activeElement.blur()
      window.scrollTo(0, 0)
    })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    await page.reload()
    await expectFixtureData(page)
    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'hidden')
    await expect(page.locator('#archived-sec')).not.toHaveAttribute('open', '')
    await expect(characterPanel(page).locator('[data-archived-sections-container="true"] [data-character-section="true"]')).toHaveCount(0)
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

  test('mobile borderless directory mode links switch Character <-> Date with <=1px drift', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    const root = page.locator('#--------Commissions--------')
    const dirModes = page.locator('#directory .dir-modes')
    const dateLink = dirModes.locator('a[data-view-mode="timeline"]')
    const charLink = dirModes.locator('a[data-view-mode="character"]')

    // Focusing the link wakes lazy list hydration without navigating.
    await dateLink.focus()
    await expect(root).toHaveAttribute('data-commission-list-hydrated', 'true')

    const dirScrollY = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.dir-modes')!
      return Math.max(120, Math.round(el.getBoundingClientRect().top + window.scrollY - 120))
    })
    await page.evaluate(y => window.scrollTo(0, y), dirScrollY)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    const topBefore = (await dirModes.boundingBox())!.y
    const scrollBefore = await page.evaluate(() => window.scrollY)
    expect(scrollBefore).toBeGreaterThan(100)

    await dateLink.click()
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    await expect(dateLink).toHaveAttribute('aria-current', 'page')
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThanOrEqual(1)
    expect(Math.abs((await dirModes.boundingBox())!.y - topBefore)).toBeLessThanOrEqual(1)

    await charLink.click()
    await expect(characterPanel(page)).toBeVisible()
    await expect(charLink).toHaveAttribute('aria-current', 'page')
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThanOrEqual(1)
    expect(Math.abs((await dirModes.boundingBox())!.y - topBefore)).toBeLessThanOrEqual(1)
  })

  test('narrow 320px viewport with 20px root font-size keeps 0px floor/Room 1 shift on view toggle and inert inactive strip', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 })
    await page.goto('/')
    await expectFixtureData(page)
    await page.addStyleTag({ content: 'html { font-size: 20px !important; }' })

    const root = page.locator('#--------Commissions--------')
    const dirModes = page.locator('#directory .dir-modes')
    const dateLink = dirModes.locator('a[data-view-mode="timeline"]')
    const charLink = dirModes.locator('a[data-view-mode="character"]')

    await dateLink.focus()
    await expect(root).toHaveAttribute('data-commission-list-hydrated', 'true')
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))

    const measureState = () => page.evaluate(() => {
      const floor = document.querySelector<HTMLElement>('#directory .dir-floor')!
      const roomTitle = document.querySelector<HTMLElement>('[data-commission-view-panel][data-commission-view-active="true"] .room-title')!
      const charStrip = document.getElementById('dir-names-character')!
      const timelineStrip = document.getElementById('dir-names-timeline')!
      const charStyle = getComputedStyle(charStrip)
      const timelineStyle = getComputedStyle(timelineStrip)
      return {
        floorTop: floor.getBoundingClientRect().top,
        roomTop: roomTitle.getBoundingClientRect().top,
        charInactive: charStrip.dataset.dirStripInactive === 'true',
        charAriaHidden: charStrip.getAttribute('aria-hidden'),
        charInert: charStrip.inert || charStrip.hasAttribute('inert'),
        charDisplay: charStyle.display,
        charVisibility: charStyle.visibility,
        charPointerEvents: charStyle.pointerEvents,
        timelineInactive: timelineStrip.dataset.dirStripInactive === 'true',
        timelineAriaHidden: timelineStrip.getAttribute('aria-hidden'),
        timelineInert: timelineStrip.inert || timelineStrip.hasAttribute('inert'),
        timelineDisplay: timelineStyle.display,
        timelineVisibility: timelineStyle.visibility,
        timelinePointerEvents: timelineStyle.pointerEvents,
      }
    })

    const initial = await measureState()
    expect(initial.charInactive).toBe(false)
    expect(initial.charAriaHidden).toBeNull()
    expect(initial.charInert).toBe(false)
    expect(initial.charDisplay).not.toBe('none')
    expect(initial.charVisibility).toBe('visible')
    expect(initial.timelineInactive).toBe(true)
    expect(initial.timelineAriaHidden).toBe('true')
    expect(initial.timelineInert).toBe(true)
    expect(initial.timelineDisplay).not.toBe('none')
    expect(initial.timelineVisibility).toBe('hidden')
    expect(initial.timelinePointerEvents).toBe('none')

    const waitForPanelSettle = () => page.evaluate(async () => {
      const panel = document.querySelector<HTMLElement>('[data-commission-view-panel][data-commission-view-active="true"]')
      if (panel && typeof panel.getAnimations === 'function') {
        await Promise.allSettled(panel.getAnimations().map(anim => anim.finished))
      }
      await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)))
    })

    await dateLink.click()
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    await waitForPanelSettle()

    const onTimeline = await measureState()
    expect(Math.abs(onTimeline.floorTop - initial.floorTop)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(onTimeline.roomTop - initial.roomTop)).toBeLessThanOrEqual(0.5)
    expect(onTimeline.charInactive).toBe(true)
    expect(onTimeline.charAriaHidden).toBe('true')
    expect(onTimeline.charInert).toBe(true)
    expect(onTimeline.charDisplay).not.toBe('none')
    expect(onTimeline.charVisibility).toBe('hidden')
    expect(onTimeline.charPointerEvents).toBe('none')
    expect(onTimeline.timelineInactive).toBe(false)
    expect(onTimeline.timelineAriaHidden).toBeNull()
    expect(onTimeline.timelineInert).toBe(false)
    expect(onTimeline.timelineDisplay).not.toBe('none')
    expect(onTimeline.timelineVisibility).toBe('visible')

    // Tabbing from `By date` must skip the inert `#dir-names-character` strip and land on `#dir-names-timeline`.
    await dateLink.focus()
    await page.keyboard.press('Tab')
    const focusedParentId = await page.evaluate(() => document.activeElement?.closest('[data-directory-names]')?.id ?? null)
    expect(focusedParentId).toBe('dir-names-timeline')

    await charLink.click()
    await expect(characterPanel(page)).toBeVisible()
    await waitForPanelSettle()

    const backOnCharacter = await measureState()
    expect(Math.abs(backOnCharacter.floorTop - initial.floorTop)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(backOnCharacter.roomTop - initial.roomTop)).toBeLessThanOrEqual(0.5)
    expect(backOnCharacter.timelineInactive).toBe(true)
    expect(backOnCharacter.timelineAriaHidden).toBe('true')
    expect(backOnCharacter.timelineInert).toBe(true)
    expect(backOnCharacter.timelineDisplay).not.toBe('none')
    expect(backOnCharacter.timelineVisibility).toBe('hidden')
    expect(backOnCharacter.timelinePointerEvents).toBe('none')
  })

  test('mobile top-left language strip, optical right-flush theme glyph, and right-aligned Archived count column stay locked at 390px and 360px JA', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await expectFixtureData(page)
    await page.evaluate(async () => {
      if ('fonts' in document)
        await document.fonts.ready
    })

    const metrics = await page.evaluate(() => {
      const topLang = document.getElementById('mobile-top-lang')!
      const enLink = topLang.querySelector<HTMLElement>('a[data-locale="en"]')!
      const brandTitle = document.getElementById('brand-title')!
      const themeGlyph = document.querySelector<HTMLElement>('#theme-corner-btn .theme-glyph')!
      const seal = document.getElementById('vertical-seal')!
      const archivedBtn = document.querySelector<HTMLElement>('#dir-names-character .dir-archived-toggle')!
      const archivedNum = archivedBtn.querySelector<HTMLElement>('.num')!
      const archivedLabel = archivedBtn.querySelector<HTMLElement>('.dir-archived-label')!
      const archivedCue = archivedBtn.querySelector<HTMLElement>('.disclosure-cue')!
      const col1FirstNum = document.querySelector<HTMLElement>('#dir-names-character .dir-name-link .num')!
      const allCharItems = Array.from(document.querySelectorAll<HTMLElement>('#dir-names-character > .dir-name-link'))
      // Compare archived count right edge against the other item in the same grid column.
      const archivedIndex = allCharItems.indexOf(archivedBtn)
      const sameColPeer = allCharItems[archivedIndex % 2]
      const peerNum = sameColPeer?.querySelector<HTMLElement>('.num')

      const enTextRange = document.createRange()
      enTextRange.selectNodeContents(enLink)
      const enGlyphLeft = enTextRange.getBoundingClientRect().left

      return {
        hasDirTools: document.querySelector('#directory .dir-tools') !== null,
        topLangPosition: getComputedStyle(topLang).position,
        topLangVisibility: getComputedStyle(topLang).visibility,
        topLangInert: topLang.inert || topLang.hasAttribute('inert'),
        enGlyphLeft,
        brandLeft: brandTitle.getBoundingClientRect().left,
        themeGlyphRight: themeGlyph.getBoundingClientRect().right,
        sealRight: seal.getBoundingClientRect().right,
        archivedCueLeftOfNum: archivedCue.getBoundingClientRect().right < archivedNum.getBoundingClientRect().left,
        archivedLabelContainsCue: archivedLabel.contains(archivedCue),
        archivedNumRight: archivedNum.getBoundingClientRect().right,
        peerNumRight: peerNum
          ? peerNum.getBoundingClientRect().right
          : col1FirstNum.getBoundingClientRect().right,
        cornerRightLeft: document.getElementById('corner-right')!.getBoundingClientRect().left,
        topLangRight: topLang.getBoundingClientRect().right,
      }
    })

    expect(metrics.hasDirTools).toBe(false)
    expect(metrics.topLangPosition).toBe('absolute')
    expect(metrics.topLangVisibility).toBe('visible')
    expect(metrics.topLangInert).toBe(false)
    expect(Math.abs(metrics.enGlyphLeft - metrics.brandLeft)).toBeLessThanOrEqual(1.5)
    expect(Math.abs(metrics.themeGlyphRight - metrics.sealRight)).toBeLessThanOrEqual(1.5)
    expect(metrics.archivedLabelContainsCue).toBe(true)
    expect(metrics.archivedCueLeftOfNum).toBe(true)
    expect(Math.abs(metrics.archivedNumRight - metrics.peerNumRight)).toBeLessThanOrEqual(1)
    expect(metrics.topLangRight).toBeLessThan(metrics.cornerRightLeft - 24)

    // Scrolling past #directory reveals Index and makes #mobile-top-lang mutually exclusive (hidden + inert).
    await page.evaluate(() => window.scrollTo(0, 950))
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    await expect(page.locator('#corner-left')).not.toHaveClass(/is-directory-visible/)
    const scrolledTopLang = await page.evaluate(() => {
      const el = document.getElementById('mobile-top-lang')!
      return {
        visibility: getComputedStyle(el).visibility,
        inert: el.inert || el.hasAttribute('inert'),
      }
    })
    expect(scrolledTopLang.visibility).toBe('hidden')
    expect(scrolledTopLang.inert).toBe(true)

    // Keyboard-focusing `Index` then scrolling back to the top must keep `Index` visible while
    // keeping `#mobile-top-lang` hidden + inert (zero overlap), then restore it on blur.
    await page.locator('#open-index-btn').focus()
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    await expect(page.locator('#corner-left')).toHaveClass(/is-directory-visible/)
    const focusedAtTop = await page.evaluate(() => {
      const cornerLeft = document.getElementById('corner-left')!
      const topLang = document.getElementById('mobile-top-lang')!
      return {
        indexVisibility: getComputedStyle(cornerLeft).visibility,
        topLangVisibility: getComputedStyle(topLang).visibility,
        topLangInert: topLang.inert || topLang.hasAttribute('inert'),
      }
    })
    expect(focusedAtTop.indexVisibility).toBe('visible')
    expect(focusedAtTop.topLangVisibility).toBe('hidden')
    expect(focusedAtTop.topLangInert).toBe(true)

    await page.locator('#open-index-btn').blur()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    const blurredAtTop = await page.evaluate(() => {
      const cornerLeft = document.getElementById('corner-left')!
      const topLang = document.getElementById('mobile-top-lang')!
      return {
        indexVisibility: getComputedStyle(cornerLeft).visibility,
        topLangVisibility: getComputedStyle(topLang).visibility,
        topLangInert: topLang.inert || topLang.hasAttribute('inert'),
      }
    })
    expect(blurredAtTop.indexVisibility).toBe('hidden')
    expect(blurredAtTop.topLangVisibility).toBe('visible')
    expect(blurredAtTop.topLangInert).toBe(false)

    // Narrow 360px JA route must have zero horizontal overflow and clear separation between top corners.
    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto('/ja/')
    await expectFixtureData(page)
    const jaMetrics = await page.evaluate(() => {
      const topLang = document.getElementById('mobile-top-lang')!
      const cornerRight = document.getElementById('corner-right')!
      return {
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        gap: cornerRight.getBoundingClientRect().left - topLang.getBoundingClientRect().right,
      }
    })
    expect(jaMetrics.overflow).toBe(false)
    expect(jaMetrics.gap).toBeGreaterThanOrEqual(24)
  })

  test('mobile 404 catalog fallback degrades to native /timeline/ navigation and preserves scroll pre-paint', async ({ page }) => {
    await page.route('**/catalog/home-display-catalog.*.json', route => route.fulfill({
      status: 404,
      body: 'Not Found',
    }))

    await page.goto('/')
    await expectFixtureData(page)
    const dirModes = page.locator('#directory .dir-modes')
    const dateLink = dirModes.locator('a[data-view-mode="timeline"]')

    await dateLink.focus()
    await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'failed')

    const dirScrollY = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.dir-modes')!
      return Math.max(120, Math.round(el.getBoundingClientRect().top + window.scrollY - 120))
    })
    await page.evaluate(y => window.scrollTo(0, y), dirScrollY)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    const scrollBefore = await page.evaluate(() => window.scrollY)
    expect(scrollBefore).toBeGreaterThan(100)

    await Promise.all([
      page.waitForURL(url => url.pathname === '/timeline/'),
      dateLink.click(),
    ])
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThanOrEqual(4)
  })

  test('mobile coarse-pointer controls meet 44x44px touch target floor', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    })
    const page = await context.newPage()
    try {
      await page.addInitScript(() => {
        localStorage.setItem('hasConfirmedAge', String(Date.now()))
      })
      await page.goto('/')
      await expectFixtureData(page)

      const boxes = await page.evaluate(() => {
        const measure = (selector: string) => {
          const el = document.querySelector<HTMLElement>(selector)
          if (!el)
            return null
          const rect = el.getBoundingClientRect()
          return {
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          }
        }
        return {
          indexBtn: measure('#open-index-btn'),
          findBtn: measure('#corner-find'),
          themeBtn: measure('#theme-corner-btn'),
          dateLink: measure('.label-date'),
        }
      })

      for (const [name, box] of Object.entries(boxes)) {
        expect(box, `${name} bounding box`).not.toBeNull()
        expect(box!.width, `${name} width`).toBeGreaterThanOrEqual(44)
        expect(box!.height, `${name} height`).toBeGreaterThanOrEqual(44)
      }
    }
    finally {
      await context.close()
    }
  })
})

test.describe('default-locked Afterlight 18+ age gate', () => {
  test('locks artwork and adult links by default, positions bottom bar beside desktop spine, unlocks with 0 CLS, and preloads on confirmed reload', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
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

      await expect(bar).toBeVisible()
      expect(lockedArtworkRequests).toEqual([])
      expect(unexpectedRequests).toEqual([])

      // Bottom bar aligns beside the 60px desktop left book spine.
      const barAnchorBox = await page.locator('[data-age-gate-bar-anchor="true"]').boundingBox()
      expect(barAnchorBox).not.toBeNull()
      expect(Math.round(barAnchorBox!.x)).toBe(60)

      // Default-locked DOM isolation: zero raw <img src>, zero unlocked adult hrefs, zero static image preloads.
      const lockedState = await page.evaluate(() => {
        const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('[data-commission-image="true"] img'))
        const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[data-locked-href]'))
        return {
          ageConfirmed: document.documentElement.dataset.ageConfirmed ?? null,
          gate: document.documentElement.dataset.gate ?? null,
          imgsWithSrc: imgs.filter(img => img.hasAttribute('src') || img.hasAttribute('srcset')).length,
          linksWithHref: links.filter(link => link.hasAttribute('href')).length,
          staticPreloads: document.querySelectorAll('link[rel="preload"][as="image"]').length,
        }
      })
      expect(lockedState.ageConfirmed).toBeNull()
      expect(lockedState.gate).toBe('locked')
      expect(lockedState.imgsWithSrc).toBe(0)
      expect(lockedState.linksWithHref).toBe(0)
      expect(lockedState.staticPreloads).toBe(0)

      // Exercise real-browser locked-plate click nudge + second-tap animation restart + zero focus jump.
      // Offline visual fixture has missing images (`art-missing`), so attach a test veil if absent.
      await page.evaluate(() => {
        if (!document.querySelector('[data-commission-veil="true"]')) {
          const surface = document.querySelector<HTMLElement>('.art-surface')
          if (surface) {
            const veil = document.createElement('div')
            veil.dataset.commissionVeil = 'true'
            veil.className = 'veil'
            surface.appendChild(veil)
          }
        }
      })
      const firstVeil = page.locator('[data-commission-veil="true"]').first()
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

      await page.waitForTimeout(450)
      await page.evaluate(() => {
        document.querySelector<HTMLElement>('[data-commission-veil="true"]')?.click()
      })
      await page.waitForTimeout(50)
      const restartTime = await page.evaluate(() => {
        const btn = document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')
        const ring = btn?.getAnimations({ subtree: true }).find((animation) => {
          const name = (animation as CSSAnimation).animationName
          return name === 'age-gate-cta-ring' || name === 'afterlight-nudge'
        })
        return typeof ring?.currentTime === 'number'
          ? ring.currentTime
          : null
      })
      expect(restartTime).not.toBeNull()
      expect(restartTime!).toBeLessThan(200)

      // Clicking Confirm unlocks in place with 0 CLS.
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
          gate: document.documentElement.dataset.gate ?? null,
          imgsTotal: imgs.length,
          imgsWithSrc: imgs.filter(img => Boolean(img.getAttribute('src'))).length,
          linksTotal: links.length,
          linksWithHref: links.filter(link => Boolean(link.getAttribute('href'))).length,
          clsScore: win.__clsScore,
        }
      })
      expect(unlockedState.ageConfirmed).toBe('true')
      expect(unlockedState.ageGateOpen).toBe('false')
      expect(unlockedState.gate).toBe('open')
      expect(unlockedState.imgsWithSrc).toBe(unlockedState.imgsTotal)
      expect(unlockedState.linksWithHref).toBe(unlockedState.linksTotal)
      expect(unlockedState.clsScore).toBeLessThanOrEqual(0.001)

      // Confirmed reload: bar stays display: none from Frame 0 with 0 CLS and zero eager React search/catalog fetch.
      await page.reload()
      const reloadState = await page.evaluate(() => {
        const win = window as unknown as { __clsScore: number }
        const barAnchor = document.querySelector<HTMLElement>('[data-age-gate-bar-anchor="true"]')
        return {
          ageConfirmedInitial: document.documentElement.dataset.ageConfirmedInitial ?? null,
          barDisplay: barAnchor
            ? getComputedStyle(barAnchor).display
            : null,
          clsScore: win.__clsScore,
        }
      })
      expect(reloadState.ageConfirmedInitial).toBe('true')
      expect(reloadState.barDisplay).toBe('none')
      expect(reloadState.clsScore).toBeLessThanOrEqual(0.001)
      expect(unexpectedRequests).toEqual([])
    }
    finally {
      await context.close()
    }
  })
})

test.describe('multi-slot opening plate rotation pool', () => {
  // Minimal 1x1 lossless WebP payload for intercepted synthetic pool slot images.
  const DUMMY_WEBP = Buffer.from(
    'UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
    'base64',
  )

  function buildMultiSlotHtml(baseHtml: string): {
    html: string
    poolSlots: Array<{ id: string, k: string, s: string }>
  } {
    // Pick 3 real gallery commission publicIds so the 3-slot pool overlaps canonical gallery
    // cards below (verifying Option 2A full gallery retention + zero inactive-slot downloads).
    const galleryIds: string[] = []
    const idMatches = baseHtml.matchAll(/data-commission-public-id="([^"]+)"/g)
    for (const match of idMatches) {
      const id = match[1]
      if (id && !galleryIds.includes(id)) {
        galleryIds.push(id)
        if (galleryIds.length === 3)
          break
      }
    }
    expect(galleryIds).toHaveLength(3)

    const poolSlots = galleryIds.map((id, index) => ({
      id,
      k: `a:pool-slot-${index}`,
      s: `a:pool-slot-${index}_768@768|pool-slot-${index}@1280`,
    }))

    const slotsMarkup = poolSlots.map((slot, index) => {
      const loading = index === 0
        ? 'eager'
        : 'lazy'
      const fetchPriority = index === 0
        ? 'high'
        : 'low'
      const decoding = index === 0
        ? 'sync'
        : 'async'
      return `
      <div class="opening-plate-slot" data-lead-slot="${index}">
        <figure class="exhibit-plate" data-opening-lead-plate="true" data-opening-lead-public-id="${slot.id}" data-side="left">
          <div class="art-stage">
            <div data-commission-image="true" data-commission-alt="Slot ${index}" style="aspect-ratio:1280 / 525;--lq-a:#345;--lq-b:#456;--lq-c:#567;--lq-d:#678" class="art-surface">
              <img data-img-k="${slot.k}" data-img-s="${slot.s}" data-img-a="Pool slot ${index}" width="1280" height="525" sizes="(min-width: 64rem) 640px, (min-width: 48rem) 768px, 100vw" alt="Age-restricted preview" loading="${loading}" decoding="${decoding}" fetchpriority="${fetchPriority}">
              <div data-commission-veil="true" aria-hidden="true" class="veil"></div>
            </div>
          </div>
        </figure>
      </div>
    `
    }).join('')

    let html = baseHtml.replace(
      /openingPlatePreloads\s*=\s*\[[\s\S]*?\](?=[;,\n])/,
      `openingPlatePreloads = ${JSON.stringify(poolSlots)}`,
    )
    html = html.replace(
      /prioritySizes\s*=\s*"[^"]*"/,
      'prioritySizes = "(min-width: 64rem) 640px, (min-width: 48rem) 768px, 100vw"',
    )
    html = html.replace(
      /<div\s+id="opening-plate"[\s\S]*?<\/div>\s*(?=<script\s[^>]*data-opening-plate-promote|<section\s+class="directory-band")/,
      `<div id="opening-plate" data-opening-lead-public-id="${poolSlots[0]!.id}">${slotsMarkup}</div>\n`,
    )
    return { html, poolSlots }
  }

  test('draws without consecutive repeats across reloads, retains overlapping Option 2A gallery cards, promotes only the active slot src/srcset, and honors Lighthouse + AgeGate invariants', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    })
    const page = await context.newPage()
    const requestedSlotImages: string[] = []
    let activePoolSlots: Array<{ id: string, k: string, s: string }> = []

    await page.addInitScript(() => {
      if (location.origin === 'null')
        return
      localStorage.setItem('hasConfirmedAge', String(Date.now()))
    })

    await page.route('**/_astro/pool-slot-*.webp', async (route) => {
      requestedSlotImages.push(new URL(route.request().url()).pathname)
      await route.fulfill({
        status: 200,
        contentType: 'image/webp',
        body: DUMMY_WEBP,
      })
    })

    await page.route(url => url.pathname === '/' || url.pathname === '/ja/', async (route) => {
      const response = await route.fetch()
      const baseHtml = await response.text()
      const { html: patchedHtml, poolSlots } = buildMultiSlotHtml(baseHtml)
      activePoolSlots = poolSlots
      expect(patchedHtml).toContain('a:pool-slot-2')
      expect(patchedHtml).toContain('data-lead-slot="2"')
      await route.fulfill({
        response,
        body: patchedHtml,
      })
    })

    try {
      let prevSlot: string | null = null
      for (let run = 0; run < 6; run += 1) {
        requestedSlotImages.length = 0
        if (run === 0) {
          await page.goto('/')
        }
        else {
          // Exercise actual browser reloads through the inline `head-start` draw script.
          await page.reload()
        }
        await expectFixtureData(page)

        const state = await page.evaluate((candidateIds) => {
          const leadSlot = document.documentElement.dataset.leadSlot ?? null
          const lastSlotStored = sessionStorage.getItem('home:opening-plate-last-slot')
          const openingPlate = document.getElementById('opening-plate')
          const slots = Array.from(document.querySelectorAll<HTMLElement>('#opening-plate .opening-plate-slot'))
          const slotStates = slots.map((slot) => {
            const img = slot.querySelector<HTMLImageElement>('img')!
            return {
              slot: slot.dataset.leadSlot ?? null,
              display: getComputedStyle(slot).display,
              src: img.getAttribute('src'),
              srcSet: img.getAttribute('srcset'),
              fetchPriority: img.getAttribute('fetchpriority'),
              loading: img.getAttribute('loading'),
              decoding: img.getAttribute('decoding'),
            }
          })
          const preloads = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="image"]'))
            .map(link => ({
              href: link.getAttribute('href'),
              imageSrcSet: link.getAttribute('imagesrcset'),
              fetchPriority: link.getAttribute('fetchpriority'),
            }))
          // Option 2A invariant: all 3 overlapping pool candidates remain canonically mounted in gallery rooms.
          const galleryRetainedCount = candidateIds.filter(id =>
            Boolean(document.querySelector(`#--------Commissions-------- [data-commission-entry="true"][data-commission-public-id="${id}"]`)),
          ).length
          return {
            leadSlot,
            lastSlotStored,
            openingLeadPublicId: openingPlate?.dataset.openingLeadPublicId ?? null,
            slotStates,
            preloads,
            galleryRetainedCount,
          }
        }, activePoolSlots.map(s => s.id))

        expect(['0', '1', '2']).toContain(state.leadSlot)
        expect(state.lastSlotStored).toBe(state.leadSlot)
        if (prevSlot !== null) {
          expect(state.leadSlot).not.toBe(prevSlot)
        }
        prevSlot = state.leadSlot

        const activeIndex = Number(state.leadSlot)
        const expectedSrc = `/_astro/pool-slot-${activeIndex}.webp`
        const expectedSrcSet = `/_astro/pool-slot-${activeIndex}_768.webp 768w, /_astro/pool-slot-${activeIndex}.webp 1280w`
        expect(state.galleryRetainedCount).toBe(3)
        expect(state.openingLeadPublicId).toBe(activePoolSlots[activeIndex]!.id)
        expect(state.preloads).toEqual([
          {
            href: expectedSrc,
            imageSrcSet: expectedSrcSet,
            fetchPriority: 'high',
          },
        ])

        // Exactly 1 visible slot; ONLY the active `.opening-plate-slot` img has `src`/`srcset` and
        // `fetchpriority="high"`, while ALL inactive `.opening-plate-slot` imgs have null `src`/`srcset`.
        const visibleSlots = state.slotStates.filter(s => s.display !== 'none')
        expect(visibleSlots).toHaveLength(1)
        expect(visibleSlots[0]!.slot).toBe(state.leadSlot)
        for (const s of state.slotStates) {
          if (s.slot === state.leadSlot) {
            expect(s.src).toBe(expectedSrc)
            expect(s.srcSet).toBe(expectedSrcSet)
            expect(s.fetchPriority).toBe('high')
            expect(s.loading).toBe('eager')
            expect(s.decoding).toBe('sync')
          }
          else {
            expect(s.display).toBe('none')
            expect(s.src).toBeNull()
            expect(s.srcSet).toBeNull()
            expect(s.fetchPriority).toBe('low')
            expect(s.loading).toBe('lazy')
            expect(s.decoding).toBe('async')
          }
        }
        expect(requestedSlotImages.length).toBeGreaterThanOrEqual(1)
        const activeImagePattern = new RegExp(`^/_astro/pool-slot-${activeIndex}(?:_768)?\\.webp$`)
        for (const requestedPath of requestedSlotImages) {
          expect(requestedPath).toMatch(activeImagePattern)
        }
      }

      // Clicking a real locale link before list hydration degrades to MPA navigation and preserves
      // the active slot across the route transition via `home:opening-plate-preserve-slot`.
      const slotBeforeLocaleNav = prevSlot!
      await Promise.all([
        page.waitForURL(url => url.pathname === '/ja/'),
        page.locator('.desktop-corner-lang a[data-locale="ja"]').click(),
      ])
      expect(await page.evaluate(() => ({
        leadSlot: document.documentElement.dataset.leadSlot ?? null,
        preservedRemaining: sessionStorage.getItem('home:opening-plate-preserve-slot'),
      }))).toEqual({
        leadSlot: slotBeforeLocaleNav,
        preservedRemaining: null,
      })
    }
    finally {
      await context.close()
    }

    // Lighthouse UA always picks deterministic slot 0.
    const lhContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      userAgent: 'Mozilla/5.0 Chrome-Lighthouse',
    })
    const lhPage = await lhContext.newPage()
    await lhPage.route('**/_astro/pool-slot-*.webp', route => route.fulfill({
      status: 200,
      contentType: 'image/webp',
      body: DUMMY_WEBP,
    }))
    await lhPage.route(url => url.pathname === '/', async (route) => {
      const response = await route.fetch()
      await route.fulfill({
        response,
        body: buildMultiSlotHtml(await response.text()).html,
      })
    })
    try {
      await lhPage.goto('/')
      expect(await lhPage.evaluate(() => ({
        leadSlot: document.documentElement.dataset.leadSlot ?? null,
        preloads: Array.from(document.querySelectorAll('link[rel="preload"][as="image"]')).map(l => l.getAttribute('href')),
      }))).toEqual({
        leadSlot: '0',
        preloads: ['/_astro/pool-slot-0.webp'],
      })
    }
    finally {
      await lhContext.close()
    }

    // Default-locked visitor: 0 preloads, 0 image requests, 0 src/srcset attributes across all 3 slots.
    const lockedContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    })
    const lockedPage = await lockedContext.newPage()
    const lockedSlotRequests: string[] = []
    await lockedPage.route('**/_astro/pool-slot-*.webp', async (route) => {
      lockedSlotRequests.push(route.request().url())
      await route.fulfill({
        status: 200,
        contentType: 'image/webp',
        body: DUMMY_WEBP,
      })
    })
    await lockedPage.route(url => url.pathname === '/', async (route) => {
      const response = await route.fetch()
      await route.fulfill({
        response,
        body: buildMultiSlotHtml(await response.text()).html,
      })
    })
    try {
      await lockedPage.goto('/')
      const lockedState = await lockedPage.evaluate(() => ({
        leadSlot: document.documentElement.dataset.leadSlot ?? null,
        preloads: document.querySelectorAll('link[rel="preload"][as="image"]').length,
        imgsWithSrc: Array.from(document.querySelectorAll('#opening-plate img')).filter(i => i.hasAttribute('src') || i.hasAttribute('srcset')).length,
        visibleSlots: Array.from(document.querySelectorAll<HTMLElement>('#opening-plate .opening-plate-slot')).filter(s => getComputedStyle(s).display !== 'none').length,
      }))
      expect(['0', '1', '2']).toContain(lockedState.leadSlot)
      expect(lockedState.preloads).toBe(0)
      expect(lockedState.imgsWithSrc).toBe(0)
      expect(lockedState.visibleSlots).toBe(1)
      expect(lockedSlotRequests).toEqual([])
    }
    finally {
      await lockedContext.close()
    }
  })

  test('mobile refresh hides top-left Index from Frame 0 and promotes opening plate before the listing streams', async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    })
    const page = await context.newPage()
    const upstreamBase = baseURL!

    // Fetch fixture HTML once and patch in a 3-slot pool so the opening plate has concrete WebP keys.
    const rawHtmlResponse = await fetch(`${upstreamBase}/`)
    const baseHtml = await rawHtmlResponse.text()
    const { html: patchedHtml } = buildMultiSlotHtml(baseHtml)
    const splitMarker = '<section class="directory-band"'
    const splitIndex = patchedHtml.indexOf(splitMarker)
    expect(splitIndex).toBeGreaterThan(0)
    const chunk1 = patchedHtml.slice(0, splitIndex)
    const chunk2 = patchedHtml.slice(splitIndex)

    let releaseChunk2!: () => void
    const chunk2Gate = new Promise<void>((resolve) => {
      releaseChunk2 = resolve
    })
    let chunk1Flushed!: () => void
    const chunk1Sent = new Promise<void>((resolve) => {
      chunk1Flushed = resolve
    })

    const server = http.createServer(async (req, res) => {
      const reqUrl = req.url ?? '/'
      if (reqUrl === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        res.write(chunk1)
        chunk1Flushed()
        await chunk2Gate
        res.end(chunk2)
        return
      }
      if (/^\/_astro\/pool-slot-\d+(?:_768)?\.webp/.test(reqUrl)) {
        res.writeHead(200, { 'content-type': 'image/webp' })
        res.end(DUMMY_WEBP)
        return
      }
      const upstream = await fetch(`${upstreamBase}${reqUrl}`)
      const body = Buffer.from(await upstream.arrayBuffer())
      const contentType = upstream.headers.get('content-type')
      res.writeHead(
        upstream.status,
        contentType
          ? { 'content-type': contentType }
          : undefined,
      )
      res.end(body)
    })

    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address
      ? address.port
      : 0

    try {
      await page.addInitScript(() => {
        if (location.origin === 'null')
          return
        localStorage.setItem('hasConfirmedAge', String(Date.now()))
      })

      const gotoPromise = page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' })
      await chunk1Sent
      // Wait for chunk 1 (`#corner-left` + `#opening-plate` + its immediate promotion script) to parse
      // while `#directory` and `#--------Commissions--------` have NOT arrived yet.
      await page.waitForFunction(() => Boolean(document.querySelector('#opening-plate img[src]')))

      const midStreamState = await page.evaluate(() => {
        const cornerLeft = document.getElementById('corner-left')!
        const cornerStyle = getComputedStyle(cornerLeft)
        const leadSlot = document.documentElement.dataset.leadSlot ?? '0'
        const activeImg = document.querySelector<HTMLImageElement>(
          `#opening-plate .opening-plate-slot[data-lead-slot="${leadSlot}"] img`,
        )
        const artSurface = activeImg?.closest<HTMLElement>('.art-surface')
        return {
          hasDirectoryYet: Boolean(document.getElementById('directory')),
          hasListYet: Boolean(document.getElementById('--------Commissions--------')),
          cornerBoot: document.documentElement.dataset.cornerBoot ?? null,
          cornerOpacity: cornerStyle.opacity,
          cornerVisibility: cornerStyle.visibility,
          cornerTransitionDuration: cornerStyle.transitionDuration,
          artSurfaceBgImage: artSurface
            ? getComputedStyle(artSurface).backgroundImage
            : '',
          activeImgSrc: activeImg?.getAttribute('src') ?? null,
          activeImgSrcSet: activeImg?.getAttribute('srcset') ?? null,
          activeImgDecoding: activeImg?.getAttribute('decoding') ?? null,
          activeImgFetchPriority: activeImg?.getAttribute('fetchpriority') ?? null,
          activeWrapperLoaded: activeImg?.parentElement?.hasAttribute('data-loaded') ?? false,
        }
      })

      // Before #directory or #--------Commissions-------- even exist:
      // 1. Top-left Index is ALREADY hidden with zero transition (no Frame-0 flash).
      // 2. Active opening plate image is ALREADY promoted with src/srcset/decoding="sync"
      //    over its 2x2 ambient gradient surface (zero flat gray bar).
      expect(midStreamState.hasDirectoryYet).toBe(false)
      expect(midStreamState.hasListYet).toBe(false)
      expect(midStreamState.cornerBoot).toBe('hide-left')
      expect(midStreamState.cornerOpacity).toBe('0')
      expect(midStreamState.cornerVisibility).toBe('hidden')
      expect(midStreamState.cornerTransitionDuration).toBe('0s')
      expect(midStreamState.artSurfaceBgImage).toContain('radial-gradient')
      expect(midStreamState.activeImgSrc).toMatch(/^\/_astro\/pool-slot-\d\.webp$/)
      expect(midStreamState.activeImgSrcSet).toContain('_768.webp 768w')
      expect(midStreamState.activeImgDecoding).toBe('sync')
      expect(midStreamState.activeImgFetchPriority).toBe('high')
      expect(midStreamState.activeWrapperLoaded).toBe(true)

      releaseChunk2()
      await gotoPromise

      // After full load settles: cornerBoot cleared, is-directory-visible held continuously, transitions enabled.
      await expect(page.locator('#corner-left')).toHaveClass(/is-directory-visible/)
      await expect.poll(async () => page.evaluate(() => ({
        cornerBoot: document.documentElement.dataset.cornerBoot ?? null,
        cornerTransitions: document.documentElement.dataset.cornerTransitions ?? null,
      }))).toEqual({
        cornerBoot: null,
        cornerTransitions: 'on',
      })
    }
    finally {
      releaseChunk2()
      await context.close()
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })

  test('slow scrolled reload (>220ms failsafe timeout) still syncs #directory visibility before revealing page', async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    })
    const page = await context.newPage()
    const upstreamBase = baseURL!

    const rawHtmlResponse = await fetch(`${upstreamBase}/`)
    const baseHtml = await rawHtmlResponse.text()
    // Split AFTER `#directory` parses but BEFORE `#--------Commissions--------` arrives.
    const splitMarker = '<div data-home-scroll-restore-shell="true"'
    const splitIndex = baseHtml.indexOf(splitMarker)
    expect(splitIndex).toBeGreaterThan(0)
    const chunk1 = baseHtml.slice(0, splitIndex)
    const chunk2 = baseHtml.slice(splitIndex)

    let releaseChunk2!: () => void
    const chunk2Gate = new Promise<void>((resolve) => {
      releaseChunk2 = resolve
    })
    let chunk1Flushed!: () => void
    const chunk1Sent = new Promise<void>((resolve) => {
      chunk1Flushed = resolve
    })
    let stallReload = false

    const server = http.createServer(async (req, res) => {
      const reqUrl = req.url ?? '/'
      if (reqUrl === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        if (!stallReload) {
          res.end(baseHtml)
          return
        }
        res.write(chunk1)
        chunk1Flushed()
        await chunk2Gate
        res.end(chunk2)
        return
      }
      const upstream = await fetch(`${upstreamBase}${reqUrl}`)
      const body = Buffer.from(await upstream.arrayBuffer())
      const contentType = upstream.headers.get('content-type')
      res.writeHead(
        upstream.status,
        contentType
          ? { 'content-type': contentType }
          : undefined,
      )
      res.end(body)
    })

    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address
      ? address.port
      : 0

    try {
      await page.addInitScript(() => {
        if (location.origin === 'null')
          return
        localStorage.setItem('hasConfirmedAge', String(Date.now()))
      })

      await page.goto(`http://127.0.0.1:${port}/`)
      await page.evaluate(() => {
        window.scrollTo(0, 600)
      })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)

      stallReload = true
      const reloadPromise = page.reload({ waitUntil: 'domcontentloaded' })
      await chunk1Sent
      // Wait past the 220ms failsafe timeout while chunk 2 is still stalled and `#directory` is visible at y=0.
      await page.waitForFunction(() => document.documentElement.dataset.homeScrollRestoreTimedOut === 'true')

      const timedOutState = await page.evaluate(() => {
        const cornerLeft = document.getElementById('corner-left')!
        const cs = getComputedStyle(cornerLeft)
        return {
          hasDirectory: Boolean(document.getElementById('directory')),
          hasListYet: Boolean(document.getElementById('--------Commissions--------')),
          cornerBoot: document.documentElement.dataset.cornerBoot ?? null,
          isDirectoryVisible: cornerLeft.classList.contains('is-directory-visible'),
          opacity: cs.opacity,
          visibility: cs.visibility,
        }
      })

      expect(timedOutState.hasDirectory).toBe(true)
      expect(timedOutState.hasListYet).toBe(false)
      expect(timedOutState.cornerBoot).toBeNull()
      expect(timedOutState.isDirectoryVisible).toBe(true)
      expect(timedOutState.opacity).toBe('0')
      expect(timedOutState.visibility).toBe('hidden')

      releaseChunk2()
      await reloadPromise
    }
    finally {
      releaseChunk2()
      await context.close()
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })
})
