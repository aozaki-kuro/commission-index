import type { CharacterRecord, Commission } from '@commission-index/domain'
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

    const characterRecords: CharacterRecord[] = [
      {
        id: 1,
        name: 'Empty',
        nameJa: null,
        nameZhTw: null,
        searchAliases: [],
        status: 'active' as const,
        sortOrder: 0,
        commissions: [],
      },
      {
        id: 2,
        name: 'Alice',
        nameJa: 'アリス',
        nameZhTw: '愛麗絲',
        searchAliases: ['Ali'],
        status: 'active' as const,
        sortOrder: 1,
        commissions: [activeFirst, activeSameDay, hiddenWork],
      },
      {
        id: 3,
        name: 'Bob',
        nameJa: 'ボブ',
        nameZhTw: null,
        searchAliases: [],
        status: 'active' as const,
        sortOrder: 2,
        commissions: [activeUndated],
      },
      {
        id: 4,
        name: 'Clara',
        nameJa: null,
        nameZhTw: null,
        searchAliases: [],
        status: 'archived' as const,
        sortOrder: 3,
        commissions: [archivedWork],
      },
    ]
    const characterRecordMap = new Map(characterRecords.map(record => [record.id, record] as const))
    const timeline = buildCommissionTimeline(new Map(
      characterRecords.map(record => [
        record.name,
        {
          Character: record.name,
          Commissions: record.commissions.filter(c => c.Hidden !== true),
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
          active: characterRecords.filter(r => r.status === 'active'),
          archived: characterRecords.filter(r => r.status === 'archived'),
        },
        characterRecordMap,
        timelineGroups: timeline.groups,
      },
      resolveSourceImage,
      optimizeImage: optimizeImage as never,
      getSectionId: (_id: number, n: string) => n.toLowerCase(),
      getTitleId: (_id: number, n: string) => `title-${n.toLowerCase()}`,
      getSectionHash: (_id: number, n: string) => `#${n.toLowerCase()}`,
      getEntryAnchorId: (_id: number, pid: string, n: string) => `${n.toLowerCase()}-${pid.slice(0, 7)}`,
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
    expect(artifact.schemaVersion).toBe(2)
    expect(artifact.catalogVersion).toMatch(/^[\da-f]{12}$/)
    expect(artifact.catalogVersion).toBe((await createHomeDisplayCatalogArtifact(deps)).catalogVersion)
    expect(artifact.catalog.commissions.map(i => i.publicId)).toEqual([
      activeFirst.publicId,
      activeSameDay.publicId,
      activeUndated.publicId,
      archivedWork.publicId,
    ])
    expect(artifact.catalog.commissions[0]).toMatchObject({
      characterId: 2,
      characterName: 'Alice',
      characterNames: { name: 'Alice', nameJa: 'アリス', nameZhTw: '愛麗絲' },
    })
    expect(artifact.catalog.projection.activeCharacterSections[1]).toMatchObject({
      characterId: 2,
      displayName: 'Alice',
      characterNames: { name: 'Alice', nameJa: 'アリス', nameZhTw: '愛麗絲' },
    })
    expect(resolveSourceImage).not.toHaveBeenCalledWith(999)

    // Same-day dedup + zero Hidden/id/fileName/searchAliases leak + valid schema.
    expect(artifact.catalog.commissions[0]!.legacyDateAnchorId).toBe('alice-20260501')
    expect(artifact.catalog.commissions[1]!.legacyDateAnchorId).toBeNull()
    expect(artifact.serialized).not.toContain(hiddenWork.publicId)
    expect(artifact.serialized).not.toContain('secret_filename_')
    expect(artifact.serialized).not.toContain('/generated/source-images/')
    expect(artifact.serialized).not.toContain('"searchAliases"')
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
        characterRecordMap: new Map([
          ...characterRecordMap,
          [
            3,
            {
              ...characterRecordMap.get(3)!,
              commissions: [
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
      serialized: '{"schemaVersion":2,"catalogVersion":"deadbeef1234"}',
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
