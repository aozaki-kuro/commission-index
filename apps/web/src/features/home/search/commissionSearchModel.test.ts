import type { CommissionSearchEntrySource, SearchIndex } from './commissionSearchIndex'
import { resolveHomeSearchControls } from '@features/home/i18n/homeSearchControls'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import * as searchDomain from '@lib/search/index'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildSearchIndex, deriveSearchProjection } from './commissionSearchIndex'
import {
  computeSearchModel,
  createSearchUsageTracker,
  normalizeAutoShownArchivedQuery,
  startSearchIndexFuseHydration,
} from './commissionSearchModel'

const PUBLIC_ID_ALPHA_2025 = '00000000-0000-4000-8000-000000000001'
const PUBLIC_ID_ALPHA_UNDATED = '00000000-0000-4000-8000-000000000002'
const PUBLIC_ID_BETA_ARCHIVED_2024 = '00000000-0000-4000-8000-000000000003'

const FIXTURE_ENTRIES: CommissionSearchEntrySource[] = [
  {
    id: 0,
    publicId: PUBLIC_ID_ALPHA_2025,
    domKey: `alpha::${PUBLIC_ID_ALPHA_2025}`,
    sectionId: 'alpha',
    status: 'active',
    yearKey: '2025',
    searchText: 'alpha summer artist 2025',
    searchSuggest: 'Character\tAlpha\nKeyword\tSummer\nCreator\tArtist',
  },
  {
    id: 1,
    publicId: PUBLIC_ID_ALPHA_UNDATED,
    domKey: `alpha::${PUBLIC_ID_ALPHA_UNDATED}`,
    sectionId: 'alpha',
    status: 'active',
    yearKey: null,
    searchText: 'alpha sketch',
    searchSuggest: 'Character\tAlpha\nKeyword\tSketch',
  },
  {
    id: 2,
    publicId: PUBLIC_ID_BETA_ARCHIVED_2024,
    domKey: `beta::${PUBLIC_ID_BETA_ARCHIVED_2024}`,
    sectionId: 'beta',
    status: 'archived',
    yearKey: '2024',
    searchText: 'beta winter 2024',
    searchSuggest: 'Character\tBeta\nKeyword\tWinter',
  },
]

const controls = resolveHomeSearchControls('en')

