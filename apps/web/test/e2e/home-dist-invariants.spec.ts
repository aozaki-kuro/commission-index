import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

const SIX_ROUTES = [
  { route: '/', viewMode: 'character', langPrefix: 'en' },
  { route: '/timeline/', viewMode: 'timeline', langPrefix: 'en' },
  { route: '/zh-tw/', viewMode: 'character', langPrefix: 'zh' },
  { route: '/zh-tw/timeline/', viewMode: 'timeline', langPrefix: 'zh' },
  { route: '/ja/', viewMode: 'character', langPrefix: 'ja' },
  { route: '/ja/timeline/', viewMode: 'timeline', langPrefix: 'ja' },
] as const

const HYDRATION_WARNING_PATTERN = /hydration|did not match|recoverable error|suppresshydrationwarning/i
const FORBIDDEN_MODULEPRELOAD_PATTERN = /(?:^|\/)(?:vendor-react|vendor-ui|vendor-search|fuse|homelocale|mountcommissionlisthydration|commissionlistview)[.\-_]/i

function attachRuntimeErrorCollector(page: Page) {
  const pageErrors: string[] = []
  const consoleErrors: string[] = []
  const hydrationWarnings: string[] = []

  page.on('pageerror', (error) => {
    pageErrors.push(error.message)
  })
  page.on('console', (message) => {
    const text = message.text()
    if (message.type() === 'error') {
      consoleErrors.push(text)
    }
    if ((message.type() === 'error' || message.type() === 'warning') && HYDRATION_WARNING_PATTERN.test(text)) {
      hydrationWarnings.push(text)
    }
  })

  return { pageErrors, consoleErrors, hydrationWarnings }
}

async function bypassAgeGate(page: Page) {
  await page.addInitScript(() => {
    if (location.origin === 'null')
      return
    try {
      localStorage.setItem('hasConfirmedAge', String(Date.now()))
    }
    catch {
      // Storage may intentionally be blocked in storage-disabled tests.
    }
  })
}

async function waitForIdleHydration(page: Page) {
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
}

async function expectElementInViewport(page: Page, selector: string, label: string) {
  const locator = page.locator(selector).first()
  await expect(locator, `${label} should be visible`).toBeVisible()
  await expect.poll(async () => {
    return locator.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return {
        width: rect.width,
        height: rect.height,
        top: rect.top,
        bottom: rect.bottom,
        viewportHeight: window.innerHeight,
      }
    })
  }, { message: `${label} should land inside the viewport` }).toEqual(expect.objectContaining({
    width: expect.any(Number),
    height: expect.any(Number),
  }))

  await expect.poll(async () => {
    return locator.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return rect.width > 0
        && rect.height > 0
        && rect.bottom > 0
        && rect.top >= -2
        && rect.top < window.innerHeight
    })
  }, { message: `${label} top edge should be inside viewport bounds` }).toBe(true)
}

test.describe('production dist HTTP headers and static isolation', () => {
  test('serves immutable hashed assets, no-cache HTML/pointers, null codeSha, and 404 for /admin', async ({ request }) => {
    for (const { route } of SIX_ROUTES) {
      const response = await request.get(route)
      expect(response.status(), `status for ${route}`).toBe(200)
      expect(response.headers()['cache-control'] ?? '', `cache-control for ${route}`).toContain('no-cache')
    }

    const versionPointer = await request.get('/search/home-search-version.json')
    expect(versionPointer.status()).toBe(200)
    expect(versionPointer.headers()['cache-control'] ?? '').toContain('no-cache')
    const versionJson = await versionPointer.json() as { v?: string }
    expect(versionJson.v).toMatch(/^[\da-f]{8,}$/)

    const searchEntries = await request.get(`/search/home-search-entries.${versionJson.v}.json`)
    expect(searchEntries.status()).toBe(200)
    expect(searchEntries.headers()['cache-control'] ?? '').toContain('immutable')

    const buildInfo = await request.get('/build-info.json')
    expect(buildInfo.status()).toBe(200)
    expect(buildInfo.headers()['cache-control'] ?? '').toContain('no-cache')
    const buildInfoJson = await buildInfo.json() as { codeSha?: unknown }
    expect(buildInfoJson.codeSha).toBeNull()

    for (const forbiddenAdminPath of ['/admin', '/admin/aliases', '/api/admin/bootstrap']) {
      const adminResponse = await request.get(forbiddenAdminPath)
      expect(adminResponse.status(), `public 404 isolation for ${forbiddenAdminPath}`).toBe(404)
    }
  })
})

