import { Buffer } from 'node:buffer'
import http from 'node:http'
import { expect, test } from '@playwright/test'
import { expectFixtureData } from './fixtureGuard'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('hasConfirmedAge', String(Date.now()))
  })
})

test('desktop Index sheet (pure SSR, zero React/catalog fetch) and Find workbench stay orthogonal with Artists -> Tags -> collapsed Characters', async ({ page }) => {
  const lazyHydrationRequests: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (/SearchSpotlightIsland|home-search-entries|vendor-react|mountCommissionListHydration|home-display-catalog/i.test(url)) {
      lazyHydrationRequests.push(url)
    }
  })

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expectFixtureData(page)

  const indexDialog = page.locator('#index-dialog')
  const indexTitle = page.locator('#index-sheet-title')
  const findDialog = page.locator('#find-dialog')
  const findTitle = page.locator('#find-title')
  const input = page.locator('#commission-search-input')
  const clearInDialog = page.locator('#search-clear-btn')
  const liveHint = page.locator('#live-match-hint')
  const filterBand = page.locator('#commission-search')
  const cornerFindCount = page.locator('#corner-find-count')

  // 1. Desktop spine work count opens pure-SSR Index sheet WITHOUT hydrating React, list, catalog, or search.
  await page.locator('#spine-count').click()
  await expect(indexDialog).toBeVisible()
  await expect(indexTitle).toHaveText('Index')
  await expect(indexDialog).toBeFocused()
  await expect(indexDialog.locator('input')).toHaveCount(0)
  await expect(indexDialog.locator('h1')).toHaveCount(0)
  await expect(indexDialog.locator('#index-names-character a[data-index-section-id]').first()).toBeVisible()
  await expect(page.locator('#index-to-find-btn')).toBeVisible()
  expect(lazyHydrationRequests).toEqual([])
  await expect(page.locator('#--------Commissions--------')).not.toHaveAttribute('data-commission-list-hydrated', 'true')

  // Close restores focus cleanly to the spine opener without leaving overflow: hidden on html/body.
  await page.locator('#close-index-btn').click()
  await expect(indexDialog).toBeHidden()
  await expect(page.locator('#spine-count')).toBeFocused()

  // 1b. Pressing `/` while Index is open closes Index cleanly and opens Find (never stacks two modals).
  await page.locator('#spine-count').click()
  await expect(indexDialog).toBeVisible()
  await page.keyboard.press('/')
  await expect(indexDialog).toBeHidden()
  await expect(findDialog).toBeVisible()
  await expect(input).toBeFocused()
  await page.locator('#close-find-btn').click()
  await expect(findDialog).toBeHidden()
  await expect(indexDialog).toBeHidden()
  await expect(page.locator('#spine-count')).toBeFocused()

  // 2. Desktop Index -> Find handoff opens Find workbench with search input focused.
  await page.locator('#spine-count').click()
  await expect(indexDialog).toBeVisible()
  await page.locator('#index-to-find-btn').click()
  await expect(indexDialog).toBeHidden()
  await expect(findDialog).toBeVisible()
  await expect(findTitle).toHaveText('Find')
  await expect(input).toBeFocused()
  await expect(page.locator('#find-dialog h1')).toHaveCount(0)

  const htmlOverflow = await page.evaluate(() => ({
    htmlOverflow: getComputedStyle(document.documentElement).overflow,
    bodyOverflow: getComputedStyle(document.body).overflow,
  }))
  expect(htmlOverflow.htmlOverflow).not.toBe('hidden')
  expect(htmlOverflow.bodyOverflow).not.toBe('hidden')

  // Artists (with counts), Tags (with counts, replacing Popular), collapsed Characters, and Search syntax <details>.
  await expect(page.locator('#s-featured')).toHaveCount(0)
  await expect(page.locator('#s-artists .paper-word .num').first()).toBeVisible()
  await expect(page.locator('#s-tags .paper-word .num').first()).toBeVisible()
  const charsDetails = page.locator('#s-chars-details')
  await expect(charsDetails).toBeVisible()
  await expect(charsDetails).not.toHaveAttribute('open', '')
  await charsDetails.locator('> summary').click()
  await expect(page.locator('#s-chars .paper-word .num').first()).toBeVisible()

  const syntaxDetails = findDialog.locator('.paper-syntax-details')
  await expect(syntaxDetails).toBeVisible()
  await syntaxDetails.locator('> summary').click()
  await expect(page.locator('#s-syntax .paper-word')).toHaveCount(3)

  // Typing a mixed active+archived query ("rooftop" = 1 active + 1 hidden archived) keeps corner badge,
  // Index count, and #filter-count consistent on visible matches (1), and updates live suggestions.
  await input.fill('rooftop')
  await expect(clearInDialog).toBeVisible()
  await expect(liveHint).toHaveText('1 work')
  await expect(page.locator('#search-suggestion-list .paper-word').first()).toBeVisible()

  // Submitting closes Find, activates the filter band, and updates corner Find count badge to visible count (1).
  await page.keyboard.press('Enter')
  await expect(findDialog).toBeHidden()
  await expect(filterBand).toHaveAttribute('data-active', 'true')
  await expect(page.locator('#filter-q')).toHaveText('rooftop')
  await expect(page.locator('#filter-count')).toHaveText('1 work')
  await expect(cornerFindCount).toBeVisible()
  await expect(cornerFindCount).toHaveText('1')
  await expect(page).toHaveURL(/[?&]q=rooftop/)

  // Opening Index while filtered surfaces active query row with matching visible count (1 work).
  await page.locator('#spine-count').click()
  await expect(indexDialog).toBeVisible()
  await expect(page.locator('#index-sheet-filter')).toBeVisible()
  await expect(page.locator('#index-sheet-filter-q')).toHaveText('rooftop')
  await expect(page.locator('#index-sheet-filter-count')).toHaveText('1 work')
  await page.locator('#close-index-btn').click()
  await expect(indexDialog).toBeHidden()

  // A query with 0 archived matches dims & disables Archived in place (preventing directory row jump).
  const archivedDirToggle = page.locator('#dir-names-character button[data-toggle-archived-dir="true"]')
  await page.locator('#filter-q').click()
  await expect(findDialog).toBeVisible()
  await input.fill('spring')
  await page.keyboard.press('Enter')
  await expect(findDialog).toBeHidden()
  await expect(archivedDirToggle).toBeVisible()
  await expect(archivedDirToggle).toBeDisabled()
  await expect(archivedDirToggle).toHaveAttribute('aria-disabled', 'true')

  // One-tap Clear inside Index restores enabled Archived toggle and closes filter band cleanly.
  await page.locator('#spine-count').click()
  await expect(indexDialog).toBeVisible()
  await expect(page.locator('#index-sheet-filter')).toBeVisible()
  await expect(page.locator('#index-sheet-filter-q')).toHaveText('spring')
  await page.locator('#index-sheet-clear-btn').click()
  await expect(page.locator('#index-sheet-filter')).toBeHidden()
  await expect(cornerFindCount).toBeHidden()
  await expect(filterBand).toHaveAttribute('data-active', 'false')
  await expect(archivedDirToggle).toBeEnabled()
  await page.locator('#close-index-btn').click()
  await expect(indexDialog).toBeHidden()
})

