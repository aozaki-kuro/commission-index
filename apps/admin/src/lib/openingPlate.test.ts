// @vitest-environment jsdom
import { sampleFrostPaletteFromRgb2x2 } from '@commission-index/domain'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeCharacter, makeSearchRow } from '../test/fixtures'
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

const characters = [
  makeCharacter(1, {
    name: 'Aster',
    status: 'active',
    sortOrder: 1,
    commissionCount: 2,
  }),
  makeCharacter(2, {
    name: 'Briar',
    status: 'archived',
    sortOrder: 2,
    commissionCount: 1,
  }),
]

describe('opening plate helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('checks source image eligibility and normalizes/compares pool ID lists', () => {
    expect(hasCommissionSourceImage({ sourceImageHash: 'abc' })).toBe(true)
    expect(hasCommissionSourceImage({ sourceImageHash: '   ' })).toBe(false)
    expect(hasCommissionSourceImage({ sourceImageHash: null })).toBe(false)
    expect(isEligibleOpeningPlate({ hidden: false, sourceImageHash: 'abc' })).toBe(true)
    expect(isEligibleOpeningPlate({ hidden: true, sourceImageHash: 'abc' })).toBe(false)
    expect(isEligibleOpeningPlate({ hidden: false, sourceImageHash: null })).toBe(false)

    expect(MAX_OPENING_PLATE_POOL_SIZE).toBe(5)
    expect(normalizeOpeningPlateCommissionIds([3, 1, 3, -2, 0, 1.5, 4, 5, 6, 7])).toEqual([3, 1, 4, 5, 6])
    expect(normalizeOpeningPlateCommissionIds(undefined, 9)).toEqual([9])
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
      makeSearchRow(1, { commissionDate: '2026-10-05', hidden: true, sourceImageHash: 'h1' }),
      makeSearchRow(2, { commissionDate: '2026-10-04', hidden: false, sourceImageHash: null }),
      makeSearchRow(3, {
        commissionDate: '2026-09-10',
        characterId: 1,
        characterName: 'Aster',
        sourceImageHash: 'h3',
      }),
      makeSearchRow(4, {
        commissionDate: '2026-09-10',
        characterId: 2,
        characterName: 'Briar',
        sourceImageHash: 'h4',
      }),
      makeSearchRow(5, {
        commissionDate: null,
        characterId: 2,
        characterName: 'Briar',
        sourceImageHash: 'h5',
      }),
      makeSearchRow(6, {
        commissionDate: null,
        characterId: 1,
        characterName: 'Aster',
        sourceImageHash: 'h6',
      }),
      makeSearchRow(7, {
        commissionDate: '2026-08-01',
        characterId: 1,
        characterName: 'Aster',
        sourceImageHash: 'h7',
      }),
      makeSearchRow(8, {
        commissionDate: '2026-07-01',
        characterId: 1,
        characterName: 'Aster',
        sourceImageHash: 'h8',
      }),
      makeSearchRow(9, {
        commissionDate: '2026-06-01',
        characterId: 1,
        characterName: 'Aster',
        sourceImageHash: 'h9',
      }),
    ]

    expect(resolveAutoOpeningPlate(rows, characters)?.id).toBe(4)
    expect(resolveAutoOpeningPlate([rows[4]!, rows[5]!], characters)?.id).toBe(6)
    expect(resolveAutoOpeningPlate([rows[0]!, rows[1]!], characters)).toBeNull()

    for (const [input, expected] of [
      [
        [],
        {
          mode: 'auto',
          isRotating: false,
          curated: [],
          effective: [4],
          ineligible: [],
        },
      ],
      [
        [3],
        {
          mode: 'single',
          isRotating: false,
          curated: [3],
          effective: [3],
          ineligible: [],
        },
      ],
      [
        [7, 3, 7, 4, 8, 9, 6],
        {
          mode: 'pool',
          isRotating: true,
          curated: [7, 3, 4, 8, 9],
          effective: [7, 3, 4, 8, 9],
          ineligible: [],
        },
      ],
      [
        [1, 3, 2, 999, 7],
        {
          mode: 'pool',
          isRotating: true,
          curated: [3, 7],
          effective: [3, 7],
          ineligible: [1, 2, 999],
        },
      ],
      [
        [1],
        {
          mode: 'auto',
          isRotating: false,
          curated: [],
          effective: [4],
          ineligible: [1],
        },
      ],
    ] as const) {
      const state = resolveOpeningPlateState(rows, input, characters)
      expect(state.mode).toBe(expected.mode)
      expect(state.isRotating).toBe(expected.isRotating)
      expect(state.curatedCommissions.map(r => r.id)).toEqual([...expected.curated])
      expect(state.effectiveCommissions.map(r => r.id)).toEqual([...expected.effective])
      expect(state.ineligibleIds).toEqual([...expected.ineligible])
    }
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
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (
      tag === 'canvas'
        ? {
            width: 0,
            height: 0,
            getContext: () => ({ drawImage, getImageData }),
          } as unknown as HTMLCanvasElement
        : Document.prototype.createElement.call(document, tag)
    )) as typeof document.createElement)

    const fakeImage = { complete: true, naturalWidth: 1280, naturalHeight: 525 } as HTMLImageElement
    const palette = sampleFrostPaletteFromImageElement(fakeImage)
    expect(palette).toEqual(expected)
    expect(buildOpeningPlateVeilStyle(palette)).toEqual({
      '--lq-a': expected[0],
      '--lq-b': expected[1],
      '--lq-c': expected[2],
      '--lq-d': expected[3],
    })
    expect(buildOpeningPlateVeilStyle(null)).toBeUndefined()

    getImageData.mockImplementationOnce(() => {
      throw new DOMException('Tainted canvas', 'SecurityError')
    })
    expect(sampleFrostPaletteFromImageElement(fakeImage)).toBeNull()
  })
})
