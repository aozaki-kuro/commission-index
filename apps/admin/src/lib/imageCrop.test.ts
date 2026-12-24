import { describe, expect, it, vi } from 'vitest'
import {
  captureCropEditorState,
  constrainCropSelectionChange,
  exportCroppedImage,
  getCropOverflowAxis,
  getCropUpscaleFactor,
  getEdgeMedianColor,
  getInitialCropImageMatrix,
  getMaximumCropSelectionWidth,
  getSourceImageFileSizeError,
  getSourceImagePixelCountError,
  isCropSelectionCovered,
  MAX_SOURCE_IMAGE_FILE_BYTES,
  MAX_SOURCE_IMAGE_PIXELS,
  normalizeCropImageMatrix,
  readRawSourceImageHeader,
  refitCropSelectionAfterRotation,
  resampleLanczos3,
  restoreCropEditorState,
  SOURCE_IMAGE_ASPECT,
  SOURCE_IMAGE_HEIGHT,
  SOURCE_IMAGE_WIDTH,
  toCropTransform,
  tryDirectPassthroughSourceImage,
  zoomImageToFitOverflowFrame,
} from './imageCrop'

type Matrix = [number, number, number, number, number, number]

function createRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x1_0000_0000
  }
}

function makeRotatedImage(
  degrees: number,
  scale: number,
  size: { height: number, width: number },
  baseCenter: { x: number, y: number },
  offset = { x: 0, y: 0 },
) {
  const angle = degrees * Math.PI / 180
  return {
    baseCenter,
    matrix: [
      Math.cos(angle) * scale,
      Math.sin(angle) * scale,
      -Math.sin(angle) * scale,
      Math.cos(angle) * scale,
      offset.x,
      offset.y,
    ] as Matrix,
    size,
  }
}

function buildMinimalPngHeaderBytes(width: number, height: number) {
  const bytes = new Uint8Array(24)
  bytes.set([
    0x89,
    0x50,
    0x4E,
    0x47,
    0x0D,
    0x0A,
    0x1A,
    0x0A,
    0x00,
    0x00,
    0x00,
    0x0D,
    0x49,
    0x48,
    0x44,
    0x52,
  ], 0)
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width, false)
  view.setUint32(20, height, false)
  return bytes
}

function buildMinimalJpegHeaderBytes(
  width: number,
  height: number,
  options: { sofMarker?: number, exifOrientation?: number, littleEndian?: boolean } = {},
) {
  const segments: number[] = [0xFF, 0xD8]
  if (options.exifOrientation !== undefined) {
    const le = options.littleEndian ?? false
    const tiff = new Uint8Array(26)
    const view = new DataView(tiff.buffer)
    tiff[0] = le
      ? 0x49
      : 0x4D
    tiff[1] = tiff[0]
    view.setUint16(2, 42, le)
    view.setUint32(4, 8, le)
    view.setUint16(8, 1, le)
    view.setUint16(10, 0x0112, le)
    view.setUint16(12, 3, le)
    view.setUint32(14, 1, le)
    view.setUint16(18, options.exifOrientation, le)
    const exif = [
      0x45,
      0x78,
      0x69,
      0x66,
      0x00,
      0x00,
      ...tiff,
    ]
    const len = exif.length + 2
    segments.push(0xFF, 0xE1, (len >> 8) & 0xFF, len & 0xFF, ...exif)
  }
  segments.push(
    0xFF,
    options.sofMarker ?? 0xC0,
    0x00,
    0x0B,
    0x08,
    (height >> 8) & 0xFF,
    height & 0xFF,
    (width >> 8) & 0xFF,
    width & 0xFF,
    0x01,
    0x01,
    0x11,
    0x00,
    0xFF,
    0xD9,
  )
  return new Uint8Array(segments)
}

function stubMockImage(getState: () => { width: number, height: number, failDecode?: boolean }) {
  vi.stubGlobal('Image', class {
    decoding = ''
    naturalWidth = getState().width
    naturalHeight = getState().height
    onerror: (() => void) | null = null
    onload: (() => void) | null = null
    get src() { return '' }
    set src(_value: string) {
      const state = getState()
      this.naturalWidth = state.width
      this.naturalHeight = state.height
      queueMicrotask(() => (state.failDecode
        ? this.onerror?.()
        : this.onload?.()))
    }
  })
}

