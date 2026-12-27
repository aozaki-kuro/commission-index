import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { expectFixtureData } from './fixtureGuard'

const AGE_CONFIRM_KEY = 'hasConfirmedAge'

async function primeStableUiState(page: Page) {
  await page.addInitScript((timestampKey) => {
    window.localStorage.setItem(timestampKey, String(Date.now()))
  }, AGE_CONFIRM_KEY)
}

// Featured chips are server-rendered; the wait still covers the entry-pool fallback, which the search controller
// fills and un-hides after hydration.
async function waitForKeywordChips(page: Page) {
  await expect(page.locator('#search-popular-keywords')).not.toHaveClass(/invisible/)
  await expect(page.locator('#search-keyword-list > li').first()).toBeVisible()
}

async function prepareStablePage(page: Page) {
  await expectFixtureData(page)
  await waitForKeywordChips(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addStyleTag({
    content: `
      astro-dev-toolbar {
        display: none !important;
      }
      *,
      *::before,
      *::after {
        animation-duration: 0s !important;
        animation-delay: 0s !important;
        transition-duration: 0s !important;
        transition-delay: 0s !important;
        caret-color: transparent !important;
        scroll-behavior: auto !important;
      }
    `,
  })
  await page.evaluate(async () => {
    if ('fonts' in document) {
      await document.fonts.ready
    }
  })
}

async function getUnionClip(locators: Locator[]) {
  const boxes = (
    await Promise.all(
      locators.map(async (locator) => {
        await locator.scrollIntoViewIfNeeded()
        return locator.boundingBox()
      }),
    )
  ).filter((box): box is NonNullable<typeof box> => box !== null)

  if (boxes.length === 0) {
    throw new Error('No visible elements were found for screenshot clipping.')
  }

  const x = Math.min(...boxes.map(box => box.x))
  const y = Math.min(...boxes.map(box => box.y))
  const right = Math.max(...boxes.map(box => box.x + box.width))
  const bottom = Math.max(...boxes.map(box => box.y + box.height))
  const padding = 12

  return {
    x: Math.max(0, Math.floor(x - padding)),
    y: Math.max(0, Math.floor(y - padding)),
    width: Math.ceil(right - x + padding * 2),
    height: Math.ceil(bottom - y + padding * 2),
  }
}

async function expectUnionToMatchSnapshot(page: Page, snapshotName: string, locators: Locator[]) {
  const clip = await getUnionClip(locators)

  expect(
    await page.screenshot({
      clip,
      animations: 'disabled',
      caret: 'hide',
    }),
  ).toMatchSnapshot(snapshotName)
}

test.beforeEach(async ({ page }) => {
  await primeStableUiState(page)
  // `astro dev` serves `/_astro/fonts/*` with `Cache-Control: no-store`, so Chromium skips
  // `font-display: optional` webfonts on every navigation in dev (unlike production `_headers`
  // `immutable` cache). Swap to `block` for visual snapshots so they verify steady-state webfonts.
  await page.route(/^http:\/\/127\.0\.0\.1:\d+\/$/, async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replaceAll('font-display:optional', 'font-display:block').replaceAll('font-display: optional', 'font-display: block')
    await route.fulfill({ response, body })
  })
})

test.describe('home desktop shells', () => {
  test('search shell stays visually stable', async ({ page }) => {
    await page.goto('/')
    await page.locator('#search-browse-trigger').waitFor()
    await prepareStablePage(page)

    await expect(page.locator('#commission-search')).toHaveScreenshot('home-search-shell.png', {
      animations: 'disabled',
      caret: 'hide',
    })
  })

  test('desktop sidebars keep icon and spacing alignment', async ({ page }) => {
    await page.goto('/')
    await page.locator('#search-browse-trigger').waitFor()
    await prepareStablePage(page)

    await expect(page.locator('#home-controls')).toHaveScreenshot(
      'home-controls-sidebar.png',
      {
        animations: 'disabled',
        caret: 'hide',
      },
    )
    await expect(page.locator('#character-list')).toHaveScreenshot(
      'home-character-sidebar.png',
      {
        animations: 'disabled',
        caret: 'hide',
      },
    )
  })

  // Guards the two-column chip field: 13px chips, characters | artists, and the overhang past the page column.
  test('desktop keyword browse popover stays visually stable when open', async ({ page }) => {
    await page.goto('/')
    const trigger = page.locator('#search-browse-trigger')
    const panel = page.locator('#search-browse-popover')
    await trigger.waitFor()
    await prepareStablePage(page)
    await trigger.click()
    await expect(panel).toBeVisible()

    await expectUnionToMatchSnapshot(page, 'desktop-browse-open.png', [panel])
  })
})

