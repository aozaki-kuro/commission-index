import type { FrostPalette } from '@commission-index/domain'
import {
  rgbToFrostHex,
  sampleFrostPaletteFromRgb2x2,
} from '@commission-index/domain'
import sharp from 'sharp'

export type { FrostPalette }
export { rgbToFrostHex, sampleFrostPaletteFromRgb2x2 }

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
