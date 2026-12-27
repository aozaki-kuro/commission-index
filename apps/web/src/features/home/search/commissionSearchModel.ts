import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import type {
  CommissionSearchEntrySource,
  Entry,
  SearchIndex,
  SearchSuggestionAliasGroup,
} from '@features/home/search/commissionSearchIndex'
import type { SearchIndexStatus } from '@features/home/store/homeUiStoreCore'
import type { SuggestionSource, SuggestionTokenOperator } from '@lib/search/index'
import {
  buildSearchIndex,
  createEmptySearchIndex,
  deriveSearchProjection,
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

export const LOAD_ARCHIVED_COMMAND_VALUE = '__load-archived__'

export interface SuggestionViewModel {
  term: string
  matchCountLabel: string
  sourcesLabel: string
  relatedTerms: string[]
}

// ==================== URL query snapshot ====================

export function getUrlQuerySnapshot(): string {
  if (typeof window === 'undefined')
    return ''
  return new URLSearchParams(window.location.search).get('q') ?? ''
}

export function normalizeAutoShownArchivedQuery(query: string): string {
  return normalizeQuery(query)
}

// ==================== Pure memo caches (keyed weakly by immutable inputs) ====================

const MIN_TRACK_QUERY_LENGTH = 2
const EMPTY_MATCHED_IDS = new Set<number>()
const EMPTY_RELATED_SUGGESTION_TERMS_MAP = new Map<string, string[]>()
const QUERY_TOKEN_PATTERN = /!?"[^"]*"|\S+/g
const PLAIN_ASCII_INDEXED_TERM_PATTERN = /^[a-z0-9_]+$/
const DATE_INDEX_TOKEN_PATTERN = /^date_ym?_\d{4}(?:_\d{2})?$/
const NUMERIC_DATE_QUERY_PATTERN = /^(\d{4})(?:[./-](\d{1,2}))?$/
const suggestionSourceLabelsCache = new WeakMap<SearchControls, Record<SuggestionSource, string>>()
const relatedSuggestionTermsCache = new WeakMap<
  Entry[],
  WeakMap<SearchSuggestionAliasGroup[], Map<string, string[]>>
>()

function getCachedRelatedSuggestionTermsMap(
  entries: Entry[],
  aliasGroups: SearchSuggestionAliasGroup[],
): Map<string, string[]> {
  let byAliasGroups = relatedSuggestionTermsCache.get(entries)
  if (!byAliasGroups) {
    byAliasGroups = new WeakMap()
    relatedSuggestionTermsCache.set(entries, byAliasGroups)
  }
  const cached = byAliasGroups.get(aliasGroups)
  if (cached)
    return cached
  const computed = buildRelatedSuggestionTermsMap(entries, aliasGroups)
  byAliasGroups.set(aliasGroups, computed)
  return computed
}

function toDateIndexTokenIfApplicable(rawTerm: string): string | null {
  if (DATE_INDEX_TOKEN_PATTERN.test(rawTerm))
    return rawTerm
  const match = rawTerm.match(NUMERIC_DATE_QUERY_PATTERN)
  if (!match)
    return null
  const year = match[1]
  const rawMonth = match[2]
  if (!rawMonth)
    return `date_y_${year}`
  const monthNum = Number(rawMonth)
  if (!Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12)
    return null
  return `date_ym_${year}_${String(monthNum).padStart(2, '0')}`
}

/**
 * Mirrors `@commission-index/domain`'s `canFuseMatchTokens` rule: pure ASCII word tokens are
 * already resolved by strict + Damerau-Levenshtein matching, so Fuse fallback is relied upon
 * only when at least one viable OR-group has a non-ASCII/CJK, quoted, or punctuated token.
 */
function queryReliesOnFuseFallback(normalizedQuery: string, index: SearchIndex): boolean {
  if (!normalizedQuery)
    return false

  const hasWordIndex = Boolean(
    (index.strictTermIndex && index.strictTermIndex.size > 0)
    || (index.maskedTermIndex && index.maskedTermIndex.size > 0),
  )
  if (!hasWordIndex)
    return true

  const tokens = normalizedQuery.match(QUERY_TOKEN_PATTERN) ?? []
  if (tokens.length === 0)
    return false

  let groupHasTerms = false
  let groupHasMissingDate = false
  let groupNeedsFuse = false

  for (const token of tokens) {
    if (token === '|') {
      if (groupHasTerms && !groupHasMissingDate && groupNeedsFuse)
        return true
      groupHasTerms = false
      groupHasMissingDate = false
      groupNeedsFuse = false
      continue
    }

    const isNegated = token.startsWith('!')
    const unnegated = isNegated
      ? token.slice(1)
      : token
    const isQuoted = unnegated.length >= 2 && unnegated.startsWith('"') && unnegated.endsWith('"')
    const rawTerm = (isQuoted
      ? unnegated.slice(1, -1)
      : unnegated).trim()
    if (!rawTerm)
      continue

    groupHasTerms = true
    if (isNegated)
      continue

    const dateToken = toDateIndexTokenIfApplicable(rawTerm)
    if (dateToken) {
      if (!index.strictTermIndex?.has(dateToken)) {
        groupHasMissingDate = true
      }
      continue
    }

    if (isQuoted || !PLAIN_ASCII_INDEXED_TERM_PATTERN.test(rawTerm)) {
      groupNeedsFuse = true
    }
  }

  return groupHasTerms && !groupHasMissingDate && groupNeedsFuse
}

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

