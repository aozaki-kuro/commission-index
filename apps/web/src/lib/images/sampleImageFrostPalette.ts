import sharp from 'sharp'

export type FrostPalette = readonly [string, string, string, string]

const DESATURATE_BLEND = 0.14

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)))
}

/**
 * Gently pulls an RGB sample toward its Rec.709 luminance (14%) and quantizes to a 3-digit
 * CSS hex color (`#rgb`, 4096-color ambient gamut) so frosted plates keep distinct artwork mood
 * without suggestive skin-tone glare or HTML byte bloat.
 */
export function rgbToFrostHex(r: number, g: number, b: number): string {
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const dr = clampByte(r + (lum - r) * DESATURATE_BLEND)
  const dg = clampByte(g + (lum - g) * DESATURATE_BLEND)
  const db = clampByte(b + (lum - b) * DESATURATE_BLEND)

  const hr = Math.round(dr / 17).toString(16)
  const hg = Math.round(dg / 17).toString(16)
  const hb = Math.round(db / 17).toString(16)
  return `#${hr}${hg}${hb}`
}

/**
 * Extracts a 4-quadrant (`top-left`, `top-right`, `bottom-left`, `bottom-right`) compact CSS hex
 * tuple from a 2x2 RGB raw pixel buffer (12 bytes). Because only 4 spatial averages exist, no
 * figure silhouette or fine composition detail can ever survive mathematically.
 */
export function sampleFrostPaletteFromRgb2x2(pixels: Uint8Array): FrostPalette | undefined {
  if (pixels.length < 12)
    return undefined

  return [
    rgbToFrostHex(pixels[0]!, pixels[1]!, pixels[2]!),
    rgbToFrostHex(pixels[3]!, pixels[4]!, pixels[5]!),
    rgbToFrostHex(pixels[6]!, pixels[7]!, pixels[8]!),
    rgbToFrostHex(pixels[9]!, pixels[10]!, pixels[11]!),
  ]
}

export async function sampleImageFrostPalette(filePath: string): Promise<FrostPalette | undefined> {
  try {
    const buffer = await sharp(filePath)
      .rotate()
      .resize(2, 2, { fit: 'fill', kernel: 'cubic' })
      .removeAlpha()
      .toColorspace('srgb')
      .raw()
      .toBuffer()
    return sampleFrostPaletteFromRgb2x2(buffer)
  }
  catch (error) {
    console.warn(`[web] Failed to sample frost palette for ${filePath}; falling back to theme surface.`, error)
    return undefined
  }
}
