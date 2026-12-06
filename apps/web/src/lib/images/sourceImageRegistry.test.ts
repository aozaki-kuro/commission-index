import { describe, expect, it } from 'vitest'
import {
  buildSourceImageLookup,
  listMissingSourceImages,
  requireSourceImageMetadata,
  resolveSourceImageByCommissionId,
} from './sourceImageRegistry'

const metadataA = {
  src: '/_astro/a.jpg',
  width: 100,
  height: 100,
  format: 'jpg',
} as ImageMetadata

describe('sourceImageRegistry', () => {
  it('resolves source images strictly by commissionId and lists missing ones without filename fallback', () => {
    const lookup = buildSourceImageLookup([
      { commissionId: 10, metadata: metadataA },
    ])

    expect(resolveSourceImageByCommissionId(10, lookup)).toBe(metadataA)
    expect(resolveSourceImageByCommissionId(11, lookup)).toBeNull()
    expect(
      listMissingSourceImages(
        [
          { id: 10, fileName: 'a' },
          { id: 11, fileName: 'b' },
          { id: 12, fileName: 'a' },
        ],
        lookup,
      ),
    ).toEqual(['a', 'b'])
  })

  it('rejects duplicate or invalid IDs and missing Vite modules', () => {
    expect(() =>
      buildSourceImageLookup([
        { commissionId: 10, metadata: metadataA },
        { commissionId: 10, metadata: metadataA },
      ]),
    ).toThrow()
    expect(() => buildSourceImageLookup([
      { commissionId: 0, metadata: metadataA },
    ])).toThrow()
    expect(() => requireSourceImageMetadata('/generated/source-images/missing.jpg', undefined)).toThrow()
    expect(requireSourceImageMetadata('/generated/source-images/a.jpg', { default: metadataA })).toBe(metadataA)
  })
})
