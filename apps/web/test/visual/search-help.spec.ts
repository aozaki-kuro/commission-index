import { expect, test } from '@playwright/test'
import { expectFixtureData } from './fixtureGuard'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('hasConfirmedAge', String(Date.now()))
  })
})

const scenarios = [
  { path: '/ja/', width: 320, height: 568 },
  { path: '/', width: 640, height: 320 },
]

test('help stays anchored and dismissible on narrow and short viewports', async ({ page }) => {
  for (const scenario of scenarios) {
    await page.setViewportSize({ width: scenario.width, height: scenario.height })
    await page.goto(scenario.path)
    await expectFixtureData(page)

    const trigger = page.locator('#search-help-trigger')
    const popover = page.locator('#search-help-popover')
    await trigger.scrollIntoViewIfNeeded()
    await trigger.click()
    await expect(popover).toBeVisible()
    await expect.poll(() => popover.evaluate(el => el.getAnimations().length)).toBe(0)

    const triggerBox = await trigger.boundingBox()
    const panelBox = await popover.boundingBox()
    expect(triggerBox).not.toBeNull()
    expect(panelBox).not.toBeNull()
    if (!triggerBox || !panelBox)
      return

    expect(panelBox.x).toBeGreaterThanOrEqual(7)
    expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(scenario.width - 7)
    expect(panelBox.y).toBeGreaterThanOrEqual(7)
    expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(scenario.height - 7)
    const gapBelow = panelBox.y - (triggerBox.y + triggerBox.height)
    const gapAbove = triggerBox.y - (panelBox.y + panelBox.height)
    expect(Math.min(Math.abs(gapBelow - 8), Math.abs(gapAbove - 8))).toBeLessThan(1)
    expect(await popover.evaluate(el => Number.parseFloat(getComputedStyle(el).borderRadius)))
      .toBeGreaterThan(0)

    await page.keyboard.press('Escape')
    await expect(popover).toBeHidden()
    await expect(trigger).toBeFocused()

    await trigger.click()
    await popover.getByRole('button').click()
    await expect(popover).toBeHidden()
    await expect(trigger).toBeFocused()

    await trigger.click()
    await page.mouse.click(1, 1)
    await expect(popover).toBeHidden()
  }
})

test('help animates opening and closing in the top layer and respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await expectFixtureData(page)
  await page.locator('#search-help-trigger').scrollIntoViewIfNeeded()

  const opening = await page.evaluate(async () => {
    const trigger = document.querySelector<HTMLButtonElement>('#search-help-trigger')!
    const panel = document.querySelector<HTMLElement>('#search-help-popover')!
    trigger.click()
    await new Promise(requestAnimationFrame)
    return {
      opacity: Number(getComputedStyle(panel).opacity),
      animations: panel.getAnimations().length,
    }
  })
  expect(opening.animations).toBeGreaterThan(0)
  expect(opening.opacity).toBeLessThan(1)
  const popover = page.locator('#search-help-popover')
  await expect.poll(() => popover.evaluate(el => el.getAnimations().length)).toBe(0)

  const closing = await popover.evaluate(async (panel) => {
    const openBox = panel.getBoundingClientRect()
    ;(panel as HTMLElement).hidePopover()
    await new Promise(requestAnimationFrame)
    const state = {
      open: panel.matches(':popover-open'),
      display: getComputedStyle(panel).display,
      animations: panel.getAnimations().length,
    }
    let maxDrift = 0
    let frames = 0
    while (getComputedStyle(panel).display !== 'none' && frames < 60) {
      const box = panel.getBoundingClientRect()
      maxDrift = Math.max(maxDrift, Math.abs(box.top - openBox.top), Math.abs(box.right - openBox.right))
      frames++
      await new Promise(requestAnimationFrame)
    }
    return { ...state, maxDrift, frames }
  })
  expect(closing.open).toBe(false)
  expect(closing.display).not.toBe('none')
  expect(closing.animations).toBeGreaterThan(0)
  expect(closing.maxDrift).toBeLessThan(2)
  expect(closing.frames).toBeLessThan(60)
  await expect(popover).toBeHidden()

  await page.emulateMedia({ reducedMotion: 'reduce' })
  const trigger = page.locator('#search-help-trigger')
  await trigger.click()
  await expect(popover).toBeVisible()
  expect(await popover.evaluate(el => Number.parseFloat(getComputedStyle(el).transitionDuration)))
    .toBeLessThan(0.001)
  await page.keyboard.press('Escape')
  await expect(popover).toBeHidden()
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
})
