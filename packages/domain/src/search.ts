import type Fuse from 'fuse.js'
import { normalizeDateQueryToken, parseDateSearchInput } from './dateSearch'

export type SuggestionSource = 'Character' | 'Creator' | 'Keyword' | 'Date'

export interface Suggestion {
  term: string
  count: number
  sources: SuggestionSource[]
}

export type FilteredSuggestion = Suggestion & {
  matchedCount: number
}

export type SuggestionTokenOperator = 'exclude' | 'or' | 'and' | null

export interface SearchEntryLike {
  id: number
  searchText: string
}

export type SuggestionRows = Map<string, { source: SuggestionSource, term: string }>

export interface SearchSuggestionAliasGroup {
  term: string
  aliases: string[]
}

export interface SuggestionEntryLike {
  id: number
  suggestionRows: SuggestionRows
}

export interface SearchIndexLike<T extends SearchEntryLike> {
  cacheKey?: object
  entries: T[]
  allIds: Set<number>
  strictTermIndex?: Map<string, Set<number>>
  maskedTermIndex?: Map<string, Set<number>>
  fuse: Fuse<T> | null
}

interface PreparedSuggestion {
  suggestion: Suggestion
  normalizedTerm: string
  normalizedMatchToken: string
  wordBoundaryTailTokens: string[]
  wordTokens: string[]
  hasMaskWildcard: boolean
  isDateSuggestion: boolean
  monthSortKey: number | null
}

interface PreparedSuggestionsBucket {
  all: PreparedSuggestion[]
  nonDate: PreparedSuggestion[]
}

interface EntryLookupCache {
  lowerTextById: Map<number, string>
  nonAsciiCharIndex: Map<string, Set<number>> | null
}

interface SuggestionMatch {
  suggestion: Suggestion
  contextCount: number
  rank: 0 | 1 | 2 | 3 | 4
  isDateSuggestion: boolean
  monthSortKey: number | null
}

interface ParsedFuseQuery {
  normalizedRawQuery: string
  tokens: string[]
  fuseQuery: string
}

interface ParsedSuggestionInputState {
  suggestionQuery: string
  suggestionContextQuery: string
  suggestionOperator: SuggestionTokenOperator
  suggestionIsExclusion: boolean
}

const normalize = (s: string) => s.trim().toLowerCase()
const ESCAPE_REGEXP_PATTERN = /[.*+?^${}()|[\]\\]/g
const SUGGESTION_MATCH_TOKEN_PATTERN = /[\s"'`]+/g
const TOKENIZE_QUERY_PATTERN = /!?"[^"]*"|\S+/g
const TRAILING_TOKEN_SEPARATOR_PATTERN = /[\s|!]$/
const TRAILING_WHITESPACE_PATTERN = /\s+$/
const WHITESPACE_CHAR_PATTERN = /\s/
const SEARCH_TEXT_TOKEN_PATTERN = /[a-z0-9_*]+/g
const HAS_ASCII_WORD_CHAR_PATTERN = /[a-z0-9_]/
const MASKED_ASCII_TERM_PATTERN = /^[a-z0-9_*]+$/
const NUMERIC_ONLY_PATTERN = /^\d+$/
const ASCII_SUGGESTION_WORD_CHAR_PATTERN = /[a-z0-9*]/
const ASCII_SUGGESTION_QUERY_PATTERN = /^[\x21-\x7E]+$/
const MIN_FUZZY_WORD_LENGTH = 4
const NORMALIZE_PIPE_PATTERN = /\s*\|\s*/g
const NORMALIZE_NEGATION_PATTERN = /(^|\s)!\s*/g
const NORMALIZE_MULTI_SPACE_PATTERN = /\s+/g
const QUOTED_TOKEN_BOUNDARY_PATTERN = /("[^"]*")(?=[^\s|!])/g
const QUOTED_SEGMENT_SPLIT_PATTERN = /("[^"]*")/
const PIPE_CHAR_PATTERN = /\|/g
const DATE_INDEX_TOKEN_PATTERN = /^date_ym?_\d{4}(?:_\d{2})?$/
const HAS_DIGIT_PATTERN = /\d/
const LIKELY_DATE_QUERY_PATTERN = /^[\d./-]+$/
const PREVIEW_PART_SUFFIX_PATTERN = /\s*\((?:preview|part\s*\d+)\)$/i
const escapeRegExp = (s: string) => s.replace(ESCAPE_REGEXP_PATTERN, '\\$&')

function isFoldableKatakanaCode(code: number): boolean {
  return (code >= 0x30A1 && code <= 0x30F6) || code === 0x30FD || code === 0x30FE
}

export function foldJapaneseKana(value: string): string {
  let firstKatakanaIndex = -1
  for (let i = 0; i < value.length; i += 1) {
    if (isFoldableKatakanaCode(value.charCodeAt(i))) {
      firstKatakanaIndex = i
      break
    }
  }
  if (firstKatakanaIndex === -1)
    return value

  let out = value.slice(0, firstKatakanaIndex)
  let chunkStart = firstKatakanaIndex
  for (let i = firstKatakanaIndex; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (isFoldableKatakanaCode(code)) {
      if (i > chunkStart)
        out += value.slice(chunkStart, i)
      out += String.fromCharCode(code - 0x60)
      chunkStart = i + 1
    }
  }
  if (chunkStart < value.length)
    out += value.slice(chunkStart)
  return out
}

function normalizeSuggestionMatchToken(term: string) {
  return foldJapaneseKana(normalize(term).replace(SUGGESTION_MATCH_TOKEN_PATTERN, ''))
}
const indexedTermPattern = /^[a-z0-9_]+$/
const ASCII_WORD_START_PATTERN = /^\w/
const ASCII_WORD_END_PATTERN = /\w$/
const MAX_QUERY_CACHE_SIZE = 300
const MAX_PARSED_QUERY_CACHE_SIZE = 300
const MAX_PARSED_SUGGESTION_ROWS_CACHE_SIZE = 2000
const BASE_SEARCH_FUSE_OPTIONS = {
  threshold: 0.33,
  ignoreLocation: true,
  includeScore: false,
  minMatchCharLength: 1,
  useExtendedSearch: true,
} as const
let fuseModulePromise: Promise<typeof import('fuse.js')> | null = null
const EMPTY_IDS = new Set<number>()
const EMPTY_STRING_SET = new Set<string>()
const searchIndexCache = new WeakMap<object, unknown>()
const hydratedFuseCache = new WeakMap<object, unknown>()
const pendingFuseCache = new WeakMap<object, Promise<unknown>>()
const sortedStrictTermsCache = new WeakMap<Map<string, Set<number>>, string[]>()
const maskedTermIndexByStrictIndex = new WeakMap<Map<string, Set<number>>, Map<string, Set<number>>>()
const entryLookupCache = new WeakMap<object, EntryLookupCache>()
const matchedIdsCache = new WeakMap<object, Map<string, Set<number>>>()
const strictTermMatchesCache = new WeakMap<object, Map<string, Set<number>>>()
const fuzzyWordMatchesCache = new WeakMap<object, Map<string, Set<number>>>()
const preparedSuggestionsCache = new WeakMap<Suggestion[], PreparedSuggestionsBucket>()
const parsedFuseQueryCache = new Map<string, ParsedFuseQuery>()
const parsedSuggestionRowsCache = new Map<string, SuggestionRows>()
const suggestionEntriesByIdCache = new WeakMap<
  SuggestionEntryLike[],
  Map<number, SuggestionEntryLike>
>()
const contextTermCountsCache = new WeakMap<
  SuggestionEntryLike[],
  WeakMap<Set<number>, Map<string, number>>
>()
const relatedSuggestionTermsCache = new WeakMap<
  SuggestionEntryLike[],
  WeakMap<SearchSuggestionAliasGroup[], Map<string, string[]>>
>()

function setLruCacheEntry<K, V>(cache: Map<K, V>, key: K, value: V, limit: number) {
  if (cache.has(key))
    cache.delete(key)
  cache.set(key, value)
  if (cache.size > limit) {
    const oldestKey = cache.keys().next().value as K | undefined
    if (oldestKey !== undefined)
      cache.delete(oldestKey)
  }
  return value
}

function getStrictTermCacheKey<T extends SearchEntryLike>(index: SearchIndexLike<T>) {
  return index.cacheKey ?? (index as object)
}

