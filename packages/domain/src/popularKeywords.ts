import type { SearchSuggestionAliasGroup, SuggestionRows } from './search'
import { normalizeCreatorName } from './creatorAliases'
import { dedupeKeywords } from './keywordAliases'
import { parseSuggestionRows } from './search'

export const MAX_FEATURED_KEYWORDS = 6
export const MAX_VISIBLE_POPULAR_KEYWORDS = 6

const FEATURED_KEYWORD_COLLAPSE_SEED = 0x9E3779B9
const normalizeKeywordVariantKey = (value: string) => value.trim().toLowerCase()
const aliasKeyLookupCache = new WeakMap<SearchSuggestionAliasGroup[], Map<string, string>>()

/**
 * Ranks suggestion terms from already-parsed suggestion rows (Date rows skipped, one primary Creator per entry).
 */
export function buildPopularKeywordPoolFromSuggestionRows(
  rowsList: Iterable<SuggestionRows>,
  maxKeywords: number,
): string[] {
  const termStats = new Map<string, { term: string, count: number }>()

  for (const parsedRows of rowsList) {
    let hasPrimaryCreatorInEntry = false

    for (const { source, term } of parsedRows.values()) {
      if (source === 'Date') {
        continue
      }

      if (source === 'Creator' && hasPrimaryCreatorInEntry) {
        continue
      }

      const normalizedTerm = source === 'Creator'
        ? (normalizeCreatorName(term) ?? term.trim())
        : term.trim()

      if (!normalizedTerm) {
        continue
      }

      const key = normalizedTerm.toLowerCase()
      const previous = termStats.get(key)
      if (previous) {
        previous.count += 1
      }
      else {
        termStats.set(key, {
          term: normalizedTerm,
          count: 1,
        })
      }

      if (source === 'Creator') {
        hasPrimaryCreatorInEntry = true
      }
    }
  }

  return [
    ...termStats.values(),
  ]
    .toSorted((left, right) => {
      if (left.count !== right.count) {
        return right.count - left.count
      }

      return left.term.localeCompare(right.term)
    })
    .slice(0, maxKeywords)
    .map(item => item.term)
}

/**
 * Ranks suggestion terms by how many entries carry them (Date rows skipped, one primary Creator per entry).
 * Product contract: the admin Suggestion options and the web fallback pool both rank through this function and
 * differ only in `maxKeywords`.
 */
export function buildPopularKeywordPoolFromSuggestTexts(suggestTexts: Iterable<string>, maxKeywords: number): string[] {
  function* parsedRowsIterator() {
    for (const suggestText of suggestTexts) {
      yield parseSuggestionRows(suggestText)
    }
  }

  return buildPopularKeywordPoolFromSuggestionRows(parsedRowsIterator(), maxKeywords)
}

export function createSeededRandom(seed: number) {
  let state = seed >>> 0 || 0x6D2B79F5

  return () => {
    state += 0x6D2B79F5
    let mixed = Math.imul(state ^ (state >>> 15), state | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffleKeywords(keywords: string[], seed: number) {
  const shuffled = [...keywords]
  const random = createSeededRandom(seed)

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1))
    const current = shuffled[index]
    shuffled[index] = shuffled[swapIndex]
    shuffled[swapIndex] = current
  }

  return shuffled
}

export function getPopularKeywordBatch(keywords: string[], page: number, batchSize: number) {
  if (keywords.length <= batchSize)
    return keywords

  const seed = (keywords.length * 2654435761 + (page + 1) * 1013904223) >>> 0
  return shuffleKeywords(keywords, seed).slice(0, batchSize)
}

