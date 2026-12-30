import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  buildLegacyDateAnchorId,
  buildLegacyUuidAnchorId,
  buildListingProjection,
  createCommissionDisplayModel,
  dedupeLegacyDateAnchors,
  deriveCommissionPresentation,
  deriveListingResult,
  getCharacterTitleAnchorId,
  getHomeDisplayCatalogPath,
  getTimelineYearSectionId,
  getTimelineYearTitleId,
  HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
  indexCommissionsByPublicId,
  isValidHomeDisplayCatalog,
  MAX_OPENING_PLATE_POOL_SIZE,
  normalizeOpeningPlatePublicIds,
  resolveListingAnchor,
  resolveOpeningPlateCandidates,
  resolveOpeningPlatePublicId,
  resolveViewImagePriority,
} from './listingDisplayModel'

const SAMPLE_IMAGE = {
  src: '/_astro/work-1.webp',
  srcSet: '/_astro/work-1_768.webp 768w, /_astro/work-1_1080.webp 1080w, /_astro/work-1_1280.webp 1280w',
  sizes: '(max-width: 768px) 92vw, 640px',
  width: 1280,
  height: 525,
} as const

const EN_STRINGS = {
  anonymousCreator: 'Anon',
  designLink: 'Design',
  sourceImageNotFound: 'Source image not found',
  toBeAnnounced: 'To be announced ...',
  wantThis: 'Want this',
  wantThisTitle: 'Record interest in this unpublished commission',
  wantThisRecorded: 'Recorded',
  wantThisRecordedTitle: 'Already recorded',
  formatPartLabel: (partNumber: number) => `Part ${partNumber}`,
}

const JA_STRINGS = {
  ...EN_STRINGS,
  anonymousCreator: '匿名',
  formatPartLabel: (partNumber: number) => `パート ${partNumber}`,
}