test('fuzzy suggestions match misspelled prefixes and anchored subsequences', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expectFixtureData(page)

  const dialog = page.locator('#find-dialog')
  const input = page.locator('#commission-search-input')
  const suggestions = page.locator('#search-suggestion-list')

  await page.keyboard.press('Meta+k')
  await expect(dialog).toBeVisible()
  await expect(input).toBeFocused()

  // "tobas" -> "Tobias Lindqvist" (fuzzy prefix typo), "rotop" -> "rooftop" (anchored subsequence)
  await input.fill('tobas')
  await expect(suggestions.locator('.paper-word', { hasText: 'Tobias Lindqvist' })).toBeVisible()

  await input.fill('rotop')
  await expect(suggestions.locator('.paper-word', { hasText: 'rooftop' })).toBeVisible()
})

test('desktop Cmd+K mid-page opens full-paper Find dialog without scrolling page underneath', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expectFixtureData(page)

  await page.evaluate(() => window.scrollTo(0, 700))
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
  const scrollBefore = await page.evaluate(() => window.scrollY)
  expect(scrollBefore).toBeGreaterThan(200)

  const dialog = page.locator('#find-dialog')
  await page.keyboard.press('Meta+k')
  await expect(dialog).toBeVisible()
  await expect(page.locator('#commission-search-input')).toBeFocused()

  const scrollAfter = await page.evaluate(() => window.scrollY)
  expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThan(5)

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('mobile hides top-left Index on Screen 1, reveals pure-SSR Index sheet deep in gallery, and isolates Find filtering', async ({ page }) => {
  const lazyHydrationRequests: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (/SearchSpotlightIsland|home-search-entries|vendor-react|mountCommissionListHydration|home-display-catalog/i.test(url)) {
      lazyHydrationRequests.push(url)
    }
  })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expectFixtureData(page)

  const cornerLeft = page.locator('#corner-left')
  const indexBtn = page.locator('#open-index-btn')
  const indexDialog = page.locator('#index-dialog')
  const findDialog = page.locator('#find-dialog')
  const input = page.locator('#commission-search-input')
  const filterBand = page.locator('#commission-search')
  const cornerFindCount = page.locator('#corner-find-count')

  // 1. On Screen 1 while #directory is visible, top-left Index stays hidden to avoid duplicate directories.
  await expect(cornerLeft).toHaveClass(/is-directory-visible/)

  // 2. Scroll past #directory and scroll up slightly -> Index reappears.
  await page.evaluate(() => window.scrollTo(0, 950))
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
  await page.evaluate(() => window.scrollTo(0, 880))
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
  await expect(cornerLeft).not.toHaveClass(/is-directory-visible/)
  await expect(indexBtn).toBeVisible()

  // 3. Tapping mobile Index opens adaptive-height SSR Index sheet with ZERO React/list/search fetch.
  await indexBtn.click()
  await expect(indexDialog).toBeVisible()
  await expect(indexDialog).toBeFocused()
  await expect(indexDialog.locator('input')).toHaveCount(0)
  expect(lazyHydrationRequests).toEqual([])
  await expect(page.locator('#--------Commissions--------')).not.toHaveAttribute('data-commission-list-hydrated', 'true')

  // Tapping a chapter anchor inside Index closes the sheet and jumps without activating search filter.
  const firstChapter = indexDialog.locator('#index-names-character a[data-index-section-id]').first()
  const targetSectionId = await firstChapter.getAttribute('data-index-section-id')
  await firstChapter.click()
  await expect(indexDialog).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`#${targetSectionId}$`))
  await expect(filterBand).toHaveAttribute('data-active', 'false')

  // 4. Tapping mobile top-right Find opens Find workbench with input focused, and picking a Tag filters + shows Find count.
  await page.locator('#corner-find').click()
  await expect(findDialog).toBeVisible()
  await expect(page.locator('#find-title')).toHaveText('Find')
  await expect(input).toBeFocused()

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

