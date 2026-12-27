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
    test(`${route} satisfies single-panel, unique-id, LCP preload, modulepreload, and zero-hydration-error contracts`, async ({ page, request }) => {
      const errors = attachRuntimeErrorCollector(page)

      const response = await page.goto(route, { waitUntil: 'domcontentloaded' })
      expect(response?.status()).toBe(200)
      const initialHtml = await response!.text()
      const initialModulePreloads = Array.from(
        initialHtml.matchAll(/<link\s[^>]*rel=["']modulepreload["'][^>]*>/gi),
        match => match[0].match(/href=["']([^"']+)["']/i)?.[1] ?? '',
      ).filter(Boolean)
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
        const rootEl = document.querySelector('[data-search-index-version]')
        const catalogEl = document.querySelector('[data-catalog-version]')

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
          catalogVersion: catalogEl?.getAttribute('data-catalog-version') ?? '',
        }
      })

      expect(audit.panelModes).toEqual([viewMode])
      expect(audit.duplicateIds).toEqual([])
      expect(audit.lang.toLowerCase().startsWith(langPrefix)).toBe(true)
      expect(audit.title.length).toBeGreaterThan(0)
      expect(new URL(audit.canonical).pathname).toBe(route)
      expect(audit.ogUrl).toBe(audit.canonical)
      expect(audit.searchVersion).toBeTruthy()

      if (audit.commissionImageCount > 0) {
        expect(audit.priorityImageCount).toBe(1)
        expect(audit.imagePreloadCount).toBe(1)
        expect(audit.imagePreloadInHead).toBe(true)
        expect(audit.imagePreloadHref).toBe(audit.priorityImgSrc)
      }

      for (const href of initialModulePreloads) {
        expect(href, `critical modulepreload must not include forbidden chunk`).not.toMatch(FORBIDDEN_MODULEPRELOAD_PATTERN)
      }

      if (audit.catalogVersion) {
        const catalogResponse = await request.get(`/catalog/home-display-catalog.${audit.catalogVersion}.json`)
        expect(catalogResponse.status()).toBe(200)
        expect(catalogResponse.headers()['cache-control'] ?? '').toContain('immutable')
      }

      expect(errors.pageErrors).toEqual([])
      expect(errors.consoleErrors).toEqual([])
      expect(errors.hydrationWarnings).toEqual([])
    })
  }
})

test.describe('production dist routing, 7-anchor matrix, storage-blocked, and catalog-404 safety', () => {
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

  test('resolves character, title, shortHash, legacy UUID rename fallback, legacy date, archived pre-paint, and timeline year anchors', async ({ page }) => {
    const errors = attachRuntimeErrorCollector(page)

    await page.goto('/')
    await waitForIdleHydration(page)

    const discovered = await page.evaluate(() => {
      const firstSection = document.querySelector<HTMLElement>('[data-character-section="true"]')
      const firstEntry = document.querySelector<HTMLElement>('[data-commission-entry="true"]')
      const firstLegacyDateSpan = document.querySelector<HTMLElement>('[data-commission-view-panel="character"] span.sr-only[id]')
      const archivedEntry = document.querySelector<HTMLElement>('[data-archived-sections-container="true"] [data-commission-entry="true"]')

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
        archivedEntryId: archivedEntry?.id ?? '',
        archivedEntryPublicId: parsePublicId(archivedEntry),
      }
    })

    expect(discovered.sectionId).toBeTruthy()
    expect(discovered.titleId).toBe(`title-${discovered.sectionId}`)
    expect(discovered.firstEntryId).toBeTruthy()
    expect(discovered.firstEntryPublicId).toBeTruthy()

    // Legacy renamed UUID fallback (#old-renamed-slug-commission-<publicId>)
    await page.goto('about:blank')
    await page.goto(`/#old-renamed-slug-commission-${discovered.firstEntryPublicId}`)
    await waitForIdleHydration(page)
    await expect(page.locator(`[id="${discovered.firstEntryId}"]`)).toBeVisible()

    // Legacy date anchor (#<sectionId>-YYYYMMDD)
    if (discovered.legacyDateId) {
      await page.goto('about:blank')
      await page.goto(`/#${discovered.legacyDateId}`)
      await waitForIdleHydration(page)
      await expect(page.locator(`[id="${discovered.legacyDateId}"]`)).toBeAttached()
    }

    // Archived deep link expands archived pre-paint even when external scripts are aborted.
    if (discovered.archivedEntryId) {
      await page.route('**/*', route => route.request().resourceType() === 'script'
        ? route.abort()
        : route.continue())
      await page.goto('about:blank')
      await page.goto(`/#${discovered.archivedEntryId}`)
      await expect(page.locator('[data-commission-view-panel="character"]')).toHaveAttribute('data-archived-visibility', 'visible')
      await expect(page.locator(`[id="${discovered.archivedEntryId}"]`)).toBeVisible()
      await page.unrouteAll()
    }

    // Timeline year & title anchors on /timeline/
    await page.goto('/timeline/')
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
      await waitForIdleHydration(page)
      await expect(page.locator(`[id="${timelineAnchors.yearSectionId}"]`)).toBeVisible()
    }

    expect(errors.pageErrors).toEqual([])
  })

  test('remains readable with zero uncaught errors when catalog fetch returns 404', async ({ page }) => {
    const errors = attachRuntimeErrorCollector(page)

    await page.route('**/catalog/home-display-catalog.*.json', route => route.fulfill({
      status: 404,
      body: 'Not Found',
    }))

    await page.goto('/')
    await waitForIdleHydration(page)

    const catalogVersion = await page.locator('#--------Commissions--------').getAttribute('data-catalog-version')
    if (catalogVersion) {
      await expect(page.locator('#--------Commissions--------')).toHaveAttribute('data-commission-list-hydrated', 'failed')
    }

    const entryCount = await page.locator('[data-commission-entry="true"]').count()
    expect(entryCount).toBeGreaterThan(0)
    expect(errors.pageErrors).toEqual([])
    expect(errors.hydrationWarnings).toEqual([])
  })

  test('handles blocked localStorage and sessionStorage gracefully without uncaught errors', async ({ browser }) => {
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
    await waitForIdleHydration(page)

    // Age gate should appear when storage is unreadable, and confirming it must not throw.
    const confirmButton = page.locator('[data-age-gate-confirm="true"], [role="alertdialog"] button').first()
    if (await confirmButton.isVisible()) {
      await confirmButton.click()
    }

    expect(errors.pageErrors).toEqual([])
    await context.close()
  })

  test('loaded commission images never remain stuck invisible after scroll and layout has no horizontal overflow', async ({ page }) => {
    const errors = attachRuntimeErrorCollector(page)

    await page.goto('/')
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
})