function getQueryCache<T extends SearchEntryLike>(index: SearchIndexLike<T>) {
  const cacheKey = index.fuse ?? index.cacheKey ?? (index as object)
  const cached = matchedIdsCache.get(cacheKey)
  if (cached)
    return cached
  const next = new Map<string, Set<number>>()
  matchedIdsCache.set(cacheKey, next)
  return next
}

function extractWordBoundaryTailTokens(normalizedTerm: string): string[] {
  const tails: string[] = []
  for (let i = 1; i < normalizedTerm.length; i += 1) {
    if (
      ASCII_SUGGESTION_WORD_CHAR_PATTERN.test(normalizedTerm[i])
      && !ASCII_SUGGESTION_WORD_CHAR_PATTERN.test(normalizedTerm[i - 1])
    ) {
      const tail = normalizeSuggestionMatchToken(normalizedTerm.slice(i))
      if (tail)
        tails.push(tail)
    }
  }
  return tails
}

function getPreparedSuggestions(suggestions: Suggestion[]): PreparedSuggestionsBucket {
  const cached = preparedSuggestionsCache.get(suggestions)
  if (cached)
    return cached
  const all: PreparedSuggestion[] = []
  const nonDate: PreparedSuggestion[] = []
  for (const suggestion of suggestions) {
    const isDateSuggestion = suggestion.sources.includes('Date')
    const parsed = isDateSuggestion
      ? parseDateSearchInput(suggestion.term)
      : null
    const normalizedTerm = normalize(suggestion.term)
    const normalizedMatchToken = normalizeSuggestionMatchToken(suggestion.term)
    const item: PreparedSuggestion = {
      suggestion,
      normalizedTerm,
      normalizedMatchToken,
      wordBoundaryTailTokens: extractWordBoundaryTailTokens(normalizedTerm),
      wordTokens: normalizedTerm.match(SEARCH_TEXT_TOKEN_PATTERN) ?? [],
      hasMaskWildcard: normalizedMatchToken.includes('*'),
      isDateSuggestion,
      monthSortKey:
        isDateSuggestion && parsed?.month
          ? Number(`${parsed.year}${parsed.month}`)
          : null,
    }
    all.push(item)
    if (!isDateSuggestion)
      nonDate.push(item)
  }
  const bucket = { all, nonDate }
  preparedSuggestionsCache.set(suggestions, bucket)
  return bucket
}

function getStrictTermCache<T extends SearchEntryLike>(index: SearchIndexLike<T>) {
  const cacheKey = getStrictTermCacheKey(index)
  const cached = strictTermMatchesCache.get(cacheKey)
  if (cached)
    return cached
  const next = new Map<string, Set<number>>()
  strictTermMatchesCache.set(cacheKey, next)
  return next
}

function getFuzzyWordCache<T extends SearchEntryLike>(index: SearchIndexLike<T>) {
  const cacheKey = getStrictTermCacheKey(index)
  const cached = fuzzyWordMatchesCache.get(cacheKey)
  if (cached)
    return cached
  const next = new Map<string, Set<number>>()
  fuzzyWordMatchesCache.set(cacheKey, next)
  return next
}

function getMaskedTermIndex<T extends SearchEntryLike>(index: SearchIndexLike<T>): Map<string, Set<number>> | undefined {
  if (index.maskedTermIndex)
    return index.maskedTermIndex
  if (index.strictTermIndex)
    return maskedTermIndexByStrictIndex.get(index.strictTermIndex)
  return undefined
}

function getSortedStrictTerms(strictTermIndex: Map<string, Set<number>>): string[] {
  const cached = sortedStrictTermsCache.get(strictTermIndex)
  if (cached)
    return cached
  // Default UTF-16 code-unit order guarantees every term with a given prefix is contiguous.
  const sorted = Array.from(strictTermIndex.keys()).sort()
  sortedStrictTermsCache.set(strictTermIndex, sorted)
  return sorted
}

function lowerBound(sorted: string[], target: string): number {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (sorted[mid] < target)
      low = mid + 1
    else
      high = mid
  }
  return low
}

function getStrictPrefixMatches(strictTermIndex: Map<string, Set<number>>, prefix: string): Set<number> | null {
  const sortedTerms = getSortedStrictTerms(strictTermIndex)
  let firstMatch: Set<number> | null = null
  let merged: Set<number> | null = null

  for (let i = lowerBound(sortedTerms, prefix); i < sortedTerms.length; i += 1) {
    const term = sortedTerms[i]
    if (!term.startsWith(prefix))
      break
    const ids = strictTermIndex.get(term)
    if (!ids || ids.size === 0)
      continue
    if (!firstMatch) {
      firstMatch = ids
      continue
    }
    if (!merged) {
      merged = new Set(firstMatch)
    }
    for (const id of ids) merged.add(id)
  }

  return merged ?? firstMatch
}

function getMaskedPrefixMatches(maskedTermIndex: Map<string, Set<number>>, prefix: string): Set<number> | null {
  let firstMatch: Set<number> | null = null
  let merged: Set<number> | null = null

  for (const [pattern, ids] of maskedTermIndex) {
    if (prefix.length > pattern.length || ids.size === 0)
      continue
    if (!matchesMaskedPrefixAt(pattern, prefix, 0))
      continue
    if (!firstMatch) {
      firstMatch = ids
      continue
    }
    if (!merged) {
      merged = new Set(firstMatch)
    }
    for (const id of ids) merged.add(id)
  }

  return merged ?? firstMatch
}

function mergeOptionalIdSets(left: Set<number> | null, right: Set<number> | null): Set<number> | null {
  if (!left)
    return right
  if (!right)
    return left
  const merged = new Set(left)
  for (const id of right) merged.add(id)
  return merged
}

// Reusable DP row scratch buffers (synchronous, non-reentrant) avoid inner-loop heap allocations.
let osaBufA = new Int32Array(64)
let osaBufB = new Int32Array(64)
let osaBufC = new Int32Array(64)

function ensureOsaBuffers(minSize: number) {
  if (osaBufA.length < minSize) {
    const nextSize = Math.max(minSize, osaBufA.length * 2)
    osaBufA = new Int32Array(nextSize)
    osaBufB = new Int32Array(nextSize)
    osaBufC = new Int32Array(nextSize)
  }
}

// Optimal String Alignment (Damerau-Levenshtein) DP over candidate[0..colCount-1] with early row-minimum abort.
// Wildcard `*` in `candidate` matches any single query character at zero cost (e.g. `ak*shi`).
// Returns the final DP row buffer on completion, or null if every cell in some row exceeded `maxDist`.
function runOsaTable(query: string, candidate: string, colCount: number, maxDist: number): Int32Array | null {
  const m = query.length
  ensureOsaBuffers(colCount + 1)

  let prevPrev = osaBufA
  let prev = osaBufB
  let curr = osaBufC
  for (let j = 0; j <= colCount; j += 1) prev[j] = j

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i
    let rowMin = i
    const qChar = query[i - 1]
    for (let j = 1; j <= colCount; j += 1) {
      const cChar = candidate[j - 1]
      const cost = (cChar === '*' || qChar === cChar)
        ? 0
        : 1
      let val = prev[j] + 1
      const ins = curr[j - 1] + 1
      const sub = prev[j - 1] + cost
      if (ins < val)
        val = ins
      if (sub < val)
        val = sub
      if (
        i > 1
        && j > 1
        && (candidate[j - 2] === '*' || qChar === candidate[j - 2])
        && (cChar === '*' || query[i - 2] === cChar)
      ) {
        const trans = prevPrev[j - 2] + 1
        if (trans < val)
          val = trans
      }
      curr[j] = val
      if (val < rowMin)
        rowMin = val
    }
    if (rowMin > maxDist)
      return null
    const swap = prevPrev
    prevPrev = prev
    prev = curr
    curr = swap
  }

  return prev
}

function osaDistance(query: string, candidate: string, maxDist: number): number {
  const n = candidate.length
  if (Math.abs(query.length - n) > maxDist)
    return maxDist + 1

  const finalRow = runOsaTable(query, candidate, n, maxDist)
  return finalRow
    ? finalRow[n]
    : maxDist + 1
}

function matchesCharAt(candidateChar: string, queryChar: string): boolean {
  return candidateChar === '*' || candidateChar === queryChar
}

