import type {
  AdminCommissionSearchRow,
  CreatorAliasRow,
} from '@commission-index/domain'
import {
  buildCommissionSearchMetadata,
  buildCreatorAliasesMap,
  normalizeKeywordKey,
} from '@commission-index/domain'

export interface AdminCommissionSearchEntry {
  characterId: number
  id: number
  searchText: string
}

export const normalizeAdminSearchQuery = normalizeKeywordKey

interface AdminAliasEntryCache {
  aliasesMap: Map<string, string[]>
  entriesByRow: WeakMap<AdminCommissionSearchRow, AdminCommissionSearchEntry>
}

const adminEntryCacheByAliases = new WeakMap<CreatorAliasRow[], AdminAliasEntryCache>()

function getAdminAliasEntryCache(creatorAliases: CreatorAliasRow[]): AdminAliasEntryCache {
  const cached = adminEntryCacheByAliases.get(creatorAliases)
  if (cached)
    return cached

  const next: AdminAliasEntryCache = {
    aliasesMap: buildCreatorAliasesMap(creatorAliases, { caseInsensitive: true }),
    entriesByRow: new WeakMap(),
  }
  adminEntryCacheByAliases.set(creatorAliases, next)
  return next
}

export function buildAdminCommissionSearchEntries(
  rows: AdminCommissionSearchRow[],
  creatorAliases: CreatorAliasRow[],
): AdminCommissionSearchEntry[] {
  const { aliasesMap, entriesByRow } = getAdminAliasEntryCache(creatorAliases)

  return rows.map((row) => {
    const cached = entriesByRow.get(row)
    if (cached)
      return cached

    const entry: AdminCommissionSearchEntry = {
      characterId: row.characterId,
      id: row.id,
      searchText: buildCommissionSearchMetadata({
        characterName: row.characterName,
        creatorAliasesMap: aliasesMap,
        creatorSearchTextMode: 'raw',
        creatorSuggestionMode: 'raw',
        description: row.description,
        design: row.design,
        commissionDate: row.commissionDate,
        creatorName: row.creatorName,
        fileName: row.fileName,
        keyword: row.keyword,
        includeDelimitedDate: true,
        includeSuggestions: false,
        caseInsensitiveCreatorAliases: true,
      }).searchText,
    }
    entriesByRow.set(row, entry)
    return entry
  })
}
