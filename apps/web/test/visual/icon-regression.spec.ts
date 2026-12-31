import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { expectFixtureData } from './fixtureGuard'

const AGE_CONFIRM_KEY = 'hasConfirmedAge'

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
    if ('fonts' in document)
      await document.fonts.ready
  })
}

async function expectUnionToMatchSnapshot(page: Page, snapshotName: string, locators: Locator[]) {
  const boxes = (
    await Promise.all(
      locators.map(async (locator) => {
        await locator.scrollIntoViewIfNeeded()
        return locator.boundingBox()
      }),
    )
  ).filter((box): box is NonNullable<typeof box> => box !== null)

  if (boxes.length === 0)
    throw new Error('No visible elements were found for screenshot clipping.')

  const padding = 12
  const x = Math.min(...boxes.map(b => b.x))
  const y = Math.min(...boxes.map(b => b.y))
  const right = Math.max(...boxes.map(b => b.x + b.width))
  const bottom = Math.max(...boxes.map(b => b.y + b.height))

  expect(
    await page.screenshot({
      clip: {
        x: Math.max(0, Math.floor(x - padding)),
        y: Math.max(0, Math.floor(y - padding)),
        width: Math.ceil(right - x + padding * 2),
        height: Math.ceil(bottom - y + padding * 2),
      },
      animations: 'disabled',
      caret: 'hide',
    }),
  ).toMatchSnapshot(snapshotName)
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript((timestampKey) => {
    window.localStorage.setItem(timestampKey, String(Date.now()))
  }, AGE_CONFIRM_KEY)
})

test.describe('Afterlight desktop exhibition shell', () => {
  test.use({
    viewport: { width: 1280, height: 800 },
  })

  test('desktop spine, opening directory, Index sheet, and Find dialog stay visually stable', async ({ page }) => {
    await page.goto('/')
    await prepareStablePage(page)

    await expect(page.locator('#home-controls')).toHaveScreenshot('desktop-spine.png', {
      animations: 'disabled',
      caret: 'hide',
    })

    await expectUnionToMatchSnapshot(page, 'desktop-opening-directory.png', [
      page.locator('#--------Description--------'),
      page.locator('#opening-plate'),
      page.locator('#directory'),
    ])

    await page.evaluate(() => window.scrollTo(0, 0))
    await page.locator('#spine-index').click()
    await expect(page.locator('#index-dialog')).toBeVisible()
    await expect(page.locator('#spine-index')).toHaveText('Close')
    await expect(page.locator('#index-dialog')).toHaveScreenshot('desktop-index-sheet.png', {
      animations: 'disabled',
      caret: 'hide',
    })
    await page.locator('#spine-index').click()
    await expect(page.locator('#index-dialog')).toBeHidden()
    await expect(page.locator('#spine-index')).toHaveText('Index')

    await page.locator('#corner-find').click()
    await expect(page.locator('#find-dialog')).toBeVisible()
    await expect(page.locator('#find-dialog')).toHaveScreenshot('desktop-find-dialog.png', {
      animations: 'disabled',
      caret: 'hide',
    })
  })
})

test.describe('Afterlight mobile exhibition shell', () => {
  test.use({
    viewport: { width: 390, height: 844 },
  })

  test('mobile opening directory, Index sheet, and Find dialog stay visually stable with zero overflow', async ({ page }) => {
    await page.goto('/')
    await prepareStablePage(page)

    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)

    await expectUnionToMatchSnapshot(page, 'mobile-opening-directory.png', [
      page.locator('#corner-right'),
      page.locator('#--------Description--------'),
      page.locator('#directory'),
    ])

    await page.evaluate(() => window.scrollTo(0, 950))
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))))
    await page.evaluate(() => window.scrollTo(0, 880))
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))))

    await page.locator('#open-index-btn').click()
    await expect(page.locator('#index-dialog')).toBeVisible()
    await expect(page.locator('#index-dialog')).toHaveScreenshot('mobile-index-sheet.png', {
      animations: 'disabled',
      caret: 'hide',
    })
    await page.locator('#close-index-btn').click()
    await expect(page.locator('#index-dialog')).toBeHidden()

    await page.evaluate(() => window.scrollTo(0, 0))
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))))
    await page.locator('#corner-find').click()
    await expect(page.locator('#find-dialog')).toBeVisible()
    await expect(page.locator('#find-dialog')).toHaveScreenshot('mobile-find-dialog.png', {
      animations: 'disabled',
      caret: 'hide',
    })
  })
})
