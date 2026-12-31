import { Buffer } from 'node:buffer'
import http from 'node:http'
import { expect, test } from '@playwright/test'
import { expectFixtureData } from './fixtureGuard'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('hasConfirmedAge', String(Date.now()))
  })
})

test('desktop Index (pure SSR, zero React/catalog fetch) and Find workbench stay orthogonal with fuzzy search & Cmd+K', async ({ page }) => {
  const lazyHydrationRequests: string[] = []
  page.on('request', (request) => {
    if (/SearchSpotlightIsland|home-search-entries|vendor-react|mountCommissionListHydration|home-display-catalog/i.test(request.url()))
      lazyHydrationRequests.push(request.url())
  })

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expectFixtureData(page)

  const indexDialog = page.locator('#index-dialog')
  const findDialog = page.locator('#find-dialog')
  const input = page.locator('#commission-search-input')
  const filterBand = page.locator('#commission-search')
  const cornerFindCount = page.locator('#corner-find-count')

  // 1. Desktop spine `Index` opens pure-SSR Index sheet beside live spine WITHOUT hydrating React, list, catalog, or search.
  const spineIndex = page.locator('#spine-index')
  await expect(spineIndex).toHaveText('Index')
  await spineIndex.click()
  await expect(indexDialog).toBeVisible()
  await expect(spineIndex).toHaveText('Close')
  await expect(spineIndex).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('#close-index-btn')).toBeHidden()
  await expect(indexDialog.locator('.index-sheet-modes')).toBeHidden()
  await expect(page.locator('#index-sheet-title')).toHaveText('Index')
  await expect(indexDialog).toBeFocused()
  await expect(indexDialog.locator('input')).toHaveCount(0)
  expect(lazyHydrationRequests).toEqual([])
  await expect(page.locator('#--------Commissions--------')).not.toHaveAttribute('data-commission-list-hydrated', 'true')

  // Clicking canvas scrim dismisses desktop Index without hydrating React; Escape also restores focus to spine Index.
  await page.locator('#index-sheet-scrim').click({
    position: { x: 600, y: 300 },
  })
  await expect(indexDialog).toBeHidden()
  await expect(spineIndex).toHaveText('Index')
  await spineIndex.click()
  await expect(indexDialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(indexDialog).toBeHidden()
  await expect(spineIndex).toBeFocused()
  expect(lazyHydrationRequests).toEqual([])

  // Reopen for `/` keyboard handoff test.
  await spineIndex.click()
  await expect(indexDialog).toBeVisible()

  // 2. Pressing `/` while Index is open closes Index cleanly, opens Find (never stacks), and Escape returns focus to #spine-index.
  await page.keyboard.press('/')
  await expect(indexDialog).toBeHidden()
  await expect(findDialog).toBeVisible()
  await expect(input).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(findDialog).toBeHidden()
  await expect(spineIndex).toBeFocused()

  // Reopen Find via Index -> `/` to continue workbench assertions.
  await spineIndex.click()
  await expect(indexDialog).toBeVisible()
  await page.keyboard.press('/')
  await expect(indexDialog).toBeHidden()
  await expect(findDialog).toBeVisible()
  await expect(input).toBeFocused()

  // Artists (counts), Tags (counts), collapsed Characters, and Search syntax <details>.
  await expect(page.locator('#s-featured')).toHaveCount(0)
  await expect(page.locator('#s-artists .paper-word .num').first()).toBeVisible()
  await expect(page.locator('#s-tags .paper-word .num').first()).toBeVisible()
  const charsDetails = page.locator('#s-chars-details')
  await expect(charsDetails).not.toHaveAttribute('open', '')
  await charsDetails.locator('> summary').click()
  await expect(page.locator('#s-chars .paper-word .num').first()).toBeVisible()

  await findDialog.locator('.paper-syntax-details > summary').click()
  await expect(page.locator('#s-syntax .paper-word')).toHaveCount(3)

  // Fuzzy prefix typo ("tobas") & anchored subsequence ("rotop") suggestions.
  const suggestions = page.locator('#search-suggestion-list')
  await input.fill('tobas')
  await expect(suggestions.locator('.paper-word', { hasText: 'Tobias Lindqvist' })).toBeVisible()
  await input.fill('rotop')
  await expect(suggestions.locator('.paper-word', { hasText: 'rooftop' })).toBeVisible()

  // Mixed active+archived query ("rooftop") keeps live hint, filter band, corner badge, and Index count consistent (1 work).
  await input.fill('rooftop')
  await expect(page.locator('#live-match-hint')).toHaveText('1 work')
  await page.keyboard.press('Enter')
  await expect(findDialog).toBeHidden()
  await expect(filterBand).toHaveAttribute('data-active', 'true')
  await expect(page.locator('#filter-count')).toHaveText('1 work')
  await expect(cornerFindCount).toHaveText('1')
  await expect(page).toHaveURL(/[?&]q=rooftop/)

  await page.locator('#spine-index').click()
  await expect(page.locator('#index-sheet-filter-q')).toHaveText('rooftop')
  await expect(page.locator('#index-sheet-filter-count')).toHaveText('1 work')
  await page.locator('#spine-index').click()

  // 0-archived-match query disables Archived toggle in place; Index Clear restores it.
  const archivedDirToggle = page.locator('#dir-names-character button[data-toggle-archived-dir="true"]')
  await page.locator('#filter-q').click()
  await input.fill('spring')
  await page.keyboard.press('Enter')
  await expect(archivedDirToggle).toBeDisabled()

  await page.locator('#spine-index').click()
  await page.locator('#index-sheet-clear-btn').click()
  await expect(filterBand).toHaveAttribute('data-active', 'false')
  await expect(cornerFindCount).toBeHidden()
  await expect(archivedDirToggle).toBeEnabled()

  // Live spine stays interactive beside hydrated desktop Index: switching Chronology/Characters updates Index chapters in place.
  await page.locator('#spine-date').click()
  await expect(indexDialog).toBeVisible()
  await expect(page.locator('#index-names-timeline')).toBeVisible()
  await page.locator('#spine-char').click()
  await expect(indexDialog).toBeVisible()
  await expect(page.locator('#index-names-character')).toBeVisible()
  await page.locator('#spine-index').click()
  await expect(indexDialog).toBeHidden()
  await expect(spineIndex).toHaveText('Index')

  // Mid-page Cmd+K opens Find without scrolling the page underneath.
  await page.evaluate(() => window.scrollTo(0, 700))
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))))
  const scrollBefore = await page.evaluate(() => window.scrollY)
  await page.keyboard.press('Meta+k')
  await expect(findDialog).toBeVisible()
  await expect(input).toBeFocused()
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThan(5)
  await page.keyboard.press('Escape')
  await expect(findDialog).toBeHidden()
})

