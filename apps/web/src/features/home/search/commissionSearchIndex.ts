import type {
  SearchEntryLike,
  SearchIndexLike,
  SearchSuggestionAliasGroup,
  Suggestion,
  SuggestionEntryLike,
} from '@lib/search/index'
import {
  buildRelatedSuggestionTermsMap,
  collectSuggestions,
  computeFeaturedKeywordChips,
  createSearchIndex,
  parseSuggestionRows,
} from '@lib/search/index'

export { buildRelatedSuggestionTermsMap, computeFeaturedKeywordChips }
export type { SearchSuggestionAliasGroup }

export type SearchEntryStatus = 'active' | 'archived'

export const TIMELINE_YEAR_SECTION_PREFIX = 'timeline-year-'

export function getTimelineYearSectionId(yearKey: string): string {
  return `${TIMELINE_YEAR_SECTION_PREFIX}${yearKey}`
}

export interface CommissionSearchEntrySource {
  readonly id: number
  readonly publicId: string
  readonly domKey?: string
  readonly sectionId: string
  readonly status: SearchEntryStatus
  readonly yearKey: string | null
  readonly searchText: string
  readonly searchSuggest?: string
}

export type Entry = SearchEntryLike
  & SuggestionEntryLike & {
    readonly publicId: string
    readonly domKey?: string
    readonly sectionId: string
    readonly status: SearchEntryStatus
    readonly yearKey: string | null
  }

export type SearchIndex = SearchIndexLike<Entry> & {
  readonly entryById: ReadonlyMap<number, Entry>
  readonly entryByPublicId: ReadonlyMap<string, Entry>
  readonly activeEntryIds: ReadonlySet<number>
  readonly archivedEntryIds: ReadonlySet<number>
  readonly datedEntryIds: ReadonlySet<number>
  readonly suggestions: Suggestion[]
}

export interface SearchDisplayProjection {
  readonly matchedPublicIds: ReadonlySet<string> | null
  readonly visibleSectionIds: ReadonlySet<string> | null
  readonly visibleEntriesCount: number
  readonly visibleMatchedCount: number
  readonly hiddenArchivedMatchedCount: number
}

const externalEntryCache = new WeakMap<readonly CommissionSearchEntrySource[], Entry[]>()
const searchIndexCache = new WeakMap<Entry[], SearchIndex>()

function getCachedEntries(externalEntries: readonly CommissionSearchEntrySource[]): Entry[] {
  const cached = externalEntryCache.get(externalEntries)
  if (cached)
    return cached

  const nextEntries: Entry[] = externalEntries.map(entry => Object.freeze({
    id: entry.id,
    publicId: entry.publicId,
    domKey: entry.domKey,
    sectionId: entry.sectionId,
    status: entry.status,
    yearKey: entry.yearKey,
    searchText: entry.searchText.toLowerCase(),
    suggestionRows: parseSuggestionRows(entry.searchSuggest ?? ''),
  }))

  externalEntryCache.set(externalEntries, nextEntries)
  return nextEntries
}

export function getEntrySectionIdForMode(
  entry: Pick<Entry, 'sectionId' | 'yearKey'>,
  mode: 'character' | 'timeline',
): string | null {
  if (mode === 'timeline') {
    return entry.yearKey
      ? getTimelineYearSectionId(entry.yearKey)
      : null
  }
  return entry.sectionId || null
}

export function createEmptySearchIndex(): SearchIndex {
  return {
    entries: [],
    entryById: new Map(),
    entryByPublicId: new Map(),
    activeEntryIds: new Set<number>(),
    archivedEntryIds: new Set<number>(),
    datedEntryIds: new Set<number>(),
    allIds: new Set<number>(),
    suggestions: [],
    fuse: null,
  }
}

