import { describe, expect, it } from 'vitest'
import {
  rgbToFrostHex,
  sampleFrostPaletteFromRgb2x2,
} from './sampleImageFrostPalette'

describe('sampleImageFrostPalette', () => {
  it('converts neutral grays cleanly to compact 3-hex colors', () => {
    expect(rgbToFrostHex(0, 0, 0)).toBe('#000')
    expect(rgbToFrostHex(255, 255, 255)).toBe('#fff')
    expect(rgbToFrostHex(136, 136, 136)).toBe('#888')
  })

  it('gently desaturates vivid colors toward luminance without washing out hue identity', () => {
    const vividRed = rgbToFrostHex(255, 0, 0)
    expect(vividRed).toMatch(/^#[\da-f]{3}$/)
    expect(vividRed).not.toBe('#f00')
    // Red channel stays dominant while green/blue lift slightly toward luminance.
    expect(Number.parseInt(vividRed[1]!, 16)).toBeGreaterThan(Number.parseInt(vividRed[2]!, 16))
  })

  it('extracts 4 quadrant colors from a 2x2 RGB buffer and returns undefined on short buffers', () => {
    const pixels = new Uint8Array([
      34,
      24,
      38,
      215,
      140,
      162,
      64,
      86,
      140,
      247,
      220,
      228,
    ])
    const palette = sampleFrostPaletteFromRgb2x2(pixels)
    expect(palette).toHaveLength(4)
    for (const hex of palette!) {
      expect(hex).toMatch(/^#[\da-f]{3}$/)
    }
    expect(sampleFrostPaletteFromRgb2x2(new Uint8Array(6))).toBeUndefined()
  })
})
