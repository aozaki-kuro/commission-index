import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import {
  ADMIN_PROJECT_NAME,
  createTestSourceImage,
  mockAdminApi,
  prepareStablePage,
  rotateCropImage,
  skipUnlessProject,
} from './helpers'

async function openCreateDrawer(page: Page) {
  await page.goto('/edit')
  await page.getByRole('heading', { level: 1, name: 'Create & Edit' }).waitFor()
  await page.getByRole('button', { name: 'New entry', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New commission' })
  await dialog.waitFor()
  await dialog.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)))
  return dialog
}

async function openCropDialog(page: Page) {
  const createDialog = await openCreateDrawer(page)
  const sourceImage = createDialog.getByLabel('Source image')
  await sourceImage.setInputFiles({
    buffer: await createTestSourceImage(page),
    mimeType: 'image/png',
    name: '20250302_Artist.png',
  })
  await page.getByRole('heading', { name: 'Crop source image' }).waitFor()
  await expect(page.getByRole('button', { name: 'Use image' })).toBeEnabled()

  return sourceImage
}

test('create drawer stays visually stable', async ({ page }, testInfo) => {
  skipUnlessProject(testInfo, ADMIN_PROJECT_NAME)
  await mockAdminApi(page)
  const dialog = await openCreateDrawer(page)
  await prepareStablePage(page)

  await expect(dialog).toHaveScreenshot('admin-create-drawer.png', {
    animations: 'disabled',
    caret: 'hide',
  })
})

