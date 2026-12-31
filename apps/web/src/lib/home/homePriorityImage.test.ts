import type { HomeDisplayCatalog } from '@lib/home/listingDisplayModel'
import { createTestCatalog } from '@features/home/testUtils'
import { buildListingProjection } from '@lib/home/listingDisplayModel'
import { describe, expect, it } from 'vitest'
import {
  resolveOpeningPlatePreloadImagesFromCatalog,
  resolvePriorityImageFromCatalog,
} from './homePriorityImage'

describe('resolvePriorityImageFromCatalog', () => {
  it('returns auto fallback, curated multi-slot pool order, and empty results consistently across both views', () => {
    const base = createTestCatalog('v1')
    const [c1, c2] = base.commissions as [typeof base.commissions[0], typeof base.commissions[1]]
    const commissionsById = new Map(base.commissions.map(item => [item.publicId, item]))

    // Auto fallback picks newest dated timeline work (c2) identically for both views.
    const autoCatalog: HomeDisplayCatalog = {
      ...base,
      projection: buildListingProjection({
        activeCharacterSections: base.projection.activeCharacterSections,
        archivedCharacterSections: base.projection.archivedCharacterSections,
        timelineSections: base.projection.timelineSections,
        commissionsById,
      }),
    }
    expect(resolvePriorityImageFromCatalog(autoCatalog, 'character')).toEqual({ publicId: c2.publicId, ...c2.image })
    expect(resolvePriorityImageFromCatalog(autoCatalog, 'timeline')).toEqual({ publicId: c2.publicId, ...c2.image })
    expect(resolveOpeningPlatePreloadImagesFromCatalog(autoCatalog, 'character')).toEqual([
      { publicId: c2.publicId, ...c2.image },
    ])

    // Curated pool preserves explicit multi-slot order.
    const curatedCatalog: HomeDisplayCatalog = {
      ...base,
      openingPlatePublicIds: [c1.publicId, c2.publicId],
      openingPlatePublicId: c1.publicId,
      projection: buildListingProjection({
        activeCharacterSections: base.projection.activeCharacterSections,
        archivedCharacterSections: base.projection.archivedCharacterSections,
        timelineSections: base.projection.timelineSections,
        commissionsById,
        openingPlatePublicIds: [c1.publicId, c2.publicId],
      }),
    }
    expect(resolvePriorityImageFromCatalog(curatedCatalog, 'character')).toEqual({ publicId: c1.publicId, ...c1.image })
    expect(resolvePriorityImageFromCatalog(curatedCatalog, 'timeline')).toEqual({ publicId: c1.publicId, ...c1.image })
    expect(resolveOpeningPlatePreloadImagesFromCatalog(curatedCatalog, 'character')).toEqual([
      { publicId: c1.publicId, ...c1.image },
      { publicId: c2.publicId, ...c2.image },
    ])

    const emptyCatalog: HomeDisplayCatalog = {
      ...base,
      commissions: [],
      projection: buildListingProjection({
        activeCharacterSections: [],
        archivedCharacterSections: [],
        timelineSections: [],
        commissionsById: new Map(),
      }),
    }
    expect(resolvePriorityImageFromCatalog(emptyCatalog, 'character')).toBeUndefined()
    expect(resolveOpeningPlatePreloadImagesFromCatalog(emptyCatalog, 'character')).toEqual([])
  })
})
