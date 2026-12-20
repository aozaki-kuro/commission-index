import type { HomeSuggestionAdminData } from '@commission-index/domain'
import { expect, test } from '@playwright/test'

const suggestionPayload: HomeSuggestionAdminData = {
  featuredKeywords: [
    'Lucia',
    'Kanaut Nishe',
    'isj',
    'CIEL',
    '七市',
    'Studio K',
  ],
  keywordOptions: [
    'Lucia',
    'Kanaut Nishe',
    'isj',
    'CIEL',
    '七市',
    'Studio K',
    'Sketch',
  ],
}

test('suggestion drag handles reorder to the top and bottom with unclipped drop indicators', async ({ page }) => {
  await page.route('**/api/admin/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname.endsWith('/suggestion')) {
      await route.fulfill({ json: suggestionPayload })
      return
    }
    await route.fulfill({
      status: 404,
      json: { message: 'Unexpected fixture request' },
    })
  })

  await page.goto('/suggestion')

  const list = page.getByRole('list', { name: 'Featured keyword order' })
  const items = list.getByRole('listitem')
  await expect(items).toHaveCount(6)

  const readOrder = () => page.locator('input[name="keywordsJson"]').evaluate(
    input => JSON.parse((input as HTMLInputElement).value) as string[],
  )

  const scrollBox = list.locator('..')
  const readVisibleIndicatorBounds = () => page.evaluate(() => {
    const listEl = document.querySelector('[role="list"][aria-label="Featured keyword order"]')
    const boxEl = listEl?.parentElement
    const indicator = document.querySelector('[data-drop-indicator="true"]')
    if (!boxEl || !indicator)
      return null
    const boxRect = boxEl.getBoundingClientRect()
    const indRect = indicator.getBoundingClientRect()
    // End dots are 6px (size-1.5) centered on the 2px (h-0.5) line -> 2px above and below the bar.
    return {
      boxTop: boxRect.top,
      boxBottom: boxRect.bottom,
      visualTop: indRect.top - 2,
      visualBottom: indRect.bottom + 2,
    }
  })

  // Inspect top indicator geometry mid-drag so clipping against overflow-y-auto is caught.
  const firstItemBox = (await items.first().boundingBox())!

  await page.evaluate(({ firstTop, firstX }) => {
    const handle = document.querySelector<HTMLButtonElement>('button[aria-label="Drag Kanaut Nishe"]')!
    const firstItem = document.querySelector<HTMLElement>('[data-drag-item-index="0"]')!
    const dt = new DataTransfer()
    handle.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }))
    firstItem.dispatchEvent(new DragEvent('dragover', {
      bubbles: true,
      cancelable: true,
      clientX: firstX,
      clientY: firstTop + 10,
      dataTransfer: dt,
    }))
  }, { firstTop: firstItemBox.y, firstX: firstItemBox.x + 20 })

  const topBounds = await readVisibleIndicatorBounds()
  expect(topBounds).not.toBeNull()
  expect(topBounds!.visualTop).toBeGreaterThanOrEqual(topBounds!.boxTop - 0.5)
  expect(topBounds!.visualBottom).toBeLessThanOrEqual(topBounds!.boxBottom + 0.5)

  await page.evaluate(({ firstTop, firstX }) => {
    const firstItem = document.querySelector<HTMLElement>('[data-drag-item-index="0"]')!
    const dt = new DataTransfer()
    firstItem.dispatchEvent(new DragEvent('drop', {
      bubbles: true,
      cancelable: true,
      clientX: firstX,
      clientY: firstTop + 10,
      dataTransfer: dt,
    }))
    document.querySelector<HTMLButtonElement>('button[aria-label="Drag Kanaut Nishe"]')?.dispatchEvent(new DragEvent('dragend', { bubbles: true }))
  }, { firstTop: firstItemBox.y, firstX: firstItemBox.x + 20 })

  expect(await readOrder()).toEqual([
    'Kanaut Nishe',
    'Lucia',
    'isj',
    'CIEL',
    '七市',
    'Studio K',
  ])

  // Verify dragging the 1st item ("Kanaut Nishe") down to the very bottom stays inside the scroll box and reorders.
  const lastItemBox = (await items.last().boundingBox())!
  await page.evaluate(({ lastBottom, lastX }) => {
    const handle = document.querySelector<HTMLButtonElement>('button[aria-label="Drag Kanaut Nishe"]')!
    const lastItem = document.querySelector<HTMLElement>('[data-drag-item-index="5"]')!
    const dt = new DataTransfer()
    handle.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }))
    lastItem.dispatchEvent(new DragEvent('dragover', {
      bubbles: true,
      cancelable: true,
      clientX: lastX,
      clientY: lastBottom - 6,
      dataTransfer: dt,
    }))
  }, { lastBottom: lastItemBox.y + lastItemBox.height, lastX: lastItemBox.x + 20 })

  const bottomBounds = await readVisibleIndicatorBounds()
  expect(bottomBounds).not.toBeNull()
  expect(bottomBounds!.visualTop).toBeGreaterThanOrEqual(bottomBounds!.boxTop - 0.5)
  expect(bottomBounds!.visualBottom).toBeLessThanOrEqual(bottomBounds!.boxBottom + 0.5)

  await page.evaluate(({ lastBottom, lastX }) => {
    const lastItem = document.querySelector<HTMLElement>('[data-drag-item-index="5"]')!
    const dt = new DataTransfer()
    lastItem.dispatchEvent(new DragEvent('drop', {
      bubbles: true,
      cancelable: true,
      clientX: lastX,
      clientY: lastBottom - 6,
      dataTransfer: dt,
    }))
    document.querySelector<HTMLButtonElement>('button[aria-label="Drag Kanaut Nishe"]')?.dispatchEvent(new DragEvent('dragend', { bubbles: true }))
  }, { lastBottom: lastItemBox.y + lastItemBox.height, lastX: lastItemBox.x + 20 })

  expect(await readOrder()).toEqual([
    'Lucia',
    'isj',
    'CIEL',
    '七市',
    'Studio K',
    'Kanaut Nishe',
  ])

  // Also exercise real Playwright dragTo() from the 3rd handle ("CIEL") to the top edge of the 1st item ("Lucia").
  await page.getByRole('button', { name: 'Drag CIEL' }).dragTo(items.first(), {
    targetPosition: { x: 20, y: 6 },
  })
  await expect.poll(readOrder).toEqual([
    'CIEL',
    'Lucia',
    'isj',
    '七市',
    'Studio K',
    'Kanaut Nishe',
  ])

  // Overshooting slightly above the first row onto the "Display order" heading still drops at position 0.
  const heading = page.getByRole('heading', { name: 'Display order' })
  await page.getByRole('button', { name: 'Drag Studio K' }).dragTo(heading)
  await expect.poll(readOrder).toEqual([
    'Studio K',
    'CIEL',
    'Lucia',
    'isj',
    '七市',
    'Kanaut Nishe',
  ])
  await expect(scrollBox).toBeVisible()
})
