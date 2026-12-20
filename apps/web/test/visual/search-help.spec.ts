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

  // Keyboard open via trigger + Escape restores focus cleanly to the trigger (never drops to body).
  await page.locator('#search-browse-trigger').focus()
  await page.keyboard.press('Enter')
  await expect(panel).toBeVisible()
  await expect(input).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(page.locator('#search-browse-trigger')).toBeFocused()

  // Open via Cmd+K at the top of the page -> centered Spotlight panel, input focused, chip wall visible.
  await page.keyboard.press('Meta+k')
  await expect(panel).toBeVisible()
  await expect(input).toBeFocused()
  await expect(sections).toBeVisible()
  await expect(suggestions).toBeHidden()

  // Column headings are plain non-interactive typography (never capsule pills); every [data-browse-name] is clickable,
  // and groups with sub-terms use desktop hanging indent so wrapped tags align beside their character chip.
  const browseLayout = await sections.evaluate((el) => {
    const headings = Array.from(el.querySelectorAll<HTMLElement>('[data-browse-heading="true"]')).map(h => ({
      tag: h.tagName,
      text: h.textContent?.trim(),
      hasTerm: h.hasAttribute('data-browse-term'),
      bg: getComputedStyle(h).backgroundColor,
      borderWidth: getComputedStyle(h).borderTopWidth,
      cursor: getComputedStyle(h).cursor,
    }))
    const nonButtonNames = Array.from(el.querySelectorAll('[data-browse-name="true"]')).filter(
      n => n.tagName !== 'BUTTON' || !n.hasAttribute('data-browse-term'),
    ).length
    const termGroup = el.querySelector<HTMLElement>('[data-browse-group="true"]:not([data-browse-name-only])')
    const termGroupDisplay = termGroup
      ? getComputedStyle(termGroup).display
      : null
    const btnRect = termGroup?.querySelector<HTMLElement>('[data-browse-name="true"]')?.getBoundingClientRect()
    const subListRect = termGroup?.querySelector<HTMLElement>('ul')?.getBoundingClientRect()
    return {
      headings,
      nonButtonNames,
      termGroupDisplay,
      subListToRight: Boolean(btnRect && subListRect && subListRect.left >= btnRect.right),
    }
  })
  expect(browseLayout.headings).toEqual([
    {
      tag: 'H2',
      text: 'Characters',
      hasTerm: false,
      bg: 'rgba(0, 0, 0, 0)',
      borderWidth: '0px',
      cursor: 'default',
    },
    {
      tag: 'H2',
      text: 'Artists',
      hasTerm: false,
      bg: 'rgba(0, 0, 0, 0)',
      borderWidth: '0px',
      cursor: 'default',
    },
  ])
  expect(browseLayout.nonButtonNames).toBe(0)
  expect(browseLayout.termGroupDisplay).toBe('grid')
  expect(browseLayout.subListToRight).toBe(true)

  // Typing switches the body from the chip wall to live suggestions.
  await input.fill('Lumi')
  await expect(sections).toBeHidden()
  await expect(suggestions).toBeVisible()
  await expect(suggestions.locator('[role="option"]').first()).toBeVisible()

  // Pressing Enter selects the active suggestion, closes the panel smoothly (without flashing chip wall),
  // reveals the active filter bar, and collapses the listing back to natural height (no 100dvh trailing void).
  await page.keyboard.press('Enter')
  await expect(panel).toBeHidden()
  await expect(activeBar).toBeVisible()
  await expect(popularRow).toBeHidden()
  await expect(page.locator('#search-active-edit')).toBeFocused()
  await expect(page.locator('#search-active-query-text')).toContainText('Lumi')
  await expect(page.locator('#search-active-count')).not.toBeEmpty()
  await expect(page.locator('#search-add-filter')).toHaveCount(0)
  await expect(page.locator('#search-copy-url')).toHaveCount(0)

  // Active search bar spans the full column width matching the idle row (no cramped pill + trailing void).
  const [sectionBox, pillBox] = await Promise.all([
    page.locator('#commission-search').boundingBox(),
    page.locator('[data-search-active-pill="true"]').boundingBox(),
  ])
  expect(sectionBox).not.toBeNull()
  expect(pillBox).not.toBeNull()
  expect(Math.abs(pillBox!.width - sectionBox!.width)).toBeLessThan(2)

  // Reopening from the full-width active bar opens the same centered Spotlight panel over the frosted backdrop,
  // while keeping the underlying bar visible in place (not hidden at opacity 0).
  await page.locator('#search-active-edit').click()
  await expect(panel).toBeVisible()
  await expect.poll(async () => {
    const [reopenedPanelBox, viewportWidth] = await Promise.all([
      panel.boundingBox(),
      page.evaluate(() => window.innerWidth),
    ])
    return Math.abs((reopenedPanelBox!.x + reopenedPanelBox!.width / 2) - viewportWidth / 2)
  }).toBeLessThan(2)
  await expect(page.locator('#search-panel-count')).toBeVisible()
  await expect.poll(() =>
    activeBar.evaluate(el => getComputedStyle(el).opacity),
  ).toBe('1')

  // Clicking outside the Spotlight card dismisses cleanly via unified pointerdown light-dismiss.
  await page.mouse.click(20, 20)
  await expect(panel).toBeHidden()

  const commissionsMinHeight = await page.locator('#--------Commissions--------').evaluate(
    el => getComputedStyle(el).minHeight,
  )
  expect(commissionsMinHeight).toBe('0px')

  // Keyboard focus on the active pill outlines the whole rounded capsule rather than drawing a D-shaped half-pill,
  // while focusing the clear button draws a concentric inset ring inside the cap.
  await page.locator('#search-clear').focus()
  await page.keyboard.press('Shift+Tab')
  const editFocusStyles = await page.evaluate(() => {
    const pill = document.querySelector<HTMLElement>('[data-search-active-pill="true"]')!
    const edit = document.getElementById('search-active-edit')!
    return {
      editFocusVisible: edit.matches(':focus-visible'),
      editOutlineStyle: getComputedStyle(edit).outlineStyle,
      pillOutlineStyle: getComputedStyle(pill).outlineStyle,
      pillOutlineWidth: getComputedStyle(pill).outlineWidth,
    }
  })
  expect(editFocusStyles).toEqual({
    editFocusVisible: true,
    editOutlineStyle: 'none',
    pillOutlineStyle: 'solid',
    pillOutlineWidth: '2px',
  })

  await page.keyboard.press('Tab')
  const clearFocusStyles = await page.evaluate(() => {
    const pill = document.querySelector<HTMLElement>('[data-search-active-pill="true"]')!
    const clear = document.getElementById('search-clear')!
    return {
      clearFocusVisible: clear.matches(':focus-visible'),
      clearOutlineStyle: getComputedStyle(clear).outlineStyle,
      clearOutlineWidth: getComputedStyle(clear).outlineWidth,
      clearOutlineOffset: getComputedStyle(clear).outlineOffset,
      pillOutlineStyle: getComputedStyle(pill).outlineStyle,
    }
  })
  expect(clearFocusStyles).toEqual({
    clearFocusVisible: true,
    clearOutlineStyle: 'solid',
    clearOutlineWidth: '2px',
    clearOutlineOffset: '0px',
    pillOutlineStyle: 'none',
  })

  // Clearing from the active pill restores the idle discovery strip.
  await page.locator('#search-clear').click()
  await expect(activeBar).toBeHidden()
  await expect(popularRow).toBeVisible()
})