function buildTestDataset() {
  const rawModels = [
    createCommissionDisplayModel({
      publicId: '11111111-1111-4111-8111-111111111111',
      characterName: 'Alice',
      characterStatus: 'active',
      characterSectionId: 'alice',
      elementId: 'alice-1111111',
      commissionDate: '2026-03-10',
      creatorName: 'Artist One',
      partNumber: 1,
      description: 'Spring outfit',
      links: ['https://x.com/artist1/status/1', 'javascript:alert(1)'],
      designLink: 'https://example.com/design-1',
      image: SAMPLE_IMAGE,
    }),
    createCommissionDisplayModel({
      publicId: '22222222-2222-4222-8222-222222222222',
      characterName: 'Alice',
      characterStatus: 'active',
      characterSectionId: 'alice',
      elementId: 'alice-2222222',
      commissionDate: '2026-03-10',
      creatorName: '  ',
      partNumber: null,
      description: '',
      links: [],
      designLink: 'not-a-url',
      image: SAMPLE_IMAGE,
    }),
    createCommissionDisplayModel({
      publicId: '33333333-3333-4333-8333-333333333333',
      characterName: 'Bob',
      characterStatus: 'active',
      characterSectionId: 'bob',
      elementId: 'bob-3333333',
      commissionDate: null,
      creatorName: 'Artist Two',
      partNumber: null,
      description: 'Undated piece',
      links: ['https://www.pixiv.net/artworks/99'],
      image: SAMPLE_IMAGE,
    }),
    createCommissionDisplayModel({
      publicId: '44444444-4444-4444-8444-444444444444',
      characterName: 'Clara',
      characterStatus: 'archived',
      characterSectionId: 'clara',
      elementId: 'clara-4444444a',
      commissionDate: '2025-12-01',
      creatorName: 'Artist Three',
      partNumber: 2,
      description: 'Winter',
      links: ['https://www.fantia.jp/posts/5'],
      image: SAMPLE_IMAGE,
    }),
  ]

  const deduped = dedupeLegacyDateAnchors(rawModels)
  const commissions = rawModels.map(model => ({
    ...model,
    legacyDateAnchorId: deduped.get(model.publicId) ?? null,
  }))
  const commissionsById = indexCommissionsByPublicId(commissions)

  const projection = buildListingProjection({
    activeCharacterSections: [
      {
        kind: 'character',
        sectionId: 'empty-char',
        titleId: 'title-empty-char',
        sectionHash: '#empty-char',
        titleHash: '#title-empty-char',
        displayName: 'Empty Char',
        status: 'active',
        commissionPublicIds: [],
        totalCommissions: 0,
      },
      {
        kind: 'character',
        sectionId: 'alice',
        titleId: 'title-alice',
        sectionHash: '#alice',
        titleHash: '#title-alice',
        displayName: 'Alice',
        status: 'active',
        commissionPublicIds: [commissions[0].publicId, commissions[1].publicId],
        totalCommissions: 2,
      },
      {
        kind: 'character',
        sectionId: 'bob',
        titleId: 'title-bob',
        sectionHash: '#bob',
        titleHash: '#title-bob',
        displayName: 'Bob',
        status: 'active',
        commissionPublicIds: [commissions[2].publicId],
        totalCommissions: 1,
      },
    ],
    archivedCharacterSections: [
      {
        kind: 'character',
        sectionId: 'clara',
        titleId: 'title-clara',
        sectionHash: '#clara',
        titleHash: '#title-clara',
        displayName: 'Clara',
        status: 'archived',
        commissionPublicIds: [commissions[3].publicId],
        totalCommissions: 1,
      },
    ],
    timelineSections: [
      {
        kind: 'timeline',
        sectionId: getTimelineYearSectionId('2026'),
        titleId: getTimelineYearTitleId('2026'),
        sectionHash: '#timeline-year-2026',
        titleHash: '#title-timeline-year-2026',
        displayName: '2026',
        yearKey: '2026',
        commissionPublicIds: [commissions[0].publicId, commissions[1].publicId],
        totalCommissions: 2,
      },
      {
        kind: 'timeline',
        sectionId: getTimelineYearSectionId('2025'),
        titleId: getTimelineYearTitleId('2025'),
        sectionHash: '#timeline-year-2025',
        titleHash: '#title-timeline-year-2025',
        displayName: '2025',
        yearKey: '2025',
        commissionPublicIds: [commissions[3].publicId],
        totalCommissions: 1,
      },
    ],
    commissionsById,
  })

  return { commissions, commissionsById, projection }
}

