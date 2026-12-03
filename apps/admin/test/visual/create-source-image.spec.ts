import type { Page } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { expect, test } from '@playwright/test'
import { createTestSourceImage, mockAdminApi } from './helpers'

async function dropFile(page: Page, file: { base64: string, name: string, type: string }) {
  const dataTransfer = await page.evaluateHandle(({ base64, name, type }) => {
    const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0))
    const transfer = new DataTransfer()
    transfer.items.add(new File([bytes], name, { type }))
    return transfer
  }, file)
  const artwork = page.getByRole('region', { name: 'Artwork' })
  await artwork.dispatchEvent('dragenter', { dataTransfer })
  await artwork.dispatchEvent('dragover', { dataTransfer })
  await artwork.dispatchEvent('drop', { dataTransfer })
}

function readAttachedImage(page: Page) {
  return page.getByLabel('Source image').evaluate(async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    if (!file)
      return null
    const bitmap = await createImageBitmap(file)
    const result = {
      height: bitmap.height,
      name: file.name,
      size: file.size,
      type: file.type,
      width: bitmap.width,
    }
    bitmap.close()
    return result
  })
}

async function confirmCrop(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Crop source image' })
  await expect(dialog.getByRole('button', { name: 'Use image' })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Use image' }).click()
  await expect(dialog).toHaveCount(0)
}

async function openCreateDrawer(page: Page) {
  await page.goto('/edit')
  await page.getByRole('button', { name: 'New entry', exact: true }).click()
  await page.getByRole('dialog', { name: 'New commission' }).waitFor()
}

async function createTransparentTestSourceImage(page: Page, size = { height: 525, width: 1280 }) {
  const dataUrl = await page.evaluate(({ height, width }) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')!
    context.fillStyle = '#9d3757'
    context.fillRect(width * 0.25, height * 0.2, width * 0.5, height * 0.6)
    return canvas.toDataURL('image/png')
  }, size)
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
}

async function dropCropAndRecrop(page: Page) {
  await mockAdminApi(page)
  await openCreateDrawer(page)
  await expect(page.getByRole('button', { name: 'Edit image' })).toHaveCount(0)

  const base64 = (await createTestSourceImage(page)).toString('base64')
  await dropFile(page, { base64, name: '20250302_Artist.png', type: 'image/png' })
  await confirmCrop(page)

  expect(await readAttachedImage(page)).toMatchObject({
    height: 525,
    name: '20250302_Artist.jpg',
    type: 'image/jpeg',
    width: 1280,
  })
  const dateInput = page.getByRole('textbox', { name: 'Delivery date' })
  await expect(dateInput).toHaveValue('2025-03-02')

  // Re-cropping reuses the original upload and must not re-suggest details typed since.
  await dateInput.fill('2024-01-01')
  const firstOutput = await readAttachedImage(page)
  await page.getByRole('button', { name: 'Edit image' }).click()
  const dialog = page.getByRole('dialog', { name: 'Crop source image' })
  await expect(dialog.getByRole('button', { name: 'Use image' })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Rotate image right 90 degrees' }).click()
  const frame = dialog.locator('cropper-selection')
  const fittedFrame = await frame.boundingBox()
  const handle = await dialog.locator('cropper-handle[action="se-resize"]').boundingBox()
  if (!fittedFrame || !handle)
    throw new Error('Crop frame resize controls did not render')
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x - 60, handle.y - 24, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await frame.boundingBox())?.width ?? 0).toBeLessThan(fittedFrame.width)
  const rotation = dialog.getByRole('status', { name: 'Image rotation' })
  await expect(rotation).toHaveText('90°')
  const confirmedFrame = await frame.boundingBox()
  await confirmCrop(page)

  const recropped = await readAttachedImage(page)
  expect(recropped).toMatchObject({
    height: 525,
    name: '20250302_Artist.jpg',
    type: 'image/jpeg',
    width: 1280,
  })
  expect(recropped?.size).not.toBe(firstOutput?.size)
  await expect(dateInput).toHaveValue('2024-01-01')
  await expect(page.getByText('Image updated (1280×525 JPG).')).toBeVisible()

  // The re-crop reopens on the confirmed frame; Reset returns to a fresh fit.
  await page.getByRole('button', { name: 'Edit image' }).click()
  await expect(rotation).toHaveText('90°')
  const reopenedFrame = await frame.boundingBox()
  for (const key of ['x', 'y', 'width', 'height'] as const)
    expect(Math.abs((reopenedFrame?.[key] ?? 0) - (confirmedFrame?.[key] ?? 0))).toBeLessThan(1)
  await dialog.getByRole('button', { name: 'Reset' }).click()
  await expect(rotation).toHaveText('0°')

  // Cancelling a re-crop keeps the confirmed image, and its frame for the next re-crop.
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: 'Edit image' }).click()
  await expect(rotation).toHaveText('90°')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  expect(await readAttachedImage(page)).toEqual(recropped)

  // An unsupported drop reports an error and never replaces the confirmed image.
  await dropFile(page, {
    base64: btoa('not an image'),
    name: 'notes.txt',
    type: 'text/plain',
  })
  await expect(page.getByText('Choose a valid JPG or PNG image.')).toBeVisible()
  await expect(dialog).toHaveCount(0)
  expect(await readAttachedImage(page)).toEqual(recropped)
}

