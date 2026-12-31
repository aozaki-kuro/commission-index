import type { CharacterStatus } from '@commission-index/domain'
import {
  buildCommissionSearchDomKey,
  buildCommissionSearchMetadata,
} from '@commission-index/domain'
import { cachedOutsideDev } from '@data/cachedOutsideDev'
import { getCharacterAliasesMap } from '@data/characterAliases'
import { getCommissionDataMap } from '@data/commissionData'
import { getCharacterRecords } from '@data/commissionRecords'
import { getCreatorAliasesMap } from '@data/creatorAliases'
import { getKeywordAliasesMap } from '@data/keywordAliases'
import { getCharacterSectionId } from '@lib/characters/nav'
import { contentHash } from '@lib/utils/contentHash'

export interface HomeSearchEntry {
  publicId: string
  domKey: string
  sectionId: string
  status: CharacterStatus
  yearKey: string | null
  searchText: string
  searchSuggest: string
}

export interface HomeSearchEntriesArtifact {
  entries: HomeSearchEntry[]
  /** Truncated SHA-256 of the serialized entries — names `/search/home-search-entries.<v>.json`. */
  version: string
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

function buildHomeSearchEntries(): HomeSearchEntry[] {
  const records = getCharacterRecords()
  const commissionMap = getCommissionDataMap()
  const characterAliasesMap = getCharacterAliasesMap()
  const creatorAliasesMap = getCreatorAliasesMap()
  const keywordAliasesMap = getKeywordAliasesMap()
  const orderedRecords = [
    ...records.filter(record => record.status === 'active'),
    ...records.filter(record => record.status === 'archived'),
  ]
  const entries: HomeSearchEntry[] = []

  for (const record of orderedRecords) {
    const characterName = record.name
    const commissions = commissionMap.get(characterName)?.Commissions ?? []
    const sectionId = getCharacterSectionId(characterName)

    for (const commission of commissions) {
      if (commission.Hidden)
        continue

      const metadata = buildCommissionSearchMetadata({
        characterName,
        commissionDate: commission.commissionDate,
        creatorName: commission.creatorName,
        design: commission.Design,
        description: commission.Description,
        keyword: commission.Keyword,
        characterAliasesMap,
        creatorAliasesMap,
        keywordAliasesMap,
        creatorSuggestionMode: 'normalized',
        creatorSearchTextMode: 'normalized',
      })

      entries.push({
        publicId: commission.publicId,
        domKey: buildCommissionSearchDomKey(sectionId, commission.publicId),
        sectionId,
        status: record.status,
        yearKey: extractYearKey(commission.commissionDate),
        searchText: metadata.searchText.trim(),
        searchSuggest: metadata.searchSuggestionText,
      })
    }
  }

  return entries
}

/**
 * Entries plus their content hash. The page's data-search-index-version and the search-entries endpoint
 * both read this so the advertised version and the served file cannot disagree.
 */
export const buildHomeSearchEntriesArtifact = cachedOutsideDev((): HomeSearchEntriesArtifact => {
  const entries = buildHomeSearchEntries()
  return {
    entries,
    version: contentHash(JSON.stringify(entries)),
  }
})
