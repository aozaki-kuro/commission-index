import type { CommissionDisplayModel, HomeDisplayCatalog } from '@lib/home/listingDisplayModel'
import { buildListingProjection, HOME_DISPLAY_CATALOG_SCHEMA_VERSION } from '@lib/home/listingDisplayModel'
import { describe, expect, it } from 'vitest'
import {
  resolveOpeningPlatePreloadImagesFromCatalog,
  resolvePriorityImageFromCatalog,
} from './homePriorityImage'

function makeCommission(publicId: string, withImage: boolean): CommissionDisplayModel {
  return {
    publicId,
    characterName: 'Alpha',
    characterStatus: 'active',
    characterSectionId: 'alpha',
    elementId: `alpha-${publicId.slice(0, 7)}`,
    searchKey: `alpha::${publicId}`,
    legacyDateAnchorId: null,
    commissionDate: '2026-01-01',
    yearKey: '2026',
    creatorName: 'Artist',
    partNumber: null,
    description: '',
    links: { mainLinks: [], designLink: null, hasPublishedLinks: false },
    image: withImage
      ? {
          src: `/_astro/${publicId}.webp`,
          srcSet: `/_astro/${publicId}.768.webp 768w`,
          sizes: '(max-width: 767px) 100vw, 672px',
          width: 1280,
          height: 525,
        }
      : null,
  }
}

describe('resolvePriorityImageFromCatalog', () => {
  it('returns the shared opening plate priority image and multi-slot preload list across both views', () => {
    const c1 = makeCommission('11111111-1111-4111-8111-111111111111', true)
    const c2 = makeCommission('22222222-2222-4222-8222-222222222222', true)
    const commissions = [c1, c2]
    const activeCharacterSections = [
      {
        kind: 'character' as const,
        sectionId: 'alpha',
        titleId: 'title-alpha',
        sectionHash: '#alpha',
        titleHash: '#title-alpha',
        displayName: 'Alpha',
        status: 'active' as const,
        commissionPublicIds: [c1.publicId],
        totalCommissions: 1,
      },
    ]
    const timelineSections = [
      {
        kind: 'timeline' as const,
        sectionId: 'timeline-year-2026',
        titleId: 'title-timeline-year-2026',
        sectionHash: '#timeline-year-2026',
        titleHash: '#title-timeline-year-2026',
        displayName: '2026',
        yearKey: '2026',
        commissionPublicIds: [c2.publicId, c1.publicId],
        totalCommissions: 2,
      },
    ]
    const commissionsById = new Map(commissions.map(item => [item.publicId, item]))

    // Auto fallback shares the newest dated timeline work (c2) across both character and timeline views.
    const autoCatalog: HomeDisplayCatalog = {
      schemaVersion: HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
      catalogVersion: 'v1',
      openingPlatePublicIds: [],
      openingPlatePublicId: null,
      commissions,
      projection: buildListingProjection({
        activeCharacterSections,
        archivedCharacterSections: [],
        timelineSections,
        commissionsById,
      }),
    }

    expect(resolvePriorityImageFromCatalog(autoCatalog, 'character')).toEqual({
      publicId: c2.publicId,
      ...c2.image,
    })
    expect(resolvePriorityImageFromCatalog(autoCatalog, 'timeline')).toEqual({
      publicId: c2.publicId,
      ...c2.image,
    })
    expect(resolveOpeningPlatePreloadImagesFromCatalog(autoCatalog, 'character')).toEqual([
      { publicId: c2.publicId, ...c2.image },
    ])

    // Multi-slot curated openingPlatePublicIds preserves exact order across both views.
    const curatedPoolCatalog: HomeDisplayCatalog = {
      ...autoCatalog,
      openingPlatePublicIds: [c1.publicId, c2.publicId],
      openingPlatePublicId: c1.publicId,
      projection: buildListingProjection({
        activeCharacterSections,
        archivedCharacterSections: [],
        timelineSections,
        commissionsById,
        openingPlatePublicIds: [c1.publicId, c2.publicId],
      }),
    }
    expect(resolvePriorityImageFromCatalog(curatedPoolCatalog, 'character')).toEqual({
      publicId: c1.publicId,
      ...c1.image,
    })
    expect(resolvePriorityImageFromCatalog(curatedPoolCatalog, 'timeline')).toEqual({
      publicId: c1.publicId,
      ...c1.image,
    })
    expect(resolveOpeningPlatePreloadImagesFromCatalog(curatedPoolCatalog, 'character')).toEqual([
      { publicId: c1.publicId, ...c1.image },
      { publicId: c2.publicId, ...c2.image },
    ])

    const emptyCatalog: HomeDisplayCatalog = {
      ...autoCatalog,
      openingPlatePublicIds: [],
      openingPlatePublicId: null,
      commissions: [],
      projection: buildListingProjection({
        activeCharacterSections: [],
        archivedCharacterSections: [],
        timelineSections: [],
        commissionsById: new Map(),
      }),
    }
    expect(resolvePriorityImageFromCatalog(emptyCatalog, 'character')).toBeUndefined()
    expect(resolvePriorityImageFromCatalog(emptyCatalog, 'timeline')).toBeUndefined()
    expect(resolveOpeningPlatePreloadImagesFromCatalog(emptyCatalog, 'character')).toEqual([])
  })
})