// ==================== Input / Output types ====================

export interface PanelLoadedState {
  archivedVisible: boolean
}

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

export type SearchQuerySource = 'input' | 'keyword' | 'url_query'
export type FuseHydrationStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface SearchModelInput {
  query: string
  mode: CommissionViewMode
  panelState: PanelLoadedState
  /** Pre-built or Fuse-hydrated search index; takes precedence over `externalEntries`. */
  searchIndex?: SearchIndex
  externalEntries?: readonly CommissionSearchEntrySource[]
  indexStatus: SearchIndexStatus
  fuseStatus?: FuseHydrationStatus
  shouldWarmFuse: boolean
  isSuggestionPanelDismissed: boolean
  /** Normalized query for which archived auto-reveal already ran; kept in caller state. */
  autoShownArchivedQuery?: string | null
  controls: SearchControls
  suggestionAliasGroups: SearchSuggestionAliasGroup[]
  /** What last set the query; reported once per mount via `createSearchUsageTracker`. */
  querySource: SearchQuerySource
}

export interface SearchModelOutput {
  readonly resolvedIndex: SearchIndex
  readonly matchedIds: ReadonlySet<number>
  readonly matchedPublicIds: ReadonlySet<string> | null
  readonly visibleSectionIds: ReadonlySet<string> | null
  readonly hasQuery: boolean
  readonly hasActiveSearch: boolean
  readonly indexStatus: SearchIndexStatus
  readonly fuseStatus: FuseHydrationStatus
  readonly hasIndexError: boolean
  readonly hasFuseError: boolean
  /** True when `fuseStatus === 'error'` prevented Fuse fallback for a CJK/quoted/punctuated query. */
  readonly isDegradedFuseResult: boolean
  readonly canRetryIndex: boolean
  readonly canRetryFuse: boolean
  /** True when caller should invoke `startSearchIndexFuseHydration(resolvedIndex, ...)`. */
  readonly shouldHydrateFuse: boolean
  /** True when caller should invoke `searchUsageTracker.trackIfEligible(...)`. */
  readonly shouldTrackSearchUsage: boolean
  /** True when caller should clear its recorded `autoShownArchivedQuery`. */
  readonly shouldResetAutoShownArchived: boolean
  readonly suggestionViewModels: SuggestionViewModel[]
  readonly suggestionOperator: SuggestionTokenOperator
  readonly suggestionIsExclusion: boolean
  readonly shouldShowSuggestionPanel: boolean
  readonly shouldShowHiddenArchivedNotice: boolean
  /** True when auto-expand archived should be triggered by the caller. */
  readonly shouldAutoShowArchived: boolean
  readonly visibleStatusMessage: string
  readonly hiddenArchivedNoticeMessage: string
  readonly visibleEntriesCount: number
  readonly visibleMatchedCount: number
  readonly hiddenArchivedMatchedCount: number
}

// ==================== Pure core computation ====================

/**
 * Pure search projection & suggestion derivation.
 * Zero DOM queries, zero network/Fuse launches, zero analytics calls, zero mutable module state.
 */
