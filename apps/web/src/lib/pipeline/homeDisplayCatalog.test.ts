import type { Commission } from '@commission-index/domain'
import type { ImageMetadata } from 'astro'
import { buildCommissionTimeline } from '@commission-index/domain'
import {
  COMMISSION_IMAGE_SIZES,
  COMMISSION_IMAGE_WIDTH,
  COMMISSION_INLINE_IMAGE_WIDTHS,
} from '@features/home/commission/commissionImageConstants'
import {
  HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
  isValidHomeDisplayCatalog,
} from '@lib/home/listingDisplayModel'
import { describe, expect, it, vi } from 'vitest'
import {
  createHomeDisplayCatalogArtifact,
  extractOptimizedImageDescriptor,
} from './homeDisplayCatalog'

vi.mock('astro:assets', () => ({
  getImage: vi.fn(),
}))

function makeCommission(overrides: Partial<Commission> & Pick<Commission, 'id' | 'publicId'>): Commission {
  return {
    commissionDate: '2026-04-01',
    creatorName: 'Illustrator A',
    workGroupId: null,
    partNumber: null,
    fileName: `secret_filename_${overrides.id}.png`,
    Links: ['https://x.com/artist/status/1'],
    Description: 'Artwork',
    ...overrides,
  }
}

function makeSourceImage(id: number): ImageMetadata {
  return {
    src: `/generated/source-images/raw-${id}.png`,
    width: 2560,
    height: 1050,
    format: 'png',
  }
}