function getAliasKeyLookup(aliasGroups: SearchSuggestionAliasGroup[]) {
  const cached = aliasKeyLookupCache.get(aliasGroups)
  if (cached)
    return cached

  const keyToGroup = new Map<string, string>()

  for (const group of aliasGroups) {
    const uniqueTerms = [
      ...new Set(
        [group.term, ...group.aliases]
          .map(term => normalizeKeywordVariantKey(term))
          .filter((term): term is string => Boolean(term)),
      ),
    ]
    if (uniqueTerms.length < 2)
      continue

    const existingGroup = uniqueTerms.map(term => keyToGroup.get(term)).find(Boolean)
    const groupKey = existingGroup ?? uniqueTerms[0]

    for (const term of uniqueTerms) {
      keyToGroup.set(term, groupKey)
    }
  }

  aliasKeyLookupCache.set(aliasGroups, keyToGroup)
  return keyToGroup
}

export function collapseAliasKeywordVariants(
  keywords: string[],
  aliasGroups: SearchSuggestionAliasGroup[],
  seed: number,
) {
  if (keywords.length === 0 || aliasGroups.length === 0)
    return keywords

  const aliasKeyLookup = getAliasKeyLookup(aliasGroups)
  if (aliasKeyLookup.size === 0)
    return keywords

  const candidatesByGroup = new Map<string, string[]>()
  const seenCandidateKeysByGroup = new Map<string, Set<string>>()

  for (const keyword of keywords) {
    const normalizedKeyword = normalizeKeywordVariantKey(keyword)
    if (!normalizedKeyword)
      continue
    const groupKey = aliasKeyLookup.get(normalizedKeyword)
    if (!groupKey)
      continue

    let seenKeys = seenCandidateKeysByGroup.get(groupKey)
    if (!seenKeys) {
      seenKeys = new Set<string>()
      seenCandidateKeysByGroup.set(groupKey, seenKeys)
    }
    if (seenKeys.has(normalizedKeyword))
      continue
    seenKeys.add(normalizedKeyword)

    const candidates = candidatesByGroup.get(groupKey) ?? []
    candidates.push(keyword.trim())
    candidatesByGroup.set(groupKey, candidates)
  }

  const selectedTermByGroup = new Map<string, string>()
  const random = createSeededRandom(seed ^ candidatesByGroup.size)
  for (const [groupKey, candidates] of candidatesByGroup) {
    if (candidates.length === 0)
      continue
    if (candidates.length === 1) {
      selectedTermByGroup.set(groupKey, candidates[0])
      continue
    }

    const selectedIndex = Math.floor(random() * candidates.length)
    selectedTermByGroup.set(groupKey, candidates[selectedIndex])
  }

  const collapsedKeywords: string[] = []
  const emittedAliasGroups = new Set<string>()
  const emittedKeywordKeys = new Set<string>()

  for (const keyword of keywords) {
    const normalizedKeyword = normalizeKeywordVariantKey(keyword)
    if (!normalizedKeyword)
      continue

    const groupKey = aliasKeyLookup.get(normalizedKeyword)
    if (!groupKey) {
      if (emittedKeywordKeys.has(normalizedKeyword))
        continue
      emittedKeywordKeys.add(normalizedKeyword)
      collapsedKeywords.push(keyword.trim())
      continue
    }
    if (emittedAliasGroups.has(groupKey))
      continue

    emittedAliasGroups.add(groupKey)
    const selectedTerm = selectedTermByGroup.get(groupKey) ?? keyword.trim()
    const selectedTermKey = normalizeKeywordVariantKey(selectedTerm)
    if (!selectedTermKey || emittedKeywordKeys.has(selectedTermKey))
      continue

    emittedKeywordKeys.add(selectedTermKey)
    collapsedKeywords.push(selectedTerm)
  }

  return collapsedKeywords
}

export function computeFeaturedKeywordChips(
  featured: string[],
  aliasGroups: SearchSuggestionAliasGroup[],
): string[] {
  const deduped = dedupeKeywords(featured, MAX_FEATURED_KEYWORDS)
  return collapseAliasKeywordVariants(deduped, aliasGroups, FEATURED_KEYWORD_COLLAPSE_SEED)
    .slice(0, MAX_VISIBLE_POPULAR_KEYWORDS)
}
