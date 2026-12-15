import type { SuggestionViewModel } from '@features/home/search/commissionSearchDropdownRenderer'
import type {
  CommissionSearchEntrySource,
  SearchIndex,
  SearchSuggestionAliasGroup,
} from '@features/home/search/commissionSearchIndex'
import type { PanelLoadedState } from '@features/home/search/commissionSearchPanelState'
import type { CommissionViewMode } from '@features/home/search/commissionViewMode'
import type { SuggestionSource, SuggestionTokenOperator } from '@lib/search/index'
import {
  buildSearchIndex,
  createEmptySearchIndex,
  getDisplayMetrics,
} from '@features/home/search/commissionSearchIndex'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import { trackRybbitEvent } from '@lib/analytics/track'
import {
  buildRelatedSuggestionTermsMap,
  filterSuggestions,
  getMatchedEntryIds,
  hydrateSearchIndexFuse,
  isExactSuggestionMatch,
  normalizeQuery,
  parseSuggestionInputState,
  resolveSuggestionContextMatchedIds,
} from '@lib/search/index'

// ==================== URL query snapshot ====================

const SEARCH_QUERY_LOCATION_CHANGE_EVENT = 'home:search-query-location-change'

export function getUrlQuerySnapshot() {
  if (typeof window === 'undefined')
    return ''
  return new URLSearchParams(window.location.search).get('q') ?? ''
}

export function dispatchSearchQueryLocationChange() {
  if (typeof window === 'undefined')
    return
  window.dispatchEvent(new Event(SEARCH_QUERY_LOCATION_CHANGE_EVENT))
}

export function subscribeToUrlQuerySnapshot(onStoreChange: () => void) {
  if (typeof window === 'undefined')
    return () => {}

  window.addEventListener('popstate', onStoreChange)
  window.addEventListener(SEARCH_QUERY_LOCATION_CHANGE_EVENT, onStoreChange)

  return () => {
    window.removeEventListener('popstate', onStoreChange)
    window.removeEventListener(SEARCH_QUERY_LOCATION_CHANGE_EVENT, onStoreChange)
  }
}

// ==================== DOM snapshot key ====================

export function getDomSnapshotKeyForMode({
  mode,
  archivedVisible,
}: {
  mode: 'character' | 'timeline'
  archivedVisible: boolean
}) {
  return mode === 'character'
    ? `character:archived-${archivedVisible ? 'visible' : 'hidden'}`
    : 'timeline'
}

// ==================== Module-level mutable state ====================

const MIN_TRACK_QUERY_LENGTH = 2
const EMPTY_RELATED_SUGGESTION_TERMS_MAP = new Map<string, string[]>()
const suggestionSourceLabelsCache = new WeakMap<SearchControls, Record<SuggestionSource, string>>()

function getSuggestionSourceLabels(controls: SearchControls): Record<SuggestionSource, string> {
  const cached = suggestionSourceLabelsCache.get(controls)
  if (cached)
    return cached
  const next: Record<SuggestionSource, string> = {
    Character: controls.sourceCharacter,
    Creator: controls.sourceCreator,
    Keyword: controls.sourceKeyword,
    Date: controls.sourceDate,
  }
  suggestionSourceLabelsCache.set(controls, next)
  return next
}

let cachedIndexKey = ''
let cachedIndex: SearchIndex | null = null
let cachedIndexExternalEntries: CommissionSearchEntrySource[] | undefined
let cachedHydratedIndex: SearchIndex | null = null
let pendingHydration: { index: SearchIndex, promise: Promise<SearchIndex> } | null = null

let autoShownArchivedQuery: string | null = null
let hasTrackedSearchUsage = false

// Output memoization — skip full pipeline when inputs are unchanged
let cachedOutputKey = ''
let cachedOutput: SearchModelOutput | null = null
let cachedOutputEntries: SearchIndex['entries'] | undefined
let cachedOutputExternalEntries: CommissionSearchEntrySource[] | undefined
let cachedOutputAliasGroups: SearchSuggestionAliasGroup[] | undefined
let cachedOutputControls: SearchControls | undefined

// Called when Fuse.js hydration completes — allows the controller to schedule a recompute
// so that CJK and other non-ASCII queries that fall through strict matching can use Fuse results.
let fuseHydrationCallback: (() => void) | null = null

export function setFuseHydrationCallback(fn: (() => void) | null) {
  fuseHydrationCallback = fn
}

/** Mark auto-show archived as done for the given query so it doesn't re-trigger */
export function markAutoShowArchivedDone(query: string) {
  autoShownArchivedQuery = normalizeQuery(query)
}

/** Reset all module-level mutable state. Call in tests or on re-init. */
export function resetModelState() {
  cachedIndexKey = ''
  cachedIndex = null
  cachedIndexExternalEntries = undefined
  cachedHydratedIndex = null
  pendingHydration = null
  autoShownArchivedQuery = null
  hasTrackedSearchUsage = false
  cachedOutputKey = ''
  cachedOutput = null
  cachedOutputEntries = undefined
  cachedOutputExternalEntries = undefined
  cachedOutputAliasGroups = undefined
  cachedOutputControls = undefined
}