// Hold <cropper-image> in a genuine loading state (incomplete, 0×0) past the first ResizeObserver frame,
// the order slower CI runners hit; locally the blob usually decodes first.
async function holdCropperImageLoad(page: Page) {
  await page.route('**/__hold-image', () => new Promise(() => {}))
  await page.addInitScript(() => {
    const setAttribute = Element.prototype.setAttribute
    Element.prototype.setAttribute = function (name: string, value: string) {
      if (this instanceof HTMLImageElement && name === 'src' && value.startsWith('blob:') && !this.isConnected && !this.dataset.held) {
        this.dataset.held = '1'
        setAttribute.call(this, name, '/__hold-image')
        setTimeout(() => setAttribute.call(this, name, value), 300)
        return
      }
      setAttribute.call(this, name, value)
    }
  })
}

test('dropped artwork is cropped, attached and can be re-cropped before saving', async ({ page }) => {
  await dropCropAndRecrop(page)
})

test('the cropper fits and restores frames only after the image has loaded', async ({ page }) => {
  await holdCropperImageLoad(page)
  await dropCropAndRecrop(page)
})

function readAttachedPixels(page: Page, points: Array<{ x: number, y: number }>) {
  return page.getByLabel('Source image').evaluate(async (input: HTMLInputElement, points) => {
    const file = input.files?.[0]
    if (!file)
      return []
    const bitmap = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    bitmap.close()
    return points.map(({ x, y }) => Array.from(context.getImageData(x, y, 1, 1).data.slice(0, 3)))
  }, points)
}

test('overflow mode lets the frame take the full image height and fills the sides', async ({ page }) => {
  await mockAdminApi(page)
  await openCreateDrawer(page)

  // Same proportions as a 4093×2894 artwork, which is narrower than the 1280×525 frame.
  const base64 = (await createTestSourceImage(page, { height: 1447, width: 2046 })).toString('base64')
  await dropFile(page, { base64, name: 'wide.png', type: 'image/png' })
  const dialog = page.getByRole('dialog', { name: 'Crop source image' })
  await expect(dialog.getByRole('button', { name: 'Use image' })).toBeEnabled()
  const frame = dialog.locator('cropper-selection')
  const image = dialog.locator('cropper-image')
  const overflow = dialog.getByRole('button', { name: 'Extend frame past image' })
  const matchFill = dialog.getByRole('button', { name: 'Fill empty area with the image\'s edge colour' })

  await dialog.getByRole('button', { name: 'Fit' }).click()
  const containedFrame = await frame.boundingBox()
  await expect(matchFill).toHaveCount(0)
  await overflow.click()
  await expect(overflow).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('button', { name: 'Fit' }).click()
  await expect.poll(async () => (await frame.boundingBox())?.width ?? 0).toBeGreaterThan(containedFrame!.width + 1)
  const overflowFrame = (await frame.boundingBox())!
  const imageBox = (await image.boundingBox())!
  expect(overflowFrame.width).toBeGreaterThan(imageBox.width)
  // At 0°, the kept axis aligns cleanly with the image edges (no 2px bleed upscaling).
  expect(Math.abs(overflowFrame.height - imageBox.height)).toBeLessThan(imageBox.height * 0.02)
  expect(overflowFrame.y).toBeGreaterThanOrEqual(imageBox.y - 0.5)
  await confirmCrop(page)

  const [left, center, right] = await readAttachedPixels(page, [
    { x: 4, y: 262 },
    { x: 640, y: 262 },
    { x: 1275, y: 262 },
  ])
  for (const side of [left, right]) {
    for (const channel of side!)
      expect(channel).toBeGreaterThan(245)
  }
  expect(center![0]).toBeLessThan(60)

  // The re-crop reopens in overflow mode on the same frame; matching the edges fills the sides with their colour.
  await page.getByRole('button', { name: 'Edit image' }).click()
  await expect(overflow).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => Math.round((await frame.boundingBox())?.width ?? 0)).toBe(Math.round(overflowFrame.width))
  await matchFill.click()
  await expect(matchFill).toHaveAttribute('aria-pressed', 'true')
  await confirmCrop(page)
  const [matchedLeft, matchedRight] = await readAttachedPixels(page, [
    { x: 4, y: 262 },
    { x: 1275, y: 262 },
  ])
  for (const side of [matchedLeft, matchedRight]) {
    // createTestSourceImage paints its outer band #9d3757.
    for (const [index, channel] of side!.entries())
      expect(Math.abs(channel - [0x9D, 0x37, 0x57][index])).toBeLessThan(8)
  }

  // Both choices survive a re-crop; switching overflow off pulls the frame back inside the image.
  await page.getByRole('button', { name: 'Edit image' }).click()
  await expect(matchFill).toHaveAttribute('aria-pressed', 'true')
  await overflow.click()
  await expect(matchFill).toHaveCount(0)
  await expect.poll(async () => (await frame.boundingBox())?.width ?? 0).toBeLessThanOrEqual(imageBox.width)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
})

