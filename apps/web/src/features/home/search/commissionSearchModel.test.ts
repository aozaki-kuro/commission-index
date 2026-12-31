import type {
  CommissionSearchEntrySource,
  SearchCharacterMetadata,
  SearchIndex,
} from './commissionSearchIndex'
import { resolveHomeSearchControls } from '@features/home/i18n/homeSearchControls'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import * as searchDomain from '@lib/search/index'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildSearchIndex, deriveSearchProjection } from './commissionSearchIndex'
import {
  computeSearchModel,
  createSearchUsageTracker,
  startSearchIndexFuseHydration,
} from './commissionSearchModel'

const PUBLIC_ID_ALPHA_2025 = '00000000-0000-4000-8000-000000000001'
const PUBLIC_ID_ALPHA_UNDATED = '00000000-0000-4000-8000-000000000002'
const PUBLIC_ID_BETA_ARCHIVED_2024 = '00000000-0000-4000-8000-000000000003'
const PUBLIC_ID_NAYUTA = '00000000-0000-4000-8000-000000000009'

const FIXTURE_ENTRIES: CommissionSearchEntrySource[] = [
  {
    id: 0,
    publicId: PUBLIC_ID_ALPHA_2025,
    sectionId: 'alpha',
    status: 'active',
    yearKey: '2025',
    searchText: 'alpha summer artist 2025',
    searchSuggest: 'Character\tAlpha\nKeyword\tSummer\nCreator\tArtist',
  },
  {
    id: 1,
    publicId: PUBLIC_ID_ALPHA_UNDATED,
    sectionId: 'alpha',
    status: 'active',
    yearKey: null,
    searchText: 'alpha sketch',
    searchSuggest: 'Character\tAlpha\nKeyword\tSketch',
  },
  {
    id: 2,
    publicId: PUBLIC_ID_BETA_ARCHIVED_2024,
    sectionId: 'beta',
    status: 'archived',
    yearKey: '2024',
    searchText: 'beta winter 2024',
    searchSuggest: 'Character\tBeta\nKeyword\tWinter',
  },
]

const controls = resolveHomeSearchControls('en')

function runModel(overrides: Partial<Parameters<typeof computeSearchModel>[0]> = {}) {
  return computeSearchModel({
    query: '',
    mode: 'character',
    panelState: { archivedVisible: false },
    externalEntries: FIXTURE_ENTRIES,
    indexStatus: 'ready',
    shouldWarmFuse: false,
    isSuggestionPanelDismissed: false,
    controls,
    suggestionAliasGroups: [],
    querySource: 'input',
    ...overrides,
  })
}