test('mobile hides Index on Screen 1, reveals pure-SSR Index deep in gallery, isolates Find, and suppresses pointer focus rings', async ({ page }) => {
  const lazyHydrationRequests: string[] = []
  page.on('request', (request) => {
    if (/SearchSpotlightIsland|home-search-entries|vendor-react|mountCommissionListHydration|home-display-catalog/i.test(request.url()))
      lazyHydrationRequests.push(request.url())
  })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expectFixtureData(page)

  const cornerLeft = page.locator('#corner-left')
  const indexBtn = page.locator('#open-index-btn')
  const indexDialog = page.locator('#index-dialog')
  const findDialog = page.locator('#find-dialog')
  const filterBand = page.locator('#commission-search')
  const cornerFindCount = page.locator('#corner-find-count')

  await expect(cornerLeft).toHaveClass(/is-directory-visible/)

  await page.evaluate(() => window.scrollTo(0, 950))
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))))
  await page.evaluate(() => window.scrollTo(0, 880))
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))))
  await expect(indexBtn).toBeVisible()

  // Pointer click opens pure-SSR Index with zero React/catalog fetch and zero pointer focus outline.
  await indexBtn.click()
  await expect(indexDialog).toBeVisible()
  await expect(indexDialog).toBeFocused()
  expect(lazyHydrationRequests).toEqual([])
  expect(await indexDialog.evaluate(el => getComputedStyle(el).outlineStyle)).toBe('none')

  // Pointer close restores focus without outline; keyboard Enter preserves solid focus outline.
  await page.locator('#close-index-btn').click()
  await expect(indexBtn).toBeFocused()
  expect(await indexBtn.evaluate(el => getComputedStyle(el).outlineStyle)).toBe('none')

  await page.keyboard.press('Enter')
  await expect(indexDialog).toBeVisible()
  expect(await indexDialog.evaluate(el => getComputedStyle(el).outlineStyle)).toBe('solid')

  // Tapping a chapter anchor inside Index jumps without activating search filter.
  const firstChapter = indexDialog.locator('#index-names-character a[data-index-section-id]').first()
  const targetSectionId = await firstChapter.getAttribute('data-index-section-id')
  await firstChapter.click()
  await expect(indexDialog).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`#${targetSectionId}$`))
  await expect(filterBand).toHaveAttribute('data-active', 'false')

  // Tapping Find and picking a Tag filters + clears cleanly.
  await page.locator('#corner-find').click()
  await expect(findDialog).toBeVisible()
  const firstTag = page.locator('#s-tags .paper-word').first()
  const tagName = await firstTag.getAttribute('data-q')
  await firstTag.click()
  await expect(findDialog).toBeHidden()
  await expect(filterBand).toHaveAttribute('data-active', 'true')
  await expect(page.locator('#filter-q')).toHaveText(tagName!)
  await expect(cornerFindCount).toBeVisible()

  await page.locator('#clear-q-btn').click()
  await expect(filterBand).toHaveAttribute('data-active', 'false')
  await expect(cornerFindCount).toBeHidden()
})