test.describe('home mobile floating menus', () => {
  test.use({
    viewport: { width: 390, height: 844 },
  })

  test('mobile home shell stays visually stable', async ({ page }) => {
    await page.goto('/')
    await page.locator('#search-browse-trigger').waitFor()
    await prepareStablePage(page)

    const heading = page.locator('#--------Description-------- h1')
    const inlineToggle = page.locator('[data-mobile-hamburger-inline-toggle="true"]')
    await expect(inlineToggle).toBeVisible()
    await expect(page.locator('[data-mobile-hamburger="true"]')).toHaveAttribute('data-floating-search-visible', '')

    // Keep the masthead h1 and inline menu button aligned on a single row with no horizontal overflow.
    const [h1Box, inlineBox, hasOverflow] = await Promise.all([
      heading.boundingBox(),
      inlineToggle.boundingBox(),
      page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ])
    expect(hasOverflow).toBe(false)
    expect(h1Box).not.toBeNull()
    expect(inlineBox).not.toBeNull()
    expect(inlineBox!.x).toBeGreaterThan(h1Box!.x + h1Box!.width)
    expect(Math.abs((inlineBox!.y + inlineBox!.height / 2) - (h1Box!.y + h1Box!.height / 2))).toBeLessThan(6)

    await expectUnionToMatchSnapshot(page, 'mobile-home-shell.png', [
      page.locator('#commission-search'),
      page.locator('[data-mobile-view-tabs="true"]'),
    ])
  })

  test('mobile hamburger panel stays visually stable when open', async ({ page }) => {
    await page.goto('/')
    const inlineToggle = page.locator('[data-mobile-hamburger-inline-toggle="true"]')
    const closeButton = page.locator('[data-mobile-hamburger-close="true"]')
    const root = page.locator('[data-mobile-hamburger="true"]')
    const panel = page.locator('[data-mobile-hamburger-panel="true"]')
    await inlineToggle.waitFor()
    await expect(root).toHaveClass(/opacity-100/)
    await prepareStablePage(page)
    await inlineToggle.click()
    await expect(root).toHaveAttribute('data-mobile-hamburger-open', 'true')
    await expect(root).not.toHaveAttribute('data-floating-search-visible', '')
    await expect(panel).toHaveClass(/opacity-100/)

    await expectUnionToMatchSnapshot(page, 'mobile-hamburger-open.png', [closeButton, panel])

    const closeBox = await closeButton.boundingBox()
    expect(closeBox).not.toBeNull()
    expect(Math.abs((closeBox!.x + closeBox!.width / 2) - 195)).toBeLessThan(2)
    expect(Math.abs((844 - (closeBox!.y + closeBox!.height)) - 20)).toBeLessThan(2)
  })

  // Guards the chip field's row rule: tinted name rows, a name chip leading its outlined terms, and their wraps.
  test('mobile keyword browse panel stays visually stable when open', async ({ page }) => {
    await page.goto('/')
    const root = page.locator('[data-mobile-hamburger="true"]')
    const capsule = page.locator('[data-mobile-floating-capsule="true"]')
    const trigger = page.locator('[data-mobile-keyword-trigger="true"]')
    const menuTrigger = page.locator('[data-mobile-hamburger-toggle="true"]')
    const panel = page.locator('#search-browse-popover')
    const browseClose = page.locator('[data-browse-close="true"]')
    await trigger.waitFor()
    await prepareStablePage(page)
    // The floating capsule yields while #search-browse-trigger is on screen; scroll past it and nudge up to reveal.
    await page.evaluate(() => window.scrollTo(0, 900))
    await page.evaluate(() => new Promise(requestAnimationFrame))
    await page.evaluate(() => window.scrollTo(0, 880))
    await expect(root).not.toHaveAttribute('data-floating-search-visible', '')
    await expect(root).not.toHaveAttribute('data-floating-hidden', '')

    const [capsuleBox, tagsBox, menuBox] = await Promise.all([
      capsule.boundingBox(),
      trigger.boundingBox(),
      menuTrigger.boundingBox(),
    ])
    expect(capsuleBox).not.toBeNull()
    expect(tagsBox).not.toBeNull()
    expect(menuBox).not.toBeNull()
    expect(Math.abs((capsuleBox!.x + capsuleBox!.width / 2) - 195)).toBeLessThan(2)
    expect(Math.abs((844 - (capsuleBox!.y + capsuleBox!.height)) - 20)).toBeLessThan(2)
    expect(tagsBox!.x).toBeLessThan(menuBox!.x)

    await trigger.click()
    await expect(panel).toBeVisible()

    await expectUnionToMatchSnapshot(page, 'mobile-browse-open.png', [panel])

    const browseCloseBox = await browseClose.boundingBox()
    expect(browseCloseBox).not.toBeNull()
    expect(Math.abs((browseCloseBox!.x + browseCloseBox!.width / 2) - 195)).toBeLessThan(2)
    expect(Math.abs((844 - (browseCloseBox!.y + browseCloseBox!.height)) - 20)).toBeLessThan(2)
  })

  test('mobile capsule morphs cleanly between 96px pill and 40px close circle for both panels', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto('/')
    await expectFixtureData(page)
    await waitForKeywordChips(page)
    await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' })

    const root = page.locator('[data-mobile-hamburger="true"]')
    const inlineToggle = page.locator('[data-mobile-hamburger-inline-toggle="true"]')
    const toggleWrap = page.locator('[data-mobile-hamburger-toggle-wrap="true"]')
    const shell = page.locator('[data-mobile-floating-shell="true"]')
    const menuTrigger = page.locator('[data-mobile-hamburger-toggle="true"]')
    const menuClose = page.locator('[data-mobile-hamburger-close="true"]')
    const browsePanel = page.locator('#search-browse-popover')
    const browseSurface = page.locator('[data-browse-surface="true"]')
    const browseClose = page.locator('[data-browse-close="true"]')

    // First-screen open from the masthead trigger snaps the shell to 40px before rising (never shrinks mid-flight).
    await inlineToggle.click()
    await expect(root).toHaveAttribute('data-mobile-hamburger-open', 'true')
    const firstScreenWidth = Math.round((await shell.boundingBox())?.width ?? 0)
    expect(firstScreenWidth).toBe(40)
    await menuClose.click()
    await expect(root).toHaveAttribute('data-mobile-hamburger-mounted', 'false')

    // Reveal the floating capsule mid-page.
    await page.evaluate(() => window.scrollTo(0, 900))
    await page.evaluate(() => new Promise(requestAnimationFrame))
    await page.evaluate(() => window.scrollTo(0, 880))
    await expect(root).not.toHaveAttribute('data-floating-search-visible', '')
    await expect(root).not.toHaveAttribute('data-floating-hidden', '')
    await expect.poll(async () => Math.round((await shell.boundingBox())?.width ?? 0)).toBe(96)

    // Hamburger menu contracts the single shell 96px -> 40px and expands back 40px -> 96px.
    await menuTrigger.click()
    await expect(root).toHaveAttribute('data-mobile-hamburger-open', 'true')
    await expect.poll(async () => Math.round((await shell.boundingBox())?.width ?? 0)).toBe(40)
    await expect(menuClose).toBeVisible()
    await menuClose.click()
    await expect(root).toHaveAttribute('data-mobile-hamburger-open', 'false')
    await expect.poll(async () => Math.round((await shell.boundingBox())?.width ?? 0)).toBe(96)

    // Browse panel fades [data-browse-surface] in via @starting-style, hands off via visibility: hidden (zero double glass),
    // and restores the 96px shell on close.
    const openingSurfaceOpacity = await page.evaluate(async () => {
      const btn = document.querySelector<HTMLButtonElement>('[data-mobile-keyword-trigger="true"]')!
      const surface = document.querySelector<HTMLElement>('[data-browse-surface="true"]')!
      btn.click()
      await new Promise(requestAnimationFrame)
      return Number(getComputedStyle(surface).opacity)
    })
    expect(openingSurfaceOpacity).toBeLessThan(1)
    await expect(browsePanel).toBeVisible()
    await expect.poll(() => browseSurface.evaluate(el => Number(getComputedStyle(el).opacity))).toBe(1)
    await expect.poll(() => toggleWrap.evaluate(el => getComputedStyle(el).visibility)).toBe('hidden')
    await expect.poll(async () => Math.round((await browseClose.boundingBox())?.width ?? 0)).toBe(40)
    await browseClose.click()
    await expect(browsePanel).toBeHidden()
    await expect.poll(() => toggleWrap.evaluate(el => getComputedStyle(el).visibility)).toBe('visible')
    await expect.poll(async () => Math.round((await shell.boundingBox())?.width ?? 0)).toBe(96)
  })
})

