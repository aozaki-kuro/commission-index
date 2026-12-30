import { describe, expect, it } from 'vitest'
import { rgbToFrostHex, sampleFrostPaletteFromRgb2x2 } from './frostPalette'

describe('frostPalette', () => {
  it('converts neutral grays cleanly and clamps out-of-range channel values', () => {
    expect(rgbToFrostHex(0, 0, 0)).toBe('#000')
    expect(rgbToFrostHex(255, 255, 255)).toBe('#fff')
    expect(rgbToFrostHex(136, 136, 136)).toBe('#888')
    expect(rgbToFrostHex(-40, 300, 128)).toMatch(/^#[\da-f]{3}$/)
  })

  it('gently desaturates vivid colors toward Rec.709 luminance while keeping hue identity', () => {
    const vividRed = rgbToFrostHex(255, 0, 0)
    const vividGreen = rgbToFrostHex(0, 255, 0)
    expect(vividRed).toBe('#d00')
    expect(vividGreen).toBe('#2e2')
    expect(Number.parseInt(vividRed[1]!, 16)).toBeGreaterThan(Number.parseInt(vividRed[2]!, 16))
  })

  it('extracts 4 quadrant hex colors from Uint8Array and Uint8ClampedArray 2x2 RGB buffers', () => {
    const rgbValues = [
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
    ]
    const fromUint8 = sampleFrostPaletteFromRgb2x2(new Uint8Array(rgbValues))
    const fromClamped = sampleFrostPaletteFromRgb2x2(new Uint8ClampedArray(rgbValues))

    expect(fromUint8).toHaveLength(4)
    expect(fromClamped).toEqual(fromUint8)
    for (const hex of fromUint8!) {
      expect(hex).toMatch(/^#[\da-f]{3}$/)
    }
    expect(sampleFrostPaletteFromRgb2x2(new Uint8Array(11))).toBeUndefined()
    expect(sampleFrostPaletteFromRgb2x2(new Uint8ClampedArray(6))).toBeUndefined()
  })
})
