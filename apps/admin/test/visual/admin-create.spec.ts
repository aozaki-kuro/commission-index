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

test('character manager dialog stays visually stable', async ({ page }, testInfo) => {
  skipUnlessProject(testInfo, ADMIN_PROJECT_NAME)
  await mockAdminApi(page)
  await page.goto('/edit')
  await page.getByRole('heading', { level: 1, name: 'Create & Edit' }).waitFor()
  await page.getByRole('button', { name: 'More actions', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Characters', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Manage characters' })
  await expect(dialog).toBeVisible()
  await dialog.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)))
  await prepareStablePage(page)

  await expect(dialog).toHaveScreenshot('admin-character-manager-dialog.png', {
    animations: 'disabled',
    caret: 'hide',
  })
  await expect(dialog.getByRole('textbox', { name: 'New character name', exact: true })).toBeVisible()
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