// ==================== Input / Output types ====================

export interface SearchControls {
  sourceCharacter: string
  sourceCreator: string
  sourceKeyword: string
  sourceDate: string
  formatMatchCount: (count: number) => string
  formatSearchResultsStatus: (matchedCount: number, totalCount: number) => string
  formatSearchClearedStatus: (totalCount: number) => string
  formatHiddenArchivedResultsNotice: (hiddenCount: number) => string
}

export interface SearchModelInput {
  query: string
  mode: CommissionViewMode
  panelState: PanelLoadedState
  externalEntries?: CommissionSearchEntrySource[]
  isIndexReady: boolean
  shouldWarmFuse: boolean
  isSuggestionPanelDismissed: boolean
  controls: SearchControls
  suggestionAliasGroups: SearchSuggestionAliasGroup[]
  /** What last set the query; reported once per mount as `search_used.source`. */
  querySource: SearchQuerySource
}

export type SearchQuerySource = 'input' | 'keyword' | 'url_query'

export interface SearchModelOutput {
  resolvedIndex: SearchIndex
  matchedIds: Set<number>
  hasQuery: boolean
  suggestionViewModels: SuggestionViewModel[]
  suggestionOperator: SuggestionTokenOperator
  suggestionIsExclusion: boolean
  shouldShowSuggestionPanel: boolean
  shouldShowHiddenArchivedNotice: boolean
  /** True when auto-expand archived should be considered by the caller */
  shouldAutoShowArchived: boolean
  visibleStatusMessage: string
  hiddenArchivedNoticeMessage: string
  visibleEntriesCount: number
  visibleMatchedCount: number
  hiddenArchivedMatchedCount: number
}

// ==================== Core computation ====================

/**
 * Derives the search output from the controller's state; the controller batches calls via rAF.
 * Side effects: analytics, archived auto-expand bookkeeping.
 */
