export const SOURCE_IMAGE_HEIGHT = 525
export const SOURCE_IMAGE_WIDTH = 1280
export const MAX_SOURCE_IMAGE_FILE_BYTES = 100 * 1024 * 1024
export const MAX_SOURCE_IMAGE_PIXELS = 100_000_000

const MAX_PASSTHROUGH_BYTES = 10 * 1024 * 1024
const PASSTHROUGH_HEADER_SLICE_BYTES = 65_536
const SUPPORTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png'])
const SUPPORTED_IMAGE_EXTENSION_PATTERN = /\.(?:jpe?g|png)$/i
const JPEG_SOF_MARKERS = new Set([
  0xC0,
  0xC1,
  0xC2,
  0xC3,
  0xC5,
  0xC6,
  0xC7,
  0xC9,
  0xCA,
  0xCB,
  0xCD,
  0xCE,
  0xCF,
])
const PNG_SIGNATURE = [
  0x89,
  0x50,
  0x4E,
  0x47,
  0x0D,
  0x0A,
  0x1A,
  0x0A,
]
const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]

export interface RawSourceImageHeader {
  format: 'jpeg' | 'png'
  hasNonDefaultOrientation: boolean
  height: number
  width: number
}

export function isSupportedSourceImage(file: File) {
  return SUPPORTED_IMAGE_TYPES.has(file.type) || SUPPORTED_IMAGE_EXTENSION_PATTERN.test(file.name)
}

export function setFileInputValue(input: HTMLInputElement, file: File) {
  const transfer = new DataTransfer()
  transfer.items.add(file)
  input.files = transfer.files
}

export function getSourceImageFileSizeError(file: Pick<File, 'size'>) {
  return file.size > MAX_SOURCE_IMAGE_FILE_BYTES
    ? 'This image is too large to edit (over 100 MB). Choose a smaller file.'
    : null
}

export function getSourceImagePixelCountError(naturalWidth: number, naturalHeight: number) {
  return naturalWidth * naturalHeight > MAX_SOURCE_IMAGE_PIXELS
    ? 'This image is too large to edit (over 100 megapixels). Resize it and try again.'
    : null
}

export function loadSourceImageElement(imageUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => {
      // Checked before any canvas work: drawImage is what forces the full decode.
      const sizeError = getSourceImagePixelCountError(image.naturalWidth, image.naturalHeight)
      if (sizeError)
        reject(new Error(sizeError))
      else
        resolve(image)
    }
    image.onerror = () => reject(new Error('The selected image could not be decoded.'))
    image.src = imageUrl
  })
}

function hasExifNonDefaultOrientation(segment: Uint8Array) {
  if (segment.length < EXIF_HEADER.length || !EXIF_HEADER.every((byte, index) => segment[index] === byte)) {
    return false
  }

  const tiffBase = EXIF_HEADER.length
  if (segment.length < tiffBase + 8) {
    return true
  }

  const littleEndian = segment[tiffBase] === 0x49 && segment[tiffBase + 1] === 0x49
  const bigEndian = segment[tiffBase] === 0x4D && segment[tiffBase + 1] === 0x4D
  if (!littleEndian && !bigEndian) {
    return true
  }

  const view = new DataView(segment.buffer, segment.byteOffset, segment.byteLength)
  if (view.getUint16(tiffBase + 2, littleEndian) !== 42) {
    return true
  }

  const ifdStart = tiffBase + view.getUint32(tiffBase + 4, littleEndian)
  if (ifdStart < tiffBase + 8 || ifdStart + 2 > segment.length) {
    return true
  }

  const entryCount = view.getUint16(ifdStart, littleEndian)
  if (ifdStart + 2 + entryCount * 12 > segment.length) {
    return true
  }

  for (let index = 0; index < entryCount; index += 1) {
    const entryOffset = ifdStart + 2 + index * 12
    if (view.getUint16(entryOffset, littleEndian) === 0x0112) {
      const type = view.getUint16(entryOffset + 2, littleEndian)
      const count = view.getUint32(entryOffset + 4, littleEndian)
      if (type !== 3 || count < 1) {
        return true
      }
      return view.getUint16(entryOffset + 8, littleEndian) !== 1
    }
  }

  return false
}

