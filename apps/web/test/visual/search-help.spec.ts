import { expect, test } from '@playwright/test'
import { expectFixtureData } from './fixtureGuard'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('hasConfirmedAge', String(Date.now()))
  })
})

test('desktop Cmd+K toggles unified Search & Tags panel, switches to suggestions on typing, and swaps to active filter bar', async ({ page }) => {
  await page.goto('/')
  await expectFixtureData(page)

  const panel = page.locator('#search-browse-popover')
  const input = page.locator('#commission-search-input')
  const sections = panel.locator('[data-browse-sections="true"]')
  const suggestions = page.locator('#search-suggestion-list')
  const activeBar = page.locator('#search-active-bar')
  const popularRow = page.locator('#search-popular-keywords')

  // Open via Cmd+K at the top of the page -> anchored mode, input focused, chip wall visible.
  await page.keyboard.press('Meta+k')
  await expect(panel).toBeVisible()
  await expect(panel).not.toHaveAttribute('data-search-panel-mode', 'spotlight')
  await expect(input).toBeFocused()
  await expect(sections).toBeVisible()
  await expect(suggestions).toBeHidden()

  // Typing switches the body from the chip wall to live suggestions.
  await input.fill('Lumi')
  await expect(sections).toBeHidden()
  await expect(suggestions).toBeVisible()
  await expect(suggestions.locator('[role="option"]').first()).toBeVisible()

  // Pressing Enter selects the active suggestion, closes the panel, and reveals the active filter bar.
  await page.keyboard.press('Enter')
  await expect(panel).toBeHidden()
  await expect(activeBar).toBeVisible()
  await expect(popularRow).toBeHidden()
  await expect(page.locator('#search-active-query-text')).toContainText('Lumi')
  await expect(page.locator('#search-active-count')).not.toBeEmpty()

  // Clearing from the active pill restores the idle discovery strip.
  await page.locator('#search-clear').click()
  await expect(activeBar).toBeHidden()
  await expect(popularRow).toBeVisible()
})

test('desktop Cmd+K while scrolled mid-page opens centered Spotlight mode without scrolling back to top', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expectFixtureData(page)

  await page.evaluate(() => window.scrollTo(0, 900))
  const scrollBefore = await page.evaluate(() => window.scrollY)
  expect(scrollBefore).toBeGreaterThan(200)

  const panel = page.locator('#search-browse-popover')
  await page.keyboard.press('Meta+k')
  await expect(panel).toBeVisible()
  await expect(panel).toHaveAttribute('data-search-panel-mode', 'spotlight')
  await expect(page.locator('#commission-search-input')).toBeFocused()

  const scrollAfter = await page.evaluate(() => window.scrollY)
  expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThan(5)

  // Pressing Escape closes Spotlight cleanly and clears spotlight mode.
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
})

test('mobile Tags trigger opens full-screen Search & Tags panel without auto-focusing the input', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expectFixtureData(page)

  const trigger = page.locator('#search-browse-trigger')
  const panel = page.locator('#search-browse-popover')
  const input = page.locator('#commission-search-input')

  await trigger.click()
  await expect(panel).toBeVisible()
  await expect(input).not.toBeFocused()
  await expect(panel.locator('[data-browse-sections="true"]')).toBeVisible()

  // Tapping a tag closes the full-screen panel and activates the filter bar.
  const firstTerm = panel.locator('[data-browse-term]').first()
  const termText = await firstTerm.getAttribute('data-browse-term')
  await firstTerm.click()
  await expect(panel).toBeHidden()
  await expect(page.locator('#search-active-bar')).toBeVisible()
  await expect(page.locator('#search-active-query-text')).toContainText(termText!)

  // Opening Search from the mobile hamburger menu also keeps the keyboard down on touch viewports.
  await page.locator('#search-clear').click()
  await page.locator('[data-mobile-hamburger-inline-toggle="true"]').click()
  await expect(page.locator('[data-mobile-hamburger-panel="true"]')).toBeVisible()
  await page.locator('[data-mobile-hamburger-search-action="true"]').click()
  await expect(panel).toBeVisible()
  await expect(input).not.toBeFocused()
})

test('keyboard ArrowDown scrolls [data-search-panel-body] on short desktop viewports', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 320 })
  await page.goto('/')
  await expectFixtureData(page)

  const panel = page.locator('#search-browse-popover')
  const body = panel.locator('[data-search-panel-body="true"]')
  const input = page.locator('#commission-search-input')

  await page.keyboard.press('Meta+k')
  await expect(panel).toBeVisible()
  await input.fill('o')
  const options = page.locator('#search-suggestion-list [role="option"]')
  await expect(options.first()).toBeVisible()
  const count = await options.count()
  expect(count).toBeGreaterThan(2)

  for (let i = 0; i < count - 1; i++) {
    await page.keyboard.press('ArrowDown')
  }

  const lastVisible = await body.evaluate((container) => {
    const active = container.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
    if (!active)
      return false
    const cRect = container.getBoundingClientRect()
    const aRect = active.getBoundingClientRect()
    return aRect.top >= cRect.top - 1 && aRect.bottom <= cRect.bottom + 1
  })
  expect(lastVisible).toBe(true)
})

test('featured chips render before the search controller loads and run on early tap', async ({ page }) => {
  let heldController = false
  let releaseController = () => {}
  const controllerHeld = new Promise<void>((resolve) => {
    releaseController = resolve
  })
  await page.route(/commissionSearchController/, async (route) => {
    heldController = true
    await controllerHeld
    await route.continue()
  })
  await page.goto('/')
  await expectFixtureData(page)

  await expect(page.locator('#search-popular-keywords')).not.toHaveClass(/invisible/)
  await expect(page.locator('#search-keyword-list [data-keyword]')).toHaveCount(5)
  await expect.poll(() => heldController).toBe(true)

  const chip = page.locator('#search-keyword-list [data-keyword]').first()
  const keyword = await chip.getAttribute('data-keyword')
  await chip.click()
  releaseController()

  await expect(page).toHaveURL(/[?&]q=/)
  await expect(page.locator('#commission-search-input')).toHaveValue(new RegExp(keyword!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  await expect(page.locator('#search-active-bar')).toBeVisible()
})

test('a chip tapped before the search island mounts still runs its search', async ({ page }) => {
  let releaseIsland = () => {}
  const islandHeld = new Promise<void>((resolve) => {
    releaseIsland = resolve
  })
  await page.goto('/')
  await expectFixtureData(page)
  await page.route(/CommissionSearchIsland\.astro\?astro&type=script/, async (route) => {
    await islandHeld
    await route.continue()
  })
  await page.goto('/', { waitUntil: 'commit' })

  const chip = page.locator('#search-keyword-list [data-keyword]').first()
  const keyword = await chip.getAttribute('data-keyword')
  await chip.click()
  releaseIsland()

  await expect(page).toHaveURL(/[?&]q=/)
  await expect(page.locator('#commission-search-input')).toHaveValue(new RegExp(keyword!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  await expect(page.locator('#search-active-bar')).toBeVisible()
})
