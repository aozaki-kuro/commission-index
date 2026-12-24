import type { CharacterAliasEntry } from './aliases'
import {
  mergeNormalizedAliasRows,
  normalizeCaseInsensitiveAliases,
  normalizeCollapsedKey,
  normalizeCollapsedName,
  parseAliasesJsonWith,
} from './aliasCore'

export const normalizeCharacterAliasName = normalizeCollapsedName
export const normalizeCharacterAliasKey = normalizeCollapsedKey
export const normalizeCharacterAliases = normalizeCaseInsensitiveAliases

export function parseCharacterAliasesJson(value: string): string[] {
  return parseAliasesJsonWith(value, normalizeCharacterAliases)
}

export function mergeCharacterAliasRows(
  rows: Iterable<{ characterName: string, aliases: string[] | string }>,
): Map<string, CharacterAliasEntry> {
  return mergeNormalizedAliasRows(
    rows,
    row => row.characterName,
    row => row.aliases,
    (characterName, aliases) => ({ characterName, aliases }),
    entry => entry.characterName,
  )
}