test.describe('production dist 6-route DOM, preload, and hydration invariants', () => {
  test.beforeEach(async ({ page }) => {
    await bypassAgeGate(page)
  })

  for (const { route, viewMode, langPrefix } of SIX_ROUTES) {
    test(`${route} satisfies single-panel, unique-id, LCP preload, modulepreload, and strict hydration contracts`, async ({ page, request }) => {
      const errors = attachRuntimeErrorCollector(page)

      const response = await page.goto(route, { waitUntil: 'domcontentloaded' })
      expect(response?.status()).toBe(200)
      const initialHtml = await response!.text()
      const initialModulePreloads = Array.from(
        initialHtml.matchAll(/<link\s[^>]*rel=["']modulepreload["'][^>]*>/gi),
        match => match[0].match(/href=["']([^"']+)["']/i)?.[1] ?? '',
      ).filter(Boolean)

      await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'true')
      await waitForIdleHydration(page)

      const audit = await page.evaluate(() => {
        const panels = Array.from(document.querySelectorAll('[data-commission-view-panel]'))
        const idCounts = new Map<string, number>()
        for (const el of document.querySelectorAll('[id]')) {
          const id = el.getAttribute('id') ?? ''
          idCounts.set(id, (idCounts.get(id) ?? 0) + 1)
        }
        const duplicateIds = [
          ...idCounts.entries(),
        ]
          .filter(([, count]) => count > 1)
          .map(([id]) => id)

        const commissionImages = document.querySelectorAll('[data-commission-image] img')
        const priorityImages = Array.from(document.querySelectorAll('img')).filter(
          img => img.getAttribute('fetchpriority')?.toLowerCase() === 'high',
        )
        const imagePreloads = Array.from(document.querySelectorAll('link[rel="preload"][as="image"]'))
        const rootEl = document.querySelector('#--------Commissions--------')

        return {
          lang: document.documentElement.lang,
          title: document.title,
          canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '',
          ogUrl: document.querySelector('meta[property="og:url"]')?.getAttribute('content') ?? '',
          panelModes: panels.map(p => p.getAttribute('data-commission-view-panel')),
          duplicateIds,
          commissionImageCount: commissionImages.length,
          priorityImageCount: priorityImages.length,
          priorityImgSrc: priorityImages[0]?.getAttribute('src') ?? '',
          imagePreloadCount: imagePreloads.length,
          imagePreloadInHead: imagePreloads.length === 1
            ? document.head.contains(imagePreloads[0]!)
            : false,
          imagePreloadHref: imagePreloads[0]?.getAttribute('href') ?? '',
          searchVersion: rootEl?.getAttribute('data-search-index-version') ?? '',
          catalogVersion: rootEl?.getAttribute('data-catalog-version') ?? '',
          catalogSchemaVersion: rootEl?.getAttribute('data-catalog-schema-version') ?? '',
          hydratedAttr: rootEl?.getAttribute('data-commission-list-hydrated') ?? '',
        }
      })

      expect(audit.panelModes).toEqual([viewMode])
      expect(audit.duplicateIds).toEqual([])
      expect(audit.lang.toLowerCase().startsWith(langPrefix)).toBe(true)
      expect(audit.title.length).toBeGreaterThan(0)
      expect(new URL(audit.canonical).pathname).toBe(route)
      expect(audit.ogUrl).toBe(audit.canonical)
      expect(audit.searchVersion).toBeTruthy()
      expect(audit.catalogVersion).toBeTruthy()
      expect(audit.catalogSchemaVersion).toBeTruthy()
      expect(audit.hydratedAttr).toBe('true')

      if (audit.commissionImageCount > 0) {
        expect(audit.priorityImageCount).toBe(1)
        expect(audit.imagePreloadCount).toBe(1)
        expect(audit.imagePreloadInHead).toBe(true)
        expect(audit.imagePreloadHref).toBe(audit.priorityImgSrc)
      }

      for (const href of initialModulePreloads) {
        expect(href, `critical modulepreload must not include forbidden chunk`).not.toMatch(FORBIDDEN_MODULEPRELOAD_PATTERN)
      }

      const catalogResponse = await request.get(`/catalog/home-display-catalog.${audit.catalogVersion}.json`)
      expect(catalogResponse.status()).toBe(200)
      expect(catalogResponse.headers()['cache-control'] ?? '').toContain('immutable')

      expect(errors.pageErrors).toEqual([])
      expect(errors.consoleErrors).toEqual([])
      expect(errors.hydrationWarnings).toEqual([])
    })
  }
})

test.describe('production dist routing, 7-anchor matrix, races, storage-blocked, and catalog-404 safety', () => {
  test.beforeEach(async ({ page }) => {
    await bypassAgeGate(page)
  })

  test('redirects legacy ?view=timeline to /<locale>/timeline/ preserving ?q= and #hash without looping', async ({ page }) => {
    const errors = attachRuntimeErrorCollector(page)

    await page.goto('/?view=timeline&q=rooftop')
    await page.waitForURL(url => url.pathname === '/timeline/')
    const landed = new URL(page.url())
    expect(landed.pathname).toBe('/timeline/')
    expect(landed.searchParams.get('view')).toBeNull()
    expect(landed.searchParams.get('q')).toBe('rooftop')

    await page.goto('/zh-tw/?view=timeline&q=kimono')
    await page.waitForURL(url => url.pathname === '/zh-tw/timeline/')
    const landedZh = new URL(page.url())
    expect(landedZh.pathname).toBe('/zh-tw/timeline/')
    expect(landedZh.searchParams.get('view')).toBeNull()
    expect(landedZh.searchParams.get('q')).toBe('kimono')

    expect(errors.pageErrors).toEqual([])
  })

  test('resolves all 7 anchor formats and cross-view archived deep links into the viewport', async ({ page }) => {
    const errors = attachRuntimeErrorCollector(page)

    await page.goto('/')
    await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'true')
    await waitForIdleHydration(page)

    const discovered = await page.evaluate(() => {
      const firstSection = document.querySelector<HTMLElement>('[data-character-section="true"]')
      const firstEntry = document.querySelector<HTMLElement>('[data-commission-entry="true"]')
      const firstLegacyDateSpan = document.querySelector<HTMLElement>('[data-commission-view-panel="character"] span.sr-only[id]')
      const archivedEntries = Array.from(
        document.querySelectorAll<HTMLElement>('[data-archived-sections-container="true"] [data-commission-entry="true"]'),
      )
      const archivedEntry = archivedEntries[0] ?? null

      const parsePublicId = (el: HTMLElement | null) => {
        const explicit = el?.getAttribute('data-commission-public-id')
        if (explicit)
          return explicit
        const key = el?.getAttribute('data-commission-search-key') ?? ''
        const idx = key.lastIndexOf('::')
        return idx >= 0
          ? key.slice(idx + 2)
          : ''
      }

      return {
        sectionId: firstSection?.id ?? '',
        titleId: firstSection?.querySelector('h2[id]')?.id ?? '',
        firstEntryId: firstEntry?.id ?? '',
        firstEntryPublicId: parsePublicId(firstEntry),
        legacyDateId: firstLegacyDateSpan?.id ?? '',
        legacyDateEntryId: firstLegacyDateSpan?.nextElementSibling?.id ?? '',
        archivedEntryId: archivedEntry?.id ?? '',
        archivedEntryPublicId: parsePublicId(archivedEntry),
      }
    })

    expect(discovered.sectionId).toBeTruthy()
    expect(discovered.titleId).toBe(`title-${discovered.sectionId}`)
    expect(discovered.firstEntryId).toBeTruthy()
    expect(discovered.firstEntryPublicId).toBeTruthy()

    // Legacy renamed UUID fallback (#old-renamed-slug-commission-<publicId>) lands in viewport.
    await page.goto('about:blank')
    await page.goto(`/#old-renamed-slug-commission-${discovered.firstEntryPublicId}`)
    await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'true')
    await expectElementInViewport(page, `[id="${discovered.firstEntryId}"]`, 'legacy renamed UUID target')

    // Legacy date anchor (#<sectionId>-YYYYMMDD) lands owning entry in viewport.
    if (discovered.legacyDateId && discovered.legacyDateEntryId) {
      await page.goto('about:blank')
      await page.goto(`/#${discovered.legacyDateId}`)
      await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'true')
      await expectElementInViewport(page, `[id="${discovered.legacyDateEntryId}"]`, 'legacy date anchor target')
    }

    // Archived deep link expands archived pre-paint (scripts blocked) AND lands in viewport.
    if (discovered.archivedEntryId) {
      await page.route('**/*', route => route.request().resourceType() === 'script'
        ? route.abort()
        : route.continue())
      await page.goto('about:blank')
      await page.goto(`/#${discovered.archivedEntryId}`)
      await expect(page.locator('[data-commission-view-panel="character"]')).toHaveAttribute('data-archived-visibility', 'visible')
      await expectElementInViewport(page, `[id="${discovered.archivedEntryId}"]`, 'archived pre-paint target')
      await page.unrouteAll()

      // Full hydrated archived deep link also lands in viewport.
      await page.goto('about:blank')
      await page.goto(`/#${discovered.archivedEntryId}`)
      await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'true')
      await expect(page.locator('[data-commission-view-panel="character"]')).toHaveAttribute('data-archived-visibility', 'visible')
      await expectElementInViewport(page, `[id="${discovered.archivedEntryId}"]`, 'archived hydrated target')
    }

    // Timeline year & title anchors on /timeline/ land in viewport.
    await page.goto('/timeline/')
    await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'true')
    await waitForIdleHydration(page)

    const timelineAnchors = await page.evaluate(() => {
      const yearSection = document.querySelector<HTMLElement>('[id^="timeline-year-"]')
      const yearTitle = document.querySelector<HTMLElement>('[id^="title-timeline-year-"]')
      return {
        yearSectionId: yearSection?.id ?? '',
        yearTitleId: yearTitle?.id ?? '',
      }
    })
    if (timelineAnchors.yearSectionId) {
      expect(timelineAnchors.yearTitleId).toBe(`title-${timelineAnchors.yearSectionId}`)
      await page.goto('about:blank')
      await page.goto(`/timeline/#${timelineAnchors.yearSectionId}`)
      await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'true')
      await expectElementInViewport(page, `[id="${timelineAnchors.yearSectionId}"]`, 'timeline year target')
    }

    // Cross-view deep link: start on /timeline/#<archivedEntryId> (if present on timeline), switch to Character view,
    // and verify archived expands and the entry lands inside the viewport.
    if (discovered.archivedEntryId) {
      await page.goto('about:blank')
      await page.goto(`/timeline/#${discovered.archivedEntryId}`)
      await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'true')
      const existsOnTimeline = await page.locator(`[id="${discovered.archivedEntryId}"]`).count()
      if (existsOnTimeline > 0) {
        await expectElementInViewport(page, `[id="${discovered.archivedEntryId}"]`, 'timeline copy of archived entry')
        const desktopViewLink = page.locator('[data-sidebar-view-mode-toggle="true"][data-view-mode="character"]:visible').first()
        if (await desktopViewLink.count() > 0) {
          await desktopViewLink.click()
        }
        else {
          // On mobile viewports, use the fixed floating hamburger menu so switching views does not
          // scroll back to the top tabs and legitimately trigger offscreen hash cleanup first.
          await page.locator('[data-mobile-hamburger-toggle="true"]').click()
          await page.locator('#mobile-character-menu a[data-view-mode="character"]').first().click()
        }
        await expect(page.locator('[data-commission-view-panel="character"]')).toBeVisible()
        await expect(page.locator('[data-commission-view-panel="character"]')).toHaveAttribute('data-archived-visibility', 'visible')
        await expectElementInViewport(page, `[id="${discovered.archivedEntryId}"]`, 'cross-view archived target')
      }
    }

    expect(errors.pageErrors).toEqual([])
  })

  test('preserves early pre-hydration clicks during slow catalog loading without hydration errors', async ({ page }) => {
    const errors = attachRuntimeErrorCollector(page)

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
    await catalogRequested

    const root = page.locator('#--------Commissions--------')
    await expect(root).not.toHaveAttribute('data-commission-list-hydrated', 'true')

    // Click an unrecorded interest button and the archived expand trigger BEFORE hydration resolves.
    const earlyInterestButton = page.locator('button[data-commission-interest-key]:not([disabled]):visible').first()
    const hasEarlyInterestButton = await earlyInterestButton.count() > 0
    const earlyInterestKey = hasEarlyInterestButton
      ? await earlyInterestButton.getAttribute('data-commission-interest-key')
      : null
    if (hasEarlyInterestButton) {
      await earlyInterestButton.click()
    }

    const archivedTrigger = page.locator('[data-commission-view-panel="character"] [data-load-archived-characters="true"]').first()
    const hasArchivedTrigger = await archivedTrigger.count() > 0
    if (hasArchivedTrigger) {
      await archivedTrigger.click()
      await expect(page.locator('[data-commission-view-panel="character"]')).toHaveAttribute('data-archived-visibility', 'visible')
    }

    // Release delayed catalog response and verify hydration adopts both early interactions cleanly.
    releaseCatalog()
    await expect(root).toHaveAttribute('data-commission-list-hydrated', 'true')
    await waitForIdleHydration(page)

    if (hasArchivedTrigger) {
      await expect(page.locator('[data-commission-view-panel="character"]')).toHaveAttribute('data-archived-visibility', 'visible')
    }
    if (earlyInterestKey) {
      const hydratedInterestButton = page.locator(`button[data-commission-interest-key="${earlyInterestKey}"]`).first()
      await expect(hydratedInterestButton).toHaveAttribute('aria-pressed', 'true')
      await expect(hydratedInterestButton).toBeDisabled()
    }

    expect(errors.pageErrors).toEqual([])
    expect(errors.consoleErrors).toEqual([])
    expect(errors.hydrationWarnings).toEqual([])
  })

  test('falls back cleanly when catalog fetch returns 404: keeps SSR readable, degrades search, and preserves native view nav', async ({ page }) => {
    const errors = attachRuntimeErrorCollector(page)

    await page.route('**/catalog/home-display-catalog.*.json', route => route.fulfill({
      status: 404,
      body: 'Not Found',
    }))

    await page.goto('/')
    const root = page.locator('#--------Commissions--------')
    await expect(root).toHaveAttribute('data-commission-list-hydrated', 'failed')
    await waitForIdleHydration(page)

    const initialEntryCount = await page.locator('[data-commission-entry="true"]').count()
    expect(initialEntryCount).toBeGreaterThan(0)

    // Interacting with search under failed hydration must not crash or wipe SSR entries.
    const searchInput = page.locator('#commission-search-input')
    if (await searchInput.isVisible()) {
      await searchInput.click()
      await searchInput.fill('rooftop')
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      expect(await page.locator('[data-commission-entry="true"]').count()).toBe(initialEntryCount)
    }

    // Native <a href> view switch to /timeline/ must still work as static navigation fallback.
    const timelineLink = page.locator('a[data-view-mode="timeline"]:visible').first()
    if (await timelineLink.count() > 0) {
      await Promise.all([
        page.waitForURL(url => url.pathname === '/timeline/'),
        timelineLink.click(),
      ])
      await expect(page.locator('[data-commission-view-panel="timeline"]')).toBeVisible()
      expect(await page.locator('[data-commission-entry="true"]').count()).toBeGreaterThan(0)
    }

    expect(errors.pageErrors).toEqual([])
    expect(errors.hydrationWarnings).toEqual([])
  })

  test('handles blocked localStorage and sessionStorage gracefully including age gate and interest voting', async ({ browser }) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    const errors = attachRuntimeErrorCollector(page)

    await page.addInitScript(() => {
      const blocked = new Proxy({}, {
        get() {
          throw new DOMException('Storage disabled', 'SecurityError')
        },
      })
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get: () => blocked,
      })
      Object.defineProperty(window, 'sessionStorage', {
        configurable: true,
        get: () => blocked,
      })
    })

    await page.goto('/')
    await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'true')
    await waitForIdleHydration(page)

    // Age gate should appear when storage is unreadable, and confirming it must succeed in memory without throwing.
    const confirmButton = page.locator('[data-age-gate-confirm]:visible').first()
    await expect(confirmButton).toBeVisible()
    await confirmButton.click()
    await expect(page.locator('html')).not.toHaveAttribute('data-age-gate-open', 'true')

    // Click an actual unrecorded interest button and verify memory-backed state updates cleanly.
    let interestButton = page.locator('button[data-commission-interest-key]:not([disabled]):visible').first()
    if (await interestButton.count() === 0) {
      const expandArchived = page.locator('[data-commission-view-panel="character"] [data-load-archived-characters="true"]').first()
      if (await expandArchived.count() > 0) {
        await expandArchived.click()
        await expect(page.locator('[data-commission-view-panel="character"]')).toHaveAttribute('data-archived-visibility', 'visible')
      }
      interestButton = page.locator('button[data-commission-interest-key]:not([disabled]):visible').first()
    }
    expect(await interestButton.count(), 'expected at least one visible interest button to exercise under blocked storage').toBeGreaterThan(0)
    const interestKey = await interestButton.getAttribute('data-commission-interest-key')
    expect(interestKey).toBeTruthy()
    const targetInterestButton = page.locator(`button[data-commission-interest-key="${interestKey}"]`).first()
    await expect(targetInterestButton).toHaveAttribute('aria-pressed', 'false')
    await targetInterestButton.click()
    await expect(targetInterestButton).toHaveAttribute('aria-pressed', 'true')
    await expect(targetInterestButton).toBeDisabled()

    expect(errors.pageErrors).toEqual([])
    expect(errors.hydrationWarnings).toEqual([])
    await context.close()
  })

  test('loaded commission images never remain stuck invisible after scroll and layout has no horizontal overflow', async ({ page }) => {
    const errors = attachRuntimeErrorCollector(page)

    await page.goto('/')
    await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'true')
    await waitForIdleHydration(page)

    await page.evaluate(() => window.scrollTo(0, 600))
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))

    const layoutCheck = await page.evaluate(() => {
      const overflowPx = document.documentElement.scrollWidth - document.documentElement.clientWidth
      const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('[data-commission-image] img'))
      const invisibleLoadedImgs = imgs.filter((img) => {
        if (!img.complete || img.naturalWidth === 0)
          return false
        const rect = img.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0)
          return false
        if (rect.bottom < 0 || rect.top > window.innerHeight)
          return false
        return Number.parseFloat(getComputedStyle(img).opacity) === 0
      })
      return {
        overflowPx,
        invisibleLoadedCount: invisibleLoadedImgs.length,
      }
    })

    expect(layoutCheck.overflowPx).toBeLessThanOrEqual(1)
    expect(layoutCheck.invisibleLoadedCount).toBe(0)
    expect(errors.pageErrors).toEqual([])
  })

  test('reloading at top (y === 0) does not hide the listing with data-home-scroll-restoring or opacity 0', async ({ page }) => {
    const errors = attachRuntimeErrorCollector(page)

    await page.goto('/')
    await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'true')
    await waitForIdleHydration(page)

    await page.evaluate(() => window.scrollTo(0, 0))
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
    expect(await page.evaluate(() => window.scrollY)).toBe(0)

    await page.reload({ waitUntil: 'domcontentloaded' })
    const immediateState = await page.evaluate(() => {
      const shell = document.querySelector<HTMLElement>('[data-home-scroll-restore-shell="true"]')
      return {
        restoring: document.documentElement.dataset.homeScrollRestoring ?? null,
        shellOpacity: shell
          ? Number.parseFloat(getComputedStyle(shell).opacity)
          : null,
      }
    })
    expect(immediateState.restoring).not.toBe('true')
    expect(immediateState.shellOpacity).toBe(1)

    await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'true')
    await waitForIdleHydration(page)
    const settledOpacity = await page.evaluate(() => {
      const shell = document.querySelector<HTMLElement>('[data-home-scroll-restore-shell="true"]')
      return shell
        ? Number.parseFloat(getComputedStyle(shell).opacity)
        : null
    })
    expect(settledOpacity).toBe(1)
    expect(errors.pageErrors).toEqual([])
  })
})