test('exact 1280x525 opaque uploads skip cropper untouched, transparent 1280x525 opens cropper, and downscaled exports keep 4:4:4 chroma', async ({ page }) => {
  await mockAdminApi(page)
  await openCreateDrawer(page)

  // 1. Exact 1280×525 opaque PNG: skips crop dialog directly, passes through bit-for-bit untouched, and keeps Edit image available.
  const exactPng = await createTestSourceImage(page, { height: 525, width: 1280 })
  await dropFile(page, {
    base64: exactPng.toString('base64'),
    name: '20260929_Exact.png',
    type: 'image/png',
  })
  const cropDialog = page.getByRole('dialog', { name: 'Crop source image' })
  await expect.poll(async () => (await readAttachedImage(page))?.name ?? null).toBe('20260929_Exact.png')
  await expect(cropDialog).toHaveCount(0)

  expect(await readAttachedImage(page)).toMatchObject({
    height: 525,
    name: '20260929_Exact.png',
    size: exactPng.byteLength,
    type: 'image/png',
    width: 1280,
  })
  await expect(page.getByText('Image ready (1280×525 PNG). Delivery details were suggested from the image name.')).toBeVisible()

  // Edit image still opens the cropper on demand for a passthrough upload.
  await page.getByRole('button', { name: 'Edit image' }).click()
  await expect(cropDialog.getByRole('button', { name: 'Use image' })).toBeEnabled()
  await expect(cropDialog.getByText(/This crop will be enlarged/)).toHaveCount(0)
  await cropDialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(cropDialog).toHaveCount(0)

  // 2. Transparent 1280×525 PNG: opens crop dialog so transparency is flattened onto white.
  const transparentPng = await createTransparentTestSourceImage(page, { height: 525, width: 1280 })
  await dropFile(page, {
    base64: transparentPng.toString('base64'),
    name: '20260929_Transparent.png',
    type: 'image/png',
  })
  await expect(cropDialog.getByRole('button', { name: 'Use image' })).toBeEnabled()
  await confirmCrop(page)
  expect(await readAttachedImage(page)).toMatchObject({
    height: 525,
    name: '20260929_Transparent.jpg',
    type: 'image/jpeg',
    width: 1280,
  })

  // 3. High-res 2560×1050 PNG: downscaled via Lanczos-3 and encoded as 4:4:4 JPEG (sampling 1x1/1x1/1x1).
  const hiResPng = await createTestSourceImage(page, { height: 1050, width: 2560 })
  await dropFile(page, {
    base64: hiResPng.toString('base64'),
    name: '20260930_HiRes.png',
    type: 'image/png',
  })
  await confirmCrop(page)

  const samplingFactors = await page.getByLabel('Source image').evaluate(async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    if (!file)
      return null
    const bytes = new Uint8Array(await file.arrayBuffer())
    let offset = 2
    while (offset < bytes.length - 1) {
      if (bytes[offset] !== 0xFF)
        return null
      while (offset < bytes.length && bytes[offset] === 0xFF) offset += 1
      const marker = bytes[offset++]
      if (marker === 0xD9 || marker === 0xDA)
        break
      const length = (bytes[offset] << 8) | bytes[offset + 1]
      if (marker === 0xC0 || marker === 0xC2) {
        const componentCount = bytes[offset + 7]
        const factors: string[] = []
        for (let index = 0; index < componentCount; index += 1) {
          const hv = bytes[offset + 9 + index * 3]
          factors.push(`${hv >> 4}x${hv & 0x0F}`)
        }
        return { factors, type: file.type }
      }
      offset += length
    }
    return null
  })

  expect(samplingFactors).toEqual({
    factors: ['1x1', '1x1', '1x1'],
    type: 'image/jpeg',
  })
})

test('exact 1280x525 opaque replacement skips cropper and uploads immediately in edit drawer', async ({ page }) => {
  const capture = await mockAdminApi(page)
  await page.goto('/edit')
  const character = page.locator('[data-character-section]').first()
  await character.locator('button[aria-controls$="-panel"]').click()
  await character.locator('[data-commission-id]').first().click()

  const exactPng = await createTestSourceImage(page, { height: 525, width: 1280 })
  const editDialog = page.getByRole('dialog')
  await editDialog.locator('input[type="file"]').setInputFiles({
    buffer: exactPng,
    mimeType: 'image/png',
    name: 'exact-replacement.png',
  })

  await expect(page.getByText('Test source image replaced.')).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Crop source image' })).toHaveCount(0)
  expect(capture.sourceImageBody?.toString('latin1')).toContain('filename="exact-replacement.png"')
  expect(capture.sourceImageBody?.toString('latin1')).toContain('Content-Type: image/png')
})