export function buildSearchIndex(externalEntries?: readonly CommissionSearchEntrySource[]): SearchIndex {
  if (!externalEntries || externalEntries.length === 0)
    return createEmptySearchIndex()

  const entries = getCachedEntries(externalEntries)
  const cached = searchIndexCache.get(entries)
  if (cached)
    return cached

  const entryById = new Map<number, Entry>()
  const entryByPublicId = new Map<string, Entry>()
  const activeEntryIds = new Set<number>()
  const archivedEntryIds = new Set<number>()
  const datedEntryIds = new Set<number>()

  for (const entry of entries) {
    entryById.set(entry.id, entry)
    entryByPublicId.set(entry.publicId, entry)
    if (entry.status === 'archived') {
      archivedEntryIds.add(entry.id)
    }
    else {
      activeEntryIds.add(entry.id)
    }
    if (entry.yearKey !== null) {
      datedEntryIds.add(entry.id)
    }
  }

  const index: SearchIndex = {
    ...createSearchIndex(entries),
    entryById,
    entryByPublicId,
    activeEntryIds,
    archivedEntryIds,
    datedEntryIds,
    suggestions: collectSuggestions(entries),
  }

  searchIndexCache.set(entries, index)
  return index
}

export function withHydratedSearchFuse(index: SearchIndex, fuse: SearchIndex['fuse']): SearchIndex {
  if (index.fuse === fuse)
    return index
  return {
    ...index,
    fuse,
  }
}

export function deriveSearchProjection({
  searchIndex,
  matchedIds,
  hasQuery,
  mode,
  archivedVisible,
}: {
  searchIndex: SearchIndex
  matchedIds: ReadonlySet<number>
  hasQuery: boolean
  mode: 'character' | 'timeline'
  archivedVisible: boolean
}): SearchDisplayProjection {
  const visibleEntriesCount = mode === 'timeline'
    ? searchIndex.datedEntryIds.size
    : archivedVisible
      ? searchIndex.entries.length
      : searchIndex.activeEntryIds.size

  if (!hasQuery) {
    return {
      matchedPublicIds: null,
      visibleSectionIds: null,
      visibleEntriesCount,
      visibleMatchedCount: visibleEntriesCount,
      hiddenArchivedMatchedCount: 0,
    }
  }

  const matchedPublicIds = new Set<string>()
  const visibleSectionIds = new Set<string>()
  let visibleMatchedCount = 0
  let hiddenArchivedMatchedCount = 0

  for (const id of matchedIds) {
    const entry = searchIndex.entryById.get(id)
    if (!entry)
      continue

    if (mode === 'timeline') {
      if (!entry.yearKey)
        continue
      matchedPublicIds.add(entry.publicId)
      visibleSectionIds.add(getTimelineYearSectionId(entry.yearKey))
      visibleMatchedCount += 1
      continue
    }

    matchedPublicIds.add(entry.publicId)
    if (entry.sectionId) {
      visibleSectionIds.add(entry.sectionId)
    }

    if (entry.status === 'archived' && !archivedVisible) {
      hiddenArchivedMatchedCount += 1
    }
    else {
      visibleMatchedCount += 1
    }
  }

  return {
    matchedPublicIds,
    visibleSectionIds,
    visibleEntriesCount,
    visibleMatchedCount,
    hiddenArchivedMatchedCount,
  }
}

export function getDisplayMetrics({
  searchIndex,
  matchedIds,
  hasQuery,
  mode,
  archivedVisible,
}: {
  searchIndex: SearchIndex
  matchedIds: ReadonlySet<number>
  hasQuery: boolean
  mode: 'character' | 'timeline'
  archivedVisible: boolean
}) {
  const {
    visibleEntriesCount,
    visibleMatchedCount,
    hiddenArchivedMatchedCount,
  } = deriveSearchProjection({
    searchIndex,
    matchedIds,
    hasQuery,
    mode,
    archivedVisible,
  })

  return {
    visibleEntriesCount,
    visibleMatchedCount,
    hiddenArchivedMatchedCount,
  }
}
