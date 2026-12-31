import type { Locator, Page } from '@playwright/test'
import { Buffer } from 'node:buffer'
import http from 'node:http'
import { expect, test } from '@playwright/test'
import { expectFixtureData } from './fixtureGuard'

// Characterization spec: pins Afterlight navigation, 60px spine, 640px plates + 128px stagger,
// bare mobile corners, narrow-viewport layout guards, hash/archived/restore flows, and default-locked 18+ AgeGate.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (location.origin === 'null')
      return
    localStorage.setItem('hasConfirmedAge', String(Date.now()))
  })
})

const publicId = (n: number) => `${n.toString(16).padStart(4, '0')}0000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ARCHIVED_FIXTURE_SECTION_IDS: Record<string, string> = { 'Orion Vale': 'orion-vale' }
const characterPanel = (page: Page) => page.locator('[data-commission-view-panel="character"]')
const DUMMY_WEBP = Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=', 'base64')

async function sectionId(page: Page, displayName: string) {
  const dirLink = page.locator('#dir-names-character a[data-dir-section-id]').filter({ hasText: displayName }).first()
  if (await dirLink.count() > 0) {
    const href = await dirLink.getAttribute('href')
    expect(href).toMatch(/^#/)
    return (href as string).slice(1)
  }
  const fallback = ARCHIVED_FIXTURE_SECTION_IDS[displayName]
  expect(fallback).toBeTruthy()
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
  expect(await page.goto(url), `fresh document load for ${url}`).not.toBeNull()
}

async function expandArchived(page: Page) {
  await characterPanel(page).locator('[data-load-archived-characters="true"]').click()
  await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'visible')
}

async function startChunkedProxy(options: {
  upstreamBase: string
  html: string
  splitMarker: string
  shouldChunk: () => boolean
}) {
  const splitIndex = options.html.indexOf(options.splitMarker)
  expect(splitIndex).toBeGreaterThan(0)
  const chunk1 = options.html.slice(0, splitIndex)
  const chunk2 = options.html.slice(splitIndex)

  let releaseChunk2!: () => void
  const chunk2Gate = new Promise<void>((r) => {
    releaseChunk2 = r
  })
  let markChunk1Sent!: () => void
  const chunk1Sent = new Promise<void>((r) => {
    markChunk1Sent = r
  })

  const server = http.createServer(async (req, res) => {
    const reqUrl = req.url ?? '/'
    try {
      if (reqUrl === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        if (!options.shouldChunk()) {
          res.end(options.html)
          return
        }
        res.write(chunk1)
        markChunk1Sent()
        await chunk2Gate
        res.end(chunk2)
        return
      }
      if (/^\/_astro\/pool-slot-\d+(?:_768)?\.webp/.test(reqUrl)) {
        res.writeHead(200, { 'content-type': 'image/webp' })
        res.end(DUMMY_WEBP)
        return
      }
      const upstream = await fetch(`${options.upstreamBase}${reqUrl}`)
      const body = Buffer.from(await upstream.arrayBuffer())
      const contentType = upstream.headers.get('content-type')
      res.writeHead(upstream.status, contentType
        ? { 'content-type': contentType }
        : undefined)
      res.end(body)
    }
    catch {
      if (!res.writableEnded)
        res.end()
    }
  })

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address
    ? address.port
    : 0
  expect(port).toBeGreaterThan(0)

  return {
    url: `http://127.0.0.1:${port}/`,
    chunk1Sent,
    releaseChunk2,
    close: async () => {
      releaseChunk2()
      await new Promise<void>(resolve => server.close(() => resolve()))
    },
  }
}