// Anchoring fuzzy prefixes to the word start (or an adjacent transposition of the first two letters)
// allows typo-tolerant prefix matches like "saze" -> "saizenrian" without triggering mid-word noise
// like "ise"/"isek" -> "suisei"/"sekai".
function sharesWordStartAnchor(query: string, candidate: string): boolean {
  if (!query || !candidate)
    return false
  if (matchesCharAt(candidate[0], query[0]))
    return true
  return query.length >= 4
    && candidate.length >= 2
    && matchesCharAt(candidate[0], query[1])
    && matchesCharAt(candidate[1], query[0])
}

// Single-pass prefix DP: column `j` in `finalRow` equals OSA(query, candidate[0..j-1]),
// so checking finalRow[minPrefix..maxPrefix] tests every prefix length without slicing or repeating DP.
function matchesFuzzyPrefix(query: string, candidate: string, maxDist: number): boolean {
  if (!sharesWordStartAnchor(query, candidate))
    return false
  const minPrefix = Math.max(1, query.length - maxDist)
  const maxPrefix = Math.min(candidate.length, query.length + maxDist)
  const finalRow = runOsaTable(query, candidate, maxPrefix, maxDist)
  if (!finalRow)
    return false
  for (let prefixLen = minPrefix; prefixLen <= maxPrefix; prefixLen += 1) {
    if (finalRow[prefixLen] <= maxDist)
      return true
  }
  return false
}

// Word-start 2-char-anchored subsequence: matches abbreviated/misspelled long names like
// "saza" -> "saizenrian" while rejecting unrelated words ("saza" !-> "sailor", "swim" !-> "summer").
function matchesAnchoredSubsequence(query: string, candidate: string): boolean {
  if (query.length < MIN_FUZZY_WORD_LENGTH || candidate.length <= query.length)
    return false
  if (!matchesCharAt(candidate[0], query[0]) || !matchesCharAt(candidate[1], query[1]))
    return false

  let qi = 2
  for (let ci = 2; ci < candidate.length && qi < query.length; ci += 1) {
    if (matchesCharAt(candidate[ci], query[qi]))
      qi += 1
  }
  return qi === query.length
}

function getFuzzyWordTermMatches<T extends SearchEntryLike>(index: SearchIndexLike<T>, term: string): Set<number> {
  if (
    term.length < MIN_FUZZY_WORD_LENGTH
    || !indexedTermPattern.test(term)
    || DATE_INDEX_TOKEN_PATTERN.test(term)
    || NUMERIC_ONLY_PATTERN.test(term)
  ) {
    return EMPTY_IDS
  }

  const fuzzyCache = getFuzzyWordCache(index)
  const cached = fuzzyCache.get(term)
  if (cached)
    return cached

  const strictTermIndex = index.strictTermIndex
  const maskedTermIndex = getMaskedTermIndex(index)
  if ((!strictTermIndex || strictTermIndex.size === 0) && (!maskedTermIndex || maskedTermIndex.size === 0)) {
    return setLruCacheEntry(fuzzyCache, term, EMPTY_IDS, MAX_QUERY_CACHE_SIZE)
  }

  const maxDist = term.length >= 8
    ? 2
    : 1
  let bestDist = maxDist
  let bestSets: Set<number>[] = []
  const prefixSets: Set<number>[] = []
  const subsequenceSets: Set<number>[] = []

  const considerMap = (map: Map<string, Set<number>> | undefined) => {
    if (!map)
      return
    for (const [candidate, ids] of map) {
      if (
        ids.size === 0
        || candidate.length < 3
        || DATE_INDEX_TOKEN_PATTERN.test(candidate)
        || NUMERIC_ONLY_PATTERN.test(candidate)
      ) {
        continue
      }
      if (Math.abs(candidate.length - term.length) <= bestDist) {
        const dist = osaDistance(term, candidate, bestDist)
        if (dist <= bestDist) {
          if (dist < bestDist) {
            bestDist = dist
            bestSets = [ids]
          }
          else {
            bestSets.push(ids)
          }
          continue
        }
      }
      if (bestSets.length === 0 && candidate.length > term.length) {
        if (matchesFuzzyPrefix(term, candidate, maxDist)) {
          prefixSets.push(ids)
        }
        else if (prefixSets.length === 0 && matchesAnchoredSubsequence(term, candidate)) {
          subsequenceSets.push(ids)
        }
      }
    }
  }

  considerMap(strictTermIndex)
  considerMap(maskedTermIndex)

  const chosenSets = bestSets.length > 0
    ? bestSets
    : prefixSets.length > 0
      ? prefixSets
      : subsequenceSets

  let result: Set<number>
  if (chosenSets.length === 0) {
    result = EMPTY_IDS
  }
  else if (chosenSets.length === 1) {
    result = chosenSets[0]
  }
  else {
    result = new Set<number>()
    for (const set of chosenSets) {
      for (const id of set) result.add(id)
    }
  }

  return setLruCacheEntry(fuzzyCache, term, result, MAX_QUERY_CACHE_SIZE)
}

function getEntryLookup<T extends SearchEntryLike>(entries: T[]): EntryLookupCache {
  const cached = entryLookupCache.get(entries)
  if (cached)
    return cached

  const lowerTextById = new Map<number, string>()
  for (const entry of entries) {
    lowerTextById.set(entry.id, foldJapaneseKana(entry.searchText.toLowerCase()))
  }

  const next: EntryLookupCache = {
    lowerTextById,
    nonAsciiCharIndex: null,
  }
  entryLookupCache.set(entries, next)
  return next
}

function getNonAsciiCharIndex<T extends SearchEntryLike>(entries: T[]): Map<string, Set<number>> {
  const lookup = getEntryLookup(entries)
  if (lookup.nonAsciiCharIndex)
    return lookup.nonAsciiCharIndex

  const charIndex = new Map<string, Set<number>>()
  for (const [id, text] of lookup.lowerTextById) {
    for (let i = 0; i < text.length; i += 1) {
      if (text.charCodeAt(i) <= 127)
        continue
      const ch = text[i]
      const ids = charIndex.get(ch)
      if (ids) {
        ids.add(id)
      }
      else {
        charIndex.set(ch, new Set([id]))
      }
    }
  }

  lookup.nonAsciiCharIndex = charIndex
  return charIndex
}

function getCandidateIdsForTerm<T extends SearchEntryLike>(index: SearchIndexLike<T>, term: string): {
  exactSingleNonAscii?: Set<number>
  candidateSets: Set<number>[] | null
  impossible: boolean
} {
  const candidateSets: Set<number>[] = []

  // Every maximal [a-z0-9_*]+ span inside `term` is bounded on both sides by either a non-word char
  // or a JS `\b` anchor, so it must exist as a whole word in `strictTermIndex` or `maskedTermIndex`.
  const maskedTermIndex = getMaskedTermIndex(index)
  if ((index.strictTermIndex && index.strictTermIndex.size > 0) || (maskedTermIndex && maskedTermIndex.size > 0)) {
    const asciiTokens = term.match(SEARCH_TEXT_TOKEN_PATTERN)
    if (asciiTokens) {
      for (const token of asciiTokens) {
        if (!HAS_ASCII_WORD_CHAR_PATTERN.test(token))
          continue
        const ids = token.includes('*')
          ? maskedTermIndex?.get(token)
          : index.strictTermIndex?.get(token)
        if (!ids || ids.size === 0) {
          return { candidateSets: null, impossible: true }
        }
        candidateSets.push(ids)
      }
    }
  }

  let hasNonAscii = false
  for (let i = 0; i < term.length; i += 1) {
    if (term.charCodeAt(i) > 127) {
      hasNonAscii = true
      break
    }
  }

  if (hasNonAscii) {
    const charIndex = getNonAsciiCharIndex(index.entries)
    if (term.length === 1) {
      return {
        exactSingleNonAscii: charIndex.get(term) ?? EMPTY_IDS,
        candidateSets: null,
        impossible: false,
      }
    }
    const seenChars = new Set<string>()
    for (let i = 0; i < term.length; i += 1) {
      if (term.charCodeAt(i) <= 127)
        continue
      const ch = term[i]
      if (seenChars.has(ch))
        continue
      seenChars.add(ch)
      const ids = charIndex.get(ch)
      if (!ids || ids.size === 0) {
        return { candidateSets: null, impossible: true }
      }
      candidateSets.push(ids)
    }
  }

  return {
    candidateSets: candidateSets.length > 0
      ? candidateSets
      : null,
    impossible: false,
  }
}