describe('pure commissionSearchIndex and commissionSearchModel', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('builds frozen, WeakMap-cached search entries with zero DOM queries and zero mutation', () => {
    const first = buildSearchIndex(FIXTURE_ENTRIES)
    const second = buildSearchIndex(FIXTURE_ENTRIES)

    expect(second).toBe(first)
    expect(second.entries).toBe(first.entries)
    expect(first.entries).toHaveLength(3)
    expect(Object.isFrozen(first.entries[0])).toBe(true)
    expect(first.activeEntryIds).toEqual(new Set([0, 1]))
    expect(first.archivedEntryIds).toEqual(new Set([2]))
    expect(first.datedEntryIds).toEqual(new Set([0, 2]))
    expect(first.entryByPublicId.get(PUBLIC_ID_BETA_ARCHIVED_2024)?.sectionId).toBe('beta')
    expect('element' in first.entries[0]).toBe(false)
  })

  it('computes pure character-view visibility, matchedPublicIds, visibleSectionIds, and auto-show archived without DOM', () => {
    const partialArchived = computeSearchModel({
      query: 'wint',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: FIXTURE_ENTRIES,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })

    expect(partialArchived.hasActiveSearch).toBe(true)
    expect(partialArchived.visibleEntriesCount).toBe(2)
    expect(partialArchived.visibleMatchedCount).toBe(0)
    expect(partialArchived.hiddenArchivedMatchedCount).toBe(1)
    expect(partialArchived.matchedPublicIds).toEqual(new Set([PUBLIC_ID_BETA_ARCHIVED_2024]))
    expect(partialArchived.visibleSectionIds).toEqual(new Set(['beta']))
    expect(partialArchived.shouldAutoShowArchived).toBe(false)
    expect(partialArchived.shouldShowHiddenArchivedNotice).toBe(true)

    const exactArchived = computeSearchModel({
      query: 'Winter',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: FIXTURE_ENTRIES,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(exactArchived.hiddenArchivedMatchedCount).toBe(1)
    expect(exactArchived.shouldAutoShowArchived).toBe(false)
    expect(exactArchived.shouldShowHiddenArchivedNotice).toBe(true)

    // Passing recorded autoShownArchivedQuery keeps auto-reveal disabled.
    const afterManualCollapse = computeSearchModel({
      query: 'Winter',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: FIXTURE_ENTRIES,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      autoShownArchivedQuery: normalizeAutoShownArchivedQuery('Winter'),
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(afterManualCollapse.shouldAutoShowArchived).toBe(false)

    // Shared ?q= URL also requires explicit user reveal instead of implicit auto-expand.
    const urlArchived = computeSearchModel({
      query: 'wint',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: FIXTURE_ENTRIES,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      autoShownArchivedQuery: normalizeAutoShownArchivedQuery('Winter'),
      controls,
      suggestionAliasGroups: [],
      querySource: 'url_query',
    })
    expect(urlArchived.shouldAutoShowArchived).toBe(false)
    expect(urlArchived.shouldShowHiddenArchivedNotice).toBe(true)

    // Once archived is expanded, archived entries count as visible (not hidden).
    // Crucially, autoShownArchivedQuery MUST NOT be reset just because visibleMatchedCount > 0,
    // so manually collapsing archived for the same query ("nayuta" / "Winter") stays collapsed.
    let recordedAutoShown: string | null = normalizeAutoShownArchivedQuery('Winter')
    const expandedArchived = computeSearchModel({
      query: 'Winter',
      mode: 'character',
      panelState: { archivedVisible: true },
      externalEntries: FIXTURE_ENTRIES,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      autoShownArchivedQuery: recordedAutoShown,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(expandedArchived.visibleEntriesCount).toBe(3)
    expect(expandedArchived.visibleMatchedCount).toBe(1)
    expect(expandedArchived.hiddenArchivedMatchedCount).toBe(0)
    expect(expandedArchived.shouldResetAutoShownArchived).toBe(false)

    // User manually collapses archived while still searching the exact same query: must stay collapsed!
    if (expandedArchived.shouldResetAutoShownArchived) {
      recordedAutoShown = null
    }
    const afterManualCollapsePostExpand = computeSearchModel({
      query: 'Winter',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: FIXTURE_ENTRIES,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      autoShownArchivedQuery: recordedAutoShown,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(afterManualCollapsePostExpand.shouldAutoShowArchived).toBe(false)
    expect(afterManualCollapsePostExpand.shouldResetAutoShownArchived).toBe(false)

    // Changing to a different query or clearing resets the guard cleanly.
    const changedQuery = computeSearchModel({
      query: 'Summer',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: FIXTURE_ENTRIES,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      autoShownArchivedQuery: recordedAutoShown,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(changedQuery.shouldResetAutoShownArchived).toBe(true)

    const clearedQuery = computeSearchModel({
      query: '',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: FIXTURE_ENTRIES,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      autoShownArchivedQuery: recordedAutoShown,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(clearedQuery.shouldResetAutoShownArchived).toBe(true)
  })

  it('keeps archived collapsed after manual collapse following nayuta auto-expand (P1-6)', () => {
    const nayutaPublicId = '00000000-0000-4000-8000-000000000009'
    const entries: CommissionSearchEntrySource[] = [
      ...FIXTURE_ENTRIES,
      {
        id: 3,
        publicId: nayutaPublicId,
        domKey: `n-yuta::${nayutaPublicId}`,
        sectionId: 'n-yuta',
        status: 'archived',
        yearKey: '2024',
        searchText: 'n*yuta moonlit portrait',
        searchSuggest: 'Character\tN*yuta\nKeyword\tMoonlit',
      },
    ]

    let autoShownArchivedQuery: string | null = null

    // Step 1: Searching "nayuta" matches archived masked character "N*yuta" and surfaces explicit reveal notice without implicit auto-expand.
    const step1 = computeSearchModel({
      query: 'nayuta',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: entries,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      autoShownArchivedQuery,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(step1.visibleMatchedCount).toBe(0)
    expect(step1.hiddenArchivedMatchedCount).toBe(1)
    expect(step1.shouldShowHiddenArchivedNotice).toBe(true)
    expect(step1.shouldAutoShowArchived).toBe(false)
    autoShownArchivedQuery = normalizeAutoShownArchivedQuery('nayuta')

    // Step 2: Archived expands -> visibleMatchedCount becomes 1, but guard MUST NOT be reset.
    const step2 = computeSearchModel({
      query: 'nayuta',
      mode: 'character',
      panelState: { archivedVisible: true },
      externalEntries: entries,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      autoShownArchivedQuery,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(step2.visibleMatchedCount).toBe(1)
    expect(step2.hiddenArchivedMatchedCount).toBe(0)
    expect(step2.shouldResetAutoShownArchived).toBe(false)
    if (step2.shouldResetAutoShownArchived) {
      autoShownArchivedQuery = null
    }

    // Step 3: User manually collapses archived while query is still "nayuta" -> must stay collapsed.
    const step3 = computeSearchModel({
      query: 'nayuta',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: entries,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      autoShownArchivedQuery,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(step3.visibleMatchedCount).toBe(0)
    expect(step3.hiddenArchivedMatchedCount).toBe(1)
    expect(step3.shouldAutoShowArchived).toBe(false)
    expect(step3.shouldResetAutoShownArchived).toBe(false)
  })

  it('excludes undated entries in timeline mode and projects timeline-year-YYYY visibleSectionIds', () => {
    const idleTimeline = computeSearchModel({
      query: '',
      mode: 'timeline',
      panelState: { archivedVisible: false },
      externalEntries: FIXTURE_ENTRIES,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: true,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(idleTimeline.hasActiveSearch).toBe(false)
    expect(idleTimeline.matchedPublicIds).toBeNull()
    expect(idleTimeline.visibleSectionIds).toBeNull()
    expect(idleTimeline.visibleEntriesCount).toBe(2) // only dated entries (2025 + 2024)
    expect(idleTimeline.visibleMatchedCount).toBe(2)

    // Undated "sketch" entry does not appear in timeline projection.
    const undatedOnlyQuery = computeSearchModel({
      query: 'sketch',
      mode: 'timeline',
      panelState: { archivedVisible: false },
      externalEntries: FIXTURE_ENTRIES,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: true,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(undatedOnlyQuery.visibleMatchedCount).toBe(0)
    expect(undatedOnlyQuery.matchedPublicIds).toEqual(new Set())
    expect(undatedOnlyQuery.visibleSectionIds).toEqual(new Set())
    expect(undatedOnlyQuery.hiddenArchivedMatchedCount).toBe(0)

    // Archived dated entry IS visible in timeline mode under timeline-year-2024.
    const archivedInTimeline = computeSearchModel({
      query: 'winter',
      mode: 'timeline',
      panelState: { archivedVisible: false },
      externalEntries: FIXTURE_ENTRIES,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: true,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(archivedInTimeline.visibleMatchedCount).toBe(1)
    expect(archivedInTimeline.hiddenArchivedMatchedCount).toBe(0)
    expect(archivedInTimeline.matchedPublicIds).toEqual(new Set([PUBLIC_ID_BETA_ARCHIVED_2024]))
    expect(archivedInTimeline.visibleSectionIds).toEqual(new Set(['timeline-year-2024']))
    expect(archivedInTimeline.shouldAutoShowArchived).toBe(false)

    // Direct projection helper check for both dated entries matching.
    const index = buildSearchIndex(FIXTURE_ENTRIES)
    const projection = deriveSearchProjection({
      searchIndex: index,
      matchedIds: new Set([0, 1, 2]),
      hasQuery: true,
      mode: 'timeline',
      archivedVisible: false,
    })
    expect(projection.matchedPublicIds).toEqual(new Set([PUBLIC_ID_ALPHA_2025, PUBLIC_ID_BETA_ARCHIVED_2024]))
    expect(projection.visibleSectionIds).toEqual(new Set(['timeline-year-2025', 'timeline-year-2024']))
  })

  it('returns a non-destructive recoverable error state when index fails or is loading (never false 0 results)', () => {
    const errorModel = computeSearchModel({
      query: 'summer',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: undefined,
      indexStatus: 'error',
      shouldWarmFuse: true,
      isSuggestionPanelDismissed: false,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })

    expect(errorModel.hasQuery).toBe(true)
    expect(errorModel.hasActiveSearch).toBe(false)
    expect(errorModel.matchedPublicIds).toBeNull()
    expect(errorModel.visibleSectionIds).toBeNull()
    expect(errorModel.hasIndexError).toBe(true)
    expect(errorModel.canRetryIndex).toBe(true)
    expect(errorModel.shouldHydrateFuse).toBe(false)
    expect(errorModel.shouldTrackSearchUsage).toBe(false)
    expect(errorModel.shouldAutoShowArchived).toBe(false)
    expect(errorModel.visibleStatusMessage).toBe('')

    const loadingModel = computeSearchModel({
      query: 'summer',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: undefined,
      indexStatus: 'loading',
      shouldWarmFuse: true,
      isSuggestionPanelDismissed: false,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(loadingModel.hasActiveSearch).toBe(false)
    expect(loadingModel.matchedPublicIds).toBeNull()
    expect(loadingModel.hasIndexError).toBe(false)
    expect(loadingModel.canRetryIndex).toBe(false)
  })

  it('keeps computeSearchModel side-effect-free and delegates Fuse hydration and analytics to explicit helpers', async () => {
    const hydrateSpy = vi.spyOn(searchDomain, 'hydrateSearchIndexFuse')
    const trackSpy = vi.fn()
    const tracker = createSearchUsageTracker(trackSpy)

    const beforeFuse = computeSearchModel({
      query: 'summer',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: FIXTURE_ENTRIES,
      indexStatus: 'ready',
      fuseStatus: 'idle',
      shouldWarmFuse: true,
      isSuggestionPanelDismissed: false,
      controls,
      suggestionAliasGroups: [],
      querySource: 'keyword',
    })

    // Pure model never starts Fuse or fires analytics on its own.
    expect(hydrateSpy).not.toHaveBeenCalled()
    expect(trackSpy).not.toHaveBeenCalled()
    expect(beforeFuse.shouldHydrateFuse).toBe(true)
    expect(beforeFuse.shouldTrackSearchUsage).toBe(false)

    // Explicit Fuse hydration failure is caught cleanly without unhandled rejection.
    hydrateSpy.mockRejectedValueOnce(new Error('offline chunk 404'))
    const onError = vi.fn()
    const onHydrated = vi.fn()
    const failedHandle = startSearchIndexFuseHydration(beforeFuse.resolvedIndex, { onHydrated, onError })
    expect(await failedHandle.promise).toBeNull()
    expect(onHydrated).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'offline chunk 404' }))

    // When Fuse is in error state, strict ASCII search still works without degraded 0-result state.
    const degradedModel = computeSearchModel({
      query: 'summer',
      mode: 'character',
      panelState: { archivedVisible: false },
      searchIndex: beforeFuse.resolvedIndex,
      indexStatus: 'ready',
      fuseStatus: 'error',
      shouldWarmFuse: true,
      isSuggestionPanelDismissed: false,
      controls,
      suggestionAliasGroups: [],
      querySource: 'keyword',
    })
    expect(degradedModel.visibleMatchedCount).toBe(1)
    expect(degradedModel.hasActiveSearch).toBe(true)
    expect(degradedModel.hasFuseError).toBe(true)
    expect(degradedModel.isDegradedFuseResult).toBe(false)
    expect(degradedModel.canRetryFuse).toBe(true)
    expect(degradedModel.shouldHydrateFuse).toBe(false)
    expect(degradedModel.shouldTrackSearchUsage).toBe(true)

    // When a Fuse-dependent query (CJK/quoted/punctuated) returns 0 strict matches under fuseStatus='error',
    // never publish a fake 0-result filter: keep showing the current list and expose retryable degraded state.
    for (const fuseDependentQuery of ['夏休み', '"alpha winter"', 're:zero']) {
      const degradedFuseFallback = computeSearchModel({
        query: fuseDependentQuery,
        mode: 'character',
        panelState: { archivedVisible: false },
        searchIndex: beforeFuse.resolvedIndex,
        indexStatus: 'ready',
        fuseStatus: 'error',
        shouldWarmFuse: true,
        isSuggestionPanelDismissed: false,
        controls,
        suggestionAliasGroups: [],
        querySource: 'input',
      })
      expect(degradedFuseFallback.hasQuery).toBe(true)
      expect(degradedFuseFallback.hasFuseError).toBe(true)
      expect(degradedFuseFallback.isDegradedFuseResult).toBe(true)
      expect(degradedFuseFallback.canRetryFuse).toBe(true)
      expect(degradedFuseFallback.hasActiveSearch).toBe(false)
      expect(degradedFuseFallback.matchedPublicIds).toBeNull()
      expect(degradedFuseFallback.visibleSectionIds).toBeNull()
      expect(degradedFuseFallback.visibleStatusMessage).toBe('')
      expect(degradedFuseFallback.shouldTrackSearchUsage).toBe(false)
    }

    // Explicit retry succeeds and hydrates Fuse cleanly.
    const fakeFuse = {} as NonNullable<ReturnType<typeof buildSearchIndex>['fuse']>
    const hydratedIndex: SearchIndex = { ...beforeFuse.resolvedIndex, fuse: fakeFuse }
    hydrateSpy.mockResolvedValueOnce(hydratedIndex as Awaited<ReturnType<typeof searchDomain.hydrateSearchIndexFuse>>)

    const onRetryHydrated = vi.fn()
    const retryHandle = startSearchIndexFuseHydration(beforeFuse.resolvedIndex, { onHydrated: onRetryHydrated })
    expect(await retryHandle.promise).toBe(hydratedIndex)
    expect(onRetryHydrated).toHaveBeenCalledWith(hydratedIndex)

    // Cancelled hydration suppresses stale callbacks.
    type HydratedResult = Awaited<ReturnType<typeof searchDomain.hydrateSearchIndexFuse>>
    let resolveDeferred: ((value: HydratedResult) => void) | undefined
    hydrateSpy.mockImplementationOnce(() => new Promise<HydratedResult>((resolve) => {
      resolveDeferred = resolve
    }))
    const staleCallback = vi.fn()
    const cancelledHandle = startSearchIndexFuseHydration(beforeFuse.resolvedIndex, { onHydrated: staleCallback })
    cancelledHandle.cancel()
    resolveDeferred?.(hydratedIndex as HydratedResult)
    await cancelledHandle.promise
    expect(staleCallback).not.toHaveBeenCalled()

    // Analytics tracker fires once per instance and resets cleanly.
    const afterFuse = computeSearchModel({
      query: 'summer',
      mode: 'character',
      panelState: { archivedVisible: false },
      searchIndex: hydratedIndex,
      indexStatus: 'ready',
      fuseStatus: 'ready',
      shouldWarmFuse: true,
      isSuggestionPanelDismissed: false,
      controls,
      suggestionAliasGroups: [],
      querySource: 'keyword',
    })
    expect(afterFuse.shouldHydrateFuse).toBe(false)
    expect(afterFuse.shouldTrackSearchUsage).toBe(true)
    expect(tracker.trackIfEligible({ shouldTrack: afterFuse.shouldTrackSearchUsage, querySource: 'keyword' })).toBe(true)
    expect(tracker.trackIfEligible({ shouldTrack: afterFuse.shouldTrackSearchUsage, querySource: 'input' })).toBe(false)
    expect(trackSpy).toHaveBeenCalledTimes(1)
    expect(trackSpy).toHaveBeenCalledWith(ANALYTICS_EVENTS.searchUsed, { source: 'keyword' })

    tracker.reset()
    expect(tracker.hasTracked()).toBe(false)
  })
})
