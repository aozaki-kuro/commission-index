// @vitest-environment jsdom
import type { AdminCommissionSearchRow, CharacterRow } from '@commission-index/domain'
import { sampleFrostPaletteFromRgb2x2 } from '@commission-index/domain'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildOpeningPlateVeilStyle,
  hasCommissionSourceImage,
  isEligibleOpeningPlate,
  resolveAutoOpeningPlate,
  resolveOpeningPlateState,
  sampleFrostPaletteFromImageElement,
} from './openingPlate'

const characters: CharacterRow[] = [
  {
    id: 1,
    name: 'Aster',
    status: 'active',
    sortOrder: 1,
    commissionCount: 2,
  },
  {
    id: 2,
    name: 'Briar',
    status: 'archived',
    sortOrder: 2,
    commissionCount: 1,
  },
]

function makeRow(overrides: Partial<AdminCommissionSearchRow>): AdminCommissionSearchRow {
  return {
    id: 1,
    publicId: '00000000-0000-4000-8000-000000000001',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-09-29',
    creatorName: 'Artist',
    workGroupId: null,
    partNumber: null,
    fileName: 'asset-1',
    links: '[]',
    hidden: false,
    sourceImageHash: 'sha256-1',
    ...overrides,
  }
}

describe('opening plate helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('checks source image presence and eligibility (excluding hidden and image-less rows)', () => {
    expect(hasCommissionSourceImage({ sourceImageHash: 'abc' })).toBe(true)
    expect(hasCommissionSourceImage({ sourceImageHash: '   ' })).toBe(false)
    expect(hasCommissionSourceImage({ sourceImageHash: null })).toBe(false)

    expect(isEligibleOpeningPlate({ hidden: false, sourceImageHash: 'abc' })).toBe(true)
    expect(isEligibleOpeningPlate({ hidden: true, sourceImageHash: 'abc' })).toBe(false)
    expect(isEligibleOpeningPlate({ hidden: false, sourceImageHash: null })).toBe(false)
  })

  it('resolves deterministic auto fallback and falls back cleanly when curated id is invalid/hidden', () => {
    const rows = [
      makeRow({
        id: 1,
        commissionDate: '2026-10-05',
        hidden: true,
        sourceImageHash: 'h1',
      }),
      makeRow({
        id: 2,
        commissionDate: '2026-10-04',
        hidden: false,
        sourceImageHash: null,
      }),
      makeRow({
        id: 3,
        commissionDate: '2026-09-10',
        characterId: 1,
        characterName: 'Aster',
        sourceImageHash: 'h3',
      }),
      makeRow({
        id: 4,
        commissionDate: '2026-09-10',
        characterId: 2,
        characterName: 'Briar',
        sourceImageHash: 'h4',
      }),
      makeRow({
        id: 5,
        commissionDate: null,
        characterId: 2,
        characterName: 'Briar',
        sourceImageHash: 'h5',
      }),
      makeRow({
        id: 6,
        commissionDate: null,
        characterId: 1,
        characterName: 'Aster',
        sourceImageHash: 'h6',
      }),
    ]

    // Dated tie-break uses sortCommissionsByDate (higher id wins on the same date, matching web).
    expect(resolveAutoOpeningPlate(rows, characters)?.id).toBe(4)

    // Valid curated commission is selected in curated mode.
    const curatedState = resolveOpeningPlateState(rows, 3, characters)
    expect(curatedState.mode).toBe('curated')
    expect(curatedState.curatedCommission?.id).toBe(3)
    expect(curatedState.autoCommission?.id).toBe(4)
    expect(curatedState.effectiveCommission?.id).toBe(3)

    // Hidden curated commission falls back to auto mode.
    const hiddenCurated = resolveOpeningPlateState(rows, 1, characters)
    expect(hiddenCurated.mode).toBe('auto')
    expect(hiddenCurated.curatedCommission).toBeNull()
    expect(hiddenCurated.effectiveCommission?.id).toBe(4)

    // Undated eligible works are used only when no dated eligible work exists, ordered by character status/order.
    expect(resolveAutoOpeningPlate([rows[4]!, rows[5]!], characters)?.id).toBe(6)
    expect(resolveAutoOpeningPlate([rows[0]!, rows[1]!], characters)).toBeNull()
  })

  it('samples 2x2 RGBA canvas pixels via domain math and degrades cleanly on tainted canvas SecurityError', () => {
    const rgba = new Uint8ClampedArray([
      255,
      0,
      0,
      255,
      0,
      255,
      0,
      255,
      0,
      0,
      255,
      255,
      240,
      220,
      200,
      255,
    ])
    const expected = sampleFrostPaletteFromRgb2x2(new Uint8Array([
      255,
      0,
      0,
      0,
      255,
      0,
      0,
      0,
      255,
      240,
      220,
      200,
    ]))!

    const drawImage = vi.fn()
    const getImageData = vi.fn(() => ({ data: rgba }))
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage, getImageData }),
        } as unknown as HTMLCanvasElement
      }
      return Document.prototype.createElement.call(document, tag)
    }) as typeof document.createElement)

    const fakeImage = {
      complete: true,
      naturalWidth: 1280,
      naturalHeight: 525,
    } as HTMLImageElement

    const palette = sampleFrostPaletteFromImageElement(fakeImage)
    expect(palette).toEqual(expected)
    expect(buildOpeningPlateVeilStyle(palette)).toEqual({
      '--lq-a': expected[0],
      '--lq-b': expected[1],
      '--lq-c': expected[2],
      '--lq-d': expected[3],
    })
    expect(buildOpeningPlateVeilStyle(null)).toBeUndefined()

    // Tainted cross-origin canvas returns null instead of throwing.
    getImageData.mockImplementationOnce(() => {
      throw new DOMException('Tainted canvas', 'SecurityError')
    })
    expect(sampleFrostPaletteFromImageElement(fakeImage)).toBeNull()
  })
})
