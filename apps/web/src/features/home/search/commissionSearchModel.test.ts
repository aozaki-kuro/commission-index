import type { CommissionSearchEntrySource, SearchIndex } from './commissionSearchIndex'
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
})