test('new character dialog stays visually stable', async ({ page }, testInfo) => {
  skipUnlessProject(testInfo, ADMIN_PROJECT_NAME)
  await mockAdminApi(page)
  await page.goto('/edit')
  await page.getByRole('heading', { level: 1, name: 'Create & Edit' }).waitFor()
  await page.getByRole('button', { name: 'More actions', exact: true }).click()
  await page.getByRole('menuitem', { name: 'New character', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New character' })
  await expect(dialog).toBeVisible()
  await prepareStablePage(page)

  await expect(dialog).toHaveScreenshot('admin-create-character-dialog.png', {
    animations: 'disabled',
    caret: 'hide',
  })
  await expect(dialog.getByRole('textbox', { name: 'Name', exact: true })).toBeVisible()
  await expect.poll(() => dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toBeHidden()
})

test('source image cropper exports the fixed JPEG contract', async ({ page }, testInfo) => {
  skipUnlessProject(testInfo, ADMIN_PROJECT_NAME)
  await mockAdminApi(page)
  const sourceImage = await openCropDialog(page)

  await rotateCropImage(page, 37)
  await expect(page.getByLabel('Image rotation')).toHaveText('37°')

  const frame = page.locator('cropper-selection')
  const initialFrame = await frame.boundingBox()
  const southeastHandle = page.locator('cropper-handle[action="se-resize"]')
  const handleBox = await southeastHandle.boundingBox()
  if (!initialFrame || !handleBox) {
    throw new Error('Crop frame resize controls did not render')
  }
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(handleBox.x - 80, handleBox.y - 32, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await frame.boundingBox())?.width ?? 0).toBeLessThan(initialFrame.width)

  const cropper = page.locator('[data-testid="cropper"]')
  const box = await cropper.boundingBox()
  if (!box) {
    throw new Error('Cropper did not render')
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 2, box.y - box.height * 2, { steps: 4 })
  await page.mouse.up()

  await expect(page.getByRole('dialog', { name: 'Crop source image' })).toHaveScreenshot('admin-image-crop-dialog.png', {
    animations: 'disabled',
    caret: 'hide',
  })
  await page.getByRole('button', { name: 'Use image' }).click()
  await expect(page.getByRole('heading', { name: 'Crop source image' })).toBeHidden()

  const output = await sourceImage.evaluate(async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    if (!file) {
      return null
    }

    const bitmap = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')
    context?.drawImage(bitmap, 0, 0)
    const corners = context
      ? [
          context.getImageData(0, 0, 1, 1).data,
          context.getImageData(bitmap.width - 1, 0, 1, 1).data,
          context.getImageData(0, bitmap.height - 1, 1, 1).data,
          context.getImageData(bitmap.width - 1, bitmap.height - 1, 1, 1).data,
        ].map(pixel => Array.from(pixel))
      : []
    bitmap.close()

    return {
      corners,
      height: canvas.height,
      name: file.name,
      type: file.type,
      width: canvas.width,
    }
  })

  expect(output).toMatchObject({
    height: 525,
    name: '20250302_Artist.jpg',
    type: 'image/jpeg',
    width: 1280,
  })
  expect(output?.corners.every(pixel =>
    pixel[3] === 255
    && !(pixel[0] > 250 && pixel[1] > 250 && pixel[2] > 250),
  )).toBe(true)
})

test('source image cropper keeps controls available on a narrow screen', async ({ page }, testInfo) => {
  skipUnlessProject(testInfo, ADMIN_PROJECT_NAME)
  await page.setViewportSize({ width: 390, height: 844 })
  await mockAdminApi(page)
  await openCropDialog(page)

  await expect(page.getByRole('dialog', { name: 'Crop source image' })).toHaveScreenshot('admin-image-crop-dialog-mobile.png', {
    animations: 'disabled',
    caret: 'hide',
  })
  await expect(page.getByRole('button', { name: 'Use image' })).toBeInViewport()
  await expect(page.getByRole('button', { name: 'Rotate image freely' })).toBeInViewport()
  await expect(page.getByRole('button', { name: 'Rotate image right 90 degrees' })).toBeInViewport()

  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%'
  })
  const assertCropToolbarFits = async (buttonNames: string[]) => {
    const dialog = page.getByRole('dialog', { name: 'Crop source image' })
    const overflow = await dialog.evaluate(element => element.scrollWidth - element.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)

    const dialogBox = await dialog.boundingBox()
    expect(dialogBox).not.toBeNull()
    for (const name of buttonNames) {
      const button = dialog.getByRole('button', { name })
      await expect(button).toBeInViewport()
      const box = await button.boundingBox()
      expect(box).not.toBeNull()
      expect(box!.x).toBeGreaterThanOrEqual(dialogBox!.x - 1)
      expect(box!.x + box!.width).toBeLessThanOrEqual(dialogBox!.x + dialogBox!.width + 1)
    }

    const canvasBox = await page.locator('cropper-canvas').boundingBox()
    expect(canvasBox?.height ?? 0).toBeGreaterThanOrEqual(160)
  }

  const baseToolbarButtons = [
    'Use image',
    'Cancel',
    'Fit',
    'Reset',
    'Rotate image left 90 degrees',
    'Rotate image right 90 degrees',
    'Extend frame past image',
  ]
  await assertCropToolbarFits(baseToolbarButtons)
  await expect(page.getByRole('button', { name: 'Rotate image freely' })).toBeInViewport()

  await page.getByRole('button', { name: 'Extend frame past image' }).click()
  await assertCropToolbarFits([
    ...baseToolbarButtons,
    'Fill empty area with the image\'s edge colour',
  ])
  await expect(page.getByRole('button', { name: 'Rotate image freely' })).toBeInViewport()
})

