import type { WebLocale } from '@config/locales'
import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import type {
  CommissionSearchEntrySource,
  Entry,
  SearchCharacterMetadata,
  SearchIndex,
  SearchSuggestionAliasGroup,
} from '@features/home/search/commissionSearchIndex'
import type { SearchIndexStatus } from '@features/home/store/homeUiStoreCore'
import type { FilteredSuggestion, SuggestionSource, SuggestionTokenOperator } from '@lib/search/index'
import {
  collectCharacterSearchTerms,
  resolveCharacterDisplayName,
} from '@commission-index/domain'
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
  foldJapaneseKana,
  getMatchedEntryIds,
  hydrateSearchIndexFuse,
  normalizeQuery,
  parseSuggestionInputState,
  resolveSuggestionContextMatchedIds,
} from '@lib/search/index'

export interface SuggestionViewModel {
  term: string
  lang?: 'en'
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

// ==================== Pure memo caches (keyed weakly by immutable inputs) ====================

const MIN_TRACK_QUERY_LENGTH = 2
const DEFAULT_SUGGESTION_LIMIT = 8
const SUGGESTION_MATCH_TOKEN_PATTERN = /[\s"'`]+/g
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

function normalizeSuggestionTokenForExclusion(term: string): string {
  return foldJapaneseKana(term.trim().toLowerCase().replace(SUGGESTION_MATCH_TOKEN_PATTERN, ''))
}

function collectExcludedCharacterMatchTokens(suggestionContextQuery: string): Set<string> {
  const excluded = new Set<string>()
  if (!suggestionContextQuery.includes('!'))
    return excluded
  const tokens = suggestionContextQuery.match(QUERY_TOKEN_PATTERN) ?? []
  for (const token of tokens) {
    if (!token.startsWith('!'))
      continue
    const raw = token.slice(1)
    const unwrapped = raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')
      ? raw.slice(1, -1)
      : raw
    const normalized = normalizeSuggestionTokenForExclusion(unwrapped)
    if (normalized)
      excluded.add(normalized)
  }
  return excluded
}

interface LocalizedFilteredSuggestion extends FilteredSuggestion {
  lang?: 'en'
  suppressRelatedTerms?: boolean
}

interface LocalizedCharacterDisplayGroup {
  readonly displayTerm: string
  readonly lang?: 'en'
  readonly characters: SearchCharacterMetadata[]
}

/**
 * Collapses character alias/multi-language matches into at most 1 strictly monolingual
 * suggestion per resolved display term in `locale` while preserving cross-language recall and
 * exact domain ranking alongside non-character suggestions:
 * - When trusted `characters` metadata is absent (`characterById.size === 0`, e.g. an untrusted
 *   legacy payload), raw `Character` suggestion tokens are suppressed so cross-language aliases
 *   can never leak into the dropdown.
 * - When multiple characters resolve to the same localized display term in `locale`, their
 *   matched entry IDs are aggregated and deduplicated so the displayed count matches clicking
 *   that suggestion 100%.
 */
function collapseLocalizedCharacterSuggestions({
  filteredSuggestions,
  resolvedIndex,
  locale,
  suggestionContextQuery,
  suggestionContextMatchedIds,
  isExclusionSuggestion,
  limit = DEFAULT_SUGGESTION_LIMIT,
}: {
  filteredSuggestions: readonly FilteredSuggestion[]
  resolvedIndex: SearchIndex
  locale: WebLocale
  suggestionContextQuery: string
  suggestionContextMatchedIds: ReadonlySet<number>
  isExclusionSuggestion: boolean
  limit?: number
}): LocalizedFilteredSuggestion[] {
  if (resolvedIndex.characterById.size === 0) {
    const safeNonCharacter: LocalizedFilteredSuggestion[] = []
    for (const suggestion of filteredSuggestions) {
      if (safeNonCharacter.length >= limit)
        break
      const hadCharacterSource = suggestion.sources.includes('Character')
      const nonCharacterSources = suggestion.sources.filter(source => source !== 'Character')
      if (nonCharacterSources.length === 0)
        continue
      safeNonCharacter.push({
        ...suggestion,
        sources: nonCharacterSources,
        ...(hadCharacterSource
          ? { suppressRelatedTerms: true }
          : {}),
      })
    }
    return safeNonCharacter
  }

  const excludedTokens = collectExcludedCharacterMatchTokens(suggestionContextQuery)
  const useGlobalCounts = suggestionContextMatchedIds.size === resolvedIndex.entries.length

  // Pre-group all indexed characters by their final resolved display/query term in `locale`
  // so duplicate localized names aggregate their unique entry IDs cleanly.
  const displayGroupByKey = new Map<string, LocalizedCharacterDisplayGroup>()
  const displayKeyByCharacterId = new Map<number, string>()
  for (const character of resolvedIndex.characterById.values()) {
    const entryIds = resolvedIndex.characterEntryIdsById.get(character.id)
    if (!entryIds || entryIds.size === 0)
      continue
    const resolved = resolveCharacterDisplayName(character, locale)
    const displayKey = resolved.text.trim().toLowerCase()
    if (!displayKey)
      continue
    displayKeyByCharacterId.set(character.id, displayKey)
    const existing = displayGroupByKey.get(displayKey)
    const fallbackLang = locale !== 'en' && resolved.lang === 'en'
      ? 'en'
      : undefined
    if (existing) {
      existing.characters.push(character)
      if (!fallbackLang && existing.lang === 'en') {
        displayGroupByKey.set(displayKey, {
          ...existing,
          lang: undefined,
        })
      }
    }
    else {
      displayGroupByKey.set(displayKey, {
        displayTerm: resolved.text,
        lang: fallbackLang,
        characters: [character],
      })
    }
  }

  const seenTerms = new Set<string>()
  const collapsed: LocalizedFilteredSuggestion[] = []

  for (const suggestion of filteredSuggestions) {
    if (collapsed.length >= limit)
      break

    const normalizedKey = suggestion.term.trim().toLowerCase()
    const mappedCharacterIds = suggestion.sources.includes('Character')
      ? resolvedIndex.characterIdsByNormalizedTerm.get(normalizedKey)
      : undefined

    if (mappedCharacterIds && mappedCharacterIds.length > 0) {
      for (const characterId of mappedCharacterIds) {
        if (collapsed.length >= limit)
          break
        const displayKey = displayKeyByCharacterId.get(characterId)
        if (!displayKey || seenTerms.has(displayKey))
          continue

        const group = displayGroupByKey.get(displayKey)
        if (!group)
          continue

        const totalEntryIds = new Set<number>()
        const matchedEntryIds = new Set<number>()
        for (const character of group.characters) {
          if (excludedTokens.size > 0) {
            const isExcluded = collectCharacterSearchTerms(character).some(term =>
              excludedTokens.has(normalizeSuggestionTokenForExclusion(term)),
            )
            if (isExcluded)
              continue
          }
          const entryIds = resolvedIndex.characterEntryIdsById.get(character.id)
          if (!entryIds)
            continue
          for (const entryId of entryIds) {
            totalEntryIds.add(entryId)
            if (useGlobalCounts || suggestionContextMatchedIds.has(entryId)) {
              matchedEntryIds.add(entryId)
            }
          }
        }

        if (matchedEntryIds.size === 0)
          continue

        seenTerms.add(displayKey)
        collapsed.push({
          term: group.displayTerm,
          ...(group.lang
            ? { lang: group.lang }
            : {}),
          count: totalEntryIds.size,
          sources: ['Character'],
          matchedCount: isExclusionSuggestion
            ? Math.max(0, suggestionContextMatchedIds.size - matchedEntryIds.size)
            : matchedEntryIds.size,
        })
      }
      continue
    }

    if (seenTerms.has(normalizedKey))
      continue
    seenTerms.add(normalizedKey)
    collapsed.push(suggestion)
  }

  return collapsed
}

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
  locale?: WebLocale
  panelState: PanelLoadedState
  /** Pre-built or Fuse-hydrated search index; takes precedence over `externalEntries`. */
  searchIndex?: SearchIndex
  externalEntries?: readonly CommissionSearchEntrySource[]
  externalCharacters?: readonly SearchCharacterMetadata[]
  indexStatus: SearchIndexStatus
  fuseStatus?: FuseHydrationStatus
  shouldWarmFuse: boolean
  isSuggestionPanelDismissed: boolean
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
    locale = 'en',
    panelState,
    searchIndex,
    externalEntries,
    externalCharacters,
    indexStatus,
    fuseStatus = 'idle',
    shouldWarmFuse,
    isSuggestionPanelDismissed,
    controls,
    suggestionAliasGroups,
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

  const resolvedIndex = searchIndex ?? buildSearchIndex(externalEntries, externalCharacters)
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

  const suggestionContextMatchedIds = resolveSuggestionContextMatchedIds({
    rawQuery: query,
    suggestionQuery,
    suggestionContextQuery,
    matchedIds,
    index: resolvedIndex,
    suggestionOperator,
  })

  // Never truncate raw alias-expanded suggestions before collapsing characters; otherwise one
  // character with many matching aliases can crowd out other characters or tags.
  const rawFilteredSuggestions = filterSuggestions({
    entries: resolvedIndex.entries,
    suggestions: resolvedIndex.suggestions,
    suggestionQuery,
    suggestionContextQuery,
    suggestionContextMatchedIds,
    isExclusionSuggestion: suggestionIsExclusion,
    limit: resolvedIndex.suggestions.length,
  })
  const filteredSuggestions = collapseLocalizedCharacterSuggestions({
    filteredSuggestions: rawFilteredSuggestions,
    resolvedIndex,
    locale,
    suggestionContextQuery,
    suggestionContextMatchedIds,
    isExclusionSuggestion: suggestionIsExclusion,
    limit: DEFAULT_SUGGESTION_LIMIT,
  })

  // Never implicitly auto-expand archived sections during search; surface the hidden archived
  // match count with an explicit reveal action so archived content only mounts on user choice.
  const shouldAutoShowArchived = false

  const suggestionSourceLabels = getSuggestionSourceLabels(controls)
  const hasSuggestionResults = filteredSuggestions.length > 0
  const relatedSuggestionTermsMap = hasSuggestionResults
    ? getCachedRelatedSuggestionTermsMap(resolvedIndex.entries, suggestionAliasGroups)
    : EMPTY_RELATED_SUGGESTION_TERMS_MAP

  const suggestionViewModels: SuggestionViewModel[] = filteredSuggestions.map(suggestion => ({
    term: suggestion.term,
    ...(suggestion.lang
      ? { lang: suggestion.lang }
      : {}),
    matchCountLabel: controls.formatMatchCount(suggestion.matchedCount),
    sourcesLabel: suggestion.sources.map(source => suggestionSourceLabels[source]).join(' / '),
    // Never emit parenthetical dual-language hints for character (or mixed character) suggestions.
    relatedTerms: suggestion.sources.includes('Character') || suggestion.suppressRelatedTerms
      ? []
      : (relatedSuggestionTermsMap.get(suggestion.term.trim().toLowerCase()) ?? []),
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