function getStrictTermMatches<T extends SearchEntryLike>(index: SearchIndexLike<T>, term: string): Set<number> {
  const termCache = getStrictTermCache(index)
  const cached = termCache.get(term)
  if (cached)
    return cached

  // Exact-match-first is intentional: once any entry has the exact term `cat`, prefix matches such
  // as `catgirl` are not added; prefix matching applies only when no exact term exists.
  const maskedTermIndex = getMaskedTermIndex(index)
  const indexedMatches = index.strictTermIndex?.get(term) ?? maskedTermIndex?.get(term)
  if (indexedMatches) {
    return setLruCacheEntry(termCache, term, indexedMatches, MAX_QUERY_CACHE_SIZE)
  }
  const isPlainAsciiTerm = indexedTermPattern.test(term)
  const isMaskedAsciiTerm = !isPlainAsciiTerm
    && MASKED_ASCII_TERM_PATTERN.test(term)
    && HAS_ASCII_WORD_CHAR_PATTERN.test(term)
  if ((index.strictTermIndex || maskedTermIndex) && (isPlainAsciiTerm || isMaskedAsciiTerm) && !DATE_INDEX_TOKEN_PATTERN.test(term)) {
    // Try prefix and masked-word prefix matching before giving up — handles partial-word queries
    // (e.g. "luc" -> "lucia") and masked names (e.g. "akashi"/"akas" -> "ak*shi") without Fuse.js.
    const prefixMatches = isPlainAsciiTerm && index.strictTermIndex
      ? getStrictPrefixMatches(index.strictTermIndex, term)
      : null
    const maskedMatches = maskedTermIndex && maskedTermIndex.size > 0
      ? getMaskedPrefixMatches(maskedTermIndex, term)
      : null
    const combined = mergeOptionalIdSets(prefixMatches, maskedMatches)
    return setLruCacheEntry(termCache, term, combined ?? EMPTY_IDS, MAX_QUERY_CACHE_SIZE)
  }

  // Fold katakana to hiragana for the non-ASCII path so kana queries match bidirectionally
  // without affecting the pure-ASCII strict/masked/fuzzy word index above.
  const foldedTerm = foldJapaneseKana(term)
  const { exactSingleNonAscii, candidateSets, impossible } = getCandidateIdsForTerm(index, foldedTerm)
  if (impossible) {
    return setLruCacheEntry(termCache, term, EMPTY_IDS, MAX_QUERY_CACHE_SIZE)
  }
  if (exactSingleNonAscii) {
    return setLruCacheEntry(termCache, term, exactSingleNonAscii, MAX_QUERY_CACHE_SIZE)
  }

  // JS \b is ASCII-only, so a term side without an ASCII word character (e.g. CJK/kana) gets no
  // boundary there; those scripts have no word separators, so a substring match is the intent.
  const leadingBoundary = ASCII_WORD_START_PATTERN.test(foldedTerm)
    ? '\\b'
    : ''
  const trailingBoundary = ASCII_WORD_END_PATTERN.test(foldedTerm)
    ? '\\b'
    : ''
  const usePlainIncludes = !leadingBoundary && !trailingBoundary
  const pattern = usePlainIncludes
    ? null
    : new RegExp(`${leadingBoundary}${escapeRegExp(foldedTerm)}${trailingBoundary}`)
  const lookup = getEntryLookup(index.entries)
  const matches = new Set<number>()

  if (candidateSets) {
    // Scan from the smallest posting list and short-circuit on the remaining posting lists.
    let smallestIndex = 0
    for (let i = 1; i < candidateSets.length; i += 1) {
      if (candidateSets[i].size < candidateSets[smallestIndex].size)
        smallestIndex = i
    }
    const primary = candidateSets[smallestIndex]
    const others = candidateSets.length > 1
      ? candidateSets.filter((_, i) => i !== smallestIndex)
      : null

    for (const id of primary) {
      if (others) {
        let inAll = true
        for (const other of others) {
          if (!other.has(id)) {
            inAll = false
            break
          }
        }
        if (!inAll)
          continue
      }
      const lowerText = lookup.lowerTextById.get(id)
      if (!lowerText)
        continue
      if (pattern
        ? pattern.test(lowerText)
        : lowerText.includes(foldedTerm)) {
        matches.add(id)
      }
    }
  }
  else {
    for (const [id, lowerText] of lookup.lowerTextById) {
      if (pattern
        ? pattern.test(lowerText)
        : lowerText.includes(foldedTerm)) {
        matches.add(id)
      }
    }
  }

  return setLruCacheEntry(termCache, term, matches.size > 0
    ? matches
    : EMPTY_IDS, MAX_QUERY_CACHE_SIZE)
}

function intersectSets(left: Set<number>, right: Set<number>): Set<number> {
  if (left.size === 0 || right.size === 0)
    return new Set<number>()
  const [smaller, larger] = left.size <= right.size
    ? [left, right]
    : [right, left]
  const result = new Set<number>()
  for (const id of smaller) {
    if (larger.has(id))
      result.add(id)
  }
  return result
}

function excludeInPlace(source: Set<number>, excluded: Set<number>) {
  if (source.size === 0 || excluded.size === 0)
    return
  if (excluded.size < source.size) {
    for (const id of excluded) {
      source.delete(id)
    }
  }
  else {
    for (const id of source) {
      if (excluded.has(id))
        source.delete(id)
    }
  }
}

const tokenizeQuery = (query: string) => query.match(TOKENIZE_QUERY_PATTERN) ?? []
function getSuggestionTokenTailStart(rawQuery: string) {
  let inQuote = false
  let tokenStart: number | null = null

  for (let i = 0; i < rawQuery.length; i += 1) {
    const char = rawQuery[i]

    if (!inQuote && (WHITESPACE_CHAR_PATTERN.test(char) || char === '|' || char === '!')) {
      tokenStart = null
      continue
    }

    if (tokenStart === null)
      tokenStart = i
    if (char === '"')
      inQuote = !inQuote
  }

  return tokenStart
}

function getParsedFuseQuery(rawQuery: string): ParsedFuseQuery {
  const cached = parsedFuseQueryCache.get(rawQuery)
  if (cached)
    return cached

  const tokens = toNormalizedQueryTokens(rawQuery)
  const parsed = {
    normalizedRawQuery: tokens.join(' '),
    tokens,
    fuseQuery: tokens.map(toFuseQueryToken).join(' '),
  }

  return setLruCacheEntry(parsedFuseQueryCache, rawQuery, parsed, MAX_PARSED_QUERY_CACHE_SIZE)
}

export function parseSuggestionInputState(rawQuery: string): ParsedSuggestionInputState {
  const emptyResult = (contextQuery: string): ParsedSuggestionInputState => ({
    suggestionQuery: '',
    suggestionContextQuery: contextQuery,
    suggestionOperator: null,
    suggestionIsExclusion: false,
  })

  if (!rawQuery.trim())
    return emptyResult('')
  if (TRAILING_TOKEN_SEPARATOR_PATTERN.test(rawQuery))
    return emptyResult(rawQuery)

  const tokenStart = getSuggestionTokenTailStart(rawQuery)
  if (tokenStart === null)
    return emptyResult(rawQuery)

  const prefix = rawQuery.slice(0, tokenStart)
  const rawToken = rawQuery.slice(tokenStart)
  const hasNegationPrefix = rawToken.startsWith('!')
  const tokenWithPossibleQuotes = hasNegationPrefix
    ? rawToken.slice(1)
    : rawToken
  const hasOpeningQuote = tokenWithPossibleQuotes.startsWith('"')
  const hasClosedQuote
    = hasOpeningQuote && tokenWithPossibleQuotes.length >= 2 && tokenWithPossibleQuotes.endsWith('"')
  const tokenBody = hasOpeningQuote
    ? (hasClosedQuote
        ? tokenWithPossibleQuotes.slice(1, -1)
        : tokenWithPossibleQuotes.slice(1)
      ).trim()
    : tokenWithPossibleQuotes.trim()
  let suggestionOperator: SuggestionTokenOperator = null

  if (tokenBody) {
    const trimmedPrefix = prefix.replace(TRAILING_WHITESPACE_PATTERN, '')
    const prefixEndsWithNegation = trimmedPrefix.at(-1) === '!'

    if (hasNegationPrefix || prefixEndsWithNegation) {
      suggestionOperator = 'exclude'
    }
    else if (trimmedPrefix.at(-1) === '|') {
      suggestionOperator = 'or'
    }
    else if (!hasClosedQuote && TRAILING_WHITESPACE_PATTERN.test(prefix) && trimmedPrefix.length > 0) {
      suggestionOperator = 'and'
    }
  }

  let suggestionContextQuery = prefix.trimEnd()
  if (
    tokenBody
    && suggestionOperator === 'exclude'
    && !hasNegationPrefix
    && suggestionContextQuery.endsWith('!')
  ) {
    suggestionContextQuery = suggestionContextQuery.slice(0, -1).trimEnd()
  }

  return {
    suggestionQuery: tokenBody,
    suggestionContextQuery,
    suggestionOperator,
    suggestionIsExclusion: suggestionOperator === 'exclude',
  }
}