describe('image crop geometry and export', () => {
  it('normalizes a Cropper.js matrix and finds valid fixed-ratio selections across rotations', () => {
    const selection = {
      height: 210,
      width: 512,
      x: 144,
      y: 95,
    }
    const image = makeRotatedImage(37, 0.3, { height: 900, width: 1600 }, { x: 400, y: 200 }, { x: 900, y: -600 })
    const matrix = normalizeCropImageMatrix({
      ...image,
      matrix: [...image.matrix],
    }, selection)
    const normalized = { ...image, matrix }
    expect(isCropSelectionCovered(selection, normalized)).toBe(true)
    expect(normalizeCropImageMatrix(normalized, selection)).toEqual(matrix)

    const random = createRandom(0xBADC0DE)
    const canvasSize = { height: 480, width: 900 }
    for (let i = 0; i < 200; i += 1) {
      const center = { x: 180 + random() * 540, y: 120 + random() * 240 }
      const candidate = makeRotatedImage(
        -180 + random() * 360,
        0.4 + random() * 1.8,
        { height: 900, width: 1600 },
        { x: 450, y: 240 },
        { x: (random() - 0.5) * 80, y: (random() - 0.5) * 80 },
      )
      const width = getMaximumCropSelectionWidth({
        aspectRatio: SOURCE_IMAGE_ASPECT,
        canvasSize,
        center,
        image: candidate,
      })
      if (width > 0) {
        expect(isCropSelectionCovered({
          height: width / SOURCE_IMAGE_ASPECT,
          width,
          x: center.x - width / 2,
          y: center.y - width / SOURCE_IMAGE_ASPECT / 2,
        }, candidate, canvasSize)).toBe(true)
      }
    }
  })

  it('constrains handle drags along the path and preserves frame center on rotation refit', () => {
    const canvasSize = { height: 420, width: 800 }
    const image = makeRotatedImage(11, 1, { height: 560, width: 900 }, { x: 400, y: 210 })
    const current = {
      height: 164,
      width: 400,
      x: 200,
      y: 128,
    }
    const requested = {
      height: 410,
      width: 1000,
      x: -100,
      y: 5,
    }
    const constrained = constrainCropSelectionChange({
      canvasSize,
      current,
      image,
      minimumWidth: 96,
      requested,
    })
    expect(isCropSelectionCovered(constrained, image, canvasSize)).toBe(true)
    expect(constrained.width).toBeGreaterThan(current.width)
    expect(constrained.width).toBeLessThan(requested.width)

    const refitCanvas = { height: 400, width: 800 }
    const refitImg = makeRotatedImage(30, 1, { height: 300, width: 600 }, { x: 400, y: 200 })
    const sel = {
      height: 400 / SOURCE_IMAGE_ASPECT,
      width: 400,
      x: 200,
      y: 200 - 200 / SOURCE_IMAGE_ASPECT,
    }
    const opts = {
      allowOverflow: false,
      canvasSize: refitCanvas,
      image: refitImg,
      minimumWidth: 96,
      selection: sel,
    }
    const maxW = getMaximumCropSelectionWidth({
      aspectRatio: SOURCE_IMAGE_ASPECT,
      canvasSize: refitCanvas,
      center: { x: 400, y: 200 },
      image: refitImg,
    })
    const shrunk = refitCropSelectionAfterRotation({ ...opts, preferredWidth: Number.POSITIVE_INFINITY })
    expect(maxW).toBeLessThan(sel.width)
    expect(shrunk.width).toBeCloseTo(maxW, 10)
    expect(shrunk.x + shrunk.width / 2).toBeCloseTo(400, 10)
    expect(shrunk.y + shrunk.height / 2).toBeCloseTo(200, 10)
    expect(isCropSelectionCovered(shrunk, refitImg, refitCanvas)).toBe(true)
    expect(refitCropSelectionAfterRotation({ ...opts, preferredWidth: 120 }).width).toBe(120)

    const tiny = {
      height: 40 / SOURCE_IMAGE_ASPECT,
      width: 40,
      x: 380,
      y: 200 - 20 / SOURCE_IMAGE_ASPECT,
    }
    expect(refitCropSelectionAfterRotation({ ...opts, preferredWidth: 10, selection: tiny }).width).toBe(40)
  })

  it('converts crop transform and round-trips capture/restore across canvas resizes and overflow mode', () => {
    const image28 = makeRotatedImage(-28, 1.4, { height: 600, width: 1000 }, { x: 400, y: 240 }, { x: 23, y: -17 })
    const transform28 = toCropTransform(image28, {
      height: 210,
      width: 512,
      x: 118,
      y: 72,
    })
    expect(transform28.crop).toEqual({ x: 49, y: 46 })
    expect(transform28.rotation).toBeCloseTo(-28, 10)
    expect(transform28.zoom).toBeCloseTo(1.4, 10)

    const selection = {
      height: 210,
      width: 512,
      x: 194,
      y: 135,
    }
    const sourceImage = makeRotatedImage(37, 0.6, { height: 900, width: 1600 }, { x: 800, y: 450 }, { x: -360, y: -220 })
    const normalized = {
      ...sourceImage,
      matrix: normalizeCropImageMatrix(sourceImage, selection),
    }
    const canvasSize = { height: 480, width: 900 }
    const state = captureCropEditorState({
      allowOverflow: false,
      canvasSize,
      fillColor: '#ffffff',
      image: normalized,
      preferredWidth: 600,
      selection,
    })
    const confirmed = toCropTransform(normalized, selection)
    const nextImage = {
      ...sourceImage,
      baseCenter: { x: 812, y: 401 },
      matrix: [1, 0, 0, 1, 0, 0] as Matrix,
    }

    const same = restoreCropEditorState(state, nextImage, canvasSize)
    expect(same.selection).toEqual(selection)
    expect(toCropTransform(same.image, same.selection).crop.x).toBeCloseTo(confirmed.crop.x, 10)
    expect(same.preferredWidth).toBe(600)

    const nextCanvas = { height: 300, width: 390 }
    const resized = restoreCropEditorState(state, nextImage, nextCanvas)
    const resizedTransform = toCropTransform(resized.image, resized.selection)
    expect(isCropSelectionCovered(resized.selection, resized.image, nextCanvas)).toBe(true)
    expect(resizedTransform.rotation).toBeCloseTo(confirmed.rotation, 10)
    expect(resizedTransform.zoom / resized.selection.width).toBeCloseTo(confirmed.zoom / selection.width, 10)
    expect(resized.preferredWidth).toBeCloseTo(600 * resized.scale, 10)

    // Overflow state round-trip
    const wideCanvas = { height: 700, width: 1800 }
    const overflowImg = makeRotatedImage(0, 0.2, { height: 2894, width: 4093 }, { x: 900, y: 350 })
    const overSel = {
      height: 1300 / SOURCE_IMAGE_ASPECT,
      width: 1300,
      x: 250,
      y: 350 - 1300 / SOURCE_IMAGE_ASPECT / 2,
    }
    const overNorm = {
      ...overflowImg,
      matrix: normalizeCropImageMatrix(overflowImg, overSel, true),
    }
    const overState = captureCropEditorState({
      allowOverflow: true,
      canvasSize: wideCanvas,
      fillColor: '#123456',
      image: overNorm,
      preferredWidth: 1300,
      selection: overSel,
    })
    const overRestored = restoreCropEditorState(overState, overflowImg, wideCanvas)
    expect(overRestored.selection).toEqual(overSel)
    expect(overState.fillColor).toBe('#123456')
    expect(isCropSelectionCovered(overRestored.selection, overRestored.image, wideCanvas)).toBe(false)
  })

  it('supports overflow mode axis selection, full-height padding, Fit zoom, edge-median fill, and center clamp', () => {
    const canvasSize = { height: 700, width: 1800 }
    const size = { height: 2894, width: 4093 }
    const rotated = (deg: number, scale = 0.2, offset = { x: 0, y: 0 }) => makeRotatedImage(deg, scale, size, { x: 900, y: 350 }, offset)

    expect(getCropOverflowAxis(size, 0)).toBe('x')
    expect(getCropOverflowAxis(size, Math.PI / 2)).toBe('y')
    expect(getCropOverflowAxis({ height: 500, width: 4000 }, 0)).toBe('y')

    const img0 = rotated(0)
    const center = { x: 900, y: 350 }
    expect(getMaximumCropSelectionWidth({
      aspectRatio: SOURCE_IMAGE_ASPECT,
      canvasSize,
      center,
      image: img0,
    })).toBeCloseTo(4093 * 0.2, 6)
    const width0 = getMaximumCropSelectionWidth({
      allowOverflow: true,
      aspectRatio: SOURCE_IMAGE_ASPECT,
      canvasSize,
      center,
      image: img0,
    })
    expect(width0 / SOURCE_IMAGE_ASPECT).toBeCloseTo(2894 * 0.2, 6)
    expect(width0).toBeGreaterThan(4093 * 0.2)

    // Fuzz kept axis exactness at arbitrary rotations.
    const random = createRandom(0xC0FFEE)
    let overflowed = 0
    for (let i = 0; i < 200; i += 1) {
      const deg = -180 + random() * 360
      const img = rotated(deg, 0.08 + random() * 0.25, { x: (random() - 0.5) * 200, y: (random() - 0.5) * 120 })
      const c = { x: 300 + random() * 1200, y: 150 + random() * 400 }
      const w = getMaximumCropSelectionWidth({
        allowOverflow: true,
        aspectRatio: SOURCE_IMAGE_ASPECT,
        canvasSize,
        center: c,
        image: img,
      })
      if (w <= 0)
        continue
      const sel = {
        height: w / SOURCE_IMAGE_ASPECT,
        width: w,
        x: c.x - w / 2,
        y: c.y - w / SOURCE_IMAGE_ASPECT / 2,
      }
      expect(isCropSelectionCovered(sel, img, canvasSize, true)).toBe(true)
      const angle = deg * Math.PI / 180
      const scale = Math.hypot(img.matrix[0], img.matrix[1])
      const keptX = getCropOverflowAxis(size, angle) === 'y'
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const dx = c.x + sx * w / 2 - (img.baseCenter.x + img.matrix[4])
        const dy = c.y + sy * sel.height / 2 - (img.baseCenter.y + img.matrix[5])
        const lx = Math.cos(angle) * dx + Math.sin(angle) * dy
        const ly = -Math.sin(angle) * dx + Math.cos(angle) * dy
        expect(Math.abs(keptX
          ? lx
          : ly)).toBeLessThanOrEqual((keptX
          ? size.width
          : size.height) * scale / 2 + 1e-6)
      }
      if (!isCropSelectionCovered(sel, img, canvasSize))
        overflowed += 1
    }
    expect(overflowed).toBeGreaterThan(0)

    // Fit zoom
    const fitMatrix = zoomImageToFitOverflowFrame({
      aspectRatio: SOURCE_IMAGE_ASPECT,
      canvasSize,
      center,
      image: rotated(0, 0.4),
    })
    const fitScale = Math.hypot(fitMatrix[0], fitMatrix[1])
    expect(fitScale).toBeLessThan(0.4)
    expect(getMaximumCropSelectionWidth({
      allowOverflow: true,
      aspectRatio: SOURCE_IMAGE_ASPECT,
      canvasSize,
      center,
      image: {
        ...rotated(0, 0.4),
        matrix: fitMatrix,
      },
    }))
      .toBeCloseTo(Math.min(canvasSize.width, canvasSize.height * SOURCE_IMAGE_ASPECT), 6)

    // Edge median color
    const ew = 100
    const eh = 40
    const edata = new Uint8ClampedArray(ew * eh * 4)
    for (let y = 0; y < eh; y += 1) {
      for (let x = 0; x < ew; x += 1) {
        const color = y === 5
          ? [255, 0, 0]
          : (x < 2 || x >= ew - 2
              ? [10, 200, 30]
              : [0, 0, 255])
        edata.set([...color, 255], (y * ew + x) * 4)
      }
    }
    expect(getEdgeMedianColor(edata, ew, eh, 'x')).toBe('#0ac81e')
    expect(getEdgeMedianColor(edata, ew, eh, 'y')).toBe('#0000ff')

    // Center clamp on relaxed axis
    const ch = 2894 * 0.2 * 0.5
    const cw = ch * SOURCE_IMAGE_ASPECT
    const beyond = {
      height: ch,
      width: cw,
      x: 900 + 4093 * 0.1 - cw / 2 + 5,
      y: 350 - ch / 2,
    }
    expect(isCropSelectionCovered(beyond, img0, undefined, true)).toBe(false)
    const clampedMatrix = normalizeCropImageMatrix(img0, beyond, true)
    expect(isCropSelectionCovered(beyond, { ...img0, matrix: clampedMatrix }, undefined, true)).toBe(true)
  })

  it('enforces 100 MiB / 100 MP source image caps before canvas allocation', async () => {
    expect(getSourceImageFileSizeError({ size: MAX_SOURCE_IMAGE_FILE_BYTES })).toBeNull()
    expect(getSourceImageFileSizeError({ size: MAX_SOURCE_IMAGE_FILE_BYTES + 1 })).toMatch(/too large.*100 MB/)
    expect(getSourceImagePixelCountError(10_000, MAX_SOURCE_IMAGE_PIXELS / 10_000)).toBeNull()
    expect(getSourceImagePixelCountError(10_000, MAX_SOURCE_IMAGE_PIXELS / 10_000 + 1)).toMatch(/100 megapixels/)
    expect(getSourceImagePixelCountError(0, 0)).toBeNull()

    const createElement = vi.fn()
    vi.stubGlobal('document', { createElement })
    stubMockImage(() => ({ width: 12_000, height: 12_000 }))
    await expect(exportCroppedImage({
      cropSize: { height: 525, width: 1280 },
      fileName: 'huge.png',
      imageUrl: 'blob:huge',
      mediaSize: {
        height: 100,
        naturalHeight: 12_000,
        naturalWidth: 12_000,
        width: 100,
      },
      transform: {
        crop: { x: 0, y: 0 },
        rotation: 0,
        zoom: 1,
      },
    })).rejects.toThrow(/megapixels/)
    expect(createElement).not.toHaveBeenCalled()
  })

  it('applies 0px bleed on axis-aligned turns, 2px bleed on diagonals, and tight opening fit', () => {
    const canvasSize = { height: 700, width: 1400 }
    const center = { x: 700, y: 350 }
    for (const degrees of [0, 90, -90, 180]) {
      const size = Math.abs(degrees) === 90
        ? { height: SOURCE_IMAGE_WIDTH, width: SOURCE_IMAGE_HEIGHT }
        : { height: SOURCE_IMAGE_HEIGHT, width: SOURCE_IMAGE_WIDTH }
      const image = makeRotatedImage(degrees, 1, size, center)
      const maxW = getMaximumCropSelectionWidth({
        aspectRatio: SOURCE_IMAGE_ASPECT,
        canvasSize,
        center,
        image,
      })
      expect(maxW).toBeCloseTo(SOURCE_IMAGE_WIDTH, 6)
      const selection = {
        height: maxW / SOURCE_IMAGE_ASPECT,
        width: maxW,
        x: center.x - maxW / 2,
        y: center.y - maxW / SOURCE_IMAGE_ASPECT / 2,
      }
      expect(getCropUpscaleFactor({ ...size, naturalHeight: size.height, naturalWidth: size.width }, selection, toCropTransform(image, selection).zoom)).toBeCloseTo(1, 10)
    }

    const diagRad = 37 * Math.PI / 180
    const diagImg = makeRotatedImage(37, 1, { height: SOURCE_IMAGE_HEIGHT, width: SOURCE_IMAGE_WIDTH }, center)
    const cos = Math.abs(Math.cos(diagRad))
    const sin = Math.abs(Math.sin(diagRad))
    const bleed = 2 / SOURCE_IMAGE_WIDTH
    const withoutBleed = Math.min(SOURCE_IMAGE_WIDTH / (cos + sin / SOURCE_IMAGE_ASPECT), SOURCE_IMAGE_HEIGHT / (sin + cos / SOURCE_IMAGE_ASPECT))
    const withBleed = Math.min(SOURCE_IMAGE_WIDTH / (cos + sin / SOURCE_IMAGE_ASPECT + 2 * bleed), SOURCE_IMAGE_HEIGHT / (sin + cos / SOURCE_IMAGE_ASPECT + 2 * bleed))
    const diagMax = getMaximumCropSelectionWidth({
      aspectRatio: SOURCE_IMAGE_ASPECT,
      canvasSize,
      center,
      image: diagImg,
    })
    expect(diagMax).toBeCloseTo(withBleed, 6)
    expect(diagMax).toBeLessThan(withoutBleed)

    // Opening fit: exact 1280x525 at 1:1 and tight fit for wider/taller artworks
    const sel = {
      height: 500 / SOURCE_IMAGE_ASPECT,
      width: 500,
      x: 200,
      y: 150,
    }
    const exactImg = makeRotatedImage(0, 1, { height: 262.5, width: 640 }, { x: 450, y: 250 })
    const exactTransform = toCropTransform({
      ...exactImg,
      matrix: getInitialCropImageMatrix(exactImg, sel),
    }, sel)
    expect(exactTransform.crop.x).toBeCloseTo(0, 10)
    expect(exactTransform.crop.y).toBeCloseTo(0, 10)
    expect(getCropUpscaleFactor({ ...exactImg.size, naturalHeight: SOURCE_IMAGE_HEIGHT, naturalWidth: SOURCE_IMAGE_WIDTH }, sel, exactTransform.zoom)).toBeCloseTo(1, 10)

    for (const size of [
      { height: 2894, width: 4093 },
      { height: 1000, width: 4000 },
    ]) {
      const img = makeRotatedImage(0, 1, size, { x: 450, y: 250 })
      const matrix = getInitialCropImageMatrix(img, sel)
      expect(isCropSelectionCovered(sel, { ...img, matrix })).toBe(true)
      expect(Math.hypot(matrix[0], matrix[1])).toBeCloseTo(Math.max(sel.width / size.width, sel.height / size.height), 10)
    }
  })

  it('resamples uniform color bit-exactly and preserves sharp edges with Lanczos-3', () => {
    const uniform = new Uint8ClampedArray(16 * 12 * 4)
    for (let i = 0; i < uniform.length; i += 4) uniform.set([42, 173, 219, 255], i)
    const uniformOut = resampleLanczos3(uniform, 16, 12, 8, 6)
    expect(uniformOut).toHaveLength(8 * 6 * 4)
    for (let i = 0; i < uniformOut.length; i += 4) {
      expect([
        ...uniformOut.slice(i, i + 4),
      ]).toEqual([42, 173, 219, 255])
    }

    const stripes = new Uint8ClampedArray(32 * 16 * 4)
    for (let y = 0; y < 16; y += 1) {
      for (let x = 0; x < 32; x += 1) {
        const v = Math.floor(x / 2) % 2 === 0
          ? 0
          : 255
        stripes.set([v, v, v, 255], (y * 32 + x) * 4)
      }
    }
    const resampled = resampleLanczos3(stripes, 32, 16, 16, 8)
    expect(resampled[(4 * 16 + 5) * 4]! - resampled[(4 * 16 + 4) * 4]!).toBeGreaterThan(180)
    expect(resampled[3]).toBe(255)
    expect(resampled.at(-1)).toBe(255)
  })

  it('sniffs PNG/JPEG/EXIF headers and enforces direct 1280×525 passthrough', async () => {
    expect(readRawSourceImageHeader(buildMinimalPngHeaderBytes(1280, 525))).toEqual({
      format: 'png',
      hasNonDefaultOrientation: false,
      height: 525,
      width: 1280,
    })
    expect(readRawSourceImageHeader(buildMinimalJpegHeaderBytes(1280, 525))).toEqual({
      format: 'jpeg',
      hasNonDefaultOrientation: false,
      height: 525,
      width: 1280,
    })
    expect(readRawSourceImageHeader(buildMinimalJpegHeaderBytes(1280, 525, { exifOrientation: 1, littleEndian: true, sofMarker: 0xC2 }))?.hasNonDefaultOrientation).toBe(false)
    expect(readRawSourceImageHeader(buildMinimalJpegHeaderBytes(1280, 525, { exifOrientation: 6, littleEndian: true }))?.hasNonDefaultOrientation).toBe(true)
    expect(readRawSourceImageHeader(buildMinimalJpegHeaderBytes(1280, 525, { exifOrientation: 8, littleEndian: false }))?.hasNonDefaultOrientation).toBe(true)
    const malformedExif = new Uint8Array([
      0xFF,
      0xD8,
      0xFF,
      0xE1,
      0x00,
      0x0A,
      0x45,
      0x78,
      0x69,
      0x66,
      0x00,
      0x00,
      0x00,
      0x00,
      0xFF,
      0xC0,
      0x00,
      0x0B,
      0x08,
      0x02,
      0x0D,
      0x05,
      0x00,
      0x01,
      0x01,
      0x11,
      0x00,
      0xFF,
      0xD9,
    ])
    expect(readRawSourceImageHeader(malformedExif)?.hasNonDefaultOrientation).toBe(true)
    expect(readRawSourceImageHeader(new Uint8Array([0x52, 0x49, 0x46, 0x46]))).toBeNull()

    const createObjectURL = vi.fn(() => 'blob:passthrough')
    const revokeObjectURL = vi.fn()
    const createElement = vi.fn()
    let imgState: { width: number, height: number, alpha?: number, failDecode?: boolean } = { width: SOURCE_IMAGE_WIDTH, height: SOURCE_IMAGE_HEIGHT, alpha: 255 }
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL })
    stubMockImage(() => imgState)
    vi.stubGlobal('document', { createElement })

    const rawBytes = buildMinimalJpegHeaderBytes(SOURCE_IMAGE_WIDTH, SOURCE_IMAGE_HEIGHT)
    const sourceFile = new File([rawBytes], 'exact-artwork.jpg', { type: 'image/jpeg' })
    expect(await exportCroppedImage({
      cropSize: { height: 210, width: 512 },
      fileName: 'exact-artwork.jpg',
      imageUrl: 'blob:exact',
      mediaSize: {
        height: 210,
        naturalHeight: SOURCE_IMAGE_HEIGHT,
        naturalWidth: SOURCE_IMAGE_WIDTH,
        width: 512,
      },
      sourceFile,
      transform: {
        crop: { x: 0, y: 0 },
        rotation: 0,
        zoom: 1,
      },
    })).toBe(sourceFile)
    expect(createElement).not.toHaveBeenCalled()

    vi.stubGlobal('document', {
      createElement: () => {
        const pixels = new Uint8ClampedArray(SOURCE_IMAGE_WIDTH * SOURCE_IMAGE_HEIGHT * 4).fill(imgState.alpha ?? 255)
        return {
          width: 0,
          height: 0,
          getContext: () => ({
            drawImage: () => {},
            getImageData: () => ({ data: pixels }),
          }),
        }
      },
    })
    const jpegPass = await tryDirectPassthroughSourceImage(new File([rawBytes], 'exact.jpeg', { type: '' }))
    expect(jpegPass?.type).toBe('image/jpeg')
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:passthrough')

    const opaquePng = new File([
      buildMinimalPngHeaderBytes(SOURCE_IMAGE_WIDTH, SOURCE_IMAGE_HEIGHT),
    ], 'exact.png', { type: 'image/png' })
    expect(await tryDirectPassthroughSourceImage(opaquePng)).toBe(opaquePng)

    imgState = { width: SOURCE_IMAGE_WIDTH, height: SOURCE_IMAGE_HEIGHT, alpha: 0 }
    expect(await tryDirectPassthroughSourceImage(opaquePng)).toBeNull()
    imgState = { width: SOURCE_IMAGE_WIDTH, height: SOURCE_IMAGE_HEIGHT, failDecode: true }
    expect(await tryDirectPassthroughSourceImage(opaquePng)).toBeNull()

    createObjectURL.mockClear()
    const oversized = new File([
      buildMinimalPngHeaderBytes(SOURCE_IMAGE_WIDTH, SOURCE_IMAGE_HEIGHT),
    ], 'big.png', { type: 'image/png' })
    Object.defineProperty(oversized, 'size', { value: 10 * 1024 * 1024 + 1 })
    for (const nonCompliant of [
      new File([
        buildMinimalPngHeaderBytes(1600, 1000),
      ], 'wide.png', { type: 'image/png' }),
      new File([
        buildMinimalJpegHeaderBytes(SOURCE_IMAGE_WIDTH, SOURCE_IMAGE_HEIGHT, { exifOrientation: 6 }),
      ], 'rot.jpg', { type: 'image/jpeg' }),
      oversized,
      new File([
        new Uint8Array([1, 2, 3, 4]),
      ], 'bad.png', { type: 'image/png' }),
    ]) {
      expect(await tryDirectPassthroughSourceImage(nonCompliant)).toBeNull()
    }
    expect(createObjectURL).not.toHaveBeenCalled()

    // 64 KiB header slice fallback edge cases (APP crossing 64 KiB, APP ending cleanly at 65,536
    // before APP1 Orientation 3, and SOF located past 64 KiB).
    const buildApp2Segment = (totalBytes: number) => {
      const length = totalBytes - 2
      const segment = new Uint8Array(totalBytes)
      segment[0] = 0xFF
      segment[1] = 0xE2
      segment[2] = (length >> 8) & 0xFF
      segment[3] = length & 0xFF
      return segment
    }
    const concatBytes = (...parts: Uint8Array[]) => {
      const total = parts.reduce((sum, part) => sum + part.length, 0)
      const joined = new Uint8Array(total)
      let offset = 0
      for (const part of parts) {
        joined.set(part, offset)
        offset += part.length
      }
      return joined
    }
    const sofAndEoi = buildMinimalJpegHeaderBytes(SOURCE_IMAGE_WIDTH, SOURCE_IMAGE_HEIGHT).subarray(2)
    const sofOnly = sofAndEoi.subarray(0, sofAndEoi.length - 2)
    const exifOrientation3 = buildMinimalJpegHeaderBytes(SOURCE_IMAGE_WIDTH, SOURCE_IMAGE_HEIGHT, { exifOrientation: 3 })
      .subarray(2, 2 + 4 + 6 + 26)
    const soi = new Uint8Array([0xFF, 0xD8])
    const eoi = new Uint8Array([0xFF, 0xD9])

    imgState = { width: SOURCE_IMAGE_WIDTH, height: SOURCE_IMAGE_HEIGHT, alpha: 255 }

    // (a) APP2 segment crossing the 64 KiB boundary (ends at byte 65,542), followed by SOF.
    const appCrossing = new File([
      concatBytes(soi, buildApp2Segment(32_768), buildApp2Segment(32_772), sofAndEoi),
    ], 'app-crossing.jpg', { type: 'image/jpeg' })
    expect(await tryDirectPassthroughSourceImage(appCrossing)).toBe(appCrossing)

    // (b) SOF parsed before 64 KiB + APP2 ending cleanly at byte 65,536 + APP1 Orientation 3 past 64 KiB.
    const padBeforeExif = 65_536 - (soi.length + sofOnly.length)
    const exifAfterBoundary = new File([
      concatBytes(
        soi,
        sofOnly,
        buildApp2Segment(Math.floor(padBeforeExif / 2)),
        buildApp2Segment(padBeforeExif - Math.floor(padBeforeExif / 2)),
        exifOrientation3,
        eoi,
      ),
    ], 'exif-after-64k.jpg', { type: 'image/jpeg' })
    createObjectURL.mockClear()
    expect(await tryDirectPassthroughSourceImage(exifAfterBoundary)).toBeNull()
    expect(createObjectURL).not.toHaveBeenCalled()

    // (c) Two APP2 segments pushing SOF cleanly past 64 KiB (starts at byte 65,538).
    const sofPast64k = new File([
      concatBytes(soi, buildApp2Segment(32_768), buildApp2Segment(32_768), sofAndEoi),
    ], 'sof-past-64k.jpg', { type: 'image/jpeg' })
    expect(await tryDirectPassthroughSourceImage(sofPast64k)).toBe(sofPast64k)
  })
})