describe('homeDisplayCatalog', () => {
  it('materializes lazy getters from GetImageResult into plain primitive descriptors', () => {
    let srcGetterCalls = 0
    const lazyResult = {
      get src() {
        srcGetterCalls += 1
        return '/_astro/work_1280.webp'
      },
      srcSet: {
        values: [],
        attribute: '/_astro/work_768.webp 768w, /_astro/work_1080.webp 1080w, /_astro/work_1280.webp 1280w',
      },
      attributes: {
        width: '1280',
        height: '525',
      },
      options: {
        src: makeSourceImage(1),
        width: 1280,
      },
    }

    const descriptor = extractOptimizedImageDescriptor(lazyResult, makeSourceImage(1))

    expect(srcGetterCalls).toBe(1)
    expect(descriptor).toEqual({
      src: '/_astro/work_1280.webp',
      srcSet: '/_astro/work_768.webp 768w, /_astro/work_1080.webp 1080w, /_astro/work_1280.webp 1280w',
      sizes: COMMISSION_IMAGE_SIZES,
      width: 1280,
      height: 525,
    })

    for (const key of Object.keys(descriptor)) {
      const own = Object.getOwnPropertyDescriptor(descriptor, key)
      expect(own?.get).toBeUndefined()
      expect(own?.set).toBeUndefined()
    }
  })

  it('optimizes active, archived, and undated public commissions, omits Hidden/id/fileName, and computes stable SHA-256 version', async () => {
    const activeFirst = makeCommission({
      id: 101,
      publicId: '11111111-1111-4111-8111-111111111111',
      commissionDate: '2026-05-01',
    })
    const activeSameDay = makeCommission({
      id: 100,
      publicId: '22222222-2222-4222-8222-222222222222',
      commissionDate: '2026-05-01',
      creatorName: null,
    })
    const activeUndated = makeCommission({
      id: 99,
      publicId: '33333333-3333-4333-8333-333333333333',
      commissionDate: null,
    })
    const hiddenWork = makeCommission({
      id: 999,
      publicId: '99999999-9999-4999-8999-999999999999',
      commissionDate: '2026-05-02',
      Hidden: true,
    })
    const archivedWork = makeCommission({
      id: 50,
      publicId: '44444444-4444-4444-8444-444444444444',
      commissionDate: '2025-11-10',
    })

    const commissionMap = new Map([
      [
        'Alice',
        {
          Character: 'Alice',
          Commissions: [activeFirst, activeSameDay, hiddenWork],
        },
      ],
      [
        'Bob',
        {
          Character: 'Bob',
          Commissions: [activeUndated],
        },
      ],
      [
        'Empty',
        { Character: 'Empty', Commissions: [] },
      ],
      [
        'Clara',
        {
          Character: 'Clara',
          Commissions: [archivedWork],
        },
      ],
    ])

    const timeline = buildCommissionTimeline(
      new Map(
        [
          ...commissionMap.entries(),
        ].map(([name, group]) => [
          name,
          {
            Character: group.Character,
            Commissions: group.Commissions.filter(c => c.Hidden !== true),
          },
        ]),
      ),
    )

    const optimizedCalls: Array<{ id: string, widths: unknown, width: unknown, format: unknown, sizes: unknown }> = []
    const optimizeImage = vi.fn(async (options: Record<string, unknown>) => {
      const srcMeta = options.src as ImageMetadata
      optimizedCalls.push({
        id: srcMeta.src,
        widths: options.widths,
        width: options.width,
        format: options.format,
        sizes: options.sizes,
      })
      const base = srcMeta.src.replace('/generated/source-images/', '/_astro/').replace('.png', '')
      return {
        src: `${base}_1280.webp`,
        srcSet: {
          values: [],
          attribute: `${base}_768.webp 768w, ${base}_1080.webp 1080w, ${base}_1280.webp 1280w`,
        },
        attributes: { width: 1280, height: 525 },
        options,
      }
    })

    const resolveSourceImage = vi.fn((commissionId: number) =>
      commissionId === 100
        ? null
        : makeSourceImage(commissionId),
    )

    const deps = {
      payload: {
        characterStatus: {
          active: [
            { DisplayName: 'Empty' },
            { DisplayName: 'Alice' },
            { DisplayName: 'Bob' },
          ],
          archived: [
            { DisplayName: 'Clara' },
          ],
        },
        commissionMap,
        timelineGroups: timeline.groups,
      },
      resolveSourceImage,
      optimizeImage: optimizeImage as never,
      getSectionId: (name: string) => name.toLowerCase(),
      getTitleId: (name: string) => `title-${name.toLowerCase()}`,
      getSectionHash: (name: string) => `#${name.toLowerCase()}`,
      getEntryAnchorId: (name: string, publicId: string) => `${name.toLowerCase()}-${publicId.slice(0, 7)}`,
    }

    const artifact = await createHomeDisplayCatalogArtifact(deps)

    // 3 commissions had source images (activeFirst, activeUndated, archivedWork); activeSameDay had null
    expect(optimizedCalls).toHaveLength(3)
    for (const call of optimizedCalls) {
      expect(call.widths).toEqual(COMMISSION_INLINE_IMAGE_WIDTHS)
      expect(call.width).toBe(COMMISSION_IMAGE_WIDTH)
      expect(call.format).toBe('webp')
      expect(call.sizes).toBe(COMMISSION_IMAGE_SIZES)
    }

    const artifactSecond = await createHomeDisplayCatalogArtifact(deps)

    // Deterministic content hash
    expect(artifact.catalogVersion).toMatch(/^[\da-f]{12}$/)
    expect(artifact.catalogVersion).toBe(artifactSecond.catalogVersion)
    expect(artifact.schemaVersion).toBe(HOME_DISPLAY_CATALOG_SCHEMA_VERSION)

    // Exactly 4 public commissions (activeFirst, activeSameDay, activeUndated, archivedWork); 0 Hidden
    expect(artifact.catalog.commissions.map(item => item.publicId)).toEqual([
      activeFirst.publicId,
      activeSameDay.publicId,
      activeUndated.publicId,
      archivedWork.publicId,
    ])
    expect(resolveSourceImage).not.toHaveBeenCalledWith(999)

    // Same-day dedup: first owns legacy anchor, second is null
    expect(artifact.catalog.commissions[0].legacyDateAnchorId).toBe('alice-20260501')
    expect(artifact.catalog.commissions[1].legacyDateAnchorId).toBeNull()
    expect(artifact.catalog.commissions[1].image).toBeNull()

    // Projection counts & shared opening plate (eagerPublicId picks each view's first visible gallery image)
    expect(artifact.catalog.projection.totalPublicCommissions).toBe(4)
    expect(artifact.catalog.projection.totalDatedCommissions).toBe(3)
    expect(artifact.catalog.projection.archivedCharacterCount).toBe(1)
    expect(artifact.catalog.projection.archivedCommissionCount).toBe(1)
    expect(artifact.catalog.projection.imagePriority).toEqual({
      character: {
        priorityPublicId: activeFirst.publicId,
        eagerPublicId: activeFirst.publicId,
      },
      timeline: {
        priorityPublicId: activeFirst.publicId,
        eagerPublicId: activeFirst.publicId,
      },
    })

    // Curated archived openingPlatePublicId overrides both views identically and updates catalogVersion
    const curatedArchivedArtifact = await createHomeDisplayCatalogArtifact({
      ...deps,
      payload: {
        ...deps.payload,
        openingPlatePublicId: archivedWork.publicId,
      },
    })
    expect(curatedArchivedArtifact.catalog.openingPlatePublicIds).toEqual([archivedWork.publicId])
    expect(curatedArchivedArtifact.catalog.openingPlatePublicId).toBe(archivedWork.publicId)
    expect(curatedArchivedArtifact.catalog.projection.openingPlateCandidates).toEqual([archivedWork.publicId])
    expect(curatedArchivedArtifact.catalog.projection.imagePriority).toEqual({
      character: {
        priorityPublicId: archivedWork.publicId,
        eagerPublicId: activeFirst.publicId,
      },
      timeline: {
        priorityPublicId: archivedWork.publicId,
        eagerPublicId: activeFirst.publicId,
      },
    })
    expect(curatedArchivedArtifact.catalogVersion).not.toBe(artifact.catalogVersion)
    expect(isValidHomeDisplayCatalog(JSON.parse(curatedArchivedArtifact.serialized), curatedArchivedArtifact.catalogVersion)).toBe(true)

    // Multi-slot curated pool filters out Hidden and image-less IDs (zero Hidden leak), preserves order, and hashes into catalogVersion
    const pooledArtifact = await createHomeDisplayCatalogArtifact({
      ...deps,
      payload: {
        ...deps.payload,
        openingPlatePublicIds: [
          archivedWork.publicId,
          hiddenWork.publicId,
          activeSameDay.publicId, // image-less -> skipped
          activeUndated.publicId,
          activeFirst.publicId,
        ],
      },
    })
    expect(pooledArtifact.catalog.openingPlatePublicIds).toEqual([
      archivedWork.publicId,
      activeUndated.publicId,
      activeFirst.publicId,
    ])
    expect(pooledArtifact.catalog.openingPlatePublicId).toBe(archivedWork.publicId)
    expect(pooledArtifact.catalog.projection.openingPlateCandidates).toEqual([
      archivedWork.publicId,
      activeUndated.publicId,
      activeFirst.publicId,
    ])
    expect(pooledArtifact.serialized).not.toContain(hiddenWork.publicId)
    expect(pooledArtifact.catalogVersion).not.toBe(curatedArchivedArtifact.catalogVersion)
    expect(isValidHomeDisplayCatalog(JSON.parse(pooledArtifact.serialized), pooledArtifact.catalogVersion)).toBe(true)

    // Reordering the pool changes catalogVersion
    const reorderedPoolArtifact = await createHomeDisplayCatalogArtifact({
      ...deps,
      payload: {
        ...deps.payload,
        openingPlatePublicIds: [
          activeUndated.publicId,
          archivedWork.publicId,
          activeFirst.publicId,
        ],
      },
    })
    expect(reorderedPoolArtifact.catalogVersion).not.toBe(pooledArtifact.catalogVersion)

    // Hidden curated openingPlatePublicId falls back deterministically to the newest visible dated work
    const curatedHiddenArtifact = await createHomeDisplayCatalogArtifact({
      ...deps,
      payload: {
        ...deps.payload,
        openingPlatePublicId: hiddenWork.publicId,
      },
    })
    expect(curatedHiddenArtifact.catalog.openingPlatePublicIds).toEqual([])
    expect(curatedHiddenArtifact.catalog.openingPlatePublicId).toBeNull()
    expect(curatedHiddenArtifact.catalog.projection.openingPlateCandidates).toEqual([activeFirst.publicId])
    expect(curatedHiddenArtifact.serialized).not.toContain(hiddenWork.publicId)
    expect(curatedHiddenArtifact.catalog.projection.imagePriority).toEqual(artifact.catalog.projection.imagePriority)

    // Zero Hidden, zero raw fileName, zero internal integer id in serialized JSON
    expect(artifact.serialized).not.toContain('99999999-9999-4999-8999-999999999999')
    expect(artifact.serialized).not.toContain('secret_filename_')
    expect(artifact.serialized).not.toContain('/generated/source-images/')
    const parsed = JSON.parse(artifact.serialized)
    expect(isValidHomeDisplayCatalog(parsed, artifact.catalogVersion)).toBe(true)
    for (const item of parsed.commissions) {
      expect('id' in item).toBe(false)
      expect('fileName' in item).toBe(false)
      expect('Hidden' in item).toBe(false)
    }

    // Mutating any public field changes the SHA-256 catalogVersion
    const mutatedArtifact = await createHomeDisplayCatalogArtifact({
      ...deps,
      payload: {
        ...deps.payload,
        commissionMap: new Map([
          ...commissionMap,
          [
            'Bob',
            {
              Character: 'Bob',
              Commissions: [
                { ...activeUndated, Description: 'Updated title' },
              ],
            },
          ],
        ]),
      },
    })
    expect(mutatedArtifact.catalogVersion).not.toBe(artifact.catalogVersion)
  })

  it('serves exact catalog version on /catalog/home-display-catalog.[v].json and 404s mismatched versions', async () => {
    vi.resetModules()
    const fakeArtifact = {
      catalogVersion: 'deadbeef1234',
      schemaVersion: HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
      serialized: '{"schemaVersion":1,"catalogVersion":"deadbeef1234"}',
      catalog: {} as never,
    }
    vi.doMock('@lib/pipeline/homeDisplayCatalog', () => ({
      buildHomeDisplayCatalogArtifact: vi.fn(async () => fakeArtifact),
    }))

    try {
      const endpoint = await import('../../pages/catalog/home-display-catalog.[v].json')
      expect(await endpoint.getStaticPaths()).toEqual([
        {
          params: { v: 'deadbeef1234' },
        },
      ])

      const okRes = await endpoint.GET({
        params: { v: 'deadbeef1234' },
      } as never)
      expect(okRes.status).toBe(200)
      expect(okRes.headers.get('Content-Type')).toBe('application/json; charset=utf-8')
      expect(await okRes.text()).toBe(fakeArtifact.serialized)

      const staleRes = await endpoint.GET({
        params: { v: 'oldversion00' },
      } as never)
      expect(staleRes.status).toBe(404)
    }
    finally {
      vi.doUnmock('@lib/pipeline/homeDisplayCatalog')
      vi.resetModules()
    }
  })
})
