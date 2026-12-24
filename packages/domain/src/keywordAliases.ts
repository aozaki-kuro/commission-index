import type { KeywordAliasEntry } from './aliases'
import {
  ALIAS_SPLIT_PATTERN,
  mergeNormalizedAliasRows,
  normalizeCaseInsensitiveAliases,
  normalizeCollapsedKey,
  normalizeCollapsedName,
  normalizeCollapsedTerm,
  parseAliasesJsonWith,
} from './aliasCore'

// Trims and collapses whitespace runs; '' (not null) for a blank value.
export const normalizeKeyword = normalizeCollapsedTerm

export function normalizeKeywordKey(value: string): string {
  return normalizeKeyword(value).toLowerCase()
}

export const normalizeKeywordBaseTerm = normalizeCollapsedName
export const normalizeKeywordAliasKey = normalizeCollapsedKey

export function splitKeywordTerms(keyword: string | null | undefined) {
  return (keyword ?? '')
    .split(ALIAS_SPLIT_PATTERN)
    .map(item => normalizeKeywordBaseTerm(item))
    .filter((item): item is string => Boolean(item))
}

export const normalizeKeywordAliases = normalizeCaseInsensitiveAliases

export function parseKeywordAliasesJson(value: string): string[] {
  return parseAliasesJsonWith(value, normalizeKeywordAliases)
}

export function mergeKeywordAliasRows(
  rows: Iterable<{ baseKeyword: string, aliases: string[] | string }>,
): Map<string, KeywordAliasEntry> {
  return mergeNormalizedAliasRows(
    rows,
    row => row.baseKeyword,
    row => row.aliases,
    (baseKeyword, aliases) => ({ baseKeyword, aliases }),
    entry => entry.baseKeyword,
  )
}

// Case-insensitive dedupe that keeps the first spelling and order; blank entries are dropped before counting.
export function dedupeKeywords(keywords: Iterable<string>, maxCount = Number.POSITIVE_INFINITY): string[] {
  if (maxCount <= 0) {
    return []
  }

  const uniqueKeywords: string[] = []
  const seen = new Set<string>()

  for (const keyword of keywords) {
    const normalized = normalizeKeyword(keyword)
    if (!normalized) {
      continue
    }

    const key = normalized.toLowerCase()
    if (seen.has(key)) {
      continue
    }

    seen.add(key)
    uniqueKeywords.push(normalized)

    if (uniqueKeywords.length >= maxCount) {
      break
    }
  }

  return uniqueKeywords
}