export function computeSearchModel(input: SearchModelInput): SearchModelOutput {
  const {
    query,
    mode,
    panelState,
    searchIndex,
    externalEntries,
    indexStatus,
    fuseStatus = 'idle',
    shouldWarmFuse,
    isSuggestionPanelDismissed,
    autoShownArchivedQuery = null,
    controls,
    suggestionAliasGroups,
    querySource,
  } = input

  const { archivedVisible } = panelState
  const normalizedQuery = normalizeQuery(query)
  const hasQuery = Boolean(normalizedQuery)

  const parsed = parseSuggestionInputState(query)
  const suggestionQuery = normalizeQuery(parsed.suggestionQuery)
  const suggestionContextQuery = parsed.suggestionContextQuery
  const suggestionOperator = parsed.suggestionOperator
  const suggestionIsExclusion = parsed.suggestionIsExclusion

  // When the production search index is not ready (idle / loading / error), NEVER filter against
  // an empty index or missing DOM `data-search-text` (which would falsely hide every entry as 0 matches).
  if (indexStatus !== 'ready') {
    const emptyIndex = createEmptySearchIndex()
    return {
      resolvedIndex: emptyIndex,
      matchedIds: EMPTY_MATCHED_IDS,
      matchedPublicIds: null,
      visibleSectionIds: null,
      hasQuery,
      hasActiveSearch: false,
      indexStatus,
      fuseStatus,
      hasIndexError: indexStatus === 'error',
      hasFuseError: fuseStatus === 'error',
      isDegradedFuseResult: false,
      canRetryIndex: indexStatus === 'error',
      canRetryFuse: fuseStatus === 'error',
      shouldHydrateFuse: false,
      shouldTrackSearchUsage: false,
      shouldResetAutoShownArchived: !hasQuery,
      suggestionViewModels: [],
      suggestionOperator,
      suggestionIsExclusion,
      shouldShowSuggestionPanel: false,
      shouldShowHiddenArchivedNotice: false,
      shouldAutoShowArchived: false,
      visibleStatusMessage: '',
      hiddenArchivedNoticeMessage: '',
      visibleEntriesCount: 0,
      visibleMatchedCount: 0,
      hiddenArchivedMatchedCount: 0,
    }
  }

  const resolvedIndex = searchIndex ?? buildSearchIndex(externalEntries)
  const effectiveFuseStatus: FuseHydrationStatus = resolvedIndex.fuse
    ? 'ready'
    : fuseStatus

  const matchedIds = getMatchedEntryIds(query, resolvedIndex)
  const isDegradedFuseResult
    = hasQuery
      && effectiveFuseStatus === 'error'
      && !resolvedIndex.fuse
      && matchedIds.size === 0
      && queryReliesOnFuseFallback(normalizedQuery, resolvedIndex)

  const rawProjection = deriveSearchProjection({
    searchIndex: resolvedIndex,
    matchedIds,
    hasQuery,
    mode,
    archivedVisible,
  })
  const matchedPublicIds = isDegradedFuseResult
    ? null
    : rawProjection.matchedPublicIds
  const visibleSectionIds = isDegradedFuseResult
    ? null
    : rawProjection.visibleSectionIds
  const visibleEntriesCount = rawProjection.visibleEntriesCount
  const visibleMatchedCount = isDegradedFuseResult
    ? visibleEntriesCount
    : rawProjection.visibleMatchedCount
  const hiddenArchivedMatchedCount = isDegradedFuseResult
    ? 0
    : rawProjection.hiddenArchivedMatchedCount

  const normalizedAutoShown = autoShownArchivedQuery
    ? normalizeQuery(autoShownArchivedQuery)
    : null
  // Only reset the auto-show guard when search is cleared or the user changed to a different query.
  // Never reset just because `visibleMatchedCount > 0`, otherwise auto-expanding archived immediately
  // clears the guard and makes a subsequent manual collapse bounce back open.
  const shouldResetAutoShownArchived
    = !hasQuery
      || (normalizedAutoShown !== null && normalizedQuery !== normalizedAutoShown)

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

  // Auto-show archived only when the query looks "complete":
  // - Ends with a space (user finished typing a keyword, clicked a chip, or picked a suggestion)
  // - Came from a shared `?q=` URL
  // - Or exactly matches a suggestion term (including masked character names like "nayuta" -> "n*yuta")
  const queryLooksComplete
    = query.endsWith(' ')
      || querySource === 'url_query'
      || filteredSuggestions.some(s => isExactSuggestionMatch(s.term, normalizedQuery))

  const shouldAutoShowArchived
    = !isDegradedFuseResult
      && normalizedAutoShown !== normalizedQuery
      && mode === 'character'
      && !archivedVisible
      && hasQuery
      && visibleMatchedCount === 0
      && hiddenArchivedMatchedCount > 0
      && queryLooksComplete

  const suggestionSourceLabels = getSuggestionSourceLabels(controls)
  const hasSuggestionResults = filteredSuggestions.length > 0
  const relatedSuggestionTermsMap = hasSuggestionResults
    ? getCachedRelatedSuggestionTermsMap(resolvedIndex.entries, suggestionAliasGroups)
    : EMPTY_RELATED_SUGGESTION_TERMS_MAP

  const suggestionViewModels: SuggestionViewModel[] = filteredSuggestions.map(suggestion => ({
    term: suggestion.term,
    matchCountLabel: controls.formatMatchCount(suggestion.matchedCount),
    sourcesLabel: suggestion.sources.map(source => suggestionSourceLabels[source]).join(' / '),
    relatedTerms: relatedSuggestionTermsMap.get(suggestion.term.trim().toLowerCase()) ?? [],
  }))

  const shouldShowHiddenArchivedNotice = !isDegradedFuseResult && hiddenArchivedMatchedCount > 0
  const shouldShowSuggestionPanel
    = !isSuggestionPanelDismissed
      && hasQuery
      && (suggestionViewModels.length > 0 || shouldShowHiddenArchivedNotice)

  const visibleStatusMessage = isDegradedFuseResult
    ? ''
    : hasQuery
      ? controls.formatSearchResultsStatus(visibleMatchedCount, visibleEntriesCount)
      : controls.formatSearchClearedStatus(visibleEntriesCount)
  const hiddenArchivedNoticeMessage = isDegradedFuseResult
    ? ''
    : controls.formatHiddenArchivedResultsNotice(hiddenArchivedMatchedCount)

  const shouldHydrateFuse
    = (shouldWarmFuse || hasQuery)
      && resolvedIndex.entries.length > 0
      && !resolvedIndex.fuse
      && effectiveFuseStatus === 'idle'

  const shouldTrackSearchUsage
    = !isDegradedFuseResult
      && normalizedQuery.length >= MIN_TRACK_QUERY_LENGTH
      && (
        resolvedIndex.entries.length === 0
        || Boolean(resolvedIndex.fuse)
        || effectiveFuseStatus === 'error'
      )

  return {
    resolvedIndex,
    matchedIds,
    matchedPublicIds,
    visibleSectionIds,
    hasQuery,
    hasActiveSearch: hasQuery && !isDegradedFuseResult,
    indexStatus,
    fuseStatus: effectiveFuseStatus,
    hasIndexError: false,
    hasFuseError: effectiveFuseStatus === 'error',
    isDegradedFuseResult,
    canRetryIndex: false,
    canRetryFuse: effectiveFuseStatus === 'error',
    shouldHydrateFuse,
    shouldTrackSearchUsage,
    shouldResetAutoShownArchived,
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
}

// ==================== Explicit side-effect helpers ====================

export interface FuseHydrationHandle {
  readonly promise: Promise<SearchIndex | null>
  cancel: () => void
}

export interface FuseHydrationCallbacks {
  onHydrated?: (hydratedIndex: SearchIndex) => void
  onError?: (error: Error) => void
}

/**
 * Starts lazy Fuse.js hydration outside pure `computeSearchModel`.
 * Catches chunk/network failures cleanly (no unhandled rejections) so callers can transition
 * `fuseStatus` to `'error'` and offer a retry without breaking strict/word-fuzzy search.
 */
export function startSearchIndexFuseHydration(
  index: SearchIndex,
  callbacks: FuseHydrationCallbacks = {},
): FuseHydrationHandle {
  let cancelled = false

  if (index.fuse || index.entries.length === 0) {
    return {
      promise: Promise.resolve(index),
      cancel: () => {
        cancelled = true
      },
    }
  }

  const promise = hydrateSearchIndexFuse(index)
    .then((hydratedIndex) => {
      if (!cancelled) {
        callbacks.onHydrated?.(hydratedIndex)
      }
      return hydratedIndex
    })
    .catch((rawError: unknown) => {
      const error = rawError instanceof Error
        ? rawError
        : new Error(String(rawError))
      if (!cancelled) {
        callbacks.onError?.(error)
      }
      return null
    })

  return {
    promise,
    cancel: () => {
      cancelled = true
    },
  }
}

export interface SearchUsageTracker {
  trackIfEligible: (input: {
    shouldTrack: boolean
    querySource: SearchQuerySource
  }) => boolean
  hasTracked: () => boolean
  reset: () => void
}

/**
 * Deduplicates `search_used` analytics per island mount outside pure `computeSearchModel`.
 */
export function createSearchUsageTracker(
  trackEvent: typeof trackRybbitEvent = trackRybbitEvent,
): SearchUsageTracker {
  let tracked = false

  return {
    trackIfEligible: ({ shouldTrack, querySource }) => {
      if (!shouldTrack || tracked)
        return false
      tracked = true
      trackEvent(ANALYTICS_EVENTS.searchUsed, { source: querySource })
      return true
    },
    hasTracked: () => tracked,
    reset: () => {
      tracked = false
    },
  }
}