function parseQueryTermToken(token: string) {
  if (!token || token === '|')
    return null

  const isNegated = token.startsWith('!')
  const rawTerm = trimWrappingQuotes(isNegated
    ? token.slice(1)
    : token)
  if (!rawTerm)
    return null

  return { isNegated, rawTerm }
}

function collectExcludedSuggestionTerms(rawQuery: string) {
  if (!rawQuery.trim())
    return EMPTY_STRING_SET

  const excludedTerms = new Set<string>()
  const tokens = tokenizeQuery(normalizeQuotedTokenBoundary(rawQuery))
  let segmentTerms: string[] = []

  for (const token of tokens) {
    if (token === '|') {
      // Exclude the full concatenation of each OR-segment (e.g. "blue dragon" → "bluedragon")
      if (segmentTerms.length > 1)
        excludedTerms.add(normalizeSuggestionMatchToken(segmentTerms.join(' ')))
      segmentTerms = []
      continue
    }

    const parsedToken = parseQueryTermToken(token)
    if (!parsedToken)
      continue
    const { rawTerm } = parsedToken

    segmentTerms.push(rawTerm)
    excludedTerms.add(normalizeSuggestionMatchToken(rawTerm))

    const normalizedDateTerm = normalizeDateQueryToken(rawTerm)
    if (normalizedDateTerm) {
      excludedTerms.add(normalizeSuggestionMatchToken(normalizedDateTerm))
    }
  }

  // Flush final segment
  if (segmentTerms.length > 1)
    excludedTerms.add(normalizeSuggestionMatchToken(segmentTerms.join(' ')))

  return excludedTerms
}

// `|` separates AND-groups (`a | b c` = a ∪ (b ∩ c)), matching Fuse extended search, so both
// paths agree; a group's exclusions apply only inside that group.
function evaluateQuery<T extends SearchEntryLike>(
  index: SearchIndexLike<T>,
  tokens: string[],
  resolveTermMatches: (rawTerm: string, isNegated: boolean) => Set<number>,
): Set<number> | null {
  let result: Set<number> | null = null
  let resultIsOwned = false
  let group: Set<number> | null = null
  let groupIsOwned = false

  const flushGroup = () => {
    if (!group)
      return
    if (!result) {
      result = group
      resultIsOwned = groupIsOwned
    }
    else if (group.size > 0) {
      if (!resultIsOwned) {
        result = new Set(result)
        resultIsOwned = true
      }
      for (const id of group) result.add(id)
    }
    group = null
    groupIsOwned = false
  }

  for (const token of tokens) {
    if (token === '|') {
      flushGroup()
      continue
    }

    // Once an AND-group is empty, further terms in the same group cannot restore any match.
    if (group && group.size === 0)
      continue

    const parsedToken = parseQueryTermToken(token)
    if (!parsedToken)
      continue
    const { isNegated, rawTerm } = parsedToken

    const termMatches = resolveTermMatches(rawTerm, isNegated)
    if (!group) {
      if (isNegated) {
        if (termMatches.size === 0) {
          group = index.allIds
          groupIsOwned = false
        }
        else {
          group = new Set(index.allIds)
          groupIsOwned = true
          excludeInPlace(group, termMatches)
        }
      }
      else {
        group = termMatches
        groupIsOwned = false
      }
    }
    else if (isNegated) {
      if (termMatches.size > 0) {
        if (!groupIsOwned) {
          group = new Set(group)
          groupIsOwned = true
        }
        excludeInPlace(group, termMatches)
      }
    }
    else {
      group = intersectSets(group, termMatches)
      groupIsOwned = true
    }
  }

  flushGroup()
  return result
}

function evaluateStrictQuery<T extends SearchEntryLike>(index: SearchIndexLike<T>, tokens: string[]): Set<number> | null {
  return evaluateQuery(index, tokens, rawTerm => getStrictTermMatches(index, rawTerm))
}

function evaluateFuzzyWordQuery<T extends SearchEntryLike>(index: SearchIndexLike<T>, tokens: string[]): Set<number> | null {
  return evaluateQuery(index, tokens, (rawTerm, isNegated) => {
    const strict = getStrictTermMatches(index, rawTerm)
    if (strict.size > 0 || isNegated)
      return strict
    return getFuzzyWordTermMatches(index, rawTerm)
  })
}

function getSuggestionEntriesById(entries: SuggestionEntryLike[]) {
  const cached = suggestionEntriesByIdCache.get(entries)
  if (cached)
    return cached

  const next = new Map(entries.map(entry => [entry.id, entry]))
  suggestionEntriesByIdCache.set(entries, next)
  return next
}

function addSuggestionRowTermsToCounts(counts: Map<string, number>, entry: SuggestionEntryLike | undefined) {
  if (!entry)
    return
  for (const term of entry.suggestionRows.keys()) {
    counts.set(term, (counts.get(term) ?? 0) + 1)
  }
}

function getContextTermCounts(entries: SuggestionEntryLike[], matchedIds: Set<number>) {
  let byMatchedSet = contextTermCountsCache.get(entries)
  if (!byMatchedSet) {
    byMatchedSet = new WeakMap<Set<number>, Map<string, number>>()
    contextTermCountsCache.set(entries, byMatchedSet)
  }
  const cached = byMatchedSet.get(matchedIds)
  if (cached)
    return cached

  const counts = new Map<string, number>()

  if (matchedIds.size === 0) {
    byMatchedSet.set(matchedIds, counts)
    return counts
  }

  // For narrow contexts, iterating the matched id set avoids scanning every entry.
  if (matchedIds.size * 3 <= entries.length) {
    const entryById = getSuggestionEntriesById(entries)
    for (const id of matchedIds) {
      addSuggestionRowTermsToCounts(counts, entryById.get(id))
    }
  }
  else {
    for (const entry of entries) {
      if (!matchedIds.has(entry.id))
        continue
      addSuggestionRowTermsToCounts(counts, entry)
    }
  }
  byMatchedSet.set(matchedIds, counts)
  return counts
}

function toSuggestionSource(rawSource: string): SuggestionSource {
  if (
    rawSource === 'Character'
    || rawSource === 'Creator'
    || rawSource === 'Keyword'
    || rawSource === 'Date'
  ) {
    return rawSource
  }
  return 'Keyword'
}

export function parseSuggestionRows(suggestText: string): SuggestionRows {
  const cached = parsedSuggestionRowsCache.get(suggestText)
  if (cached) {
    return setLruCacheEntry(parsedSuggestionRowsCache, suggestText, cached, MAX_PARSED_SUGGESTION_ROWS_CACHE_SIZE)
  }

  const rows = new Map<string, { source: SuggestionSource, term: string }>()
  if (!suggestText) {
    return setLruCacheEntry(parsedSuggestionRowsCache, suggestText, rows, MAX_PARSED_SUGGESTION_ROWS_CACHE_SIZE)
  }

  let start = 0
  const length = suggestText.length
  while (start <= length) {
    let end = suggestText.indexOf('\n', start)
    if (end === -1)
      end = length
    const row = suggestText.slice(start, end).trim()
    start = end + 1
    if (!row)
      continue
    const tabIndex = row.indexOf('\t')
    const rawSource = tabIndex === -1
      ? row
      : row.slice(0, tabIndex)
    const rawTerm = tabIndex === -1
      ? ''
      : row.slice(tabIndex + 1)
    appendNormalizedSuggestionRow(rows, toSuggestionSource(rawSource), rawTerm)
  }

  return setLruCacheEntry(parsedSuggestionRowsCache, suggestText, rows, MAX_PARSED_SUGGESTION_ROWS_CACHE_SIZE)
}