test.describe('desktop book spine, gallery invariants, and deep links', () => {
  test.use({
    viewport: { width: 1280, height: 800 },
  })

  test('renders 60px spine, 640px plates with 128px stagger, unique DOM IDs, zero middle dots/arrows, and native updates popover', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)

    const metrics = await page.evaluate(() => {
      const spine = document.getElementById('home-controls')!
      const leadPlate = document.querySelector<HTMLElement>('#opening-plate .exhibit-plate')
      const leftPlate = document.querySelector<HTMLElement>('#--------Commissions-------- .exhibit-plate[data-side="left"]')!
      const rightPlate = document.querySelector<HTMLElement>('#--------Commissions-------- .exhibit-plate[data-side="right"]')!
      const allDomIds = Array.from(document.querySelectorAll('[id]')).map(el => el.id)
      const textParts: string[] = []
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const tag = node.parentElement?.tagName
        if (tag !== 'SCRIPT' && tag !== 'STYLE')
          textParts.push(node.textContent ?? '')
      }
      const text = textParts.join(' ')
      return {
        spineWidth: Math.round(spine.getBoundingClientRect().width),
        spineItemCount: spine.querySelectorAll('a, button').length,
        leadWidth: leadPlate
          ? Math.round(leadPlate.getBoundingClientRect().width)
          : null,
        leftWidth: Math.round(leftPlate.getBoundingClientRect().width),
        rightWidth: Math.round(rightPlate.getBoundingClientRect().width),
        staggerDelta: Math.round(rightPlate.getBoundingClientRect().left - leftPlate.getBoundingClientRect().left),
        openingPlateInnerIds: document.querySelectorAll('#opening-plate [id]').length,
        duplicateDomIdCount: allDomIds.length - new Set(allDomIds).size,
        h1Count: document.querySelectorAll('h1').length,
        hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
        hasMiddleDot: /[·･・]/.test(text),
        hasArrowGlyph: text.includes('↗'),
      }
    })

    expect(metrics).toMatchObject({
      spineWidth: 60,
      spineItemCount: 4,
      leftWidth: 640,
      rightWidth: 640,
      staggerDelta: 128,
      openingPlateInnerIds: 0,
      duplicateDomIdCount: 0,
      h1Count: 1,
      hasHorizontalOverflow: false,
      hasMiddleDot: false,
      hasArrowGlyph: false,
    })
    if (metrics.leadWidth !== null)
      expect(metrics.leadWidth).toBe(640)

    await expect(page.locator('#spine-char')).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('#spine-date')).not.toHaveAttribute('aria-current', 'page')
    await page.locator('#open-recent-btn').click()
    await expect(page.locator('#updates-pop')).toBeVisible()
  })

  test('active, archived (short + legacy UUID), and timeline deep links land on target entries', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    await expect(characterPanel(page).locator('[data-archived-sections-container="true"] [data-character-section="true"]')).toHaveCount(0)

    const updateHrefs = await page.locator('[data-home-update-link="true"]').evaluateAll(links => links.map(l => l.getAttribute('href') ?? ''))
    expect(updateHrefs.length).toBeGreaterThan(0)
    for (const href of updateHrefs)
      expect(href).toMatch(/^#[^#]+-[\da-f]{7}$/)

    const activeHash = await entryHash(page, '枫霜 Kaede', 202)
    await gotoFreshDocument(page, `/${activeHash}`)
    await expectFixtureData(page)
    await expectNearTop(characterPanel(page).locator(activeHash))

    const shortArchived = await entryHash(page, 'Orion Vale', 302)
    const legacyArchived = await legacyEntryHash(page, 'Orion Vale', 302)
    for (const targetHash of [shortArchived, legacyArchived]) {
      await gotoFreshDocument(page, `/${targetHash}`)
      await expectFixtureData(page)
      await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'visible')
      await expectNearTop(characterPanel(page).locator(shortArchived))
    }

    const timelineHash = await entryHash(page, 'Lumi Verde', 101)
    await gotoFreshDocument(page, `/?view=timeline${timelineHash}`)
    await expectFixtureData(page)
    await expectNearTop(page.locator('[data-commission-view-panel="timeline"]').locator(timelineHash))
  })

  test('directory toggles Archived inline without scrolling, lazy-loads archived character on click, and collapses cleanly', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)

    const archivedToggle = page.locator('#dir-names-character button[data-toggle-archived-dir="true"]')
    const archivedList = page.locator('#dir-archived-list')
    await expect(archivedToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(archivedList).toBeHidden()

    const desktopOrder = await archivedToggle.evaluate((btn) => {
      const label = btn.querySelector<HTMLElement>('[data-i18n-control="archivedCharacters"]')!.getBoundingClientRect()
      const count = btn.querySelector<HTMLElement>('.num')!.getBoundingClientRect()
      const cue = btn.querySelector<HTMLElement>('.disclosure-cue')!.getBoundingClientRect()
      return {
        labelBeforeCount: label.right <= count.left + 0.5,
        countBeforeCue: count.right <= cue.left + 0.5,
      }
    })
    expect(desktopOrder).toEqual({
      labelBeforeCount: true,
      countBeforeCue: true,
    })

    await archivedToggle.click()
    await expect(archivedToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(archivedList).toBeVisible()
    expect(await page.evaluate(() => window.scrollY)).toBe(0)

    await archivedList.locator('a[data-archived-directory-char-link="true"]', { hasText: 'Orion Vale' }).click()
    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'visible')
    await expect(page.locator('#archived-sec')).toHaveAttribute('open', '')
    await expectNearTop(page.locator('h2').filter({ hasText: 'Orion Vale' }).first())

    await page.locator('#archived-sec [data-collapse-archived-tail="true"]').click()
    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'hidden')
    await expect(characterPanel(page).locator('[data-archived-sections-container="true"] [data-character-section="true"]')).toHaveCount(0)
    await expect(page.locator('#archived-sec > summary')).toBeFocused()
  })

  test('character section anchor jumps clear previous artwork without double-counting scroll offsets', async ({ browser }) => {
    const measureSectionJump = async (page: Page, targetId: string, prevId?: string) => {
      return page.evaluate(({ targetId, prevId }) => {
        const section = document.getElementById(targetId)!
        const heading = section.querySelector('h2')!
        const prevPlate = prevId
          ? document.getElementById(prevId)?.querySelectorAll<HTMLElement>('.exhibit-plate')
          : null
        const lastPrevPlate = prevPlate && prevPlate.length > 0
          ? prevPlate[prevPlate.length - 1]
          : null
        return {
          hash: window.location.hash,
          sectionTop: Math.round(section.getBoundingClientRect().top),
          headingTop: Math.round(heading.getBoundingClientRect().top),
          prevPlateBottom: lastPrevPlate
            ? Math.round(lastPrevPlate.getBoundingClientRect().bottom)
            : null,
        }
      }, { targetId, prevId })
    }

    // Desktop (>= 64rem): no fixed top bar; heading lands cleanly with zero previous card peek-in.
    const desktopContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    })
    const desktopPage = await desktopContext.newPage()
    try {
      await desktopPage.addInitScript(() => localStorage.setItem('hasConfirmedAge', String(Date.now())))
      await desktopPage.goto('/')
      await expectFixtureData(desktopPage)

      const firstId = await sectionId(desktopPage, 'Lumi Verde')
      const secondId = await sectionId(desktopPage, '枫霜 Kaede')
      await desktopPage.locator(`#dir-names-character a[data-dir-section-id="${secondId}"]`).click()
      await expect.poll(async () => (await measureSectionJump(desktopPage, secondId, firstId)).headingTop).toBeLessThanOrEqual(80)
      const desktopActive = await measureSectionJump(desktopPage, secondId, firstId)
      expect(desktopActive.hash).toBe(`#${secondId}`)
      expect(desktopActive.sectionTop).toBeGreaterThanOrEqual(0)
      expect(desktopActive.sectionTop).toBeLessThanOrEqual(16)
      expect(desktopActive.headingTop).toBeGreaterThanOrEqual(48)
      expect(desktopActive.headingTop).toBeLessThanOrEqual(80)
      expect(desktopActive.prevPlateBottom).not.toBeNull()
      expect(desktopActive.prevPlateBottom!).toBeLessThanOrEqual(0)

      // First archived section has padding-block-start: 0 and still retains clean top breathing room.
      await desktopPage.evaluate(() => window.scrollTo(0, 0))
      await desktopPage.locator('#dir-names-character button[data-toggle-archived-dir="true"]').click()
      await desktopPage.locator('#dir-archived-list a[data-archived-directory-char-link="true"]', { hasText: 'Orion Vale' }).click()
      await expect(characterPanel(desktopPage)).toHaveAttribute('data-archived-visibility', 'visible')
      const archivedId = await sectionId(desktopPage, 'Orion Vale')
      await expect.poll(async () => (await measureSectionJump(desktopPage, archivedId)).headingTop).toBeLessThanOrEqual(64)
      const desktopArchived = await measureSectionJump(desktopPage, archivedId)
      expect(desktopArchived.headingTop).toBeGreaterThanOrEqual(24)
      expect(desktopArchived.headingTop).toBeLessThanOrEqual(64)
    }
    finally {
      await desktopContext.close()
    }

    // Mobile (< 64rem): heading clears the floating corner bar without exposing the previous card.
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    })
    const mobilePage = await mobileContext.newPage()
    try {
      await mobilePage.addInitScript(() => localStorage.setItem('hasConfirmedAge', String(Date.now())))
      await mobilePage.goto('/')
      await expectFixtureData(mobilePage)

      const firstId = await sectionId(mobilePage, 'Lumi Verde')
      const secondId = await sectionId(mobilePage, '枫霜 Kaede')
      await mobilePage.locator(`#dir-names-character a[data-dir-section-id="${secondId}"]`).click()
      await expect.poll(async () => (await measureSectionJump(mobilePage, secondId, firstId)).headingTop).toBeLessThanOrEqual(80)
      const mobileActive = await measureSectionJump(mobilePage, secondId, firstId)
      expect(mobileActive.hash).toBe(`#${secondId}`)
      expect(mobileActive.sectionTop).toBeGreaterThanOrEqual(0)
      expect(mobileActive.headingTop).toBeGreaterThanOrEqual(56)
      expect(mobileActive.headingTop).toBeLessThanOrEqual(80)
      expect(mobileActive.prevPlateBottom).not.toBeNull()
      expect(mobileActive.prevPlateBottom!).toBeLessThanOrEqual(1)
    }
    finally {
      await mobileContext.close()
    }
  })

  test('preserves early pre-hydration clicks during slow catalog loading without hydration errors', async ({ page }) => {
    const pageErrors: string[] = []
    const hydrationWarnings: string[] = []
    page.on('pageerror', err => pageErrors.push(err.message))
    page.on('console', (msg) => {
      if ((msg.type() === 'error' || msg.type() === 'warning') && /hydration|did not match|recoverable error/i.test(msg.text()))
        hydrationWarnings.push(msg.text())
    })

    let releaseCatalog!: () => void
    const catalogGate = new Promise<void>((r) => {
      releaseCatalog = r
    })
    let catalogRequestSeen!: () => void
    const catalogRequested = new Promise<void>((r) => {
      catalogRequestSeen = r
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

    const earlyInterestButton = page.locator('button[data-commission-interest-key]:not([disabled]):visible').first()
    const earlyInterestKey = await earlyInterestButton.getAttribute('data-commission-interest-key')
    await earlyInterestButton.click()
    await catalogRequested

    await characterPanel(page).locator('[data-load-archived-characters="true"]').click()
    await expect(root).toHaveAttribute('data-archived-pending-expand', 'true')

    releaseCatalog()
    await expect(root).toHaveAttribute('data-commission-list-hydrated', 'true')
    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'visible')
    await expect(page.locator(`button[data-commission-interest-key="${earlyInterestKey}"]`).first()).toBeDisabled()
    expect(pageErrors).toEqual([])
    expect(hydrationWarnings).toEqual([])
  })

  test('falls back cleanly when catalog fetch returns 404 and preserves native /timeline/ navigation', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', err => pageErrors.push(err.message))
    await page.route('**/catalog/home-display-catalog.*.json', route => route.fulfill({ status: 404, body: 'Not Found' }))

    await page.goto('/')
    await expectFixtureData(page)
    const timelineLink = page.locator('#spine-date')
    await timelineLink.hover()
    await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'failed')

    await Promise.all([
      page.waitForURL(url => url.pathname === '/timeline/'),
      timelineLink.click(),
    ])
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    expect(pageErrors).toEqual([])
  })

  test('desktop spine view switch preserves shallow scroll (<=1px drift), lands deep switches at listing entry, and Back restores deep position', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    const root = page.locator('#--------Commissions--------')
    const dateToggle = page.locator('#spine-date')
    const charToggle = page.locator('#spine-char')

    await dateToggle.hover()
    await expect(root).toHaveAttribute('data-commission-list-hydrated', 'true')

    const shallowY = await page.evaluate(() => {
      const listTop = document.getElementById('--------Commissions--------')!.getBoundingClientRect().top + window.scrollY
      return Math.max(40, Math.round(listTop - 160))
    })
    await page.evaluate(y => window.scrollTo(0, y), shallowY)
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))))
    const scrollBeforeShallow = await page.evaluate(() => window.scrollY)

    await dateToggle.click()
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    await expect(dateToggle).toHaveAttribute('aria-current', 'page')
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeShallow)).toBeLessThanOrEqual(1)

    await charToggle.click()
    await expect(characterPanel(page)).toBeVisible()
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeShallow)).toBeLessThanOrEqual(1)

    const deepY = await page.evaluate(() => Math.min(2000, Math.max(900, Math.round(document.documentElement.scrollHeight * 0.5))))
    await page.evaluate(y => window.scrollTo(0, y), deepY)
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))))
    const scrollBeforeDeep = await page.evaluate(() => window.scrollY)

    await dateToggle.click()
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    const listBoxAfterDeep = (await root.boundingBox())!
    expect(listBoxAfterDeep.y).toBeGreaterThanOrEqual(16)
    expect(listBoxAfterDeep.y).toBeLessThanOrEqual(36)

    await page.goBack()
    await expect(characterPanel(page)).toBeVisible()
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeDeep)).toBeLessThanOrEqual(40)
  })
})