test('Index sheet Archived disclosure runs GPU-only WAAPI FLIP, evacuates focus on collapse, and reverses cleanly mid-flight', async ({ page }) => {
  for (const mode of ['desktop', 'mobile'] as const) {
    await page.setViewportSize(mode === 'desktop'
      ? { width: 1280, height: 800 }
      : { width: 390, height: 844 })
    await page.goto('/')
    await expectFixtureData(page)

    if (mode === 'desktop') {
      await page.locator('#spine-index').click()
    }
    else {
      await page.evaluate(() => window.scrollTo(0, 950))
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))))
      await page.evaluate(() => window.scrollTo(0, 880))
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))))
      await page.locator('#open-index-btn').click()
    }

    const indexDialog = page.locator('#index-dialog')
    const archivedToggle = page.locator('#index-archived-toggle')
    const archivedList = page.locator('#index-archived-list')
    await expect(indexDialog).toBeVisible()
    await expect(archivedList).toBeHidden()

    await page.evaluate(() => {
      const w = window as unknown as { __indexKeyframes?: Array<Record<string, unknown>>, __dialogAnimated?: boolean }
      w.__indexKeyframes = []
      w.__dialogAnimated = false
      const dialog = document.getElementById('index-dialog')!
      const origAnimate = Element.prototype.animate
      Element.prototype.animate = function patchedAnimate(keyframes, options) {
        if (this === dialog || dialog.contains(this)) {
          if (this === dialog)
            w.__dialogAnimated = true
          if (Array.isArray(keyframes)) {
            for (const frame of keyframes) {
              if (frame && typeof frame === 'object')
                w.__indexKeyframes!.push({ ...(frame as Record<string, unknown>) })
            }
          }
        }
        return origAnimate.call(this, keyframes, options)
      }
    })

    // 1. First click runs GPU-only WAAPI FLIP (never silently bypasses animation).
    await archivedToggle.click()
    await expect(archivedToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(archivedList).toBeVisible()
    await expect(archivedList).not.toHaveAttribute('data-animating', 'true')

    const expandCheck = await page.evaluate(() => {
      const w = window as unknown as { __indexKeyframes?: Array<Record<string, unknown>>, __dialogAnimated?: boolean }
      const frames = w.__indexKeyframes ?? []
      return {
        frameCount: frames.length,
        dialogAnimated: Boolean(w.__dialogAnimated),
        hasLayoutProp: frames.some(f => 'height' in f || 'blockSize' in f || 'gridTemplateRows' in f),
        hasCompositorProp: frames.some(f => 'transform' in f || 'opacity' in f),
      }
    })
    expect(expandCheck.frameCount).toBeGreaterThan(0)
    expect(expandCheck.dialogAnimated).toBe(mode === 'mobile')
    expect(expandCheck.hasLayoutProp).toBe(false)
    expect(expandCheck.hasCompositorProp).toBe(true)

    // 2. Focus inside #index-archived-list evacuates to #index-archived-toggle on collapse (using DOM .click() so Playwright doesn't steal focus first) and marks list inert during exit.
    await archivedList.locator('a').first().focus()
    await page.evaluate(() => {
      document.getElementById('index-archived-toggle')!.click()
    })
    await expect(archivedToggle).toBeFocused()
    await expect(archivedList).toHaveAttribute('inert', '')
    await expect(archivedList).toBeHidden()
    await expect(archivedList).not.toHaveAttribute('inert', '')

    // 3. Mid-flight reversal while `data-animating="true"` keeps toggle hit-testable and settles closed cleanly.
    await archivedToggle.click()
    await expect(archivedList).toHaveAttribute('data-animating', 'true')
    const hitsToggle = await page.evaluate(() => {
      const btn = document.getElementById('index-archived-toggle')!
      const r = btn.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return Boolean(hit && (hit === btn || btn.contains(hit)))
    })
    expect(hitsToggle).toBe(true)
    await archivedToggle.click()
    await expect(archivedToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(archivedList).toBeHidden()
    await expect(archivedList).not.toHaveAttribute('data-animating', 'true')
    await expect(archivedList).not.toHaveAttribute('inert', '')
  }
})

