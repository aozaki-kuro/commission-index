import type { CharacterRecord, KeywordAliasEntry } from '@commission-index/domain'
import {
  collectCharacterSearchTerms,
  normalizeCharacterAliasKey,
  normalizeKeywordAliasKey,
  splitKeywordTerms,
} from '@commission-index/domain'

export interface BrowseTermCount {
  name: string
  count: number
}

type TermCounts = Map<string, { term: string, count: number }>

function countTerm(counts: TermCounts, key: string, term: string) {
  const previous = counts.get(key)
  if (previous)
    previous.count += 1
  else
    counts.set(key, { term, count: 1 })
}

/**
 * Lists non-character secondary tags across all visible works, collapsing keyword aliases to
 * their base keyword and excluding canonical/localized character names and search aliases,
 * ranked by work count then name.
 */
export function buildTagBrowseTerms(
  orderedCharacters: readonly CharacterRecord[],
  keywordAliases: KeywordAliasEntry[],
): BrowseTermCount[] {
  const baseKeywordByKey = new Map<string, string>()
  for (const row of keywordAliases) {
    for (const term of [row.baseKeyword, ...row.aliases]) {
      const key = normalizeKeywordAliasKey(term)
      if (key && !baseKeywordByKey.has(key))
        baseKeywordByKey.set(key, row.baseKeyword)
    }
  }

  const visibleCharacters = orderedCharacters
    .map(character => ({
      ...character,
      commissions: character.commissions.filter(commission => !commission.Hidden),
    }))
    .filter(character => character.commissions.length > 0)

  const characterKeySet = new Set<string>()
  for (const character of visibleCharacters) {
    for (const term of collectCharacterSearchTerms(character)) {
      const key = normalizeCharacterAliasKey(term)
      if (key)
        characterKeySet.add(key)
    }
  }

  const counts: TermCounts = new Map()
  for (const character of visibleCharacters) {
    for (const commission of character.commissions) {
      const seen = new Set<string>()
      for (const term of splitKeywordTerms(commission.Keyword)) {
        if (characterKeySet.has(normalizeCharacterAliasKey(term) ?? ''))
          continue
        const canonical = baseKeywordByKey.get(normalizeKeywordAliasKey(term) ?? '') ?? term
        if (characterKeySet.has(normalizeCharacterAliasKey(canonical) ?? ''))
          continue
        const key = normalizeKeywordAliasKey(canonical)
        if (!key || seen.has(key))
          continue
        seen.add(key)
        countTerm(counts, key, canonical)
      }
    }
  }

  return [
    ...counts.values(),
  ]
    .toSorted((a, b) => b.count - a.count || a.term.localeCompare(b.term))
    .map(item => ({ name: item.term, count: item.count }))
}
