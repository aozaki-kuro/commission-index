import { Buffer } from 'node:buffer'
import http from 'node:http'
import { expect, test } from '@playwright/test'
import { expectFixtureData } from './fixtureGuard'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('hasConfirmedAge', String(Date.now()))
  })
})

test('desktop Find, Index (spine count), and Cmd+K split focus cleanly, render counts & syntax <details>, and filter works', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expectFixtureData(page)

  const dialog = page.locator('#find-dialog')
  const title = page.locator('#find-title')
  const input = page.locator('#commission-search-input')
  const clearInDialog = page.locator('#search-clear-btn')
  const liveHint = page.locator('#live-match-hint')
  const filterBand = page.locator('#commission-search')

  // 1. Desktop spine work count opens full-paper Index WITHOUT focusing the search input.
  await page.locator('#spine-count').click()
  await expect(dialog).toBeVisible()
  await expect(title).toHaveText('Index')
  await expect(dialog).toBeFocused()
  await expect(input).not.toBeFocused()
  await expect(page.locator('#find-dialog h1')).toHaveCount(0)

  // Popular, Characters (with tabular counts), Artists (with tabular counts), and Search syntax <details> are present.
  await expect(page.locator('#s-featured .paper-word').first()).toBeVisible()
  await expect(page.locator('#s-chars .paper-word .num').first()).toBeVisible()
  await expect(page.locator('#s-artists .paper-word .num').first()).toBeVisible()
  const syntaxDetails = dialog.locator('details')
  await expect(syntaxDetails).toBeVisible()
  await syntaxDetails.locator('> summary').click()
  await expect(page.locator('#s-syntax .paper-word')).toHaveCount(3)

  // Close restores focus cleanly to the opener without leaving overflow: hidden on html/body.
  await page.locator('#close-find-btn').click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('#spine-count')).toBeFocused()

  // 2. Desktop Find trigger & Cmd+K focus the underline <input type="search">.
  await page.locator('#corner-find').click()
  await expect(dialog).toBeVisible()
  await expect(title).toHaveText('Find')
  await expect(input).toBeFocused()

  const htmlOverflow = await page.evaluate(() => ({
    htmlOverflow: getComputedStyle(document.documentElement).overflow,
    bodyOverflow: getComputedStyle(document.body).overflow,
  }))
  expect(htmlOverflow.htmlOverflow).not.toBe('hidden')
  expect(htmlOverflow.bodyOverflow).not.toBe('hidden')

  // Typing updates live match count, reveals quiet text Clear button, and shows live suggestions.
  await input.fill('Lumi')
  await expect(clearInDialog).toBeVisible()
  await expect(liveHint).not.toBeEmpty()
  await expect(page.locator('#search-suggestion-list .paper-word').first()).toBeVisible()

  // Submitting closes the dialog and reveals the in-flow filter band.
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  await expect(filterBand).toHaveAttribute('data-active', 'true')
  await expect(page.locator('#filter-q')).toHaveText('Lumi')
  await expect(page.locator('#filter-count')).not.toBeEmpty()
  await expect(page).toHaveURL(/[?&]q=Lumi/)

  // Reopening from filter-band query text focuses input; clearing resets filter cleanly.
  await page.locator('#filter-q').click()
  await expect(dialog).toBeVisible()
  await expect(input).toBeFocused()
  await clearInDialog.click()
  await expect(input).toHaveValue('')
  await expect(clearInDialog).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(filterBand).toHaveAttribute('data-active', 'false')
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

test('mobile splits Index (no keyboard focus) vs Find (focuses input) and applies popular term clicks', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expectFixtureData(page)

  const dialog = page.locator('#find-dialog')
  const title = page.locator('#find-title')
  const input = page.locator('#commission-search-input')
  const filterBand = page.locator('#commission-search')

  // Tapping mobile top-left Index opens dialog focusing container (never popping virtual keyboard).
  await page.locator('#open-index-btn').click()
  await expect(dialog).toBeVisible()
  await expect(title).toHaveText('Index')
  await expect(dialog).toBeFocused()
  await expect(input).not.toBeFocused()

  // Tapping a popular keyword closes the dialog and activates the filter band.
  const firstPopular = page.locator('#s-featured .paper-word').first()
  const keyword = await firstPopular.getAttribute('data-q')
  await firstPopular.click()
  await expect(dialog).toBeHidden()
  await expect(filterBand).toHaveAttribute('data-active', 'true')
  await expect(page.locator('#filter-q')).toHaveText(keyword!)

  // Tapping mobile top-right Find opens dialog and focuses the underline search input.
  await page.locator('#corner-find').click()
  await expect(dialog).toBeVisible()
  await expect(title).toHaveText('Find')
  await expect(input).toBeFocused()

  await page.locator('#close-find-btn').click()
  await expect(dialog).toBeHidden()
  await page.locator('#clear-q-btn').click()
  await expect(filterBand).toHaveAttribute('data-active', 'false')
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