export function buildStrictTermIndex<T extends SearchEntryLike>(entries: T[]) {
  const index = new Map<string, Set<number>>()
  const maskedIndex = new Map<string, Set<number>>()
  const { lowerTextById } = getEntryLookup(entries)

  for (const entry of entries) {
    const lowerText = lowerTextById.get(entry.id) ?? foldJapaneseKana(entry.searchText.toLowerCase())
    const terms = lowerText.match(SEARCH_TEXT_TOKEN_PATTERN)
    if (!terms)
      continue

    // Set.add is idempotent — skip intermediate dedup Set
    for (const term of terms) {
      if (term.includes('*')) {
        if (!HAS_ASCII_WORD_CHAR_PATTERN.test(term))
          continue
        const maskedIds = maskedIndex.get(term)
        if (maskedIds)
          maskedIds.add(entry.id)
        else
          maskedIndex.set(term, new Set([entry.id]))
        continue
      }

      const ids = index.get(term)
      if (ids) {
        ids.add(entry.id)
      }
      else {
        index.set(term, new Set([entry.id]))
      }
    }
  }

  maskedTermIndexByStrictIndex.set(index, maskedIndex)
  return index
}

async function loadFuseModule() {
  if (!fuseModulePromise) {
    const pending = import('fuse.js').catch((error) => {
      if (fuseModulePromise === pending) {
        fuseModulePromise = null
      }
      throw error
    })
    fuseModulePromise = pending
  }

  return fuseModulePromise
}

export async function createSearchFuse<T extends SearchEntryLike>(entries: T[]) {
  const fuseModule = await loadFuseModule()
  const FuseConstructor = fuseModule.default
  return new FuseConstructor(entries, {
    keys: ['searchText'],
    ...BASE_SEARCH_FUSE_OPTIONS,
  })
}

export function createSearchIndex<T extends SearchEntryLike>(entries: T[]): SearchIndexLike<T> {
  const cached = searchIndexCache.get(entries) as SearchIndexLike<T> | undefined
  const hydratedFuse = (hydratedFuseCache.get(entries) as Fuse<T> | undefined) ?? null
  if (cached) {
    if (cached.fuse || !hydratedFuse)
      return cached
    const upgraded: SearchIndexLike<T> = { ...cached, fuse: hydratedFuse }
    searchIndexCache.set(entries, upgraded)
    return upgraded
  }

  const strictTermIndex = buildStrictTermIndex(entries)
  const next: SearchIndexLike<T> = {
    cacheKey: entries,
    entries,
    allIds: new Set(entries.map(entry => entry.id)),
    strictTermIndex,
    maskedTermIndex: maskedTermIndexByStrictIndex.get(strictTermIndex),
    fuse: hydratedFuse,
  }

  searchIndexCache.set(entries, next)
  return next
}

export async function hydrateSearchIndexFuse<T extends SearchEntryLike, Extra extends object>(
  index: SearchIndexLike<T> & Extra,
): Promise<SearchIndexLike<T> & Extra> {
  if (index.fuse)
    return index

  const syncCachedIndex = (fuse: Fuse<T>) => {
    const cachedIndex = searchIndexCache.get(index.entries) as SearchIndexLike<T> | undefined
    if (cachedIndex && !cachedIndex.fuse) {
      searchIndexCache.set(index.entries, { ...cachedIndex, fuse })
    }
  }

  const cachedFuse = hydratedFuseCache.get(index.entries) as Fuse<T> | undefined
  if (cachedFuse) {
    syncCachedIndex(cachedFuse)
    return {
      ...index,
      fuse: cachedFuse,
    } as SearchIndexLike<T> & Extra
  }

  let pending = pendingFuseCache.get(index.entries) as Promise<Fuse<T>> | undefined
  if (!pending) {
    pending = createSearchFuse(index.entries)
      .then((fuse) => {
        hydratedFuseCache.set(index.entries, fuse)
        syncCachedIndex(fuse)
        pendingFuseCache.delete(index.entries)
        return fuse
      })
      .catch((error) => {
        pendingFuseCache.delete(index.entries)
        throw error
      })
    pendingFuseCache.set(index.entries, pending)
  }

  const fuse = await pending
  syncCachedIndex(fuse)
  return {
    ...index,
    fuse,
  } as SearchIndexLike<T> & Extra
}

function matchesMaskedPrefixAt(pattern: string, query: string, startIndex: number) {
  for (let i = 0; i < query.length; i += 1) {
    const patternChar = pattern[startIndex + i]
    const queryChar = query[i]
    if (patternChar === '*' || queryChar === '*')
      continue
    if (patternChar !== queryChar)
      return false
  }
  return true
}

function matchesMaskedAt(pattern: string, query: string, startIndex: number) {
  for (let i = 0; i < query.length; i += 1) {
    const patternChar = pattern[startIndex + i]
    const queryChar = query[i]
    if (patternChar === '*')
      continue
    if (patternChar !== queryChar)
      return false
  }
  return true
}

export function isExactSuggestionMatch(suggestionTerm: string, query: string): boolean {
  const pattern = normalizeSuggestionMatchToken(suggestionTerm)
  const normalizedQuery = normalizeSuggestionMatchToken(query)
  if (!pattern || !normalizedQuery || pattern.length !== normalizedQuery.length)
    return false
  return pattern.includes('*')
    ? matchesMaskedPrefixAt(pattern, normalizedQuery, 0)
    : pattern === normalizedQuery
}

function matchesPreparedSuggestion(
  prepared: PreparedSuggestion,
  normalizedQuery: string,
  isAsciiQuery: boolean,
): 'exact' | 'startsWith' | 'includes' | 'fuzzyPrefix' | 'subsequence' | null {
  const { normalizedMatchToken, wordBoundaryTailTokens, wordTokens, hasMaskWildcard, isDateSuggestion } = prepared
  if (!normalizedMatchToken || !normalizedQuery)
    return null

  if (normalizedQuery.length <= normalizedMatchToken.length) {
    if (hasMaskWildcard) {
      if (normalizedMatchToken.length === normalizedQuery.length && matchesMaskedPrefixAt(normalizedMatchToken, normalizedQuery, 0))
        return 'exact'
      if (matchesMaskedPrefixAt(normalizedMatchToken, normalizedQuery, 0))
        return 'startsWith'
    }
    else {
      if (normalizedMatchToken.startsWith(normalizedQuery)) {
        return normalizedMatchToken.length === normalizedQuery.length
          ? 'exact'
          : 'startsWith'
      }
    }

    // For ASCII queries, match only at word boundaries (e.g. "sui" -> "Hoshimachi Suisei", "05" -> "2024/05")
    // rather than arbitrary mid-word substrings ("ise" must not suggest "Hoshimachi Suisei").
    if (isAsciiQuery) {
      for (const tail of wordBoundaryTailTokens) {
        if (normalizedQuery.length > tail.length)
          continue
        const matched = tail.includes('*')
          ? matchesMaskedPrefixAt(tail, normalizedQuery, 0)
          : tail.startsWith(normalizedQuery)
        if (matched)
          return 'includes'
      }
    }
    else if (hasMaskWildcard) {
      for (let start = 1; start <= normalizedMatchToken.length - normalizedQuery.length; start += 1) {
        if (matchesMaskedAt(normalizedMatchToken, normalizedQuery, start))
          return 'includes'
      }
    }
    else if (normalizedMatchToken.includes(normalizedQuery)) {
      return 'includes'
    }
  }

  // Fuzzy suggestion fallback (never applied to date tokens or numeric-only queries).
  if (
    isDateSuggestion
    || normalizedQuery.length < MIN_FUZZY_WORD_LENGTH
    || NUMERIC_ONLY_PATTERN.test(normalizedQuery)
  ) {
    return null
  }

  const maxDist = normalizedQuery.length >= 8
    ? 2
    : 1

  if (!isAsciiQuery) {
    return osaDistance(normalizedQuery, normalizedMatchToken, maxDist) <= maxDist
      ? 'fuzzyPrefix'
      : null
  }

  // Match against indexed word tokens only (same granularity as entry matching) so cross-word subsequences
  // like `saza` -> "Saizen Rian" never suggest a term whose words do not match entries.
  for (const candidate of wordTokens) {
    if (candidate.length < 3)
      continue
    if (
      osaDistance(normalizedQuery, candidate, maxDist) <= maxDist
      || matchesFuzzyPrefix(normalizedQuery, candidate, maxDist)
    ) {
      return 'fuzzyPrefix'
    }
  }
  for (const candidate of wordTokens) {
    if (matchesAnchoredSubsequence(normalizedQuery, candidate))
      return 'subsequence'
  }
  return null
}