test.describe('mobile bare corners, narrow-viewport layout guards, scroll restore, and touch targets', () => {
  test.use({
    viewport: { width: 390, height: 844 },
  })

  test('mobile corners stay bare at top, gain paper wash past 12px, hide downward, restore upward, and toggle theme', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)

    const cornerLeft = page.locator('#corner-left')
    const cornerRight = page.locator('#corner-right')
    await expect(cornerLeft).toHaveClass(/is-directory-visible/)
    await expect(cornerRight).not.toHaveClass(/is-scrolled/)

    const mobileArchivedOrder = await page.locator('#dir-names-character').evaluate((strip) => {
      const btn = strip.querySelector<HTMLElement>('button[data-toggle-archived-dir="true"]')!
      const firstCharNum = strip.querySelector<HTMLElement>('a[data-dir-section-id] .num')!.getBoundingClientRect()
      const label = btn.querySelector<HTMLElement>('[data-i18n-control="archivedCharacters"]')!.getBoundingClientRect()
      const cue = btn.querySelector<HTMLElement>('.disclosure-cue')!.getBoundingClientRect()
      const count = btn.querySelector<HTMLElement>('.num')!.getBoundingClientRect()
      return {
        labelBeforeCue: label.right <= cue.left + 0.5,
        cueBeforeCount: cue.right <= count.left + 0.5,
        countAlignedWithColumn: Math.abs(count.right - firstCharNum.right) <= 1,
      }
    })
    expect(mobileArchivedOrder).toEqual({
      labelBeforeCue: true,
      cueBeforeCount: true,
      countAlignedWithColumn: true,
    })

    await page.evaluate(() => window.scrollTo(0, 40))
    await expect(cornerRight).toHaveClass(/is-scrolled/)
    await expect(cornerRight).not.toHaveClass(/is-scroll-hidden/)

    await page.evaluate(() => window.scrollTo(0, 950))
    await expect(cornerLeft).toHaveClass(/is-scroll-hidden/)
    await expect(cornerRight).toHaveClass(/is-scroll-hidden/)

    await page.evaluate(() => window.scrollTo(0, 880))
    await expect(cornerLeft).not.toHaveClass(/is-directory-visible/)
    await expect(cornerLeft).not.toHaveClass(/is-scroll-hidden/)
    await expect(cornerRight).not.toHaveClass(/is-scroll-hidden/)

    await page.locator('#theme-corner-btn').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect(await page.evaluate(() => localStorage.getItem('afterlight-theme'))).toBe('dark')
  })

  test('narrow 320px enlarged-font toggle keeps 0px floor/Room 1 shift & inert inactive strip, and 360px JA avoids corner overlap', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 })
    await page.goto('/')
    await expectFixtureData(page)
    await page.addStyleTag({ content: 'html { font-size: 20px !important; }' })

    const root = page.locator('#--------Commissions--------')
    const dateLink = page.locator('#directory .dir-modes a[data-view-mode="timeline"]')
    const charLink = page.locator('#directory .dir-modes a[data-view-mode="character"]')
    await dateLink.focus()
    await expect(root).toHaveAttribute('data-commission-list-hydrated', 'true')
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))))

    const measure = () => page.evaluate(() => {
      const floor = document.querySelector<HTMLElement>('#directory .dir-floor')!
      const room = document.querySelector<HTMLElement>('[data-commission-view-panel][data-commission-view-active="true"] .room-title')!
      const charStrip = document.getElementById('dir-names-character')!
      const timelineStrip = document.getElementById('dir-names-timeline')!
      return {
        floorTop: floor.getBoundingClientRect().top,
        roomTop: room.getBoundingClientRect().top,
        charInert: charStrip.inert || charStrip.hasAttribute('inert'),
        timelineInert: timelineStrip.inert || timelineStrip.hasAttribute('inert'),
      }
    })
    const waitSettle = () => page.evaluate(async () => {
      const panel = document.querySelector<HTMLElement>('[data-commission-view-panel][data-commission-view-active="true"]')
      if (panel && typeof panel.getAnimations === 'function')
        await Promise.allSettled(panel.getAnimations().map(a => a.finished))
      await new Promise(r => requestAnimationFrame(() => r(undefined)))
    })

    const initial = await measure()
    expect(initial.charInert).toBe(false)
    expect(initial.timelineInert).toBe(true)

    await dateLink.click()
    await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
    await waitSettle()
    const onTimeline = await measure()
    expect(Math.abs(onTimeline.floorTop - initial.floorTop)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(onTimeline.roomTop - initial.roomTop)).toBeLessThanOrEqual(0.5)
    expect(onTimeline.charInert).toBe(true)
    expect(onTimeline.timelineInert).toBe(false)

    await dateLink.focus()
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => document.activeElement?.closest('[data-directory-names]')?.id ?? null)).toBe('dir-names-timeline')

    await charLink.click()
    await expect(characterPanel(page)).toBeVisible()
    await waitSettle()
    const backChar = await measure()
    expect(Math.abs(backChar.floorTop - initial.floorTop)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(backChar.roomTop - initial.roomTop)).toBeLessThanOrEqual(0.5)

    // Narrow 360px JA route: zero horizontal overflow, clear top-corner gap, and scrolled mutual exclusion of #mobile-top-lang.
    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto('/ja/')
    await expectFixtureData(page)
    const jaMetrics = await page.evaluate(() => {
      const topLang = document.getElementById('mobile-top-lang')!
      const cornerRight = document.getElementById('corner-right')!
      return {
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        gap: cornerRight.getBoundingClientRect().left - topLang.getBoundingClientRect().right,
        topLangInert: topLang.inert || topLang.hasAttribute('inert'),
      }
    })
    expect(jaMetrics.overflow).toBe(false)
    expect(jaMetrics.gap).toBeGreaterThanOrEqual(24)
    expect(jaMetrics.topLangInert).toBe(false)

    await page.evaluate(() => window.scrollTo(0, 950))
    await expect(page.locator('#corner-left')).not.toHaveClass(/is-directory-visible/)
    expect(await page.evaluate(() => {
      const el = document.getElementById('mobile-top-lang')!
      return { visibility: getComputedStyle(el).visibility, inert: el.inert || el.hasAttribute('inert') }
    })).toEqual({ visibility: 'hidden', inert: true })
  })

  test('reload restores expanded archived position inside archived, resets collapsed at top, and bottom expand does not jump to footer', async ({ page }) => {
    await page.goto('/')
    await expectFixtureData(page)
    await page.evaluate(async () => {
      if ('fonts' in document)
        await document.fonts.ready
    })

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
    const bottomScrollBefore = await page.evaluate(() => window.scrollY)
    await expandArchived(page)
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - bottomScrollBefore)).toBeLessThanOrEqual(2)

    const hash = await entryHash(page, 'Orion Vale', 301)
    const entry = characterPanel(page).locator(hash)
    await entry.evaluate(el => el.scrollIntoView({ block: 'start' }))
    await expectNearTop(entry)
    const before = await page.evaluate(() => window.scrollY)

    await page.reload()
    await expectFixtureData(page)
    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'visible')
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThanOrEqual(40)
    await expectNearTop(entry)

    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement)
        document.activeElement.blur()
      window.scrollTo(0, 0)
    })
    await page.reload()
    await expectFixtureData(page)
    await expect(characterPanel(page)).toHaveAttribute('data-archived-visibility', 'hidden')
    await expect(characterPanel(page).locator('[data-archived-sections-container="true"] [data-character-section="true"]')).toHaveCount(0)
  })

  test('mobile coarse-pointer controls meet 44x44px touch target floor', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    })
    const page = await context.newPage()
    try {
      await page.addInitScript(() => localStorage.setItem('hasConfirmedAge', String(Date.now())))
      await page.goto('/')
      await expectFixtureData(page)

      const boxes = await page.evaluate(() => {
        const measure = (s: string) => {
          const r = document.querySelector<HTMLElement>(s)?.getBoundingClientRect()
          return r
            ? {
                width: Math.round(r.width),
                height: Math.round(r.height),
              }
            : null
        }
        return {
          indexBtn: measure('#open-index-btn'),
          findBtn: measure('#corner-find'),
          themeBtn: measure('#theme-corner-btn'),
          galleryDateLink: measure('[data-commission-entry="true"] .label-date'),
          galleryActionControl: measure('[data-commission-entry="true"] .label-links > *'),
        }
      })
      for (const [name, box] of Object.entries(boxes)) {
        expect(box, `${name} box`).not.toBeNull()
        expect(box!.width, `${name} width`).toBeGreaterThanOrEqual(44)
        expect(box!.height, `${name} height`).toBeGreaterThanOrEqual(44)
      }

      // Character view renders 4-digit YYYY with full-date title/aria-label; Timeline renders MM/dd; Search restores YYYY/MM/DD.
      const charDate = await page.evaluate(() => {
        const el = document.querySelector<HTMLAnchorElement>('[data-commission-entry="true"] .label-date')
        return {
          text: el?.textContent?.trim() ?? '',
          title: el?.getAttribute('title'),
          ariaLabel: el?.getAttribute('aria-label'),
          datetime: el?.querySelector('time')?.getAttribute('datetime'),
        }
      })
      expect(charDate.text).toMatch(/^\d{4}$/)
      expect(charDate.title).toMatch(/^\d{4}\/\d{2}\/\d{2}$/)
      expect(charDate.ariaLabel).toBe(charDate.title)
      expect(charDate.datetime).toMatch(/^\d{4}-\d{2}-\d{2}$/)

      // Verify wrapped 3-part wall-label geometry on 390px mobile in Character view:
      // when title + multiple links overflow 1 row, date stays flush-right on row 1,
      // .label-links wraps left-aligned to row 2 beneath .label-left, and touch boxes do not overlap.
      const charWrappedGeometry = await page.evaluate(() => {
        const card = document.querySelector<HTMLElement>('[data-commission-entry="true"]')
        if (!card)
          return null
        const label = card.querySelector<HTMLElement>('.wall-label')
        const left = card.querySelector<HTMLElement>('.label-left')
        const date = card.querySelector<HTMLElement>('.label-date')
        const links = card.querySelector<HTMLElement>('.label-links')
        if (!label || !left || !date || !links)
          return null
        const work = document.createElement('span')
        work.className = 'label-work'
        work.textContent = 'Summer Vacation'
        left.appendChild(work)
        const extraLink = document.createElement('a')
        extraLink.className = 'label-link'
        extraLink.textContent = 'Design'
        links.prepend(extraLink)
        const labelRect = label.getBoundingClientRect()
        const paddingRight = Number.parseFloat(getComputedStyle(label).paddingRight) || 0
        const contentRight = labelRect.right - paddingRight
        const leftRect = left.getBoundingClientRect()
        const dateRect = date.getBoundingClientRect()
        const linksRect = links.getBoundingClientRect()
        const firstLinkRect = extraLink.getBoundingClientRect()
        work.remove()
        extraLink.remove()
        return {
          sameFirstRow: Math.abs(leftRect.top - dateRect.top) < 16,
          dateFlushRight: Math.abs(dateRect.right - contentRight) <= 2,
          linksWrappedBelow: linksRect.top > dateRect.top + 16,
          linksLeftAligned: Math.abs(linksRect.left - leftRect.left) <= 2,
          noVerticalTapOverlap: firstLinkRect.top >= dateRect.bottom - 1,
        }
      })
      expect(charWrappedGeometry).not.toBeNull()
      expect(charWrappedGeometry!.sameFirstRow).toBe(true)
      expect(charWrappedGeometry!.dateFlushRight).toBe(true)
      expect(charWrappedGeometry!.linksWrappedBelow).toBe(true)
      expect(charWrappedGeometry!.linksLeftAligned).toBe(true)
      expect(charWrappedGeometry!.noVerticalTapOverlap).toBe(true)

      await page.locator('#directory .dir-modes a[href*="/timeline"]').click()
      await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
      const timelineDate = await page.evaluate(() => {
        const el = document.querySelector<HTMLAnchorElement>('[data-commission-entry="true"] .label-date')
        return {
          text: el?.textContent?.trim() ?? '',
          title: el?.getAttribute('title'),
          ariaLabel: el?.getAttribute('aria-label'),
          datetime: el?.querySelector('time')?.getAttribute('datetime'),
        }
      })
      expect(timelineDate.text).toMatch(/^\d{2}\/\d{2}$/)
      expect(timelineDate.title).toMatch(/^\d{4}\/\d{2}\/\d{2}$/)
      expect(timelineDate.ariaLabel).toBe(timelineDate.title)
      expect(timelineDate.datetime).toMatch(/^\d{4}-\d{2}-\d{2}$/)

      // Extreme-overflow guard in Timeline view: when character + artist + title already fill row 1,
      // date + links wrap together left-aligned onto row 2 without overlapping row 1's character touch target.
      const extremeWrapGeometry = await page.evaluate(() => {
        const card = document.querySelector<HTMLElement>('[data-commission-entry="true"]')
        if (!card)
          return null
        const left = card.querySelector<HTMLElement>('.label-left')
        const charLink = card.querySelector<HTMLElement>('.label-char')
        const date = card.querySelector<HTMLElement>('.label-date')
        const links = card.querySelector<HTMLElement>('.label-links')
        if (!left || !charLink || !date || !links)
          return null
        const work = document.createElement('span')
        work.className = 'label-work'
        work.textContent = 'Summer Vacation'
        left.appendChild(work)
        const leftRect = left.getBoundingClientRect()
        const charRect = charLink.getBoundingClientRect()
        const dateRect = date.getBoundingClientRect()
        const linksRect = links.getBoundingClientRect()
        work.remove()
        return {
          dateWrappedBelow: dateRect.top > leftRect.top + 16,
          dateLeftAligned: Math.abs(dateRect.left - leftRect.left) <= 2,
          linksSameSecondRow: Math.abs(linksRect.top - dateRect.top) < 16,
          noVerticalTapOverlap: dateRect.top >= charRect.bottom - 1,
        }
      })
      expect(extremeWrapGeometry).not.toBeNull()
      expect(extremeWrapGeometry!.dateWrappedBelow).toBe(true)
      expect(extremeWrapGeometry!.dateLeftAligned).toBe(true)
      expect(extremeWrapGeometry!.linksSameSecondRow).toBe(true)
      expect(extremeWrapGeometry!.noVerticalTapOverlap).toBe(true)
    }
    finally {
      await context.close()
    }
  })
})