describe('listingDisplayModel', () => {
  it('stays 100% browser-safe with zero server or full-locale imports', () => {
    const sourcePath = fileURLToPath(new URL('./listingDisplayModel.ts', import.meta.url))
    const source = readFileSync(sourcePath, 'utf8')

    expect(source).not.toMatch(/['"]@data\//)
    expect(source).not.toMatch(/['"]node:/)
    expect(source).not.toMatch(/['"]astro:assets['"]/)
    expect(source).not.toContain('sourceImageRegistry')
    expect(source).not.toContain('homeLocale')
  })

  it('normalizes raw fields, validates HTTP(S) links, and derives localized presentation', () => {
    const { commissions } = buildTestDataset()
    const [dated, anonymousSameDay, undated] = commissions

    expect(dated.links).toEqual({
      mainLinks: [
        { type: 'Twitter', url: 'https://x.com/artist1/status/1' },
      ],
      designLink: 'https://example.com/design-1',
      hasPublishedLinks: true,
    })
    expect(dated.searchKey).toBe('alice::11111111-1111-4111-8111-111111111111')

    expect(anonymousSameDay.links).toEqual({
      mainLinks: [],
      designLink: null,
      hasPublishedLinks: false,
    })
    expect(anonymousSameDay.creatorName).toBe('')

    const datedEn = deriveCommissionPresentation(dated, EN_STRINGS)
    expect(datedEn).toEqual({
      formattedDate: '2026/03/10',
      isoDate: '2026-03-10',
      creatorLabel: 'Artist One',
      isAnonymousCreator: false,
      partLabel: 'Part 1',
      quotedDescription: '"Spring outfit"',
      copyrightText: '© 2026 Artist One & Crystallize',
      imageAlt: 'Alice, Artist One, 2026/03/10, Part 1',
      entryHash: '#alice-1111111',
    })

    const anonJa = deriveCommissionPresentation(anonymousSameDay, JA_STRINGS, 'ja')
    expect(anonJa.isAnonymousCreator).toBe(true)
    expect(anonJa.creatorLabel).toBe('匿名')
    expect(anonJa.copyrightText).toBe('© 2026 匿名 & Crystallize')
    expect(anonJa.imageAlt).toBe('Alice、匿名、2026/03/10')

    const anonZhTw = deriveCommissionPresentation(anonymousSameDay, {
      anonymousCreator: '繪師未公開',
      formatPartLabel: n => `第 ${n} 張`,
    }, 'zh-tw')
    expect(anonZhTw.imageAlt).toBe('Alice、繪師未公開、2026/03/10')

    const undatedEn = deriveCommissionPresentation(undated, EN_STRINGS)
    expect(undatedEn.formattedDate).toBe('')
    expect(undatedEn.isoDate).toBe('')
    expect(undatedEn.copyrightText).toBe('Artist Two & Crystallize')
    expect(undatedEn.imageAlt).toBe('Bob, Artist Two')
  })

  it('deduplicates same-character same-day legacy date anchors deterministically', () => {
    const deduped = dedupeLegacyDateAnchors([
      {
        publicId: 'a1',
        characterSectionId: 'alice',
        commissionDate: '2026-03-10',
        elementId: 'alice-1111111',
      },
      {
        publicId: 'a2',
        characterSectionId: 'alice',
        commissionDate: '2026-03-10',
        elementId: 'alice-2222222',
      },
      {
        publicId: 'b1',
        characterSectionId: 'bob',
        commissionDate: '2026-03-10',
        elementId: 'bob-3333333',
      },
      {
        publicId: 'c1',
        characterSectionId: 'clara',
        commissionDate: null,
        elementId: 'clara-4444444',
      },
      {
        publicId: 'd1',
        characterSectionId: 'dave',
        commissionDate: '2026-01-01',
        elementId: 'dave-20260101',
      },
    ])

    expect(deduped.get('a1')).toBe('alice-20260310')
    expect(deduped.get('a2')).toBeNull()
    expect(deduped.get('b1')).toBe('bob-20260310')
    expect(deduped.get('c1')).toBeNull()
    expect(deduped.get('d1')).toBeNull()
    expect(buildLegacyDateAnchorId('alice', '2026-03-10', 'alice-1111111')).toBe('alice-20260310')
    expect(buildLegacyUuidAnchorId('alice', '11111111-1111-4111-8111-111111111111')).toBe(
      'alice-commission-11111111-1111-4111-8111-111111111111',
    )
    expect(getCharacterTitleAnchorId('alice')).toBe('title-alice')
  })

  it('resolves priority and eager images across 1-item first groups and skips missing images', () => {
    const sections = [
      {
        kind: 'timeline' as const,
        sectionId: 'timeline-year-2027',
        titleId: 'title-timeline-year-2027',
        sectionHash: '#timeline-year-2027',
        titleHash: '#title-timeline-year-2027',
        displayName: '2027',
        yearKey: '2027',
        commissionPublicIds: ['missing-img', 'only-2027'],
        totalCommissions: 2,
      },
      {
        kind: 'timeline' as const,
        sectionId: 'timeline-year-2026',
        titleId: 'title-timeline-year-2026',
        sectionHash: '#timeline-year-2026',
        titleHash: '#title-timeline-year-2026',
        displayName: '2026',
        yearKey: '2026',
        commissionPublicIds: ['first-2026', 'second-2026'],
        totalCommissions: 2,
      },
    ]

    expect(resolveViewImagePriority(sections, id => id !== 'missing-img')).toEqual({
      priorityPublicId: 'only-2027',
      eagerPublicId: 'only-2027',
    })

    // With `getDate`, selects the newest dated visible image across sections as `priorityPublicId`
    // and the first visible gallery image in section order as `eagerPublicId`.
    const dates: Record<string, string | null> = {
      'only-2027': '2026-10-28',
      'first-2026': '2026-12-22',
      'second-2026': '2026-09-01',
    }
    expect(
      resolveViewImagePriority(
        sections,
        id => id !== 'missing-img',
        id => dates[id] ?? null,
      ),
    ).toEqual({
      priorityPublicId: 'first-2026',
      eagerPublicId: 'only-2027',
    })

    // With an explicit shared override, pins `priorityPublicId` while keeping `eagerPublicId`
    // on the first visible gallery image in this view.
    expect(
      resolveViewImagePriority(
        sections,
        id => id !== 'missing-img',
        id => dates[id] ?? null,
        'archived-curated',
      ),
    ).toEqual({
      priorityPublicId: 'archived-curated',
      eagerPublicId: 'only-2027',
    })
  })

  it('shares curated openingPlatePublicId (active or archived) across character and timeline views, and falls back deterministically to newest dated work', () => {
    const { commissions, commissionsById, projection } = buildTestDataset()
    const [aliceFirst, aliceSecond, bobUndated, claraArchived] = commissions

    // Default auto mode (null): newest visible dated work with an image is shared across both views.
    expect(projection.imagePriority).toEqual({
      character: {
        priorityPublicId: aliceFirst.publicId,
        eagerPublicId: aliceFirst.publicId,
      },
      timeline: {
        priorityPublicId: aliceFirst.publicId,
        eagerPublicId: aliceFirst.publicId,
      },
    })

    // Curated active work (even undated) wins for BOTH views while eagerPublicId stays each view's first visible gallery image.
    const curatedActiveProjection = buildListingProjection({
      activeCharacterSections: projection.activeCharacterSections,
      archivedCharacterSections: projection.archivedCharacterSections,
      timelineSections: projection.timelineSections,
      commissionsById,
      openingPlatePublicId: bobUndated.publicId,
    })
    expect(curatedActiveProjection.imagePriority).toEqual({
      character: {
        priorityPublicId: bobUndated.publicId,
        eagerPublicId: aliceFirst.publicId,
      },
      timeline: {
        priorityPublicId: bobUndated.publicId,
        eagerPublicId: aliceFirst.publicId,
      },
    })

    // Curated archived work wins for BOTH views!
    const curatedArchivedProjection = buildListingProjection({
      activeCharacterSections: projection.activeCharacterSections,
      archivedCharacterSections: projection.archivedCharacterSections,
      timelineSections: projection.timelineSections,
      commissionsById,
      openingPlatePublicId: claraArchived.publicId,
    })
    expect(curatedArchivedProjection.imagePriority).toEqual({
      character: {
        priorityPublicId: claraArchived.publicId,
        eagerPublicId: aliceFirst.publicId,
      },
      timeline: {
        priorityPublicId: claraArchived.publicId,
        eagerPublicId: aliceFirst.publicId,
      },
    })

    // Invalid, hidden/unknown, or image-less curated ID falls back deterministically to the newest dated work with an image.
    const commissionsWithoutSecondImage = new Map(commissionsById)
    commissionsWithoutSecondImage.set(aliceSecond.publicId, { ...aliceSecond, image: null })
    const fallbackUnknown = buildListingProjection({
      activeCharacterSections: projection.activeCharacterSections,
      archivedCharacterSections: projection.archivedCharacterSections,
      timelineSections: projection.timelineSections,
      commissionsById: commissionsWithoutSecondImage,
      openingPlatePublicId: '99999999-9999-4999-8999-999999999999',
    })
    expect(fallbackUnknown.imagePriority.character.priorityPublicId).toBe(aliceFirst.publicId)
    expect(fallbackUnknown.imagePriority.timeline.priorityPublicId).toBe(aliceFirst.publicId)

    const fallbackImageLess = buildListingProjection({
      activeCharacterSections: projection.activeCharacterSections,
      archivedCharacterSections: projection.archivedCharacterSections,
      timelineSections: projection.timelineSections,
      commissionsById: commissionsWithoutSecondImage,
      openingPlatePublicId: aliceSecond.publicId,
    })
    expect(fallbackImageLess.imagePriority.character.priorityPublicId).toBe(aliceFirst.publicId)
    expect(fallbackImageLess.imagePriority.timeline.priorityPublicId).toBe(aliceFirst.publicId)

    // Auto fallback also picks an archived work when it is the newest visible dated work with an image.
    const newerArchivedId = resolveOpeningPlatePublicId({
      openingPlatePublicId: null,
      activeCharacterSections: projection.activeCharacterSections,
      archivedCharacterSections: projection.archivedCharacterSections,
      timelineSections: [
        {
          kind: 'timeline',
          sectionId: getTimelineYearSectionId('2027'),
          titleId: getTimelineYearTitleId('2027'),
          sectionHash: '#timeline-year-2027',
          titleHash: '#title-timeline-year-2027',
          displayName: '2027',
          yearKey: '2027',
          commissionPublicIds: [claraArchived.publicId],
          totalCommissions: 1,
        },
        ...projection.timelineSections,
      ],
      hasImage: id => Boolean(commissionsById.get(id)?.image),
      getDate: id => (id === claraArchived.publicId
        ? '2027-01-15'
        : commissionsById.get(id)?.commissionDate ?? null),
    })
    expect(newerArchivedId).toBe(claraArchived.publicId)

    // Multi-slot curated openingPlatePublicIds (2..5, active + archived): dedupes, skips invalid/image-less, caps at 5.
    expect(MAX_OPENING_PLATE_POOL_SIZE).toBe(5)
    expect(
      normalizeOpeningPlatePublicIds([
        '  a  ',
        'b',
        'a',
        '',
        'c',
        'd',
        'e',
        'f',
      ]),
    ).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(normalizeOpeningPlatePublicIds(undefined, '  legacy-id  ')).toEqual(['legacy-id'])
    expect(normalizeOpeningPlatePublicIds([], 'legacy-id')).toEqual([])

    const pooledProjection = buildListingProjection({
      activeCharacterSections: projection.activeCharacterSections,
      archivedCharacterSections: projection.archivedCharacterSections,
      timelineSections: projection.timelineSections,
      commissionsById: commissionsWithoutSecondImage,
      openingPlatePublicIds: [
        claraArchived.publicId,
        '99999999-9999-4999-8999-999999999999',
        aliceSecond.publicId, // image-less -> filtered out
        bobUndated.publicId,
        claraArchived.publicId, // duplicate -> deduped
        aliceFirst.publicId,
      ],
    })
    expect(pooledProjection.openingPlateCandidates).toEqual([
      claraArchived.publicId,
      bobUndated.publicId,
      aliceFirst.publicId,
    ])
    expect(pooledProjection.imagePriority.character.priorityPublicId).toBe(claraArchived.publicId)
    expect(pooledProjection.imagePriority.timeline.priorityPublicId).toBe(claraArchived.publicId)

    // Empty curated list (or all invalid/image-less) falls back to deterministic [autoPriorityPublicId].
    expect(
      resolveOpeningPlateCandidates({
        openingPlatePublicIds: [],
        activeCharacterSections: projection.activeCharacterSections,
        archivedCharacterSections: projection.archivedCharacterSections,
        timelineSections: projection.timelineSections,
        hasImage: id => Boolean(commissionsById.get(id)?.image),
        getDate: id => commissionsById.get(id)?.commissionDate ?? null,
      }),
    ).toEqual([aliceFirst.publicId])

    // Zero images across the whole catalog yields [] candidates and null priorityPublicId.
    const emptyImagesCandidates = resolveOpeningPlateCandidates({
      openingPlatePublicIds: [aliceFirst.publicId],
      activeCharacterSections: projection.activeCharacterSections,
      archivedCharacterSections: projection.archivedCharacterSections,
      timelineSections: projection.timelineSections,
      hasImage: () => false,
      getDate: () => null,
    })
    expect(emptyImagesCandidates).toEqual([])
  })

  it('resolves all 7 anchor formats including UUID rename fallback and timeline boundaries', () => {
    const { commissions, commissionsById, projection } = buildTestDataset()

    // 1. #<sectionId>
    expect(resolveListingAnchor(projection, commissionsById, 'character', '#clara')).toEqual({
      kind: 'section',
      sectionId: 'clara',
      elementId: 'clara',
      status: 'archived',
    })

    // 2. #title-<sectionId>
    expect(resolveListingAnchor(projection, commissionsById, 'character', '#title-alice')).toEqual({
      kind: 'section',
      sectionId: 'alice',
      elementId: 'title-alice',
      status: 'active',
    })

    // 3. #<sectionId>-<shortHash> (including >7 char disambiguated hash)
    expect(resolveListingAnchor(projection, commissionsById, 'character', '#clara-4444444a')).toEqual({
      kind: 'commission',
      publicId: commissions[3].publicId,
      sectionId: 'clara',
      elementId: 'clara-4444444a',
      legacyDateAnchorId: 'clara-20251201',
      characterStatus: 'archived',
    })

    // 4. #<sectionId>-commission-<uuid> with renamed character prefix fallback
    expect(
      resolveListingAnchor(
        projection,
        commissionsById,
        'character',
        `#old-clara-name-commission-${commissions[3].publicId}`,
      ),
    ).toEqual({
      kind: 'commission',
      publicId: commissions[3].publicId,
      sectionId: 'clara',
      elementId: 'clara-4444444a',
      legacyDateAnchorId: 'clara-20251201',
      characterStatus: 'archived',
    })

    // 5. #<sectionId>-YYYYMMDD hits the first same-day commission
    expect(resolveListingAnchor(projection, commissionsById, 'character', '#alice-20260310')).toEqual({
      kind: 'commission',
      publicId: commissions[0].publicId,
      sectionId: 'alice',
      elementId: 'alice-1111111',
      legacyDateAnchorId: 'alice-20260310',
      characterStatus: 'active',
    })

    // 6 & 7. #timeline-year-YYYY and #title-timeline-year-YYYY
    expect(resolveListingAnchor(projection, commissionsById, 'timeline', '#timeline-year-2026')).toEqual({
      kind: 'section',
      sectionId: 'timeline-year-2026',
      elementId: 'timeline-year-2026',
      status: undefined,
    })
    expect(resolveListingAnchor(projection, commissionsById, 'timeline', '#title-timeline-year-2025')).toEqual({
      kind: 'section',
      sectionId: 'timeline-year-2025',
      elementId: 'title-timeline-year-2025',
      status: undefined,
    })

    // Undated work resolves in character view, not in timeline view
    expect(resolveListingAnchor(projection, commissionsById, 'character', '#bob-3333333')?.kind).toBe('commission')
    expect(resolveListingAnchor(projection, commissionsById, 'timeline', '#bob-3333333')).toBeNull()

    // Malformed percent encoding does not throw
    expect(resolveListingAnchor(projection, commissionsById, 'character', '#%E0%A4%A')).toBeNull()
  })

  it('derives ListingResult visibility, archived counts, placeholder/divider flags, and nav availability', () => {
    const { commissions, projection } = buildTestDataset()

    // Idle character view (archived collapsed)
    const idleCollapsed = deriveListingResult({
      projection,
      viewMode: 'character',
      archivedVisible: false,
      hasActiveSearch: false,
      matchedPublicIds: null,
    })
    expect([...idleCollapsed.visibleSectionIds]).toEqual(['empty-char', 'alice', 'bob'])
    expect([...idleCollapsed.availableNavSectionIds]).toEqual(['empty-char', 'alice', 'bob', 'clara'])
    expect(idleCollapsed.showArchivedPlaceholder).toBe(true)
    expect(idleCollapsed.showArchivedDivider).toBe(false)
    expect(idleCollapsed.shouldAutoShowArchived).toBe(false)

    // Active search matching only archived work while archived is collapsed
    const archivedOnly = deriveListingResult({
      projection,
      viewMode: 'character',
      archivedVisible: false,
      hasActiveSearch: true,
      matchedPublicIds: new Set([commissions[3].publicId]),
    })
    expect(archivedOnly.visibleMatchedCount).toBe(0)
    expect(archivedOnly.hiddenArchivedMatchedCount).toBe(1)
    expect(archivedOnly.shouldAutoShowArchived).toBe(false)
    expect(archivedOnly.showArchivedPlaceholder).toBe(true)
    expect([...archivedOnly.availableNavSectionIds]).toEqual(['clara'])

    // Active search matching only active work hides archived placeholder
    const activeOnly = deriveListingResult({
      projection,
      viewMode: 'character',
      archivedVisible: false,
      hasActiveSearch: true,
      matchedPublicIds: new Set([commissions[0].publicId]),
    })
    expect(activeOnly.visibleMatchedCount).toBe(1)
    expect(activeOnly.hiddenArchivedMatchedCount).toBe(0)
    expect(activeOnly.showArchivedPlaceholder).toBe(false)

    // Active search matching both active and archived with archived expanded shows divider
    const bothExpanded = deriveListingResult({
      projection,
      viewMode: 'character',
      archivedVisible: true,
      hasActiveSearch: true,
      matchedPublicIds: new Set([commissions[0].publicId, commissions[3].publicId]),
    })
    expect(bothExpanded.showArchivedDivider).toBe(true)
    expect([...bothExpanded.visibleSectionIds]).toEqual(['alice', 'clara'])

    // Timeline search excludes undated works
    const timelineFiltered = deriveListingResult({
      projection,
      viewMode: 'timeline',
      archivedVisible: false,
      hasActiveSearch: true,
      matchedPublicIds: new Set([commissions[2].publicId, commissions[3].publicId]),
    })
    expect(timelineFiltered.visibleMatchedCount).toBe(1)
    expect([...timelineFiltered.visibleSectionIds]).toEqual(['timeline-year-2025'])
    expect(timelineFiltered.showArchivedPlaceholder).toBe(false)
    expect(timelineFiltered.showArchivedDivider).toBe(false)
  })

  it('validates HomeDisplayCatalog schema and exact version lock', () => {
    const { commissions, projection } = buildTestDataset()
    const validCatalog = {
      schemaVersion: HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
      catalogVersion: 'abc123def456',
      openingPlatePublicIds: [],
      openingPlatePublicId: null,
      commissions,
      projection,
    }

    expect(getHomeDisplayCatalogPath('abc123def456')).toBe('/catalog/home-display-catalog.abc123def456.json')
    expect(isValidHomeDisplayCatalog(validCatalog)).toBe(true)
    expect(isValidHomeDisplayCatalog(validCatalog, 'abc123def456')).toBe(true)
    expect(isValidHomeDisplayCatalog(validCatalog, 'different999')).toBe(false)
    expect(isValidHomeDisplayCatalog({ ...validCatalog, schemaVersion: 999 })).toBe(false)
    expect(isValidHomeDisplayCatalog(null)).toBe(false)

    // Corrupted commission nested fields
    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        commissions: [
          { ...commissions[0], links: null },
          ...commissions.slice(1),
        ],
      }),
    ).toBe(false)

    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        commissions: [
          { ...commissions[0], characterStatus: 'unknown' },
          ...commissions.slice(1),
        ],
      }),
    ).toBe(false)

    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        commissions: [
          {
            ...commissions[0],
            image: { ...SAMPLE_IMAGE, width: 0 },
          },
          ...commissions.slice(1),
        ],
      }),
    ).toBe(false)

    // Duplicate publicIds
    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        commissions: [
          commissions[0],
          commissions[0],
          ...commissions.slice(1),
        ],
      }),
    ).toBe(false)

    // Broken section -> commission referential integrity
    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          timelineSections: [
            {
              ...projection.timelineSections[0],
              commissionPublicIds: ['missing-public-id'],
              totalCommissions: 1,
            },
          ],
        },
      }),
    ).toBe(false)

    // Broken imagePriority referential integrity
    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          imagePriority: {
            ...projection.imagePriority,
            timeline: {
              priorityPublicId: 'nonexistent-priority-id',
              eagerPublicId: null,
            },
          },
        },
      }),
    ).toBe(false)

    // Invalid openingPlatePublicIds / mismatched legacy openingPlatePublicId / invalid openingPlateCandidates
    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        openingPlatePublicIds: [commissions[0].publicId],
        openingPlatePublicId: null,
      }),
    ).toBe(false)

    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        openingPlatePublicIds: ['missing-opening-id'],
        openingPlatePublicId: 'missing-opening-id',
      }),
    ).toBe(false)

    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          openingPlateCandidates: [commissions[0].publicId, commissions[0].publicId],
        },
      }),
    ).toBe(false)

    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          openingPlateCandidates: ['missing-candidate-id'],
        },
      }),
    ).toBe(false)

    // Empty character sections while commissions is non-empty (must never wipe SSR list)
    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          activeCharacterSections: [],
          archivedCharacterSections: [],
          archivedCharacterCount: 0,
        },
      }),
    ).toBe(false)

    // Character projection missing 1 commission
    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          activeCharacterSections: projection.activeCharacterSections.map(section =>
            section.sectionId === 'alice'
              ? {
                  ...section,
                  commissionPublicIds: [commissions[0].publicId],
                  totalCommissions: 1,
                }
              : section,
          ),
        },
      }),
    ).toBe(false)

    // Duplicate commission reference across character sections
    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          activeCharacterSections: projection.activeCharacterSections.map(section =>
            section.sectionId === 'bob'
              ? {
                  ...section,
                  commissionPublicIds: [commissions[2].publicId, commissions[0].publicId],
                  totalCommissions: 2,
                }
              : section,
          ),
        },
      }),
    ).toBe(false)

    // Character section status mismatch (archived commission placed in active section)
    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          activeCharacterSections: [
            ...projection.activeCharacterSections,
            {
              ...projection.archivedCharacterSections[0],
              status: 'active',
            },
          ],
          archivedCharacterSections: [],
          archivedCharacterCount: 0,
        },
      }),
    ).toBe(false)

    // Character sectionId mismatch (active commission placed under wrong character sectionId)
    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          activeCharacterSections: projection.activeCharacterSections.map((section) => {
            if (section.sectionId === 'alice') {
              return {
                ...section,
                commissionPublicIds: [commissions[0].publicId],
                totalCommissions: 1,
              }
            }
            if (section.sectionId === 'bob') {
              return {
                ...section,
                commissionPublicIds: [commissions[2].publicId, commissions[1].publicId],
                totalCommissions: 2,
              }
            }
            return section
          }),
        },
      }),
    ).toBe(false)

    // Timeline projection missing a dated commission
    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          timelineSections: [projection.timelineSections[0]],
        },
      }),
    ).toBe(false)

    // Timeline projection containing an undated commission
    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          timelineSections: [
            {
              ...projection.timelineSections[0],
              commissionPublicIds: [commissions[0].publicId, commissions[1].publicId, commissions[2].publicId],
              totalCommissions: 3,
            },
            projection.timelineSections[1],
          ],
        },
      }),
    ).toBe(false)

    // Timeline projection yearKey mismatch
    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          timelineSections: [
            {
              ...projection.timelineSections[0],
              commissionPublicIds: [commissions[0].publicId, commissions[1].publicId, commissions[3].publicId],
              totalCommissions: 3,
            },
          ],
        },
      }),
    ).toBe(false)

    // Projection count mismatches
    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          totalPublicCommissions: commissions.length - 1,
        },
      }),
    ).toBe(false)

    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          archivedCommissionCount: 0,
        },
      }),
    ).toBe(false)

    expect(
      isValidHomeDisplayCatalog({
        ...validCatalog,
        projection: {
          ...projection,
          totalDatedCommissions: 99,
        },
      }),
    ).toBe(false)
  })
})
