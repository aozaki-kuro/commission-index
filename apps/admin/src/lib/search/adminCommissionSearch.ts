import type {
  AdminCommissionSearchRow,
  CharacterRow,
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

interface AdminCharacterEntryCache {
  characterById: Map<number, CharacterRow>
  entriesByRow: WeakMap<AdminCommissionSearchRow, AdminCommissionSearchEntry>
}

interface AdminAliasEntryCache {
  aliasesMap: Map<string, string[]>
  byCharacters: WeakMap<readonly CharacterRow[], AdminCharacterEntryCache>
}

const EMPTY_CHARACTERS: readonly CharacterRow[] = []
const adminEntryCacheByAliases = new WeakMap<CreatorAliasRow[], AdminAliasEntryCache>()

function getAdminSearchCache(
  creatorAliases: CreatorAliasRow[],
  characters: readonly CharacterRow[],
) {
  let aliasCache = adminEntryCacheByAliases.get(creatorAliases)
  if (!aliasCache) {
    aliasCache = {
      aliasesMap: buildCreatorAliasesMap(creatorAliases, { caseInsensitive: true }),
      byCharacters: new WeakMap(),
    }
    adminEntryCacheByAliases.set(creatorAliases, aliasCache)
  }

  let characterCache = aliasCache.byCharacters.get(characters)
  if (!characterCache) {
    characterCache = {
      characterById: new Map(characters.map(character => [character.id, character])),
      entriesByRow: new WeakMap(),
    }
    aliasCache.byCharacters.set(characters, characterCache)
  }

  return {
    aliasesMap: aliasCache.aliasesMap,
    characterById: characterCache.characterById,
    entriesByRow: characterCache.entriesByRow,
  }
}

export function buildAdminCommissionSearchEntries(
  rows: AdminCommissionSearchRow[],
  creatorAliases: CreatorAliasRow[],
  characters: readonly CharacterRow[] = EMPTY_CHARACTERS,
): AdminCommissionSearchEntry[] {
  const { aliasesMap, characterById, entriesByRow } = getAdminSearchCache(creatorAliases, characters)

  return rows.map((row) => {
    const cached = entriesByRow.get(row)
    if (cached)
      return cached

    const character = characterById.get(row.characterId)
    const entry: AdminCommissionSearchEntry = {
      characterId: row.characterId,
      id: row.id,
      searchText: buildCommissionSearchMetadata({
        characterName: row.characterName,
        characterNameJa: character?.nameJa,
        characterNameZhTw: character?.nameZhTw,
        characterSearchAliases: character?.searchAliases,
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