test('early pre-hydration and streaming-HTML (before <main> arrives) Find taps open Find and restore focus', async ({ page, baseURL }) => {
  // 1. Delayed SearchSpotlightIsland hydration replays queued Find tap.
  let heldController = false
  let releaseController = () => {}
  const controllerHeld = new Promise<void>((r) => {
    releaseController = r
  })
  await page.route(/SearchSpotlightIsland/, async (route) => {
    heldController = true
    await controllerHeld
    await route.continue()
  })

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expectFixtureData(page)
  expect(heldController).toBe(false)

  await page.locator('#corner-find').click()
  await expect.poll(() => heldController).toBe(true)
  releaseController()

  await expect(page.locator('#find-dialog')).toBeVisible()
  await expect(page.locator('#commission-search-input')).toBeFocused()
  await page.unroute(/SearchSpotlightIsland/)

  // 2. Genuine streaming HTML split before `<main>`: clicking `#corner-find` while `<main>` is unparsed opens Find once complete.
  const fullHtml = await (await page.request.get(`${baseURL!}/`)).text()
  const splitIndex = fullHtml.indexOf('<main')
  expect(splitIndex).toBeGreaterThan(0)
  let releaseStream!: () => void
  const streamGate = new Promise<void>((r) => {
    releaseStream = r
  })
  const proxyServer = http.createServer(async (req, res) => {
    try {
      if (req.url === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Transfer-Encoding': 'chunked' })
        res.write(fullHtml.slice(0, splitIndex))
        await streamGate
        res.end(fullHtml.slice(splitIndex))
        return
      }
      const upstream = await fetch(`${baseURL!}${req.url ?? '/'}`)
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

  await new Promise<void>(resolve => proxyServer.listen(0, '127.0.0.1', resolve))
  const address = proxyServer.address()
  const port = typeof address === 'object' && address
    ? address.port
    : 0
  expect(port).toBeGreaterThan(0)

  try {
    const gotoPromise = page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' })
    const findBtn = page.locator('#corner-find')
    await findBtn.waitFor({ state: 'visible' })
    expect(await page.locator('#--------Commissions--------').count()).toBe(0)
    await findBtn.click()

    releaseStream()
    await gotoPromise

    await expect(page.locator('#find-dialog')).toBeVisible()
    await expect(page.locator('#commission-search-input')).toBeFocused()
    await page.locator('#close-find-btn').click()
    await expect(page.locator('#find-dialog')).toBeHidden()
    await expect(findBtn).toBeFocused()
  }
  finally {
    releaseStream()
    await new Promise<void>(resolve => proxyServer.close(() => resolve()))
  }
})

test('unconfirmed desktop visitor opening Index hides AgeGate bar so bottom links stay clickable', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  })
  const page = await context.newPage()
  try {
    await page.goto('/')
    await expectFixtureData(page)

    const ageGateBar = page.locator('[data-age-gate-bar-anchor="true"]')
    const spineIndex = page.locator('#spine-index')
    const indexDialog = page.locator('#index-dialog')

    await expect(ageGateBar).toBeVisible()
    await spineIndex.click()
    await expect(indexDialog).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-mobile-menu-open', 'true')
    await expect(ageGateBar).toBeHidden()

    // Bottom Index footer link (`#index-about-link`) must be hit-testable (not covered by AgeGate bar).
    const aboutHitsLink = await page.evaluate(() => {
      const link = document.getElementById('index-about-link')!
      const r = link.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return Boolean(hit && (hit === link || link.contains(hit)))
    })
    expect(aboutHitsLink).toBe(true)

    await spineIndex.click()
    await expect(indexDialog).toBeHidden()
    await expect(ageGateBar).toBeVisible()
  }
  finally {
    await context.close()
  }
})