function trimWrappingQuotes(value: string) {
  return value.startsWith('"') && value.endsWith('"') && value.length >= 2
    ? value.slice(1, -1)
    : value
}

function normalizeDateTokenInQuery(token: string) {
  const parsedToken = parseQueryTermToken(token)
  if (!parsedToken)
    return token

  const normalizedDate = normalizeDateQueryToken(parsedToken.rawTerm)
  if (!normalizedDate)
    return token

  return `${parsedToken.isNegated ? '!' : ''}${normalizedDate}`
}

function toNormalizedQueryTokens(rawQuery: string) {
  // Operators are normalized only outside closed quotes, so `"k-on! movie"` stays one literal phrase.
  const normalizedQuery = normalize(rawQuery)
    .split(QUOTED_SEGMENT_SPLIT_PATTERN)
    .map((segment, i) => i % 2 === 1
      ? segment
      : segment.replace(NORMALIZE_PIPE_PATTERN, ' | ').replace(NORMALIZE_NEGATION_PATTERN, '$1!'))
    .join('')
    .replace(NORMALIZE_MULTI_SPACE_PATTERN, ' ')
  return tokenizeQuery(normalizedQuery).map(normalizeDateTokenInQuery)
}

function toFuseQueryToken(token: string) {
  // Fuse splits OR groups on `|` before reading quotes; only an escaped pipe stays literal.
  if (token !== '|' && token.includes('|'))
    return token.replace(PIPE_CHAR_PATTERN, '\\|')
  // Date index tokens must match exactly (Fuse include-match): fuzzily, date_y_2019 would match
  // date_y_2018. Negated tokens are already exact in Fuse (`!term` is inverse-include).
  if (DATE_INDEX_TOKEN_PATTERN.test(token))
    return `'${token}`
  return token
}

export function normalizeSuggestionTerm(term: string) {
  return term.trim().replace(PREVIEW_PART_SUFFIX_PATTERN, '').trim()
}

export function appendNormalizedSuggestionRow(
  rows: SuggestionRows,
  source: SuggestionSource,
  rawTerm: string,
) {
  const term = normalizeSuggestionTerm(rawTerm)
  const normalizedTerm = normalize(term)
  if (!normalizedTerm || rows.has(normalizedTerm))
    return
  rows.set(normalizedTerm, {
    source,
    term: term || normalizedTerm,
  })
}

export function normalizeQuotedTokenBoundary(rawQuery: string) {
  return rawQuery.replace(QUOTED_TOKEN_BOUNDARY_PATTERN, '$1 ')
}

export function applySuggestionToQuery(rawQuery: string, suggestion: string) {
  if (!suggestion)
    return rawQuery

  let suggestionToken = suggestion
  if (suggestionToken.includes(' ') && !suggestionToken.startsWith('"')) {
    suggestionToken = `"${suggestionToken}"`
  }

  const normalizedRawToken = normalizeSuggestionMatchToken(trimWrappingQuotes(rawQuery))
  const normalizedSuggestionToken = normalizeSuggestionMatchToken(
    trimWrappingQuotes(suggestionToken),
  )
  if (normalizedRawToken && normalizedSuggestionToken.startsWith(normalizedRawToken)) {
    return TRAILING_TOKEN_SEPARATOR_PATTERN.test(suggestionToken)
      ? suggestionToken
      : `${suggestionToken} `
  }

  const tokenTailStart = getSuggestionTokenTailStart(rawQuery)
  const nextQuery = tokenTailStart === null
    ? (rawQuery
        ? `${rawQuery}${suggestionToken}`
        : suggestionToken)
    : `${rawQuery.slice(0, tokenTailStart)}${suggestionToken}`
  return TRAILING_TOKEN_SEPARATOR_PATTERN.test(nextQuery)
    ? nextQuery
    : `${nextQuery} `
}

// Date tokens require exact include-match in Fuse (`'date_y_YYYY`). Pure ASCII word tokens are
// already resolved by strict + word-level Damerau-Levenshtein matching, so Fuse fallback is skipped
// unless at least one viable OR-group contains a non-ASCII, quoted, or punctuated token.
function canFuseMatchTokens<T extends SearchEntryLike>(index: SearchIndexLike<T>, tokens: string[]): boolean {
  const maskedTermIndex = getMaskedTermIndex(index)
  const hasWordIndex = (index.strictTermIndex && index.strictTermIndex.size > 0)
    || (maskedTermIndex && maskedTermIndex.size > 0)
  if (!hasWordIndex)
    return true

  let groupHasTerms = false
  let groupHasMissingDate = false
  let groupNeedsFuse = false

  for (const token of tokens) {
    if (token === '|') {
      if (groupHasTerms && !groupHasMissingDate && groupNeedsFuse)
        return true
      groupHasTerms = false
      groupHasMissingDate = false
      groupNeedsFuse = false
      continue
    }

    const parsedToken = parseQueryTermToken(token)
    if (!parsedToken)
      continue
    groupHasTerms = true
    if (
      !parsedToken.isNegated
      && DATE_INDEX_TOKEN_PATTERN.test(parsedToken.rawTerm)
      && !index.strictTermIndex?.has(parsedToken.rawTerm)
    ) {
      groupHasMissingDate = true
    }
    if (
      !parsedToken.isNegated
      && !DATE_INDEX_TOKEN_PATTERN.test(parsedToken.rawTerm)
      && !indexedTermPattern.test(parsedToken.rawTerm)
    ) {
      groupNeedsFuse = true
    }
  }

  return groupHasTerms && !groupHasMissingDate && groupNeedsFuse
}

export function getMatchedEntryIds<T extends SearchEntryLike>(rawQuery: string, index: SearchIndexLike<T>) {
  const { entries, allIds, fuse } = index
  const { normalizedRawQuery, tokens, fuseQuery } = getParsedFuseQuery(rawQuery)
  if (!entries.length)
    return EMPTY_IDS
  if (!normalizedRawQuery)
    return allIds

  const queryCache = getQueryCache(index)
  const cached = queryCache.get(normalizedRawQuery)
  if (cached)
    return cached

  const strictMatchIds = tokens.length
    ? evaluateStrictQuery(index, tokens)
    : null
  if (strictMatchIds === null) {
    return setLruCacheEntry(queryCache, normalizedRawQuery, allIds, MAX_QUERY_CACHE_SIZE)
  }
  if (strictMatchIds.size > 0) {
    return setLruCacheEntry(queryCache, normalizedRawQuery, strictMatchIds, MAX_QUERY_CACHE_SIZE)
  }

  const maskedTermIndex = getMaskedTermIndex(index)
  const hasWordIndex = (index.strictTermIndex && index.strictTermIndex.size > 0)
    || (maskedTermIndex && maskedTermIndex.size > 0)
  if (hasWordIndex) {
    const fuzzyWordMatchIds = evaluateFuzzyWordQuery(index, tokens)
    if (fuzzyWordMatchIds && fuzzyWordMatchIds.size > 0) {
      return setLruCacheEntry(queryCache, normalizedRawQuery, fuzzyWordMatchIds, MAX_QUERY_CACHE_SIZE)
    }
  }

  if (!fuse || !canFuseMatchTokens(index, tokens)) {
    return setLruCacheEntry(queryCache, normalizedRawQuery, EMPTY_IDS, MAX_QUERY_CACHE_SIZE)
  }

  const fuseResults = fuse.search(fuseQuery)
  const matched = fuseResults.length > 0
    ? new Set(fuseResults.map(result => result.item.id))
    : EMPTY_IDS
  return setLruCacheEntry(queryCache, normalizedRawQuery, matched, MAX_QUERY_CACHE_SIZE)
}

