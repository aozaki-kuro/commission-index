// @vitest-environment jsdom
import type { AdminCommissionSearchRow, CharacterRow } from '@commission-index/domain'
import { sampleFrostPaletteFromRgb2x2 } from '@commission-index/domain'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  areCommissionIdListsEqual,
  buildHomeOpeningPlateAdminData,
  buildOpeningPlateVeilStyle,
  extractOpeningPlateCommissionIds,
  hasCommissionSourceImage,
  isEligibleOpeningPlate,
  MAX_OPENING_PLATE_POOL_SIZE,
  normalizeOpeningPlateCommissionIds,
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

  it('normalizes pool commission IDs with deduplication, legacy fallback, and 5-item cap', () => {
    expect(MAX_OPENING_PLATE_POOL_SIZE).toBe(5)
    expect(normalizeOpeningPlateCommissionIds([3, 1, 3, -2, 0, 1.5, 4, 5, 6, 7])).toEqual([3, 1, 4, 5, 6])
    expect(normalizeOpeningPlateCommissionIds(undefined, 9)).toEqual([9])
    expect(normalizeOpeningPlateCommissionIds(undefined, null)).toEqual([])
    expect(normalizeOpeningPlateCommissionIds([], 9)).toEqual([])

    expect(extractOpeningPlateCommissionIds(null)).toEqual([])
    expect(extractOpeningPlateCommissionIds({ commissionId: 4, updatedAt: null })).toEqual([4])
    expect(extractOpeningPlateCommissionIds({
      commissionId: 4,
      commissionIds: [7, 4],
      updatedAt: '2026-10-01T00:00:00.000Z',
    })).toEqual([7, 4])

    expect(buildHomeOpeningPlateAdminData([7, 4, 7], '2026-10-01T00:00:00.000Z')).toEqual({
      commissionId: 7,
      commissionIds: [7, 4],
      updatedAt: '2026-10-01T00:00:00.000Z',
    })
    expect(buildHomeOpeningPlateAdminData([], '2026-10-01T00:00:00.000Z')).toEqual({
      commissionId: null,
      commissionIds: [],
      updatedAt: null,
    })

    expect(areCommissionIdListsEqual([1, 2], [1, 2])).toBe(true)
    expect(areCommissionIdListsEqual([1, 2], [2, 1])).toBe(false)
    expect(areCommissionIdListsEqual([1, 2], [1])).toBe(false)
  })

  it('resolves deterministic auto fallback and ordered 0/1/2-5 pool states with ineligible tracking', () => {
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
      makeRow({
        id: 7,
        commissionDate: '2026-08-01',
        characterId: 1,
        characterName: 'Aster',
        sourceImageHash: 'h7',
      }),
      makeRow({
        id: 8,
        commissionDate: '2026-07-01',
        characterId: 1,
        characterName: 'Aster',
        sourceImageHash: 'h8',
      }),
      makeRow({
        id: 9,
        commissionDate: '2026-06-01',
        characterId: 1,
        characterName: 'Aster',
        sourceImageHash: 'h9',
      }),
    ]

    // Dated tie-break uses sortCommissionsByDate (higher id wins on the same date, matching web).
    expect(resolveAutoOpeningPlate(rows, characters)?.id).toBe(4)

    // 0 curated IDs -> auto mode.
    const autoState = resolveOpeningPlateState(rows, [], characters)
    expect(autoState.mode).toBe('auto')
    expect(autoState.isRotating).toBe(false)
    expect(autoState.curatedCommissions).toEqual([])
    expect(autoState.autoCommission?.id).toBe(4)
    expect(autoState.effectiveCommissions.map(row => row.id)).toEqual([4])
    expect(autoState.ineligibleIds).toEqual([])

    // 1 valid curated ID -> fixed single mode.
    const singleState = resolveOpeningPlateState(rows, [3], characters)
    expect(singleState.mode).toBe('single')
    expect(singleState.isRotating).toBe(false)
    expect(singleState.curatedCommissions.map(row => row.id)).toEqual([3])
    expect(singleState.curatedCommission?.id).toBe(3)
    expect(singleState.effectiveCommissions.map(row => row.id)).toEqual([3])
    expect(singleState.ineligibleIds).toEqual([])

    // 2–5 valid curated IDs -> pool mode preserving exact order, deduplicating, and capping at 5.
    const poolState = resolveOpeningPlateState(rows, [7, 3, 7, 4, 8, 9, 6], characters)
    expect(poolState.mode).toBe('pool')
    expect(poolState.isRotating).toBe(true)
    expect(poolState.curatedCommissions.map(row => row.id)).toEqual([7, 3, 4, 8, 9])
    expect(poolState.effectiveCommissions.map(row => row.id)).toEqual([7, 3, 4, 8, 9])
    expect(poolState.ineligibleIds).toEqual([])

    // Hidden / image-less / deleted IDs are filtered out and surfaced via ineligibleIds.
    const mixedState = resolveOpeningPlateState(rows, [1, 3, 2, 999, 7], characters)
    expect(mixedState.mode).toBe('pool')
    expect(mixedState.curatedCommissions.map(row => row.id)).toEqual([3, 7])
    expect(mixedState.ineligibleIds).toEqual([1, 2, 999])

    // All-ineligible selection falls back to auto mode while recording ineligibleIds.
    const hiddenOnly = resolveOpeningPlateState(rows, [1], characters)
    expect(hiddenOnly.mode).toBe('auto')
    expect(hiddenOnly.curatedCommissions).toEqual([])
    expect(hiddenOnly.effectiveCommission?.id).toBe(4)
    expect(hiddenOnly.ineligibleIds).toEqual([1])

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