test('Find shows strictly monolingual character suggestions with zero dual-language brackets and silent cross-language + kana-folded recall', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })

  // 1. On English (/): typing hiragana `るみ` (folded to katakana `ルミ`) filters live and suggests ONLY `Lumi Verde` (zero parentheses / zero Japanese).
  await page.goto('/')
  await expectFixtureData(page)
  await page.locator('#corner-find').click()
  const input = page.locator('#commission-search-input')
  const suggestions = page.locator('#search-suggestion-list')
  await expect(input).toBeFocused()

  await input.fill('るみ')
  await expect(page.locator('#live-match-hint')).toHaveText('4 works')
  const enItems = suggestions.locator('[data-suggestion-term]')
  await expect(enItems).toHaveCount(1)
  await expect(enItems.first()).toHaveAttribute('data-suggestion-term', 'Lumi Verde')
  const enSuggestionText = (await enItems.first().textContent()) ?? ''
  expect(enSuggestionText).toContain('Lumi Verde')
  expect(enSuggestionText).not.toContain('(')
  expect(enSuggestionText).not.toContain('ルミ')

  // Silent alias search for untranslated archived character (`オリオン` -> `Orion Vale`).
  await input.fill('オリオン')
  await expect(enItems).toHaveCount(1)
  await expect(enItems.first()).toHaveAttribute('data-suggestion-term', 'Orion Vale')
  expect((await enItems.first().textContent()) ?? '').not.toContain('オリオン')

  // 2. On Japanese (/ja/): #s-chars is monolingual JA (+ EN fallback) and typing English `lumi` suggests ONLY `ルミ・ヴェルデ`.
  await page.goto('/ja/')
  await expectFixtureData(page)
  await page.locator('#corner-find').click()
  await expect(input).toBeFocused()

  await page.locator('#s-chars-details > summary').click()
  const jaCharTerms = await page.locator('#s-chars button').evaluateAll(btns => btns.map(b => b.getAttribute('data-q')))
  expect(jaCharTerms).toEqual(['ルミ・ヴェルデ', '楓霜カエデ', 'Orion Vale'])

  await input.fill('lumi')
  await expect(suggestions.locator('[data-suggestion-term]')).toHaveCount(1)
  await expect(suggestions.locator('[data-suggestion-term]').first()).toHaveAttribute('data-suggestion-term', 'ルミ・ヴェルデ')
  const jaSuggestionText = (await suggestions.locator('[data-suggestion-term]').first().textContent()) ?? ''
  expect(jaSuggestionText).not.toContain('(')
  expect(jaSuggestionText).not.toContain('Lumi')
})