test('source image cropper supports touch transform gestures', async ({ page }, testInfo) => {
  skipUnlessProject(testInfo, ADMIN_PROJECT_NAME)
  await page.setViewportSize({ width: 390, height: 844 })
  await mockAdminApi(page)
  await openCropDialog(page)

  const rotation = page.getByLabel('Image rotation')
  await expect(rotation).toHaveText('0°')
  await page.locator('cropper-canvas').evaluate(async (canvas) => {
    const rect = canvas.getBoundingClientRect()
    const target = canvas.querySelector(':scope > cropper-handle[action="move"]')
    if (!target)
      throw new Error('Missing image move surface')

    const createPointer = (
      type: string,
      pointerId: number,
      clientX: number,
      clientY: number,
    ) => new PointerEvent(type, {
      bubbles: true,
      buttons: type === 'pointerup'
        ? 0
        : 1,
      cancelable: true,
      clientX,
      clientY,
      isPrimary: pointerId === 1,
      pressure: type === 'pointerup'
        ? 0
        : 0.5,
      pointerId,
      pointerType: 'touch',
    })
    const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

    const centerX = rect.left + rect.width / 2
    const centerY = rect.top + rect.height / 2
    target.dispatchEvent(createPointer('pointerdown', 1, centerX - 55, centerY))
    target.dispatchEvent(createPointer('pointerdown', 2, centerX + 55, centerY))
    await nextFrame()
    document.dispatchEvent(createPointer('pointermove', 1, centerX - 70, centerY - 35))
    await nextFrame()
    document.dispatchEvent(createPointer('pointermove', 2, centerX + 70, centerY + 35))
    await nextFrame()
    document.dispatchEvent(createPointer('pointerup', 1, centerX - 70, centerY - 35))
    document.dispatchEvent(createPointer('pointerup', 2, centerX + 70, centerY + 35))
  })

  await expect.poll(async () => Number.parseInt(await rotation.textContent() ?? '0', 10)).not.toBe(0)
  const rotationAfterGesture = await rotation.textContent()
  await page.setViewportSize({ width: 390, height: 780 })
  await expect(rotation).toHaveText(rotationAfterGesture ?? '')
  await expect(page.getByRole('button', { name: 'Use image' })).toBeEnabled()
})

test('crop dialog uses the site glass and adaptive neutral workspace', async ({ page }, testInfo) => {
  skipUnlessProject(testInfo, ADMIN_PROJECT_NAME)
  await mockAdminApi(page)
  await openCropDialog(page)

  const overlay = page.locator('[data-dialog-overlay="crop"]')
  const workspace = page.locator('.crop-workspace')
  await expect(overlay).toHaveCSS('backdrop-filter', /blur\(20px\)/)
  await expect(workspace).toHaveCSS('background-color', 'rgb(209, 209, 214)')

  await expect(page).toHaveScreenshot('admin-image-crop-overlay.png', {
    animations: 'disabled',
    caret: 'hide',
  })

  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(workspace).toHaveCSS('background-color', 'rgb(44, 44, 46)')
})

test('an overview card opens its commission in the edit drawer without a full reload', async ({ page }, testInfo) => {
  skipUnlessProject(testInfo, ADMIN_PROJECT_NAME)
  await mockAdminApi(page)
  await page.goto('/')
  await page.getByRole('heading', { level: 1, name: 'Admin Overview' }).waitFor()
  const card = page.getByRole('tabpanel', { name: 'Latest' }).getByRole('button', { name: /^Edit 2026-08-15 · Nanashi/ })
  await card.waitFor()

  await page.evaluate(() => {
    sessionStorage.removeItem('__admin-beforeunload')
    window.addEventListener('beforeunload', () => {
      sessionStorage.setItem('__admin-beforeunload', '1')
    }, { once: true })
  })

  await card.click()
  await page.getByRole('heading', { level: 1, name: 'Create & Edit' }).waitFor()
  await expect(page).toHaveURL(/\/edit$/)
  await expect(page.getByRole('dialog').getByLabel(/^Keywords/)).toHaveValue('Summer, Winter')
  await expect.poll(async () => page.evaluate(() => sessionStorage.getItem('__admin-beforeunload'))).toBeNull()
})

async function instrumentCropExitEvents(page: Page) {
  await page.evaluate(() => {
    const events: string[] = []
    Object.assign(window, { cropExitEvents: events })
    document.addEventListener('animationend', (event) => {
      const target = event.target as HTMLElement
      const isOverlay = target.getAttribute('data-dialog-overlay') === 'crop'
      if (isOverlay && event.animationName === 'dialog-overlay-out') {
        events.push('overlay')
      }
      else if (!isOverlay && event.animationName === 'dialog-crop-content-out') {
        events.push('content')
      }
    })
  })
}

