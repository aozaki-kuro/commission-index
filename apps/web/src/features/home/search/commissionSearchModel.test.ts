import type { CommissionSearchEntrySource } from './commissionSearchIndex'
import { resolveHomeSearchControls } from '@features/home/i18n/homeSearchControls'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import * as searchDomain from '@lib/search/index'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildSearchIndex, deriveSearchProjection, withHydratedSearchFuse } from './commissionSearchIndex'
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
    expect(exactArchived.shouldAutoShowArchived).toBe(true)

    // Passing recorded autoShownArchivedQuery suppresses duplicate auto-reveal purely.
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

    // Shared ?q= URL still auto-reveals a different query.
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
    expect(urlArchived.shouldAutoShowArchived).toBe(true)

    // Once archived is expanded, archived entries count as visible (not hidden).
    const expandedArchived = computeSearchModel({
      query: 'Winter',
      mode: 'character',
      panelState: { archivedVisible: true },
      externalEntries: FIXTURE_ENTRIES,
      indexStatus: 'ready',
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(expandedArchived.visibleEntriesCount).toBe(3)
    expect(expandedArchived.visibleMatchedCount).toBe(1)
    expect(expandedArchived.hiddenArchivedMatchedCount).toBe(0)
    expect(expandedArchived.shouldResetAutoShownArchived).toBe(true)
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

    // When Fuse is in error state, strict search still works and exposes recoverable retry flag.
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
    expect(degradedModel.hasFuseError).toBe(true)
    expect(degradedModel.canRetryFuse).toBe(true)
    expect(degradedModel.shouldHydrateFuse).toBe(false)
    expect(degradedModel.shouldTrackSearchUsage).toBe(true)

    // Explicit retry succeeds and hydrates Fuse cleanly.
    const fakeFuse = {} as NonNullable<ReturnType<typeof buildSearchIndex>['fuse']>
    const hydratedIndex = withHydratedSearchFuse(beforeFuse.resolvedIndex, fakeFuse)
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
