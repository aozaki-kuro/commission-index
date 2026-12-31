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
    let calls = 0
    const lazyResult = {
      get src() {
        calls += 1
        return '/_astro/work_1280.webp'
      },
      srcSet: { values: [], attribute: '/_astro/work_768.webp 768w, /_astro/work_1280.webp 1280w' },
      attributes: { width: '1280', height: '525' },
      options: {
        src: makeSourceImage(1),
        width: 1280,
      },
    }
    const descriptor = extractOptimizedImageDescriptor(lazyResult, makeSourceImage(1))
    expect(calls).toBe(1)
    expect(descriptor).toEqual({
      src: '/_astro/work_1280.webp',
      srcSet: '/_astro/work_768.webp 768w, /_astro/work_1280.webp 1280w',
      sizes: COMMISSION_IMAGE_SIZES,
      width: 1280,
      height: 525,
    })
    for (const key of Object.keys(descriptor)) {
      expect(Object.getOwnPropertyDescriptor(descriptor, key)?.get).toBeUndefined()
    }
  })

  it('optimizes public commissions, excludes Hidden/id/fileName, hashes deterministically, and rejects Hidden curated plates', async () => {
    const activeFirst = makeCommission({ id: 101, publicId: '11111111-1111-4111-8111-111111111111', commissionDate: '2026-05-01' })
    const activeSameDay = makeCommission({
      id: 100,
      publicId: '22222222-2222-4222-8222-222222222222',
      commissionDate: '2026-05-01',
      creatorName: null,
    })
    const activeUndated = makeCommission({ id: 99, publicId: '33333333-3333-4333-8333-333333333333', commissionDate: null })
    const hiddenWork = makeCommission({
      id: 999,
      publicId: '99999999-9999-4999-8999-999999999999',
      commissionDate: '2026-05-02',
      Hidden: true,
    })
    const archivedWork = makeCommission({ id: 50, publicId: '44444444-4444-4444-8444-444444444444', commissionDate: '2025-11-10' })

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
    const timeline = buildCommissionTimeline(new Map(
      [
        ...commissionMap.entries(),
      ].map(([k, g]) => [
        k,
        {
          Character: g.Character,
          Commissions: g.Commissions.filter(c => c.Hidden !== true),
        },
      ]),
    ))

    const optimizedCalls: Array<Record<string, unknown>> = []
    const optimizeImage = vi.fn(async (options: Record<string, unknown>) => {
      optimizedCalls.push(options)
      const base = (options.src as ImageMetadata).src.replace('/generated/source-images/', '/_astro/').replace('.png', '')
      return {
        src: `${base}_1280.webp`,
        srcSet: { values: [], attribute: `${base}_768.webp 768w, ${base}_1280.webp 1280w` },
        attributes: { width: 1280, height: 525 },
        options,
      }
    })
    const resolveSourceImage = vi.fn((id: number) => (id === 100
      ? null
      : makeSourceImage(id)))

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
      getSectionId: (n: string) => n.toLowerCase(),
      getTitleId: (n: string) => `title-${n.toLowerCase()}`,
      getSectionHash: (n: string) => `#${n.toLowerCase()}`,
      getEntryAnchorId: (n: string, pid: string) => `${n.toLowerCase()}-${pid.slice(0, 7)}`,
    }

    const artifact = await createHomeDisplayCatalogArtifact(deps)
    expect(optimizedCalls).toHaveLength(3)
    for (const call of optimizedCalls) {
      expect(call).toMatchObject({
        widths: COMMISSION_INLINE_IMAGE_WIDTHS,
        width: COMMISSION_IMAGE_WIDTH,
        format: 'webp',
        sizes: COMMISSION_IMAGE_SIZES,
      })
    }
    expect(artifact.catalogVersion).toMatch(/^[\da-f]{12}$/)
    expect(artifact.catalogVersion).toBe((await createHomeDisplayCatalogArtifact(deps)).catalogVersion)
    expect(artifact.catalog.commissions.map(i => i.publicId)).toEqual([
      activeFirst.publicId,
      activeSameDay.publicId,
      activeUndated.publicId,
      archivedWork.publicId,
    ])
    expect(resolveSourceImage).not.toHaveBeenCalledWith(999)

    // Same-day dedup + zero Hidden/id/fileName leak + valid schema.
    expect(artifact.catalog.commissions[0]!.legacyDateAnchorId).toBe('alice-20260501')
    expect(artifact.catalog.commissions[1]!.legacyDateAnchorId).toBeNull()
    expect(artifact.serialized).not.toContain(hiddenWork.publicId)
    expect(artifact.serialized).not.toContain('secret_filename_')
    expect(artifact.serialized).not.toContain('/generated/source-images/')
    const parsed = JSON.parse(artifact.serialized)
    expect(isValidHomeDisplayCatalog(parsed, artifact.catalogVersion)).toBe(true)
    for (const item of parsed.commissions) {
      expect('id' in item || 'fileName' in item || 'Hidden' in item).toBe(false)
    }

    // Curated pool filters out Hidden & image-less IDs, and reordering pool candidates changes catalogVersion.
    const pooled = await createHomeDisplayCatalogArtifact({
      ...deps,
      payload: {
        ...deps.payload,
        openingPlatePublicIds: [
          archivedWork.publicId,
          hiddenWork.publicId,
          activeSameDay.publicId,
          activeFirst.publicId,
        ],
      },
    })
    expect(pooled.catalog.openingPlatePublicIds).toEqual([archivedWork.publicId, activeFirst.publicId])
    expect(pooled.serialized).not.toContain(hiddenWork.publicId)
    expect(pooled.catalogVersion).not.toBe(artifact.catalogVersion)

    const reorderedPool = await createHomeDisplayCatalogArtifact({
      ...deps,
      payload: {
        ...deps.payload,
        openingPlatePublicIds: [activeFirst.publicId, archivedWork.publicId],
      },
    })
    expect(reorderedPool.catalog.openingPlatePublicIds).toEqual([activeFirst.publicId, archivedWork.publicId])
    expect(reorderedPool.catalogVersion).not.toBe(pooled.catalogVersion)

    // Legacy single-value openingPlatePublicId pointing to a Hidden commission is never leaked and falls back to auto.
    const hiddenSinglePlate = await createHomeDisplayCatalogArtifact({
      ...deps,
      payload: {
        ...deps.payload,
        openingPlatePublicId: hiddenWork.publicId,
      },
    })
    expect(hiddenSinglePlate.serialized).not.toContain(hiddenWork.publicId)
    expect(hiddenSinglePlate.catalog.openingPlatePublicIds).toEqual([])
    expect(hiddenSinglePlate.catalog.openingPlatePublicId).toBeNull()
    expect(hiddenSinglePlate.catalog.projection.openingPlateCandidates).toEqual([activeFirst.publicId])
    expect(hiddenSinglePlate.catalog.projection.imagePriority.character.priorityPublicId).toBe(activeFirst.publicId)

    // Mutating any public field changes SHA-256 catalogVersion.
    const mutated = await createHomeDisplayCatalogArtifact({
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
                { ...activeUndated, Description: 'Updated' },
              ],
            },
          ],
        ]),
      },
    })
    expect(mutated.catalogVersion).not.toBe(artifact.catalogVersion)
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
      expect((await endpoint.GET({
        params: { v: 'oldversion00' },
      } as never)).status).toBe(404)
    }
    finally {
      vi.doUnmock('@lib/pipeline/homeDisplayCatalog')
      vi.resetModules()
    }
  })
})
