import type {
  SearchEntryLike,
  SearchIndexLike,
  SearchSuggestionAliasGroup,
  Suggestion,
  SuggestionEntryLike,
  SuggestionRows,
} from '@lib/search/index'
import { collectCharacterSearchTerms } from '@commission-index/domain'
import { getTimelineYearSectionId } from '@lib/home/listingDisplayModel'
import {
  buildRelatedSuggestionTermsMap,
  collectSuggestions,
  computeFeaturedKeywordChips,
  createSearchIndex,
  normalizeSuggestionTerm,
  parseSuggestionRows,
} from '@lib/search/index'

export { buildRelatedSuggestionTermsMap, computeFeaturedKeywordChips }
export type { SearchSuggestionAliasGroup }

export type SearchEntryStatus = 'active' | 'archived'

export interface SearchCharacterMetadata {
  readonly id: number
  readonly sectionId: string
  readonly name: string
  readonly nameJa: string | null
  readonly nameZhTw: string | null
  readonly searchAliases: readonly string[]
}

export interface CommissionSearchEntrySource {
  readonly id: number
  readonly publicId: string
  readonly sectionId: string
  readonly characterId?: number
  readonly status: SearchEntryStatus
  readonly yearKey: string | null
  readonly searchText: string
  readonly searchSuggest?: string
}

export type Entry = SearchEntryLike
  & SuggestionEntryLike & {
    readonly publicId: string
    readonly sectionId: string
    readonly characterId?: number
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
  readonly characters: readonly SearchCharacterMetadata[]
  readonly characterById: ReadonlyMap<number, SearchCharacterMetadata>
  readonly characterEntryIdsById: ReadonlyMap<number, ReadonlySet<number>>
  readonly characterIdsByNormalizedTerm: ReadonlyMap<string, readonly number[]>
}

export interface SearchDisplayProjection {
  readonly matchedPublicIds: ReadonlySet<string> | null
  readonly visibleSectionIds: ReadonlySet<string> | null
  readonly visibleEntriesCount: number
  readonly visibleMatchedCount: number
  readonly hiddenArchivedMatchedCount: number
}

const EMPTY_CHARACTERS: readonly SearchCharacterMetadata[] = Object.freeze([])
const searchIndexByEntriesCache = new WeakMap<
  readonly CommissionSearchEntrySource[],
  WeakMap<readonly SearchCharacterMetadata[], SearchIndex>
>()

function buildSuggestionRowsForEntry(
  rawSearchSuggest: string | undefined,
  character: SearchCharacterMetadata | undefined,
): SuggestionRows {
  const parsed = parseSuggestionRows(rawSearchSuggest ?? '')
  if (!character) {
    return parsed
  }

  const rows: SuggestionRows = new Map()
  // Insert character formal names + searchAliases first so character terms are always
  // tagged `Character` and match silently across locales/aliases before collapsing to one display term.
  for (const rawTerm of collectCharacterSearchTerms(character)) {
    const term = normalizeSuggestionTerm(rawTerm)
    const normalizedKey = term.toLowerCase()
    if (!normalizedKey || rows.has(normalizedKey))
      continue
    rows.set(normalizedKey, { source: 'Character', term })
  }
  for (const [key, row] of parsed) {
    if (row.source === 'Character' || rows.has(key))
      continue
    rows.set(key, row)
  }
  return rows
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
    characters: EMPTY_CHARACTERS,
    characterById: new Map(),
    characterEntryIdsById: new Map(),
    characterIdsByNormalizedTerm: new Map(),
    fuse: null,
  }
}

export function buildSearchIndex(
  externalEntries?: readonly CommissionSearchEntrySource[],
  characters: readonly SearchCharacterMetadata[] = EMPTY_CHARACTERS,
): SearchIndex {
  if (!externalEntries || externalEntries.length === 0)
    return createEmptySearchIndex()

  const resolvedCharacters = characters.length > 0
    ? characters
    : EMPTY_CHARACTERS

  let byCharacters = searchIndexByEntriesCache.get(externalEntries)
  if (!byCharacters) {
    byCharacters = new WeakMap()
    searchIndexByEntriesCache.set(externalEntries, byCharacters)
  }
  const cached = byCharacters.get(resolvedCharacters)
  if (cached)
    return cached

  const characterById = new Map<number, SearchCharacterMetadata>()
  const characterBySectionId = new Map<string, SearchCharacterMetadata>()
  const characterEntryIdsById = new Map<number, Set<number>>()
  const characterIdsByNormalizedTerm = new Map<string, number[]>()

  for (const character of resolvedCharacters) {
    characterById.set(character.id, character)
    characterBySectionId.set(character.sectionId, character)
    characterEntryIdsById.set(character.id, new Set<number>())
    for (const rawTerm of collectCharacterSearchTerms(character)) {
      const term = normalizeSuggestionTerm(rawTerm)
      const key = term.toLowerCase()
      if (!key)
        continue
      const list = characterIdsByNormalizedTerm.get(key)
      if (list) {
        if (!list.includes(character.id))
          list.push(character.id)
      }
      else {
        characterIdsByNormalizedTerm.set(key, [character.id])
      }
    }
  }

  const entries: Entry[] = externalEntries.map((entry) => {
    const matchedCharacter = resolvedCharacters.length > 0
      ? (entry.characterId !== undefined
          ? characterById.get(entry.characterId)
          : characterBySectionId.get(entry.sectionId))
      : undefined
    if (matchedCharacter) {
      characterEntryIdsById.get(matchedCharacter.id)?.add(entry.id)
    }

    return Object.freeze({
      id: entry.id,
      publicId: entry.publicId,
      sectionId: entry.sectionId,
      characterId: matchedCharacter?.id ?? entry.characterId,
      status: entry.status,
      yearKey: entry.yearKey,
      searchText: entry.searchText.toLowerCase(),
      suggestionRows: buildSuggestionRowsForEntry(entry.searchSuggest, matchedCharacter),
    })
  })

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
    characters: resolvedCharacters,
    characterById,
    characterEntryIdsById,
    characterIdsByNormalizedTerm,
  }

  byCharacters.set(resolvedCharacters, index)
  return index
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