test('early pre-hydration Find tap queues open and replays once SearchSpotlightIsland hydrates', async ({ page }) => {
  let heldController = false
  let releaseController = () => {}
  const controllerHeld = new Promise<void>((resolve) => {
    releaseController = resolve
  })
  await page.route(/SearchSpotlightIsland/, async (route) => {
    heldController = true
    await controllerHeld
    await route.continue()
  })

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expectFixtureData(page)

  // Zero frame-0 SearchSpotlightIsland fetch on cold start.
  expect(heldController).toBe(false)

  await page.locator('#corner-find').click()
  await expect.poll(() => heldController).toBe(true)
  releaseController()

  await expect(page.locator('#find-dialog')).toBeVisible()
  await expect(page.locator('#commission-search-input')).toBeFocused()
})

test('streaming-HTML pre-boot Find tap (before <main> arrives) opens Find dialog once document completes and restores focus', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })

  // Fetch the rendered fixture HTML, then stream it in two chunks split right before `<main`
  // so Playwright clicks `#corner-find` while the document is genuinely mid-stream.
  const originRes = await page.request.get('http://127.0.0.1:4173/')
  const fullHtml = await originRes.text()
  const splitIndex = fullHtml.indexOf('<main')
  expect(splitIndex).toBeGreaterThan(0)
  const headAndCornersChunk = fullHtml.slice(0, splitIndex)
  const restChunk = fullHtml.slice(splitIndex)

  let releaseStream!: () => void
  const streamGate = new Promise<void>((resolve) => {
    releaseStream = resolve
  })

  const proxyServer = http.createServer(async (req, res) => {
    try {
      if (req.url === '/') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Transfer-Encoding': 'chunked',
        })
        res.write(headAndCornersChunk)
        await streamGate
        res.end(restChunk)
        return
      }
      const upstream = await fetch(`http://127.0.0.1:4173${req.url ?? '/'}`)
      const body = Buffer.from(await upstream.arrayBuffer())
      const headers: Record<string, string> = {}
      upstream.headers.forEach((value, key) => {
        if (key.toLowerCase() !== 'content-encoding' && key.toLowerCase() !== 'content-length') {
          headers[key] = value
        }
      })
      res.writeHead(upstream.status, headers)
      res.end(body)
    }
    catch {
      if (!res.writableEnded)
        res.end()
    }
  })

  await new Promise<void>(resolve => proxyServer.listen(0, '127.0.0.1', () => resolve()))
  const address = proxyServer.address()
  const port = typeof address === 'object' && address
    ? address.port
    : 0
  expect(port).toBeGreaterThan(0)

  try {
    const gotoPromise = page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' })
    const findBtn = page.locator('#corner-find')
    await findBtn.waitFor({ state: 'visible' })
    // Confirm `<main>` has NOT been parsed yet while clicking `#corner-find`.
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

test('Index sheet Archived disclosure runs GPU-only WAAPI animation cleanly on both desktop and mobile', async ({ page }) => {
  for (const mode of ['desktop', 'mobile'] as const) {
    if (mode === 'desktop') {
      await page.setViewportSize({ width: 1280, height: 800 })
    }
    else {
      await page.setViewportSize({ width: 390, height: 844 })
    }

    await page.goto('/')
    await expectFixtureData(page)

    if (mode === 'desktop') {
      await page.locator('#spine-count').click()
    }
    else {
      await page.evaluate(() => window.scrollTo(0, 950))
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
      await page.evaluate(() => window.scrollTo(0, 880))
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
      await page.locator('#open-index-btn').click()
    }

    const indexDialog = page.locator('#index-dialog')
    const archivedToggle = page.locator('#index-archived-toggle')
    const archivedList = page.locator('#index-archived-list')
    await expect(indexDialog).toBeVisible()
    await expect(archivedList).toBeHidden()

    // Instrument WAAPI inside #index-dialog to verify strictly compositor-only keyframes (no height/grid-row).
    await page.evaluate(() => {
      const w = window as unknown as {
        __indexArchivedKeyframes?: Array<Record<string, unknown>>
        __indexDialogAnimated?: boolean
      }
      w.__indexArchivedKeyframes = []
      w.__indexDialogAnimated = false
      const dialog = document.getElementById('index-dialog')!
      const origAnimate = Element.prototype.animate
      Element.prototype.animate = function patchedAnimate(keyframes, options) {
        if (this === dialog || dialog.contains(this)) {
          if (this === dialog) {
            w.__indexDialogAnimated = true
          }
          const list = Array.isArray(keyframes)
            ? keyframes
            : []
          for (const frame of list) {
            if (frame && typeof frame === 'object') {
              w.__indexArchivedKeyframes!.push({ ...(frame as Record<string, unknown>) })
            }
          }
        }
        return origAnimate.call(this, keyframes, options)
      }
    })

    // 1. Expand Archived -> starts GPU animations, reveals list, settles cleanly with animating flags cleared.
    await archivedToggle.click()
    await expect(archivedToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(archivedList).toBeVisible()

    const expandCheck = await page.evaluate(() => {
      const w = window as unknown as {
        __indexArchivedKeyframes?: Array<Record<string, unknown>>
        __indexDialogAnimated?: boolean
      }
      const frames = w.__indexArchivedKeyframes ?? []
      return {
        frameCount: frames.length,
        dialogAnimated: Boolean(w.__indexDialogAnimated),
        hasLayoutProp: frames.some(f => 'height' in f || 'blockSize' in f || 'gridTemplateRows' in f),
        hasTransformOrOpacity: frames.some(f => 'transform' in f || 'opacity' in f),
      }
    })
    expect(expandCheck.frameCount).toBeGreaterThan(0)
    expect(expandCheck.dialogAnimated).toBe(mode === 'mobile')
    expect(expandCheck.hasLayoutProp).toBe(false)
    expect(expandCheck.hasTransformOrOpacity).toBe(true)

    await expect(archivedList).not.toHaveAttribute('data-animating', 'true')
    await expect(indexDialog).not.toHaveAttribute('data-archived-animating', 'true')

    // 2. Collapse Archived -> animates shut and hides after WAAPI finishes, clearing all temporary attributes.
    await archivedToggle.click()
    await expect(archivedToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(archivedList).toBeHidden()
    await expect(archivedList).not.toHaveAttribute('data-animating', 'true')
    await expect(indexDialog).not.toHaveAttribute('data-archived-animating', 'true')

    // 3. Rapid double-click (true mid-flight reversal): verify the animating clip never intercepts
    // pointer hit-testing over `#index-archived-toggle`, and reverse while `data-animating="true"`.
    await archivedToggle.click()
    await page.waitForTimeout(40)
    const midFlightHit = await page.evaluate(() => {
      const btn = document.getElementById('index-archived-toggle')!
      const clip = document.getElementById('index-archived-list')!
      const rect = btn.getBoundingClientRect()
      const hitEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      return {
        isAnimating: clip.dataset.animating === 'true',
        hitsToggle: Boolean(hitEl && (hitEl === btn || btn.contains(hitEl))),
      }
    })
    expect(midFlightHit.isAnimating).toBe(true)
    expect(midFlightHit.hitsToggle).toBe(true)
    await archivedToggle.click()
    await expect(archivedToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(archivedList).toHaveAttribute('inert', '')
    await expect(archivedList).toBeHidden()
    await expect(archivedList).not.toHaveAttribute('data-animating', 'true')
    await expect(archivedList).not.toHaveAttribute('inert', '')
  }
})

test('Index sheet and pointer-restored opener never paint a light-blue focus outline on tap/click while keyboard focus rings stay intact', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expectFixtureData(page)

  // Scroll past #directory and nudge upward so mobile top-left Index is visible.
  await page.evaluate(() => window.scrollTo(0, 950))
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
  await page.evaluate(() => window.scrollTo(0, 880))
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))

  const indexBtn = page.locator('#open-index-btn')
  const indexDialog = page.locator('#index-dialog')
  await expect(indexBtn).toBeVisible()

  // 1. First pre-hydration pointer click on Find -> closing via pointer suppresses the focus ring on `#corner-find`.
  const findBtn = page.locator('#corner-find')
  const findDialog = page.locator('#find-dialog')
  await findBtn.click()
  await expect(findDialog).toBeVisible()
  await page.locator('#close-find-btn').click()
  await expect(findDialog).toBeHidden()
  await expect(findBtn).toBeFocused()
  const pointerClosedFindState = await findBtn.evaluate(el => ({
    pointerFocus: el.dataset.pointerFocus ?? null,
    outlineStyle: getComputedStyle(el).outlineStyle,
  }))
  expect(pointerClosedFindState.pointerFocus).toBe('true')
  expect(pointerClosedFindState.outlineStyle).toBe('none')

  // 2. Pointer click on Index -> #index-dialog itself NEVER shows an outer blue focus outline.
  await indexBtn.click()
  await expect(indexDialog).toBeVisible()
  await expect(indexDialog).toBeFocused()
  const pointerDialogState = await indexDialog.evaluate(el => ({
    pointerFocus: el.dataset.pointerFocus ?? null,
    outlineStyle: getComputedStyle(el).outlineStyle,
  }))
  expect(pointerDialogState.pointerFocus).toBe('true')
  expect(pointerDialogState.outlineStyle).toBe('none')

  // 3. Pointer click on Close -> restores DOM focus to Index WITHOUT a visible blue outline box.
  await page.locator('#close-index-btn').click()
  await expect(indexDialog).toBeHidden()
  await expect(indexBtn).toBeFocused()
  const pointerClosedBtnState = await indexBtn.evaluate(el => ({
    pointerFocus: el.dataset.pointerFocus ?? null,
    outlineStyle: getComputedStyle(el).outlineStyle,
  }))
  expect(pointerClosedBtnState.pointerFocus).toBe('true')
  expect(pointerClosedBtnState.outlineStyle).toBe('none')

  // 4. Keyboard open + Escape close -> preserves visible keyboard focus indicator on BOTH `#index-dialog` and `#open-index-btn`.
  await page.keyboard.press('Enter')
  await expect(indexDialog).toBeVisible()
  const keyboardDialogState = await indexDialog.evaluate(el => ({
    pointerFocus: el.dataset.pointerFocus ?? null,
    outlineStyle: getComputedStyle(el).outlineStyle,
  }))
  expect(keyboardDialogState.pointerFocus).toBeNull()
  expect(keyboardDialogState.outlineStyle).toBe('solid')

  await page.keyboard.press('Escape')
  await expect(indexDialog).toBeHidden()
  await expect(indexBtn).toBeFocused()
  const keyboardClosedBtnState = await indexBtn.evaluate(el => ({
    pointerFocus: el.dataset.pointerFocus ?? null,
    outlineStyle: getComputedStyle(el).outlineStyle,
  }))
  expect(keyboardClosedBtnState.pointerFocus).toBeNull()
  expect(keyboardClosedBtnState.outlineStyle).toBe('solid')
})
