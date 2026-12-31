import type { CharacterStatus } from '@commission-index/domain'
import {
  buildCommissionSearchDomKey,
  buildCommissionSearchMetadata,
} from '@commission-index/domain'
import { cachedOutsideDev } from '@data/cachedOutsideDev'
import { getPublicCharacterRecordMap } from '@data/commissionData'
import { getCharacterRecords } from '@data/commissionRecords'
import { getCreatorAliasesMap } from '@data/creatorAliases'
import { getKeywordAliasesMap } from '@data/keywordAliases'
import { getCharacterSectionIdById } from '@lib/characters/nav'
import { contentHash } from '@lib/utils/contentHash'

export interface HomeSearchEntry {
  publicId: string
  domKey: string
  sectionId: string
  characterId: number
  status: CharacterStatus
  yearKey: string | null
  searchText: string
  searchSuggest: string
}

/** Legacy array row format preserved for `origin/master` stale-tab 404 recovery. */
export interface LegacyHomeSearchEntry {
  publicId: string
  domKey: string
  sectionId: string
  status: CharacterStatus
  yearKey: string | null
  searchText: string
  searchSuggest: string
}

export interface HomeSearchCharacterMetadata {
  id: number
  sectionId: string
  name: string
  nameJa: string | null
  nameZhTw: string | null
  searchAliases: string[]
}

export interface HomeSearchIndexPayload {
  entries: HomeSearchEntry[]
  characters: HomeSearchCharacterMetadata[]
}

export interface HomeSearchEntriesArtifact {
  entries: HomeSearchEntry[]
  characters: HomeSearchCharacterMetadata[]
  payload: HomeSearchIndexPayload
  /** Truncated SHA-256 of the v2 `{ entries, characters }` payload — names `/search/home-search-entries-v2.<v>.json`. */
  version: string
  /** Legacy array entries preserved at `/search/home-search-entries.<legacyVersion>.json` for `origin/master` tabs. */
  legacyEntries: LegacyHomeSearchEntry[]
  /** Truncated SHA-256 of `legacyEntries` — served by `/search/home-search-version.json`. */
  legacyVersion: string
}

const YEAR_KEY_PATTERN = /^\d{4}$/

function extractYearKey(commissionDate: string | null | undefined): string | null {
  if (!commissionDate)
    return null
  const trimmed = commissionDate.trim()
  if (trimmed.length < 4)
    return null
  const yearKey = trimmed.slice(0, 4)
  return YEAR_KEY_PATTERN.test(yearKey)
    ? yearKey
    : null
}

/**
 * Strip `Character\t...` rows from per-entry suggestion text: localized character metadata
 * lives once in top-level `characters[]` so Find renders strictly monolingual suggestions
 * while silently matching all formal names and search aliases without repeating them per work.
 */
function stripCharacterSuggestionRows(searchSuggestionText: string): string {
  if (!searchSuggestionText)
    return ''
  return searchSuggestionText
    .split('\n')
    .filter(line => !line.startsWith('Character\t'))
    .join('\n')
}

function buildLegacySearchSuggest(canonicalCharacterName: string, nonCharacterSearchSuggest: string): string {
  const canonicalRow = `Character\t${canonicalCharacterName}`
  return nonCharacterSearchSuggest
    ? `${canonicalRow}\n${nonCharacterSearchSuggest}`
    : canonicalRow
}

function buildHomeSearchIndexArtifactData(): {
  payload: HomeSearchIndexPayload
  legacyEntries: LegacyHomeSearchEntry[]
} {
  const records = getCharacterRecords()
  const publicRecordMap = getPublicCharacterRecordMap()
  const creatorAliasesMap = getCreatorAliasesMap()
  const keywordAliasesMap = getKeywordAliasesMap()
  const orderedRecords = [
    ...records.filter(record => record.status === 'active'),
    ...records.filter(record => record.status === 'archived'),
  ]
  const entries: HomeSearchEntry[] = []
  const legacyEntries: LegacyHomeSearchEntry[] = []
  const characters: HomeSearchCharacterMetadata[] = []

  for (const record of orderedRecords) {
    const publicRecord = publicRecordMap.get(record.id)
    const commissions = publicRecord?.commissions ?? record.commissions.filter(commission => !commission.Hidden)
    const sectionId = getCharacterSectionIdById(record.id, record.name)
    let visibleCount = 0

    for (const commission of commissions) {
      if (commission.Hidden)
        continue
      visibleCount += 1

      const metadata = buildCommissionSearchMetadata({
        characterName: record.name,
        characterNameJa: record.nameJa,
        characterNameZhTw: record.nameZhTw,
        characterSearchAliases: record.searchAliases,
        commissionDate: commission.commissionDate,
        creatorName: commission.creatorName,
        design: commission.Design,
        description: commission.Description,
        keyword: commission.Keyword,
        creatorAliasesMap,
        keywordAliasesMap,
        creatorSuggestionMode: 'normalized',
        creatorSearchTextMode: 'normalized',
      })
      const domKey = buildCommissionSearchDomKey(sectionId, commission.publicId)
      const yearKey = extractYearKey(commission.commissionDate)
      const searchText = metadata.searchText.trim()
      const searchSuggest = stripCharacterSuggestionRows(metadata.searchSuggestionText)

      entries.push({
        publicId: commission.publicId,
        domKey,
        sectionId,
        characterId: record.id,
        status: record.status,
        yearKey,
        searchText,
        searchSuggest,
      })

      legacyEntries.push({
        publicId: commission.publicId,
        domKey,
        sectionId,
        status: record.status,
        yearKey,
        searchText,
        searchSuggest: buildLegacySearchSuggest(record.name, searchSuggest),
      })
    }

    if (visibleCount > 0) {
      characters.push({
        id: record.id,
        sectionId,
        name: record.name,
        nameJa: record.nameJa,
        nameZhTw: record.nameZhTw,
        searchAliases: [...record.searchAliases],
      })
    }
  }

  return {
    payload: { entries, characters },
    legacyEntries,
  }
}

/**
 * Search index payload plus its content hash. The page's data-search-index-version and the
 * search-entries endpoints read this so advertised versions and served files cannot disagree.
 */
export const buildHomeSearchEntriesArtifact = cachedOutsideDev((): HomeSearchEntriesArtifact => {
  const { payload, legacyEntries } = buildHomeSearchIndexArtifactData()
  return {
    entries: payload.entries,
    characters: payload.characters,
    payload,
    version: contentHash(JSON.stringify(payload)),
    legacyEntries,
    legacyVersion: contentHash(JSON.stringify(legacyEntries)),
  }
})