test.describe('home tablet portrait floating capsule', () => {
  test.use({
    viewport: { width: 768, height: 1024 },
  })

  test('browse Spotlight stays visible and centered when opened from the floating capsule scrolled past the trigger', async ({ page }) => {
    await page.goto('/')
    const root = page.locator('[data-mobile-hamburger="true"]')
    const trigger = page.locator('[data-mobile-keyword-trigger="true"]')
    const panel = page.locator('#search-browse-popover')
    await trigger.waitFor()
    await prepareStablePage(page)

    // Scroll past #search-browse-trigger and nudge up to reveal the capsule.
    await page.evaluate(() => window.scrollTo(0, 900))
    await page.evaluate(() => new Promise(requestAnimationFrame))
    await page.evaluate(() => window.scrollTo(0, 880))
    await expect(root).not.toHaveAttribute('data-floating-search-visible', '')
    await expect(root).not.toHaveAttribute('data-floating-hidden', '')

    // Simulate the unpopulated featured-chips row so regressions where the panel depended on a visible anchor fail.
    await page.locator('#search-popular-keywords').evaluate(el => el.classList.add('invisible'))
    await trigger.click()
    await expect(panel).toBeVisible()

    const [panelBox, opacity] = await Promise.all([
      panel.boundingBox(),
      panel.evaluate(el => getComputedStyle(el).opacity),
    ])
    expect(panelBox).not.toBeNull()
    expect(opacity).toBe('1')
    expect(panelBox!.y).toBeGreaterThanOrEqual(60)
    expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(1024)
    expect(Math.abs((panelBox!.x + panelBox!.width / 2) - 384)).toBeLessThan(2)
  })
})