test('fuzzy suggestions match misspelled prefixes and anchored subsequences, and selecting never flashes the chip wall during exit', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await expectFixtureData(page)

  const panel = page.locator('#search-browse-popover')
  const input = page.locator('#commission-search-input')
  const suggestions = page.locator('#search-suggestion-list')

  await page.keyboard.press('Meta+k')
  await expect(panel).toBeVisible()

  // "tobas" -> "Tobias Lindqvist" (fuzzy prefix typo), "rotop" -> "rooftop" (anchored subsequence)
  await input.fill('tobas')
  await expect(suggestions.locator('[role="option"]', { hasText: 'Tobias Lindqvist' })).toBeVisible()

  await input.fill('rotop')
  await expect(suggestions.locator('[role="option"]', { hasText: 'rooftop' })).toBeVisible()

  // Selecting a suggestion starts data-closing and keeps [data-browse-sections] hidden on the next animation frame.
  const midFadeState = await page.evaluate(async () => {
    const option = document.querySelector<HTMLElement>('#search-suggestion-list [role="option"]')!
    const popover = document.getElementById('search-browse-popover')!
    const sections = popover.querySelector<HTMLElement>('[data-browse-sections="true"]')!
    option.click()
    await new Promise(requestAnimationFrame)
    return {
      closing: popover.hasAttribute('data-closing'),
      sectionsHidden: sections.classList.contains('hidden'),
    }
  })
  expect(midFadeState.closing).toBe(true)
  expect(midFadeState.sectionsHidden).toBe(true)
  await expect(panel).toBeHidden()
})