export function computeSearchModel(input: SearchModelInput): SearchModelOutput {
  const {
    query,
    mode,
    panelState,
    externalEntries,
    isIndexReady,
    shouldWarmFuse,
    isSuggestionPanelDismissed,
    controls,
    suggestionAliasGroups,
    querySource,
  } = input

  const { archivedVisible } = panelState

  const normalizedQuery = normalizeQuery(query)
  const hasQuery = !!normalizedQuery

  // ---- Index building with memoization ----
  const domSnapshotKey = getDomSnapshotKeyForMode({ mode, archivedVisible })

  // Build index key from all inputs that affect index construction
  const indexKey = `${domSnapshotKey}:${mode}:${isIndexReady}`

  let index: SearchIndex
  if (!isIndexReady) {
    index = createEmptySearchIndex()
  }
  else if (
    cachedIndexKey === indexKey
    && cachedIndexExternalEntries === externalEntries
    && cachedIndex
  ) {
    index = cachedIndex
  }
  else {
    index = buildSearchIndex(mode, externalEntries)
    cachedIndexKey = indexKey
    cachedIndex = index
    cachedIndexExternalEntries = externalEntries
  }

  // ---- Fuse.js hydration (async, cached) ----
  let resolvedIndex: SearchIndex
  if (cachedHydratedIndex && cachedHydratedIndex.entries === index.entries) {
    // Hydrated index matches current entries — merge fuse if index lost it
    resolvedIndex = index.fuse
      ? index
      : { ...index, fuse: cachedHydratedIndex.fuse }
  }
  else {
    resolvedIndex = index
  }

  const shouldHydrateFuse = shouldWarmFuse || hasQuery
  if (shouldHydrateFuse && index.entries.length > 0 && !resolvedIndex.fuse) {
    // Only start hydration if we haven't already started for this index
    if (!pendingHydration || pendingHydration.index !== index) {
      const promise = hydrateSearchIndexFuse(index).then((nextIndex) => {
        // Only apply if still current
        if (pendingHydration?.index === index) {
          cachedHydratedIndex = nextIndex
          pendingHydration = null
          // Notify the controller so it can schedule a recompute — needed when a search term
          // was applied (e.g. popular keyword click) before Fuse finished loading.
          fuseHydrationCallback?.()
        }
        return nextIndex
      })
      pendingHydration = { index, promise }
    }
  }

  // Fast-path after resolving the memoized index/Fuse pair so outputKey tracks actual entry identity and Fuse readiness.
  const outputKey = `${query}\0${mode}\0${querySource}\0${isIndexReady}\0${shouldWarmFuse}\0${isSuggestionPanelDismissed}\0${archivedVisible}\0${autoShownArchivedQuery === normalizedQuery}\0${externalEntries?.length ?? -1}\0${Boolean(resolvedIndex.fuse)}`
  if (
    cachedOutput
    && cachedOutputKey === outputKey
    && cachedOutputEntries === resolvedIndex.entries
    && cachedOutputExternalEntries === externalEntries
    && cachedOutputAliasGroups === suggestionAliasGroups
    && cachedOutputControls === controls
  ) {
    return cachedOutput
  }

  const suggestionSourceLabels = getSuggestionSourceLabels(controls)

  // Parse suggestion input state
  const parsed = parseSuggestionInputState(query)
  const suggestionQuery = normalizeQuery(parsed.suggestionQuery)
  const suggestionContextQuery = parsed.suggestionContextQuery
  const suggestionOperator = parsed.suggestionOperator
  const suggestionIsExclusion = parsed.suggestionIsExclusion

  // ---- Matched IDs ----
  const matchedIds = getMatchedEntryIds(query, resolvedIndex)

  // ---- Display metrics ----
  const { visibleEntriesCount, visibleMatchedCount, hiddenArchivedMatchedCount }
    = getDisplayMetrics({
      searchIndex: resolvedIndex,
      matchedIds,
      hasQuery,
      mode,
      archivedVisible,
    })

  // ---- Auto-show archived (performed by the caller, not here) ----
  // The controller requests the reveal when `shouldAutoShowArchived` is set; this only resets the
  // once-per-query guard.
  if (!hasQuery || visibleMatchedCount > 0) {
    autoShownArchivedQuery = null
  }

  // ---- Suggestion filtering and view models ----
  const suggestionContextMatchedIds = resolveSuggestionContextMatchedIds({
    rawQuery: query,
    suggestionQuery,
    suggestionContextQuery,
    matchedIds,
    index: resolvedIndex,
    suggestionOperator,
  })

  const filteredSuggestions = filterSuggestions({
    entries: resolvedIndex.entries,
    suggestions: resolvedIndex.suggestions,
    suggestionQuery,
    suggestionContextQuery,
    suggestionContextMatchedIds,
    isExclusionSuggestion: suggestionIsExclusion,
  })

  // ---- Auto-show archived: only when query looks "complete" ----
  // - Ends with a space (user finished typing a keyword, clicked a chip, or picked a suggestion)
  // - Came from a shared `?q=` URL
  // - Or exactly matches a suggestion term (including masked character names like "nayuta" -> "n*yuta")
  const queryLooksComplete
    = query.endsWith(' ')
      || querySource === 'url_query'
      || filteredSuggestions.some(s => isExactSuggestionMatch(s.term, normalizedQuery))

  const shouldAutoShowArchived
    = autoShownArchivedQuery !== normalizedQuery
      && mode === 'character'
      && !archivedVisible
      && hasQuery
      && visibleMatchedCount === 0
      && hiddenArchivedMatchedCount > 0
      && queryLooksComplete

  const hasSuggestionResults = filteredSuggestions.length > 0
  const relatedSuggestionTermsMap = hasSuggestionResults
    ? buildRelatedSuggestionTermsMap(resolvedIndex.entries, suggestionAliasGroups)
    : EMPTY_RELATED_SUGGESTION_TERMS_MAP

  const suggestionViewModels: SuggestionViewModel[] = filteredSuggestions.map(suggestion => ({
    term: suggestion.term,
    matchCountLabel: controls.formatMatchCount(suggestion.matchedCount),
    sourcesLabel: suggestion.sources.map(source => suggestionSourceLabels[source]).join(' / '),
    relatedTerms: relatedSuggestionTermsMap.get(suggestion.term.trim().toLowerCase()) ?? [],
  }))

  // ---- Visibility flags ----
  const shouldShowHiddenArchivedNotice = hiddenArchivedMatchedCount > 0
  const shouldShowSuggestionPanel
    = !isSuggestionPanelDismissed
      && hasQuery
      && (suggestionViewModels.length > 0 || shouldShowHiddenArchivedNotice)

  // ---- Status messages ----
  const visibleStatusMessage = hasQuery
    ? controls.formatSearchResultsStatus(visibleMatchedCount, visibleEntriesCount)
    : controls.formatSearchClearedStatus(visibleEntriesCount)
  const hiddenArchivedNoticeMessage = controls.formatHiddenArchivedResultsNotice(
    hiddenArchivedMatchedCount,
  )

  // ---- Analytics (side effect, dedup) ----
  if (
    normalizedQuery.length >= MIN_TRACK_QUERY_LENGTH
    && !hasTrackedSearchUsage
    && (resolvedIndex.entries.length === 0 || resolvedIndex.fuse)
  ) {
    hasTrackedSearchUsage = true
    trackRybbitEvent(ANALYTICS_EVENTS.searchUsed, { source: querySource })
  }

  const output: SearchModelOutput = {
    resolvedIndex,
    matchedIds,
    hasQuery,
    suggestionViewModels,
    suggestionOperator,
    suggestionIsExclusion,
    shouldShowSuggestionPanel,
    shouldShowHiddenArchivedNotice,
    shouldAutoShowArchived,
    visibleStatusMessage,
    hiddenArchivedNoticeMessage,
    visibleEntriesCount,
    visibleMatchedCount,
    hiddenArchivedMatchedCount,
  }
  cachedOutputKey = outputKey
  cachedOutput = output
  cachedOutputEntries = resolvedIndex.entries
  cachedOutputExternalEntries = externalEntries
  cachedOutputAliasGroups = suggestionAliasGroups
  cachedOutputControls = controls
  return output
}