describe('pure commissionSearchIndex and commissionSearchModel', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('builds frozen, WeakMap-cached search entries with zero DOM queries', () => {
    const first = buildSearchIndex(FIXTURE_ENTRIES)
    expect(buildSearchIndex(FIXTURE_ENTRIES)).toBe(first)
    expect(Object.isFrozen(first.entries[0])).toBe(true)
    expect(first.activeEntryIds).toEqual(new Set([0, 1]))
    expect(first.archivedEntryIds).toEqual(new Set([2]))
    expect(first.datedEntryIds).toEqual(new Set([0, 2]))
    expect(first.entryByPublicId.get(PUBLIC_ID_BETA_ARCHIVED_2024)?.sectionId).toBe('beta')
  })

  it('projects character-view archived matches with explicit reveal (incl. masked names) and respects manual collapse', () => {
    const entries: CommissionSearchEntrySource[] = [
      ...FIXTURE_ENTRIES,
      {
        id: 3,
        publicId: PUBLIC_ID_NAYUTA,
        sectionId: 'n-yuta',
        status: 'archived',
        yearKey: '2024',
        searchText: 'n*yuta moonlit portrait',
        searchSuggest: 'Character\tN*yuta',
      },
    ]

    const partialArchived = runModel({ query: 'wint' })
    expect(partialArchived).toMatchObject({
      hasActiveSearch: true,
      visibleEntriesCount: 2,
      visibleMatchedCount: 0,
      hiddenArchivedMatchedCount: 1,
      shouldAutoShowArchived: false,
      shouldShowHiddenArchivedNotice: true,
    })
    expect(partialArchived.matchedPublicIds).toEqual(new Set([PUBLIC_ID_BETA_ARCHIVED_2024]))
    expect(partialArchived.visibleSectionIds).toEqual(new Set(['beta']))

    // Shared ?q= URL and masked archived query ("nayuta" -> "n*yuta") both require explicit reveal.
    expect(runModel({ query: 'wint', querySource: 'url_query' })).toMatchObject({ shouldAutoShowArchived: false, shouldShowHiddenArchivedNotice: true })
    expect(runModel({ query: 'nayuta', externalEntries: entries })).toMatchObject({ visibleMatchedCount: 0, hiddenArchivedMatchedCount: 1, shouldShowHiddenArchivedNotice: true })

    // Explicit expand makes archived matches visible; manual collapse returns to hidden notice.
    expect(runModel({
      query: 'nayuta',
      externalEntries: entries,
      panelState: { archivedVisible: true },
    }))
      .toMatchObject({ visibleMatchedCount: 1, hiddenArchivedMatchedCount: 0 })
    expect(runModel({
      query: 'Winter',
      panelState: { archivedVisible: true },
    }))
      .toMatchObject({ visibleEntriesCount: 3, visibleMatchedCount: 1, hiddenArchivedMatchedCount: 0 })
  })

  it('excludes undated entries in timeline mode and projects timeline-year-YYYY sections', () => {
    const idle = runModel({ mode: 'timeline', isSuggestionPanelDismissed: true })
    expect(idle).toMatchObject({
      hasActiveSearch: false,
      matchedPublicIds: null,
      visibleSectionIds: null,
      visibleEntriesCount: 2,
      visibleMatchedCount: 2,
    })

    const undated = runModel({ query: 'sketch', mode: 'timeline', isSuggestionPanelDismissed: true })
    expect(undated.visibleMatchedCount).toBe(0)
    expect(undated.matchedPublicIds).toEqual(new Set())

    const archivedDated = runModel({ query: 'winter', mode: 'timeline', isSuggestionPanelDismissed: true })
    expect(archivedDated.visibleMatchedCount).toBe(1)
    expect(archivedDated.hiddenArchivedMatchedCount).toBe(0)
    expect(archivedDated.visibleSectionIds).toEqual(new Set(['timeline-year-2024']))

    const projection = deriveSearchProjection({
      searchIndex: buildSearchIndex(FIXTURE_ENTRIES),
      matchedIds: new Set([0, 1, 2]),
      hasQuery: true,
      mode: 'timeline',
      archivedVisible: false,
    })
    expect(projection.matchedPublicIds).toEqual(new Set([PUBLIC_ID_ALPHA_2025, PUBLIC_ID_BETA_ARCHIVED_2024]))
    expect(projection.visibleSectionIds).toEqual(new Set(['timeline-year-2025', 'timeline-year-2024']))
  })

  it('returns non-destructive recoverable state when index is error or loading', () => {
    expect(runModel({
      query: 'summer',
      externalEntries: undefined,
      indexStatus: 'error',
      shouldWarmFuse: true,
    }))
      .toMatchObject({
        hasQuery: true,
        hasActiveSearch: false,
        matchedPublicIds: null,
        visibleSectionIds: null,
        hasIndexError: true,
        canRetryIndex: true,
        shouldHydrateFuse: false,
        shouldTrackSearchUsage: false,
      })
    expect(runModel({
      query: 'summer',
      externalEntries: undefined,
      indexStatus: 'loading',
      shouldWarmFuse: true,
    }))
      .toMatchObject({
        hasActiveSearch: false,
        matchedPublicIds: null,
        hasIndexError: false,
        canRetryIndex: false,
      })
  })

  it('keeps computeSearchModel pure, degrades Fuse-dependent queries safely on error, and cancels stale Fuse hydrations', async () => {
    const hydrateSpy = vi.spyOn(searchDomain, 'hydrateSearchIndexFuse')
    const trackSpy = vi.fn()
    const tracker = createSearchUsageTracker(trackSpy)

    const beforeFuse = runModel({
      query: 'summer',
      fuseStatus: 'idle',
      shouldWarmFuse: true,
      querySource: 'keyword',
    })
    expect(hydrateSpy).not.toHaveBeenCalled()
    expect(beforeFuse.shouldHydrateFuse).toBe(true)

    // Fuse failure caught cleanly; strict ASCII still filters while Fuse-dependent queries avoid fake 0 results.
    hydrateSpy.mockRejectedValueOnce(new Error('offline chunk 404'))
    const onError = vi.fn()
    expect(await startSearchIndexFuseHydration(beforeFuse.resolvedIndex, { onError }).promise).toBeNull()
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'offline chunk 404' }))

    expect(runModel({
      query: 'summer',
      searchIndex: beforeFuse.resolvedIndex,
      fuseStatus: 'error',
      shouldWarmFuse: true,
      querySource: 'keyword',
    }))
      .toMatchObject({
        visibleMatchedCount: 1,
        hasActiveSearch: true,
        hasFuseError: true,
        isDegradedFuseResult: false,
        canRetryFuse: true,
        shouldTrackSearchUsage: true,
      })

    for (const q of ['夏休み', '"alpha winter"', 're:zero']) {
      expect(runModel({
        query: q,
        searchIndex: beforeFuse.resolvedIndex,
        fuseStatus: 'error',
        shouldWarmFuse: true,
      }))
        .toMatchObject({
          hasFuseError: true,
          isDegradedFuseResult: true,
          hasActiveSearch: false,
          matchedPublicIds: null,
          shouldTrackSearchUsage: false,
        })
    }

    // Retry hydrates cleanly; cancel suppresses stale callback; analytics tracker fires once until reset.
    const hydratedIndex: SearchIndex = { ...beforeFuse.resolvedIndex, fuse: {} as NonNullable<SearchIndex['fuse']> }
    hydrateSpy.mockResolvedValueOnce(hydratedIndex as Awaited<ReturnType<typeof searchDomain.hydrateSearchIndexFuse>>)
    const onHydrated = vi.fn()
    expect(await startSearchIndexFuseHydration(beforeFuse.resolvedIndex, { onHydrated }).promise).toBe(hydratedIndex)
    expect(onHydrated).toHaveBeenCalledWith(hydratedIndex)

    type HydratedResult = Awaited<ReturnType<typeof searchDomain.hydrateSearchIndexFuse>>
    let resolveDeferred: ((v: HydratedResult) => void) | undefined
    hydrateSpy.mockImplementationOnce(() => new Promise<HydratedResult>((r) => {
      resolveDeferred = r
    }))
    const staleCb = vi.fn()
    const cancelled = startSearchIndexFuseHydration(beforeFuse.resolvedIndex, { onHydrated: staleCb })
    cancelled.cancel()
    resolveDeferred?.(hydratedIndex as HydratedResult)
    await cancelled.promise
    expect(staleCb).not.toHaveBeenCalled()

    const afterFuse = runModel({
      query: 'summer',
      searchIndex: hydratedIndex,
      fuseStatus: 'ready',
      shouldWarmFuse: true,
      querySource: 'keyword',
    })
    expect(tracker.trackIfEligible({ shouldTrack: afterFuse.shouldTrackSearchUsage, querySource: 'keyword' })).toBe(true)
    expect(tracker.trackIfEligible({ shouldTrack: afterFuse.shouldTrackSearchUsage, querySource: 'input' })).toBe(false)
    expect(trackSpy).toHaveBeenCalledExactlyOnceWith(ANALYTICS_EVENTS.searchUsed, { source: 'keyword' })
    tracker.reset()
    expect(tracker.hasTracked()).toBe(false)
  })

  it('produces strictly monolingual character suggestions with silent cross-language & kana-folded recall and zero relatedTerms', () => {
    const characters: SearchCharacterMetadata[] = [
      {
        id: 1,
        sectionId: 'hanabasami-kyo',
        name: 'Hanabasami Kyo',
        nameJa: '花鋏キョウ',
        nameZhTw: '花鋏鏡',
        searchAliases: ['キョウ', 'Kyo-chan'],
      },
      {
        id: 2,
        sectionId: 'kaede',
        name: '枫霜 Kaede',
        nameJa: '楓霜カエデ',
        nameZhTw: null,
        searchAliases: ['Kaede'],
      },
    ]
    const entries: CommissionSearchEntrySource[] = [
      {
        id: 0,
        publicId: PUBLIC_ID_ALPHA_2025,
        sectionId: 'hanabasami-kyo',
        characterId: 1,
        status: 'active',
        yearKey: '2025',
        searchText: 'hanabasami kyo 花鋏キョウ 花鋏鏡 キョウ kyo-chan summer',
        searchSuggest: 'Keyword\tSummer',
      },
      {
        id: 1,
        publicId: PUBLIC_ID_ALPHA_UNDATED,
        sectionId: 'hanabasami-kyo',
        characterId: 1,
        status: 'active',
        yearKey: null,
        searchText: 'hanabasami kyo 花鋏キョウ 花鋏鏡 キョウ kyo-chan sketch',
        searchSuggest: 'Keyword\tSketch',
      },
      {
        id: 2,
        publicId: PUBLIC_ID_BETA_ARCHIVED_2024,
        sectionId: 'kaede',
        characterId: 2,
        status: 'active',
        yearKey: '2024',
        searchText: '枫霜 kaede 楓霜カエデ kimono',
        searchSuggest: 'Keyword\tKimono',
      },
    ]

    // English locale: typing Japanese `花鋏` or hiragana `きょう` filters live and suggests ONLY `Hanabasami Kyo` (zero dual-language hints).
    const enKanji = runModel({
      query: '花鋏',
      locale: 'en',
      externalEntries: entries,
      externalCharacters: characters,
      controls: resolveHomeSearchControls('en'),
    })
    expect(enKanji.visibleMatchedCount).toBe(2)
    expect(enKanji.suggestionViewModels).toEqual([
      {
        term: 'Hanabasami Kyo',
        matchCountLabel: '2 works',
        sourcesLabel: 'character',
        relatedTerms: [],
      },
    ])

    const enHiragana = runModel({
      query: 'きょう',
      locale: 'en',
      externalEntries: entries,
      externalCharacters: characters,
      controls: resolveHomeSearchControls('en'),
    })
    expect(enHiragana.visibleMatchedCount).toBe(2)
    expect(enHiragana.suggestionViewModels.map(v => v.term)).toEqual(['Hanabasami Kyo'])
    expect(enHiragana.suggestionViewModels[0]?.relatedTerms).toEqual([])

    // Japanese locale: typing English `hanaba` suggests ONLY `花鋏キョウ` (at most 1 row even when alias also matches).
    const jaFromEn = runModel({
      query: 'kyo',
      locale: 'ja',
      externalEntries: entries,
      externalCharacters: characters,
      controls: resolveHomeSearchControls('ja'),
    })
    expect(jaFromEn.suggestionViewModels).toEqual([
      {
        term: '花鋏キョウ',
        matchCountLabel: '2点',
        sourcesLabel: 'キャラクター',
        relatedTerms: [],
      },
    ])

    // Traditional Chinese locale: typing hiragana `かえで` matches `楓霜カエデ` silently and suggests ONLY English fallback `枫霜 Kaede` with lang="en" (NEVER `ja`).
    const zhTwFallback = runModel({
      query: 'かえで',
      locale: 'zh-tw',
      externalEntries: entries,
      externalCharacters: characters,
      controls: resolveHomeSearchControls('zh-tw'),
    })
    expect(zhTwFallback.visibleMatchedCount).toBe(1)
    expect(zhTwFallback.suggestionViewModels).toEqual([
      {
        term: '枫霜 Kaede',
        lang: 'en',
        matchCountLabel: '1 件作品',
        sourcesLabel: '角色',
        relatedTerms: [],
      },
    ])

    // Excluding character via Japanese name suppresses its suggestion even on English locale.
    const excluded = runModel({
      query: '!花鋏キョウ hanaba',
      locale: 'en',
      externalEntries: entries,
      externalCharacters: characters,
      controls: resolveHomeSearchControls('en'),
    })
    expect(excluded.suggestionViewModels).toEqual([])
  })

  it('suppresses raw Character suggestions on untrusted legacy payloads, aggregates duplicate localized names, avoids premature 48-item truncation, and preserves Creator/Keyword relatedTerms', () => {
    // 1. Untrusted legacy payload (no characters metadata): raw Character tokens (e.g. Japanese alias) must NOT leak,
    //    while Creator/Keyword suggestions keep working and mixed Character+Keyword suppresses relatedTerms.
    const legacyEntries: CommissionSearchEntrySource[] = [
      {
        id: 0,
        publicId: PUBLIC_ID_ALPHA_2025,
        sectionId: 'hanabasami-kyo',
        status: 'active',
        yearKey: '2025',
        searchText: '花鋏キョウ sakura summer artist',
        searchSuggest: 'Character\t花鋏キョウ\nCharacter\tSakura\nKeyword\tSummer\nCreator\tArtist',
      },
      {
        id: 1,
        publicId: PUBLIC_ID_ALPHA_UNDATED,
        sectionId: 'other',
        status: 'active',
        yearKey: null,
        searchText: 'other sakura summer artist',
        searchSuggest: 'Keyword\tSakura\nKeyword\tSummer\nCreator\tArtist',
      },
    ]
    const aliasGroups = [
      {
        term: 'Sakura',
        aliases: ['Cherry Blossom'],
      },
      {
        term: 'Summer',
        aliases: ['夏'],
      },
      {
        term: 'Artist',
        aliases: ['あーてぃすと'],
      },
    ]

    const legacyRawAlias = runModel({
      query: '花鋏',
      locale: 'en',
      externalEntries: legacyEntries,
      suggestionAliasGroups: aliasGroups,
    })
    expect(legacyRawAlias.suggestionViewModels).toEqual([])

    const legacyMixed = runModel({
      query: 'sakura',
      locale: 'en',
      externalEntries: legacyEntries,
      suggestionAliasGroups: aliasGroups,
    })
    expect(legacyMixed.suggestionViewModels).toEqual([
      {
        term: 'Sakura',
        matchCountLabel: '2 works',
        sourcesLabel: 'tag',
        relatedTerms: [],
      },
    ])

    const creatorOnly = runModel({
      query: 'artist',
      locale: 'en',
      externalEntries: legacyEntries,
      suggestionAliasGroups: aliasGroups,
    })
    expect(creatorOnly.suggestionViewModels).toEqual([
      {
        term: 'Artist',
        matchCountLabel: '2 works',
        sourcesLabel: 'artist',
        relatedTerms: ['あーてぃすと'],
      },
    ])

    const keywordOnly = runModel({
      query: 'summer',
      locale: 'en',
      externalEntries: legacyEntries,
      suggestionAliasGroups: aliasGroups,
    })
    expect(keywordOnly.suggestionViewModels).toEqual([
      {
        term: 'Summer',
        matchCountLabel: '2 works',
        sourcesLabel: 'tag',
        relatedTerms: ['夏'],
      },
    ])

    // 2. Duplicate localized names (`Alice A` and `Alice B` both localized as `アリス` in `ja`):
    //    aggregated entry count must equal 2 (matching clicking `アリス`).
    const dupCharacters: SearchCharacterMetadata[] = [
      {
        id: 10,
        sectionId: 'alice-a',
        name: 'Alice A',
        nameJa: 'アリス',
        nameZhTw: null,
        searchAliases: [],
      },
      {
        id: 11,
        sectionId: 'alice-b',
        name: 'Alice B',
        nameJa: 'アリス',
        nameZhTw: null,
        searchAliases: [],
      },
    ]
    const dupEntries: CommissionSearchEntrySource[] = [
      {
        id: 0,
        publicId: PUBLIC_ID_ALPHA_2025,
        sectionId: 'alice-a',
        characterId: 10,
        status: 'active',
        yearKey: '2025',
        searchText: 'alice a アリス',
        searchSuggest: '',
      },
      {
        id: 1,
        publicId: PUBLIC_ID_ALPHA_UNDATED,
        sectionId: 'alice-b',
        characterId: 11,
        status: 'active',
        yearKey: null,
        searchText: 'alice b アリス',
        searchSuggest: '',
      },
    ]
    const dupJa = runModel({
      query: 'アリス',
      locale: 'ja',
      externalEntries: dupEntries,
      externalCharacters: dupCharacters,
      controls: resolveHomeSearchControls('ja'),
    })
    expect(dupJa.visibleMatchedCount).toBe(2)
    expect(dupJa.suggestionViewModels).toEqual([
      {
        term: 'アリス',
        matchCountLabel: '2点',
        sourcesLabel: 'キャラクター',
        relatedTerms: [],
      },
    ])

    // 3. One character with 60 matching aliases (`al-01`..`al-60`) must NEVER crowd out `Alvin` or `album`.
    const manyAliases = Array.from({ length: 60 }, (_, idx) => `al${String(idx + 1).padStart(2, '0')}`)
    const crowdCharacters: SearchCharacterMetadata[] = [
      {
        id: 20,
        sectionId: 'alice',
        name: 'Alice',
        nameJa: null,
        nameZhTw: null,
        searchAliases: manyAliases,
      },
      {
        id: 21,
        sectionId: 'alvin',
        name: 'Alvin',
        nameJa: null,
        nameZhTw: null,
        searchAliases: [],
      },
    ]
    const crowdEntries: CommissionSearchEntrySource[] = [
      {
        id: 0,
        publicId: PUBLIC_ID_ALPHA_2025,
        sectionId: 'alice',
        characterId: 20,
        status: 'active',
        yearKey: '2025',
        searchText: `alice ${manyAliases.join(' ')}`,
        searchSuggest: '',
      },
      {
        id: 1,
        publicId: PUBLIC_ID_ALPHA_UNDATED,
        sectionId: 'alice',
        characterId: 20,
        status: 'active',
        yearKey: null,
        searchText: `alice ${manyAliases.join(' ')}`,
        searchSuggest: '',
      },
      {
        id: 2,
        publicId: PUBLIC_ID_BETA_ARCHIVED_2024,
        sectionId: 'alvin',
        characterId: 21,
        status: 'active',
        yearKey: '2024',
        searchText: 'alvin album',
        searchSuggest: 'Keyword\talbum',
      },
    ]
    const notCrowded = runModel({
      query: 'al',
      locale: 'en',
      externalEntries: crowdEntries,
      externalCharacters: crowdCharacters,
      controls: resolveHomeSearchControls('en'),
    })
    expect(notCrowded.suggestionViewModels.map(v => v.term)).toEqual(['Alice', 'album', 'Alvin'])
  })
})