export function resolveSuggestionContextMatchedIds<T extends SearchEntryLike>({
  suggestionQuery,
  suggestionContextQuery,
  matchedIds,
  index,
  suggestionOperator,
  rawQuery,
}: {
  suggestionQuery: string
  suggestionContextQuery: string
  matchedIds: Set<number>
  index: SearchIndexLike<T>
  suggestionOperator: SuggestionTokenOperator
  rawQuery: string
}) {
  if (!suggestionQuery)
    return index.allIds
  if (suggestionOperator === 'or')
    return index.allIds
  if (suggestionContextQuery === rawQuery)
    return matchedIds
  return getMatchedEntryIds(suggestionContextQuery, index)
}

export function collectSuggestions(entries: SuggestionEntryLike[]) {
  const suggestionCounts = new Map<
    string,
    { term: string, count: number, sources: Set<SuggestionSource> }
  >()
  for (const entry of entries) {
    for (const [normalizedTerm, matchedRow] of entry.suggestionRows) {
      const source = matchedRow.source
      const originalTerm = matchedRow.term || normalizedTerm
      const existing = suggestionCounts.get(normalizedTerm)
      if (existing) {
        existing.count += 1
        existing.sources.add(source)
        continue
      }

      suggestionCounts.set(normalizedTerm, {
        term: originalTerm,
        count: 1,
        sources: new Set([source]),
      })
    }
  }

  const sourceOrder = {
    Character: 0,
    Date: 1,
    Keyword: 2,
    Creator: 3,
  } satisfies Record<
    SuggestionSource,
    number
  >
  return Array.from(suggestionCounts.values(), item => ({
    term: item.term,
    count: item.count,
    sources: [...item.sources].toSorted((a, b) => sourceOrder[a] - sourceOrder[b]),
  }))
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
}

function isLikelyDateNumericQuery(query: string) {
  const trimmed = query.trim()
  return HAS_DIGIT_PATTERN.test(trimmed) && LIKELY_DATE_QUERY_PATTERN.test(trimmed)
}

function compareSuggestionMatches(a: SuggestionMatch, b: SuggestionMatch) {
  if (a.rank !== b.rank) {
    return a.rank - b.rank
  }
  if (a.isDateSuggestion !== b.isDateSuggestion) {
    return a.isDateSuggestion
      ? -1
      : 1
  }
  if (a.isDateSuggestion && b.isDateSuggestion) {
    const monthDiff = (b.monthSortKey ?? -1) - (a.monthSortKey ?? -1)
    if (monthDiff !== 0) {
      return monthDiff
    }
  }

  return (
    b.contextCount - a.contextCount
    || b.suggestion.count - a.suggestion.count
    || a.suggestion.term.localeCompare(b.suggestion.term)
  )
}

function insertTopSuggestionMatch(topMatches: SuggestionMatch[], candidate: SuggestionMatch, limit: number) {
  if (topMatches.length === limit && compareSuggestionMatches(candidate, topMatches[limit - 1]) >= 0) {
    return
  }

  let index = topMatches.length
  for (let i = 0; i < topMatches.length; i += 1) {
    if (compareSuggestionMatches(candidate, topMatches[i]) < 0) {
      index = i
      break
    }
  }

  topMatches.splice(index, 0, candidate)
  if (topMatches.length > limit)
    topMatches.pop()
}

export function filterSuggestions({
  entries,
  suggestions,
  suggestionQuery,
  suggestionContextQuery = '',
  suggestionContextMatchedIds,
  isExclusionSuggestion = false,
  limit = 8,
}: {
  entries: SuggestionEntryLike[]
  suggestions: Suggestion[]
  suggestionQuery: string
  suggestionContextQuery?: string
  suggestionContextMatchedIds: Set<number>
  isExclusionSuggestion?: boolean
  limit?: number
}) {
  if (limit <= 0)
    return []
  if (!suggestionQuery)
    return []
  const normalizedSuggestionQuery = normalizeSuggestionMatchToken(suggestionQuery)
  if (!normalizedSuggestionQuery)
    return []
  if (suggestions.length === 0)
    return []
  const showDateSuggestions = isLikelyDateNumericQuery(suggestionQuery)

  const useGlobalCounts = suggestionContextMatchedIds.size === entries.length
  const contextTermCounts = useGlobalCounts
    ? null
    : getContextTermCounts(entries, suggestionContextMatchedIds)
  const topMatches: SuggestionMatch[] = []
  const preparedBucket = getPreparedSuggestions(suggestions)
  const preparedSuggestions = showDateSuggestions
    ? preparedBucket.all
    : preparedBucket.nonDate
  const excludedSuggestionTerms = collectExcludedSuggestionTerms(suggestionContextQuery)
  const isAsciiQuery = ASCII_SUGGESTION_QUERY_PATTERN.test(normalizedSuggestionQuery)

  for (const preparedSuggestion of preparedSuggestions) {
    const {
      suggestion,
      normalizedMatchToken,
      normalizedTerm,
      isDateSuggestion,
      monthSortKey,
    } = preparedSuggestion
    if (excludedSuggestionTerms.has(normalizedMatchToken))
      continue

    const contextCount = useGlobalCounts
      ? suggestion.count
      : (contextTermCounts?.get(normalizedTerm) ?? 0)
    if (!useGlobalCounts && contextCount === 0)
      continue

    const matchType = matchesPreparedSuggestion(
      preparedSuggestion,
      normalizedSuggestionQuery,
      isAsciiQuery,
    )
    if (!matchType)
      continue

    const rank = matchType === 'exact'
      ? 0
      : matchType === 'startsWith'
        ? 1
        : matchType === 'includes'
          ? 2
          : matchType === 'fuzzyPrefix'
            ? 3
            : 4
    // Reject worse-ranked candidates early when the top-K heap is already full.
    if (topMatches.length === limit && rank > topMatches[limit - 1].rank)
      continue

    insertTopSuggestionMatch(
      topMatches,
      {
        suggestion,
        contextCount,
        rank,
        isDateSuggestion,
        monthSortKey,
      },
      limit,
    )
  }

  return topMatches.map(item => ({
    ...item.suggestion,
    matchedCount: isExclusionSuggestion
      ? Math.max(0, suggestionContextMatchedIds.size - item.contextCount)
      : item.contextCount,
  }))
}

function addRelatedTerms(related: Map<string, Set<string>>, terms: string[]) {
  const uniqueTerms = new Map<string, string>()
  for (const term of terms) {
    const normalizedTerm = term.trim()
    const key = normalize(normalizedTerm)
    if (!key || uniqueTerms.has(key))
      continue
    uniqueTerms.set(key, normalizedTerm)
  }

  if (uniqueTerms.size < 2)
    return

  for (const [leftKey] of uniqueTerms) {
    const bucket = related.get(leftKey) ?? new Set<string>()
    for (const [rightKey, rightTerm] of uniqueTerms) {
      if (rightKey === leftKey)
        continue
      bucket.add(rightTerm)
    }
    related.set(leftKey, bucket)
  }
}

export function buildRelatedSuggestionTermsMap(
  entries: SuggestionEntryLike[],
  aliasGroups: SearchSuggestionAliasGroup[],
): Map<string, string[]> {
  let byAliasGroups = relatedSuggestionTermsCache.get(entries)
  if (!byAliasGroups) {
    byAliasGroups = new WeakMap<SearchSuggestionAliasGroup[], Map<string, string[]>>()
    relatedSuggestionTermsCache.set(entries, byAliasGroups)
  }
  const cached = byAliasGroups.get(aliasGroups)
  if (cached)
    return cached

  const related = new Map<string, Set<string>>()
  const usedPrimaryKeys = new Set<string>()

  for (const group of aliasGroups) {
    const primaryKey = normalize(group.term)
    if (!primaryKey || usedPrimaryKeys.has(primaryKey))
      continue
    usedPrimaryKeys.add(primaryKey)
    addRelatedTerms(related, [group.term, ...group.aliases])
  }

  for (const entry of entries) {
    const creatorTerms: string[] = []
    for (const row of entry.suggestionRows.values()) {
      if (row.source !== 'Creator')
        continue
      const term = row.term.trim()
      if (!term)
        continue
      creatorTerms.push(term)
    }

    addRelatedTerms(related, creatorTerms)
  }

  const next = new Map(
    Array.from(related.entries(), ([key, terms]) => [
      key,
      [...terms].toSorted((left, right) => left.localeCompare(right, 'ja')),
    ]),
  )
  byAliasGroups.set(aliasGroups, next)
  return next
}

export const normalizeQuery = normalize