test('desktop Cmd+K while scrolled mid-page opens centered Spotlight mode without scrolling back to top', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expectFixtureData(page)

  // Wait until the page has enough height to scroll `#commission-search` out of the top viewport (deferred active
  // sections may still be mounting right after goto).
  await expect.poll(async () => {
    await page.evaluate(() => window.scrollTo(0, 900))
    return page.evaluate(() => {
      const rect = document.getElementById('commission-search')?.getBoundingClientRect()
      return Boolean(rect && rect.top < 0 && window.scrollY > 200)
    })
  }).toBe(true)
  const scrollBefore = await page.evaluate(() => window.scrollY)

  const panel = page.locator('#search-browse-popover')
  await page.keyboard.press('Meta+k')
  await expect(panel).toBeVisible()
  await expect(page.locator('#commission-search-input')).toBeFocused()
  const panelBox = await panel.boundingBox()
  expect(panelBox).not.toBeNull()
  expect(Math.abs((panelBox!.x + panelBox!.width / 2) - 640)).toBeLessThan(2)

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

  // Mobile stacks the Characters and Artists columns vertically without desktop hanging indent,
  // fades scrolling chips at the bottom ahead of the close button, shields masked bottom taps,
  // and settles on the soft-gray solid close surface.
  const mobileHeadingStack = await panel.evaluate((el) => {
    const sectionsEl = el.querySelector<HTMLElement>('[data-browse-sections="true"]')!
    const bodyEl = el.querySelector<HTMLElement>('[data-search-panel-body="true"]')!
    const [chars, artists] = Array.from(sectionsEl.querySelectorAll<HTMLElement>('[data-browse-heading="true"]'))
    const termGroup = sectionsEl.querySelector<HTMLElement>('[data-browse-group="true"]:not([data-browse-name-only])')
    const bodyStyle = getComputedStyle(bodyEl)
    const maskImage = bodyStyle.maskImage !== 'none'
      ? bodyStyle.maskImage
      : bodyStyle.getPropertyValue('-webkit-mask-image')
    return {
      stacked: Boolean(chars && artists && artists.getBoundingClientRect().top > chars.getBoundingClientRect().bottom),
      termGroupDisplay: termGroup
        ? getComputedStyle(termGroup).display
        : null,
      hasBottomFadeMask: maskImage.includes('linear-gradient'),
    }
  })
  expect(mobileHeadingStack).toEqual({
    stacked: true,
    termGroupDisplay: 'flex',
    hasBottomFadeMask: true,
  })
  await expect(panel.locator('[data-browse-bottom-shield="true"]')).toBeVisible()
  await expect.poll(async () => {
    const rgba = await panel.locator('[data-browse-close="true"]').evaluate((el) => {
      // Normalize CSS color-mix/oklab computed values via canvas 2D so assertions stay stable across browser engines.
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.fillStyle = getComputedStyle(el).backgroundColor
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
      return { r, g, b, a }
    })
    return rgba.r > 215 && rgba.r < 236 && rgba.r === rgba.g && rgba.g === rgba.b && rgba.a >= 235
  }).toBe(true)

  // Tapping a tag closes the full-screen panel and activates the filter bar.
  const firstTerm = panel.locator('[data-browse-term]').first()
  const termText = await firstTerm.getAttribute('data-browse-term')
  await firstTerm.click()
  await expect(panel).toBeHidden()
  await expect(page.locator('#search-active-bar')).toBeVisible()
  await expect(page.locator('#search-active-query-text')).toContainText(termText!)

  // Tapping the active bar on mobile opens the full-screen panel without popping the virtual keyboard.
  await page.locator('#search-active-edit').click()
  await expect(panel).toBeVisible()
  await expect(input).not.toBeFocused()
  await page.locator('[data-browse-close="true"]').click()
  await expect(panel).toBeHidden()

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
