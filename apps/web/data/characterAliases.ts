import type { CharacterAliasEntry } from '@commission-index/domain'
import { buildCharacterAliasesMap, mergeCharacterAliasRows } from '@commission-index/domain'
import { cachedOutsideDev } from './cachedOutsideDev'
import { getGeneratedFactSourceContent } from './generatedFactSource'

function loadCharacterAliases(): CharacterAliasEntry[] {
  return Array.from(mergeCharacterAliasRows(getGeneratedFactSourceContent().characterAliases).values()).toSorted(
    (a, b) => a.characterName.localeCompare(b.characterName, 'ja'),
  )
}

export const getCharacterAliases: () => CharacterAliasEntry[] = cachedOutsideDev(loadCharacterAliases)

export const getCharacterAliasesMap: () => Map<string, string[]> = cachedOutsideDev(() =>
  buildCharacterAliasesMap(getCharacterAliases()),
)