test('crop lifecycle create no-preference Use image', async ({ page }, testInfo) => {
  skipUnlessProject(testInfo, ADMIN_PROJECT_NAME)
  await mockAdminApi(page)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/edit')
  await page.getByRole('button', { name: 'New entry', exact: true }).click()
  await page.getByRole('dialog', { name: 'New commission' }).waitFor()

  const input = page.getByRole('dialog').locator('input[type="file"]').first()
  await input.waitFor({ state: 'attached' })
  await input.setInputFiles({
    buffer: await createTestSourceImage(page),
    mimeType: 'image/png',
    name: 'crop.png',
  })

  const crop = page.getByRole('dialog', { name: /Crop source image/ })
  await expect(crop.getByRole('button', { name: 'Use image' })).toBeEnabled()
  await page.mouse.click(5, 5)
  await expect(crop).toHaveAttribute('data-state', 'open')
  await crop.getByRole('button', { name: 'Rotate image left 90 degrees' }).click()
  await expect(page.getByLabel('Image rotation')).toHaveText('-90°')

  await instrumentCropExitEvents(page)
  await crop.getByRole('button', { name: 'Use image', exact: true }).click()
  await expect(crop).toHaveCount(0)
  await expect(page.locator('[data-dialog-overlay="crop"]')).toHaveCount(0)
  const events = await page.evaluate(() => (window as unknown as { cropExitEvents: string[] }).cropExitEvents)
  expect(events.sort()).toEqual(['content', 'overlay'])
  await expect(page.getByRole('dialog')).toHaveCount(1)
  expect(await input.evaluate((element: HTMLInputElement) => element.files?.[0]?.type)).toBe('image/jpeg')
})

test('crop lifecycle edit reduce Escape and Use image', async ({ page }, testInfo) => {
  skipUnlessProject(testInfo, ADMIN_PROJECT_NAME)
  const upload = await mockAdminApi(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/edit')

  const character = page.locator('[data-character-section]').first()
  await character.locator('button[aria-controls$="-panel"]').click()
  await character.locator('button:has(img)').first().click()

  const input = page.getByRole('dialog').locator('input[type="file"]').first()
  await input.waitFor({ state: 'attached' })
  await input.setInputFiles({
    buffer: await createTestSourceImage(page),
    mimeType: 'image/png',
    name: 'replacement.png',
  })

  const crop = page.getByRole('dialog', { name: /Crop source image/ })
  await expect(crop.getByRole('button', { name: 'Use image' })).toBeEnabled()
  await expect(page.locator('[data-dialog-overlay="crop"]')).toHaveCSS('backdrop-filter', /blur\(20px\)/)
  await instrumentCropExitEvents(page)
  await page.keyboard.press('Escape')
  await expect(crop).toHaveCount(0)
  await expect(page.locator('[data-dialog-overlay="crop"]')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { cropExitEvents: string[] }).cropExitEvents)).toEqual([])
  await expect(page.getByRole('dialog')).toHaveCount(1)

  await input.setInputFiles({
    buffer: await createTestSourceImage(page),
    mimeType: 'image/png',
    name: 'replacement.png',
  })
  await expect(crop.getByRole('button', { name: 'Use image' })).toBeEnabled()
  await rotateCropImage(page, 37)
  await expect(page.getByLabel('Image rotation')).toHaveText('37°')
  await crop.getByRole('button', { name: 'Use image', exact: true }).click()
  await expect(page.getByText('Test source image replaced.')).toBeVisible()
  expect(upload.sourceImageContentType).toContain('multipart/form-data; boundary=')
  expect(upload.sourceImageBody?.toString('latin1')).toContain('filename="replacement.jpg"')
  expect(upload.sourceImageBody?.toString('latin1')).toContain('Content-Type: image/jpeg')
})