function parseRawSourceImageHeader(bytes: Uint8Array): {
  header: RawSourceImageHeader | null
  truncated: boolean
} {
  if (bytes.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    if (bytes.length < 24) {
      return { header: null, truncated: true }
    }
    // IHDR must be the first chunk in a valid PNG (bytes 12..15).
    if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) {
      return { header: null, truncated: false }
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const width = view.getUint32(16, false)
    const height = view.getUint32(20, false)
    return {
      header: width > 0 && height > 0
        ? {
            format: 'png',
            hasNonDefaultOrientation: false,
            height,
            width,
          }
        : null,
      truncated: false,
    }
  }

  if (bytes.length < 4 || bytes[0] !== 0xFF || bytes[1] !== 0xD8 || bytes[2] !== 0xFF) {
    return { header: null, truncated: false }
  }

  let offset = 2
  let width = 0
  let height = 0
  let hasNonDefaultOrientation = false
  let reachedSosOrEoi = false

  while (offset < bytes.length) {
    if (bytes[offset] !== 0xFF) {
      return { header: null, truncated: false }
    }
    while (offset < bytes.length && bytes[offset] === 0xFF) {
      offset += 1
    }
    if (offset >= bytes.length) {
      return { header: null, truncated: true }
    }
    const marker = bytes[offset]
    offset += 1

    if (marker === 0xD9 || marker === 0xDA) {
      reachedSosOrEoi = true
      break
    }
    if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD8)) {
      continue
    }
    if (marker === 0x00) {
      return { header: null, truncated: false }
    }
    if (offset + 2 > bytes.length) {
      return { header: null, truncated: true }
    }

    const segmentLength = (bytes[offset] << 8) | bytes[offset + 1]
    if (segmentLength < 2) {
      return { header: null, truncated: false }
    }
    if (offset + segmentLength > bytes.length) {
      return { header: null, truncated: true }
    }

    const payloadStart = offset + 2
    if (marker === 0xE1 && hasExifNonDefaultOrientation(bytes.subarray(payloadStart, offset + segmentLength))) {
      hasNonDefaultOrientation = true
    }
    else if (JPEG_SOF_MARKERS.has(marker) && segmentLength >= 7) {
      height = (bytes[payloadStart + 1] << 8) | bytes[payloadStart + 2]
      width = (bytes[payloadStart + 3] << 8) | bytes[payloadStart + 4]
    }

    offset += segmentLength
  }

  return {
    header: width > 0 && height > 0
      ? {
          format: 'jpeg',
          hasNonDefaultOrientation,
          height,
          width,
        }
      : null,
    truncated: !reachedSosOrEoi,
  }
}

export function readRawSourceImageHeader(bytes: Uint8Array): RawSourceImageHeader | null {
  return parseRawSourceImageHeader(bytes).header
}

function isImageFullyOpaque(image: HTMLImageElement, width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) {
    return false
  }
  context.drawImage(image, 0, 0, width, height)
  const { data } = context.getImageData(0, 0, width, height)
  canvas.width = 0
  canvas.height = 0
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] !== 255) {
      return false
    }
  }
  return true
}

export async function inspectPassthroughHeader(sourceFile: File): Promise<RawSourceImageHeader | null> {
  if (sourceFile.size <= 0 || sourceFile.size > MAX_PASSTHROUGH_BYTES) {
    return null
  }

  const headBytes = new Uint8Array(await sourceFile.slice(0, PASSTHROUGH_HEADER_SLICE_BYTES).arrayBuffer())
  let parsed = parseRawSourceImageHeader(headBytes)
  // Fall back to the full file whenever a JPEG header slice ends before SOS/EOI (large APP segments
  // crossing 64 KiB, SOF past 64 KiB, or an APP1 EXIF orientation segment after 64 KiB).
  if (parsed.truncated && sourceFile.size > headBytes.byteLength) {
    parsed = parseRawSourceImageHeader(new Uint8Array(await sourceFile.arrayBuffer()))
  }
  const { header } = parsed
  if (
    !header
    || header.hasNonDefaultOrientation
    || header.width !== SOURCE_IMAGE_WIDTH
    || header.height !== SOURCE_IMAGE_HEIGHT
  ) {
    return null
  }

  return header
}

export function finalizePassthroughFile(
  sourceFile: File,
  header: RawSourceImageHeader,
  image: HTMLImageElement,
) {
  if (image.naturalWidth !== SOURCE_IMAGE_WIDTH || image.naturalHeight !== SOURCE_IMAGE_HEIGHT) {
    return null
  }

  if (header.format === 'png' && !isImageFullyOpaque(image, SOURCE_IMAGE_WIDTH, SOURCE_IMAGE_HEIGHT)) {
    return null
  }

  const expectedMime = header.format === 'png'
    ? 'image/png'
    : 'image/jpeg'
  return sourceFile.type === expectedMime
    ? sourceFile
    : new File([sourceFile], sourceFile.name, {
        lastModified: sourceFile.lastModified,
        type: expectedMime,
      })
}

/**
 * Checks whether a picked/dropped image can skip the crop dialog directly as an untouched 1280×525 source.
 * Keeps header/opacity/decode guards aligned with `exportCroppedImage` without pulling cropper/resampler code.
 */
export async function tryDirectPassthroughSourceImage(sourceFile: File): Promise<File | null> {
  const header = await inspectPassthroughHeader(sourceFile)
  if (!header) {
    return null
  }

  const objectUrl = URL.createObjectURL(sourceFile)
  try {
    const image = await loadSourceImageElement(objectUrl)
    return finalizePassthroughFile(sourceFile, header, image)
  }
  catch {
    return null
  }
  finally {
    URL.revokeObjectURL(objectUrl)
  }
}
