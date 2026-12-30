import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { expectFixtureData } from './fixtureGuard'

const AGE_CONFIRM_KEY = 'hasConfirmedAge'

async function primeStableUiState(page: Page) {
  await page.addInitScript((timestampKey) => {
    window.localStorage.setItem(timestampKey, String(Date.now()))
  }, AGE_CONFIRM_KEY)
}

async function prepareStablePage(page: Page) {
  await expectFixtureData(page)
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
})

test.describe('Afterlight desktop exhibition shell', () => {
  test.use({
    viewport: { width: 1280, height: 800 },
  })

  test('desktop 60px book spine stays visually stable', async ({ page }) => {
    await page.goto('/')
    await prepareStablePage(page)

    await expect(page.locator('#home-controls')).toHaveScreenshot('desktop-spine.png', {
      animations: 'disabled',
      caret: 'hide',
    })
  })

  test('desktop opening colophon, lead plate, and borderless directory stay visually stable', async ({ page }) => {
    await page.goto('/')
    await prepareStablePage(page)

    await expectUnionToMatchSnapshot(page, 'desktop-opening-directory.png', [
      page.locator('#--------Description--------'),
      page.locator('#opening-plate'),
      page.locator('#directory'),
    ])
  })

  test('desktop full-paper Find dialog stays visually stable when open', async ({ page }) => {
    await page.goto('/')
    await prepareStablePage(page)

    await page.locator('#corner-find').click()
    await expect(page.locator('#find-dialog')).toBeVisible()

    await expect(page.locator('#find-dialog')).toHaveScreenshot('desktop-find-dialog.png', {
      animations: 'disabled',
      caret: 'hide',
    })
  })

  test('desktop spine Index sheet stays visually stable when open', async ({ page }) => {
    await page.goto('/')
    await prepareStablePage(page)

    await page.locator('#spine-count').click()
    await expect(page.locator('#index-dialog')).toBeVisible()

    await expect(page.locator('#index-dialog')).toHaveScreenshot('desktop-index-sheet.png', {
      animations: 'disabled',
      caret: 'hide',
    })
  })
})

test.describe('Afterlight mobile exhibition shell', () => {
  test.use({
    viewport: { width: 390, height: 844 },
  })

  test('mobile opening colophon, bare corners, and borderless directory stay visually stable with zero overflow', async ({ page }) => {
    await page.goto('/')
    await prepareStablePage(page)

    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    expect(hasOverflow).toBe(false)

    await expectUnionToMatchSnapshot(page, 'mobile-opening-directory.png', [
      page.locator('#corner-right'),
      page.locator('#--------Description--------'),
      page.locator('#directory'),
    ])
  })

  test('mobile full-paper Find dialog stays visually stable when open', async ({ page }) => {
    await page.goto('/')
    await prepareStablePage(page)

    await page.locator('#corner-find').click()
    await expect(page.locator('#find-dialog')).toBeVisible()

    await expect(page.locator('#find-dialog')).toHaveScreenshot('mobile-find-dialog.png', {
      animations: 'disabled',
      caret: 'hide',
    })
  })

  test('mobile adaptive-height Index sheet stays visually stable when open mid-page', async ({ page }) => {
    await page.goto('/')
    await prepareStablePage(page)

    await page.evaluate(() => window.scrollTo(0, 950))
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))
    await page.evaluate(() => window.scrollTo(0, 880))
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))))

    await page.locator('#open-index-btn').click()
    await expect(page.locator('#index-dialog')).toBeVisible()

    await expect(page.locator('#index-dialog')).toHaveScreenshot('mobile-index-sheet.png', {
      animations: 'disabled',
      caret: 'hide',
    })
  })
})