test.describe('default-locked Afterlight 18+ age gate', () => {
  test('locks artwork and adult links by default, positions bottom bar beside desktop spine, unlocks with 0 CLS, and hides bar on confirmed reload', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: 'light',
      locale: 'en-US',
    })
    const page = await context.newPage()
    const unexpectedRequests: string[] = []
    const lockedArtworkRequests: string[] = []
    let confirmed = false

    page.on('request', (req) => {
      const url = req.url()
      if (/SearchSpotlightIsland|home-display-catalog/i.test(url))
        unexpectedRequests.push(url)
      if (!confirmed && /\/_astro\/.+\.webp(?:\?|$)/i.test(url))
        lockedArtworkRequests.push(url)
    })

    try {
      await page.addInitScript(() => {
        const win = window as unknown as { __clsScore: number }
        win.__clsScore = 0
        try {
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as Array<PerformanceEntry & { value?: number, hadRecentInput?: boolean }>) {
              if (!entry.hadRecentInput && typeof entry.value === 'number')
                win.__clsScore += entry.value
            }
          }).observe({ type: 'layout-shift', buffered: true })
        }
        catch {
          // Ignore unsupported entry type.
        }
      })

      await page.goto('/')
      const bar = page.locator('[data-age-gate-bar="true"]')
      await expect(bar).toBeVisible()
      expect(lockedArtworkRequests).toEqual([])
      expect(unexpectedRequests).toEqual([])

      const barAnchorBox = await page.locator('[data-age-gate-bar-anchor="true"]').boundingBox()
      expect(Math.round(barAnchorBox!.x)).toBe(60)

      const lockedState = await page.evaluate(() => ({
        ageConfirmed: document.documentElement.dataset.ageConfirmed ?? null,
        gate: document.documentElement.dataset.gate ?? null,
        imgsWithSrc: Array.from(document.querySelectorAll('[data-commission-image="true"] img')).filter(i => i.hasAttribute('src') || i.hasAttribute('srcset')).length,
        linksWithHref: Array.from(document.querySelectorAll('a[data-locked-href]')).filter(l => l.hasAttribute('href')).length,
        staticPreloads: document.querySelectorAll('link[rel="preload"][as="image"]').length,
      }))
      expect(lockedState).toEqual({
        ageConfirmed: null,
        gate: 'locked',
        imgsWithSrc: 0,
        linksWithHref: 0,
        staticPreloads: 0,
      })

      // Locked-plate pointer click nudges dock without stealing focus and restarts CSS animation on second tap.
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
      expect(await page.evaluate(() => {
        const dock = document.querySelector<HTMLElement>('[data-age-gate-bar="true"]')
        const btn = document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')
        return {
          nudge: dock?.dataset.nudge ?? null,
          activeIsConfirm: document.activeElement === btn,
          confirmFocusVisible: btn?.matches(':focus-visible') ?? false,
          ageConfirmed: document.documentElement.dataset.ageConfirmed ?? null,
        }
      })).toEqual({
        nudge: 'true',
        activeIsConfirm: false,
        confirmFocusVisible: false,
        ageConfirmed: null,
      })

      await page.waitForFunction(() => {
        const btn = document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')
        const ring = btn?.getAnimations({ subtree: true }).find((a) => {
          const name = (a as CSSAnimation).animationName
          return name === 'age-gate-cta-ring' || name === 'afterlight-nudge'
        })
        return typeof ring?.currentTime === 'number' && ring.currentTime >= 180
      })
      await page.evaluate(() => {
        document.querySelector<HTMLElement>('[data-commission-veil="true"]')?.click()
      })
      await expect.poll(async () => page.evaluate(() => {
        const btn = document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')
        const ring = btn?.getAnimations({ subtree: true }).find((a) => {
          const name = (a as CSSAnimation).animationName
          return name === 'age-gate-cta-ring' || name === 'afterlight-nudge'
        })
        return typeof ring?.currentTime === 'number'
          ? ring.currentTime
          : Number.POSITIVE_INFINITY
      })).toBeLessThan(180)

      confirmed = true
      await page.locator('[data-age-gate-confirm]').click()
      await expect(bar).toBeHidden()

      const unlockedState = await page.evaluate(() => {
        const imgs = Array.from(document.querySelectorAll('[data-commission-image="true"] img'))
        const links = Array.from(document.querySelectorAll('a[data-locked-href]'))
        return {
          ageConfirmed: document.documentElement.dataset.ageConfirmed ?? null,
          gate: document.documentElement.dataset.gate ?? null,
          imgsMatched: imgs.filter(i => Boolean(i.getAttribute('src'))).length === imgs.length,
          linksMatched: links.filter(l => Boolean(l.getAttribute('href'))).length === links.length,
          clsScore: (window as unknown as { __clsScore: number }).__clsScore,
        }
      })
      expect(unlockedState).toMatchObject({
        ageConfirmed: 'true',
        gate: 'open',
        imgsMatched: true,
        linksMatched: true,
      })
      expect(unlockedState.clsScore).toBeLessThanOrEqual(0.001)

      await page.reload()
      const reloadState = await page.evaluate(() => {
        const barAnchor = document.querySelector<HTMLElement>('[data-age-gate-bar-anchor="true"]')
        return {
          ageConfirmedInitial: document.documentElement.dataset.ageConfirmedInitial ?? null,
          barDisplay: barAnchor
            ? getComputedStyle(barAnchor).display
            : null,
          clsScore: (window as unknown as { __clsScore: number }).__clsScore,
        }
      })
      expect(reloadState).toMatchObject({ ageConfirmedInitial: 'true', barDisplay: 'none' })
      expect(reloadState.clsScore).toBeLessThanOrEqual(0.001)
      expect(unexpectedRequests).toEqual([])
    }
    finally {
      await context.close()
    }
  })
})

