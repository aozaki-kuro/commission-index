import type { Locator, Page } from '@playwright/test'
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
      const dirModesDisplay = getComputedStyle(document.querySelector('.dir-modes')!).display
      const dirLangDisplay = getComputedStyle(document.querySelector('.dir-foot .lang-links')!).display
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
        dirModesDisplay,
        dirLangDisplay,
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
    expect(metrics.dirModesDisplay).toBe('none')
    expect(metrics.dirLangDisplay).toBe('none')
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
    // Archived toggle lives in its own `.dir-annex` below `#dir-names-character` (active characters only).
    await expect(page.locator('#dir-names-character button[data-toggle-archived-dir="true"]')).toHaveCount(0)
    const archivedToggle = page.locator('#dir-archived-annex button[data-toggle-archived-dir="true"]')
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