test.describe('multi-slot opening plate rotation & streaming boot invariants', () => {
  function buildMultiSlotHtml(baseHtml: string) {
    const galleryIds = [
      ...new Set([
        ...baseHtml.matchAll(/data-commission-public-id="([^"]+)"/g),
      ].map(m => m[1]!)),
    ].slice(0, 3)
    expect(galleryIds).toHaveLength(3)
    const poolSlots = galleryIds.map((id, i) => ({
      id,
      k: `a:pool-slot-${i}`,
      s: `a:pool-slot-${i}_768@768|pool-slot-${i}@1280`,
    }))
    const slotsMarkup = poolSlots.map((slot, i) => `
      <div class="opening-plate-slot" data-lead-slot="${i}">
        <figure class="exhibit-plate" data-opening-lead-plate="true" data-opening-lead-public-id="${slot.id}" data-side="left">
          <div class="art-stage"><div data-commission-image="true" style="aspect-ratio:1280 / 525;--lq-a:#345;--lq-b:#456;--lq-c:#567;--lq-d:#678" class="art-surface">
            <img data-img-k="${slot.k}" data-img-s="${slot.s}" data-img-a="Pool slot ${i}" width="1280" height="525" sizes="(min-width: 64rem) 640px, (min-width: 48rem) 768px, 100vw" alt="Age-restricted preview" loading="${i === 0
              ? 'eager'
              : 'lazy'}" decoding="${i === 0
              ? 'sync'
              : 'async'}" fetchpriority="${i === 0
              ? 'high'
              : 'low'}">
            <div data-commission-veil="true" aria-hidden="true" class="veil"></div>
          </div></div>
        </figure>
      </div>`).join('')
    const html = baseHtml
      .replace(/openingPlatePreloads\s*=\s*\[[\s\S]*?\](?=[;,\n])/, `openingPlatePreloads = ${JSON.stringify(poolSlots)}`)
      .replace(/prioritySizes\s*=\s*"[^"]*"/, 'prioritySizes = "(min-width: 64rem) 640px, (min-width: 48rem) 768px, 100vw"')
      .replace(/<div\s+id="opening-plate"[\s\S]*?<\/div>\s*(?=<script\s[^>]*data-opening-plate-promote|<section\s+class="directory-band")/, `<div id="opening-plate" data-opening-lead-public-id="${poolSlots[0]!.id}">${slotsMarkup}</div>\n`)
    return { html, poolSlots }
  }

  test('rotates without consecutive repeat across reload, injects single active preload, promotes only active slot, and leaks 0 requests while locked', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    })
    const page = await context.newPage()
    const requested: string[] = []
    let activePoolIds: string[] = []

    await page.addInitScript(() => {
      if (location.origin !== 'null')
        localStorage.setItem('hasConfirmedAge', String(Date.now()))
    })
    await page.route('**/_astro/pool-slot-*.webp', async (route) => {
      requested.push(new URL(route.request().url()).pathname)
      await route.fulfill({ status: 200, contentType: 'image/webp', body: DUMMY_WEBP })
    })
    await page.route(url => url.pathname === '/', async (route) => {
      const response = await route.fetch()
      const { html, poolSlots } = buildMultiSlotHtml(await response.text())
      activePoolIds = poolSlots.map(s => s.id)
      await route.fulfill({ response, body: html })
    })

    try {
      let prevSlot: string | null = null
      for (const reload of [false, true]) {
        requested.length = 0
        await (reload
          ? page.reload()
          : page.goto('/'))
        await expectFixtureData(page)

        const state = await page.evaluate((candidateIds) => {
          const leadSlot = document.documentElement.dataset.leadSlot ?? null
          const slots = Array.from(document.querySelectorAll<HTMLElement>('#opening-plate .opening-plate-slot')).map((s) => {
            const img = s.querySelector('img')
            return {
              slot: s.dataset.leadSlot ?? null,
              visible: getComputedStyle(s).display !== 'none',
              src: img?.getAttribute('src') ?? null,
              srcSet: img?.getAttribute('srcset') ?? null,
              fetchPriority: img?.getAttribute('fetchpriority') ?? null,
            }
          })
          const preloads = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="image"]')).map(link => ({
            href: link.getAttribute('href'),
            imageSrcSet: link.getAttribute('imagesrcset'),
            fetchPriority: link.getAttribute('fetchpriority'),
          }))
          const galleryRetainedCount = candidateIds.filter(id =>
            Boolean(document.querySelector(`#--------Commissions-------- [data-commission-entry="true"][data-commission-public-id="${id}"]`)),
          ).length
          return {
            leadSlot,
            slots,
            preloads,
            galleryRetainedCount,
          }
        }, activePoolIds)

        expect(['0', '1', '2']).toContain(state.leadSlot)
        if (prevSlot !== null)
          expect(state.leadSlot).not.toBe(prevSlot)
        prevSlot = state.leadSlot

        const expectedSrc = `/_astro/pool-slot-${state.leadSlot}.webp`
        const expectedSrcSet = `/_astro/pool-slot-${state.leadSlot}_768.webp 768w, /_astro/pool-slot-${state.leadSlot}.webp 1280w`
        expect(state.galleryRetainedCount).toBe(3)
        expect(state.preloads).toEqual([
          { href: expectedSrc, imageSrcSet: expectedSrcSet, fetchPriority: 'high' },
        ])
        expect(state.slots.filter(s => s.visible).map(s => s.slot)).toEqual([state.leadSlot])
        for (const s of state.slots) {
          if (s.slot === state.leadSlot) {
            expect(s.src).toBe(expectedSrc)
            expect(s.srcSet).toBe(expectedSrcSet)
            expect(s.fetchPriority).toBe('high')
          }
          else {
            expect(s.src).toBeNull()
            expect(s.srcSet).toBeNull()
            expect(s.fetchPriority).toBe('low')
          }
        }
        expect(requested.length).toBeGreaterThanOrEqual(1)
        expect(requested.every(p => new RegExp(`^/_astro/pool-slot-${state.leadSlot}(?:_768)?\\.webp$`).test(p))).toBe(true)
      }
    }
    finally {
      await context.close()
    }

    // Default-locked visitor: 0 preloads, 0 image requests, 0 src/srcset across all 3 slots.
    const lockedContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    })
    const lockedPage = await lockedContext.newPage()
    const lockedRequests: string[] = []
    await lockedPage.route('**/_astro/pool-slot-*.webp', async (route) => {
      lockedRequests.push(route.request().url())
      await route.fulfill({ status: 200, contentType: 'image/webp', body: DUMMY_WEBP })
    })
    await lockedPage.route(url => url.pathname === '/', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, body: buildMultiSlotHtml(await response.text()).html })
    })
    try {
      await lockedPage.goto('/')
      expect(await lockedPage.evaluate(() => ({
        preloads: document.querySelectorAll('link[rel="preload"][as="image"]').length,
        imgsWithSrc: Array.from(document.querySelectorAll('#opening-plate img')).filter(i => i.hasAttribute('src') || i.hasAttribute('srcset')).length,
        visibleSlots: Array.from(document.querySelectorAll<HTMLElement>('#opening-plate .opening-plate-slot')).filter(s => getComputedStyle(s).display !== 'none').length,
      }))).toEqual({ preloads: 0, imgsWithSrc: 0, visibleSlots: 1 })
      expect(lockedRequests).toEqual([])
    }
    finally {
      await lockedContext.close()
    }

    // Lighthouse UA always picks deterministic slot 0 with single-slot preload.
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
      await route.fulfill({ response, body: buildMultiSlotHtml(await response.text()).html })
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
  })

  test('/404 page preserves typography scale, desktop spine gutter, and zero Home font preloads across mobile & desktop', async ({ page }) => {
    for (const vp of [
      { width: 390, height: 844, expectedBodyPadStart: 0 },
      { width: 1280, height: 800, expectedBodyPadStart: 60 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      const res = await page.goto('/404')
      expect(res).not.toBeNull()
      await expect(page.locator('[data-not-found-page="true"]')).toBeVisible()

      const metrics = await page.evaluate(() => {
        const htmlCs = getComputedStyle(document.documentElement)
        const bodyCs = getComputedStyle(document.body)
        const bodyText = document.querySelector<HTMLElement>('[data-not-found-page="true"] p:nth-of-type(2)')!
        const textCs = getComputedStyle(bodyText)
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          fontPreloads: document.querySelectorAll('link[rel="preload"][as="font"]').length,
          bodyPadStart: Math.round(Number.parseFloat(bodyCs.paddingInlineStart)),
          htmlLineHeight: Math.round(Number.parseFloat(htmlCs.lineHeight)),
          bodyFontSize: Number.parseFloat(textCs.fontSize),
          zenFontVar: htmlCs.getPropertyValue('--font-zen-kaku-gothic-new').trim(),
          fontSansVar: htmlCs.getPropertyValue('--font-sans'),
          htmlFontFamily: htmlCs.fontFamily,
        }
      })
      expect(metrics.overflow).toBe(false)
      expect(metrics.fontPreloads).toBe(0)
      expect(metrics.bodyPadStart).toBe(vp.expectedBodyPadStart)
      expect(metrics.htmlLineHeight).toBe(28)
      expect(metrics.bodyFontSize).toBeCloseTo(
        vp.width >= 640
          ? 15
          : 13,
        1,
      )
      expect(metrics.zenFontVar.length).toBeGreaterThan(0)
      expect(metrics.fontSansVar).toMatch(/zen kaku gothic new/i)
      expect(metrics.htmlFontFamily).toMatch(/zen kaku gothic new/i)
    }
  })

  test('streaming HTML promotes opening plate & hides mobile Index from Frame 0, and slow scrolled reload syncs #directory before reveal', async ({ browser, baseURL }) => {
    const baseHtml = await (await fetch(`${baseURL!}/`)).text()
    const { html: patchedHtml } = buildMultiSlotHtml(baseHtml)

    // 1. Mid-stream before #directory arrives: #corner-left stays hidden at Frame 0 and active opening plate is already promoted.
    const streamProxy = await startChunkedProxy({
      upstreamBase: baseURL!,
      html: patchedHtml,
      splitMarker: '<section class="directory-band"',
      shouldChunk: () => true,
    })
    const streamCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    })
    const streamPage = await streamCtx.newPage()
    try {
      await streamPage.addInitScript(() => {
        if (location.origin !== 'null')
          localStorage.setItem('hasConfirmedAge', String(Date.now()))
      })
      const gotoPromise = streamPage.goto(streamProxy.url, { waitUntil: 'domcontentloaded' })
      await streamProxy.chunk1Sent
      await streamPage.waitForFunction(() => Boolean(document.querySelector('#opening-plate img[src]')))

      const midStream = await streamPage.evaluate(() => {
        const cornerLeft = document.getElementById('corner-left')!
        const cs = getComputedStyle(cornerLeft)
        const leadSlot = document.documentElement.dataset.leadSlot ?? '0'
        const activeImg = document.querySelector<HTMLImageElement>(`#opening-plate .opening-plate-slot[data-lead-slot="${leadSlot}"] img`)
        return {
          hasDirectoryYet: Boolean(document.getElementById('directory')),
          hasListYet: Boolean(document.getElementById('--------Commissions--------')),
          cornerBoot: document.documentElement.dataset.cornerBoot ?? null,
          cornerOpacity: cs.opacity,
          cornerVisibility: cs.visibility,
          activeImgSrc: activeImg?.getAttribute('src') ?? null,
          activeImgSrcSet: activeImg?.getAttribute('srcset') ?? null,
          activeImgDecoding: activeImg?.getAttribute('decoding') ?? null,
          activeWrapperLoaded: activeImg?.parentElement?.hasAttribute('data-loaded') ?? false,
        }
      })
      expect(midStream).toMatchObject({
        hasDirectoryYet: false,
        hasListYet: false,
        cornerBoot: 'hide-left',
        cornerOpacity: '0',
        cornerVisibility: 'hidden',
        activeImgDecoding: 'sync',
        activeWrapperLoaded: true,
      })
      expect(midStream.activeImgSrc).toMatch(/^\/_astro\/pool-slot-\d\.webp$/)
      expect(midStream.activeImgSrcSet).toContain('_768.webp 768w')

      streamProxy.releaseChunk2()
      await gotoPromise
      await expect(streamPage.locator('#corner-left')).toHaveClass(/is-directory-visible/)
    }
    finally {
      await streamCtx.close()
      await streamProxy.close()
    }

    // 2. Slow scrolled reload (>220ms failsafe timeout) syncs #directory visibility before revealing page.
    let stallReload = false
    const slowProxy = await startChunkedProxy({
      upstreamBase: baseURL!,
      html: baseHtml,
      splitMarker: '<div data-home-scroll-restore-shell="true"',
      shouldChunk: () => stallReload,
    })
    const slowCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    })
    const slowPage = await slowCtx.newPage()
    try {
      await slowPage.addInitScript(() => {
        if (location.origin !== 'null')
          localStorage.setItem('hasConfirmedAge', String(Date.now()))
      })
      await slowPage.goto(slowProxy.url)
      await slowPage.evaluate(() => window.scrollTo(0, 600))
      await slowPage.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))))

      stallReload = true
      const reloadPromise = slowPage.reload({ waitUntil: 'domcontentloaded' })
      await slowProxy.chunk1Sent
      await slowPage.waitForFunction(() => document.documentElement.dataset.homeScrollRestoreTimedOut === 'true')

      const timedOut = await slowPage.evaluate(() => {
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
      expect(timedOut).toEqual({
        hasDirectory: true,
        hasListYet: false,
        cornerBoot: null,
        isDirectoryVisible: true,
        opacity: '0',
        visibility: 'hidden',
      })

      slowProxy.releaseChunk2()
      await reloadPromise
    }
    finally {
      await slowCtx.close()
      await slowProxy.close()
    }
  })

  test('renders strictly monolingual character names across /, /ja/, /zh-tw/ with stable #slugs and in-place SSR locale switching', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })

    // 1. Default English (/): English names only, zero Japanese/Traditional Chinese leaks.
    await page.goto('/')
    await expectFixtureData(page)
    await expect(page.locator('#dir-names-character a[data-dir-section-id="lumi-verde"] > span').first()).toHaveText('Lumi Verde')
    await expect(page.locator('#title-lumi-verde')).toHaveText('Lumi Verde')
    await expect(page.locator('#title-kaede')).toHaveText('枫霜 Kaede')
    await expect(page.locator('#dir-archived-list a[data-section-id="orion-vale"] > span').first()).not.toHaveAttribute('data-char-name-en', /.+/)
    expect(await page.locator('#title-lumi-verde').textContent()).not.toContain('ルミ')

    // 2. Japanese (/ja/): localized JA names on translated chars, English fallback with lang="en" on Orion Vale, stable #slugs.
    await page.goto('/ja/')
    await expectFixtureData(page)
    await expect(page.locator('#dir-names-character a[data-dir-section-id="lumi-verde"] > span').first()).toHaveText('ルミ・ヴェルデ')
    await expect(page.locator('#dir-names-character a[data-dir-section-id="kaede"] > span').first()).toHaveText('楓霜カエデ')
    await expect(page.locator('#title-lumi-verde')).toHaveText('ルミ・ヴェルデ')
    await expect(page.locator('#title-kaede')).toHaveText('楓霜カエデ')
    await expect(page.locator('#dir-archived-list a[data-section-id="orion-vale"] > span').first()).toHaveText('Orion Vale')
    await expect(page.locator('#dir-archived-list a[data-section-id="orion-vale"] > span').first()).toHaveAttribute('lang', 'en')
    await expect(page.locator('#dir-archived-list a[data-section-id="orion-vale"] > span').first()).not.toHaveAttribute('data-char-name-en', /.+/)
    await expect(page.locator('#updates-list a').first()).toHaveText(/ルミ・ヴェルデ|楓霜カエデ/)
    expect(await page.locator('#title-lumi-verde').textContent()).not.toContain('Lumi')

    // 3. Traditional Chinese (/zh-tw/): Lumi Verde -> 露米・維爾德; Kaede (nameZhTw: null) -> English fallback with lang="en" (NEVER JA).
    await page.goto('/zh-tw/')
    await expectFixtureData(page)
    await expect(page.locator('#dir-names-character a[data-dir-section-id="lumi-verde"] > span').first()).toHaveText('露米・維爾德')
    const zhKaedeDirSpan = page.locator('#dir-names-character a[data-dir-section-id="kaede"] > span').first()
    await expect(zhKaedeDirSpan).toHaveText('枫霜 Kaede')
    await expect(zhKaedeDirSpan).toHaveAttribute('lang', 'en')
    await expect(page.locator('#title-lumi-verde')).toHaveText('露米・維爾德')
    await expect(page.locator('#title-kaede')).toHaveText('枫霜 Kaede')
    await expect(page.locator('#title-kaede')).toHaveAttribute('lang', 'en')

    // 4. In-place locale switch (en -> ja -> zh-tw -> en) updates #directory, #index-dialog, #updates-pop, and chapter <h2> without full reload.
    await page.goto('/')
    await expectFixtureData(page)
    // Warm list hydration before clicking locale switch so in-place switching activates.
    await page.locator('#spine-date').hover()
    await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'true')
    await page.evaluate(() => {
      ;(window as unknown as { __stayInPlaceMarker?: boolean }).__stayInPlaceMarker = true
    })

    await page.locator('.desktop-corner-lang a[data-locale="ja"]').click()
    await expect(page).toHaveURL(/\/ja\/$/)
    expect(await page.evaluate(() => (window as unknown as { __stayInPlaceMarker?: boolean }).__stayInPlaceMarker)).toBe(true)
    await expect(page.locator('#dir-names-character a[data-dir-section-id="lumi-verde"] > span').first()).toHaveText('ルミ・ヴェルデ')
    await expect(page.locator('#dir-archived-list a[data-section-id="orion-vale"] > span').first()).toHaveAttribute('lang', 'en')
    await expect(page.locator('#index-names-character a[data-index-section-id="lumi-verde"] > span').first()).toHaveText('ルミ・ヴェルデ')
    await expect(page.locator('#updates-list a').first()).toContainText('ルミ・ヴェルデ')
    await expect(page.locator('#title-lumi-verde')).toHaveText('ルミ・ヴェルデ')

    await page.locator('.desktop-corner-lang a[data-locale="zh-tw"]').click()
    await expect(page).toHaveURL(/\/zh-tw\/$/)
    await expect(page.locator('#dir-names-character a[data-dir-section-id="lumi-verde"] > span').first()).toHaveText('露米・維爾德')
    await expect(page.locator('#dir-names-character a[data-dir-section-id="kaede"] > span').first()).toHaveText('枫霜 Kaede')
    await expect(page.locator('#dir-names-character a[data-dir-section-id="kaede"] > span').first()).toHaveAttribute('lang', 'en')
    await expect(page.locator('#dir-archived-list a[data-section-id="orion-vale"] > span').first()).toHaveAttribute('lang', 'en')
    await expect(page.locator('#index-names-character a[data-index-section-id="lumi-verde"] > span').first()).toHaveText('露米・維爾德')
    await expect(page.locator('#title-kaede')).toHaveText('枫霜 Kaede')
    await expect(page.locator('#title-kaede')).toHaveAttribute('lang', 'en')

    await page.locator('.desktop-corner-lang a[data-locale="en"]').click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.locator('#dir-archived-list a[data-section-id="orion-vale"] > span').first()).not.toHaveAttribute('lang', /.+/)
  })
})
