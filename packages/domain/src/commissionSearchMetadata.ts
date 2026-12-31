import type { SuggestionRows, SuggestionSource } from './search'
import { normalizeCollapsedTerm } from './aliasCore'
import { normalizeCharacterAliasKey } from './characterAliases'
import { normalizeCreatorName } from './creatorAliases'
import { buildDateSearchTokensFromCompactDate } from './dateSearch'
import { normalizeKeywordAliasKey, splitKeywordTerms } from './keywordAliases'
import { appendNormalizedSuggestionRow, parseSuggestionRows } from './search'

type CreatorMode = 'normalized' | 'raw'
type CreatorSearchTextMode = CreatorMode | 'both'

export interface BuildCommissionSuggestionRowsInput {
  characterName: string
  characterNameJa?: string | null
  characterNameZhTw?: string | null
  characterSearchAliases?: readonly string[]
  commissionDate: string | null
  creatorName: string | null
  keyword?: string | null
  characterAliasesMap?: Map<string, string[]>
  creatorAliasesMap?: Map<string, string[]>
  keywordAliasesMap?: Map<string, string[]>
  creatorSuggestionMode?: CreatorMode
  caseInsensitiveCreatorAliases?: boolean
}

export interface BuildCommissionSearchMetadataInput extends BuildCommissionSuggestionRowsInput {
  // Optional: admin search indexes the internal asset key, the public site does not (its identity is publicId).
  fileName?: string
  design?: string | null
  description?: string | null
  creatorSearchTextMode?: CreatorSearchTextMode
  includeDelimitedDate?: boolean
  includeSuggestions?: boolean
}

interface CommissionSearchMetadata {
  searchText: string
  searchSuggestionText: string
}

export function buildCharacterAliasesMap(
  rows: Iterable<{ characterName: string, aliases: string[] }>,
): Map<string, string[]> {
  const map = new Map<string, string[]>()
  for (const row of rows) {
    const key = normalizeCharacterAliasKey(row.characterName)
    if (key)
      map.set(key, row.aliases)
  }
  return map
}

export function buildKeywordAliasesMap(
  rows: Iterable<{ baseKeyword: string, aliases: string[] }>,
): Map<string, string[]> {
  const map = new Map<string, string[]>()
  for (const row of rows) {
    const key = normalizeKeywordAliasKey(row.baseKeyword)
    if (key)
      map.set(key, row.aliases)
  }
  return map
}

export function buildCreatorAliasesMap(
  rows: Iterable<{ creatorName: string, aliases: string[] }>,
  options?: { caseInsensitive?: boolean },
): Map<string, string[]> {
  const map = new Map<string, string[]>()
  const caseInsensitive = options?.caseInsensitive === true
  for (const row of rows) {
    map.set(row.creatorName, row.aliases)
    if (caseInsensitive) {
      map.set(row.creatorName.toLocaleLowerCase(), row.aliases)
    }
  }
  return map
}

const normalizeSuggestionKey = (term: string) => term.trim().toLowerCase()
const LINE_BREAK_PATTERN = /[\r\n]/

function resolveCreatorSuggestionTerm(
  rawCreatorName: string | null,
  normalizedCreatorName: string | null,
  mode: CreatorMode,
) {
  if (mode === 'raw')
    return rawCreatorName
  return normalizedCreatorName
}

function resolveCreatorSearchTerms(
  rawCreatorName: string | null,
  normalizedCreatorName: string | null,
  mode: CreatorSearchTextMode,
) {
  if (mode === 'raw') {
    return rawCreatorName
      ? [rawCreatorName]
      : []
  }

  if (mode === 'both') {
    const terms = [normalizedCreatorName, rawCreatorName].filter((value): value is string =>
      Boolean(value),
    )
    return [
      ...new Set(terms),
    ]
  }

  return normalizedCreatorName
    ? [normalizedCreatorName]
    : []
}

export function buildCommissionSearchDomKey(sectionId: string, publicId: string) {
  return `${sectionId}::${publicId}`
}

function resolveCommissionAliasTerms({
  characterName,
  characterNameJa,
  characterNameZhTw,
  characterSearchAliases,
  creatorName,
  keyword,
  characterAliasesMap,
  creatorAliasesMap,
  keywordAliasesMap,
  caseInsensitiveCreatorAliases = false,
}: Pick<
  BuildCommissionSuggestionRowsInput,
  | 'characterName'
  | 'characterNameJa'
  | 'characterNameZhTw'
  | 'characterSearchAliases'
  | 'creatorName'
  | 'keyword'
  | 'characterAliasesMap'
  | 'creatorAliasesMap'
  | 'keywordAliasesMap'
  | 'caseInsensitiveCreatorAliases'
>) {
  const seenCharacterKeys = new Set<string>()
  const characterAliasKey = normalizeCharacterAliasKey(characterName)
  if (characterAliasKey)
    seenCharacterKeys.add(characterAliasKey)

  const characterAliases: string[] = []
  const pushCharacterTerm = (rawTerm: string | null | undefined) => {
    if (typeof rawTerm !== 'string')
      return
    const trimmed = LINE_BREAK_PATTERN.test(rawTerm)
      ? rawTerm.trim()
      : normalizeCollapsedTerm(rawTerm)
    if (!trimmed)
      return
    const key = normalizeCharacterAliasKey(trimmed)
    if (!key || seenCharacterKeys.has(key))
      return
    seenCharacterKeys.add(key)
    characterAliases.push(trimmed)
  }

  pushCharacterTerm(characterNameJa)
  pushCharacterTerm(characterNameZhTw)
  if (characterSearchAliases) {
    for (const alias of characterSearchAliases) pushCharacterTerm(alias)
  }
  if (characterAliasKey && characterAliasesMap) {
    for (const alias of characterAliasesMap.get(characterAliasKey) ?? []) {
      pushCharacterTerm(alias)
    }
  }
  const rawCreatorName = creatorName?.trim() || null
  const normalizedCreatorName = rawCreatorName
    ? normalizeCreatorName(rawCreatorName)
    : null
  const creatorAliases
    = normalizedCreatorName && creatorAliasesMap
      ? (creatorAliasesMap.get(normalizedCreatorName)
        ?? (caseInsensitiveCreatorAliases
          ? creatorAliasesMap.get(normalizedCreatorName.toLocaleLowerCase())
          : undefined)
        ?? [])
      : []
  const keywordTerms = splitKeywordTerms(keyword)
  const keywordAliasTerms = keywordAliasesMap && keywordTerms.length > 0
    ? [
        ...new Set(
          keywordTerms.flatMap((term) => {
            const key = normalizeKeywordAliasKey(term)
            return key
              ? (keywordAliasesMap.get(key) ?? [])
              : []
          }),
        ),
      ]
    : []

  return {
    characterAliases,
    rawCreatorName,
    normalizedCreatorName,
    creatorAliases,
    keywordTerms,
    keywordAliasTerms,
  }
}

function collectCommissionSuggestionTerms({
  characterName,
  commissionDate,
  characterAliases,
  rawCreatorName,
  normalizedCreatorName,
  creatorAliases,
  keywordTerms,
  keywordAliasTerms,
  creatorSuggestionMode = 'normalized',
}: {
  characterName: string
  commissionDate: string | null
  characterAliases: string[]
  rawCreatorName: string | null
  normalizedCreatorName: string | null
  creatorAliases: string[]
  keywordTerms: string[]
  keywordAliasTerms: string[]
  creatorSuggestionMode?: CreatorMode
}, emit: (source: SuggestionSource, term: string) => void) {
  const year = commissionDate?.slice(0, 4) ?? ''
  const month = commissionDate?.slice(5, 7) ?? ''
  const creatorSuggestionTerm = resolveCreatorSuggestionTerm(
    rawCreatorName,
    normalizedCreatorName,
    creatorSuggestionMode,
  )

  emit('Character', characterName)
  for (const alias of characterAliases) emit('Character', alias)
  if (year && month)
    emit('Date', `${year}/${month}`)
  if (creatorSuggestionTerm)
    emit('Creator', creatorSuggestionTerm)
  for (const alias of creatorAliases) emit('Creator', alias)
  for (const term of keywordTerms) emit('Keyword', term)
  for (const term of keywordAliasTerms) emit('Keyword', term)
}

function buildRawSuggestionRowsFromResolvedTerms(
  input: Parameters<typeof collectCommissionSuggestionTerms>[0],
): SuggestionRows {
  const uniqueSuggestions = new Map<string, { source: SuggestionSource, term: string }>()
  collectCommissionSuggestionTerms(input, (source, term) => {
    const normalizedTerm = normalizeSuggestionKey(term)
    if (!normalizedTerm || uniqueSuggestions.has(normalizedTerm))
      return
    uniqueSuggestions.set(normalizedTerm, { source, term })
  })
  return uniqueSuggestions
}

function buildNormalizedSuggestionRowsFromResolvedTerms(
  input: Parameters<typeof collectCommissionSuggestionTerms>[0],
): SuggestionRows {
  // Mirrors `parseSuggestionRows(buildCommissionSearchMetadata(...).searchSuggestionText)`:
  // first-seen wins after `normalizeSuggestionTerm` suffix cleanup.
  const uniqueSuggestions = new Map<string, { source: SuggestionSource, term: string }>()
  collectCommissionSuggestionTerms(input, (source, term) => {
    appendNormalizedSuggestionRow(uniqueSuggestions, source, term)
  })
  return uniqueSuggestions
}

function hasLineBreakInTerms(
  characterName: string,
  commissionDate: string | null,
  rawCreatorName: string | null,
  normalizedCreatorName: string | null,
  characterAliases: string[],
  creatorAliases: string[],
  keywordTerms: string[],
  keywordAliasTerms: string[],
) {
  if (
    LINE_BREAK_PATTERN.test(characterName)
    || (commissionDate !== null && LINE_BREAK_PATTERN.test(commissionDate))
    || (rawCreatorName !== null && LINE_BREAK_PATTERN.test(rawCreatorName))
    || (normalizedCreatorName !== null && LINE_BREAK_PATTERN.test(normalizedCreatorName))
  ) {
    return true
  }
  return characterAliases.some(term => LINE_BREAK_PATTERN.test(term))
    || creatorAliases.some(term => LINE_BREAK_PATTERN.test(term))
    || keywordTerms.some(term => LINE_BREAK_PATTERN.test(term))
    || keywordAliasTerms.some(term => LINE_BREAK_PATTERN.test(term))
}

export function buildCommissionSuggestionRows(input: BuildCommissionSuggestionRowsInput): SuggestionRows {
  const {
    characterName,
    characterNameJa,
    characterNameZhTw,
    characterSearchAliases,
    commissionDate,
    creatorName,
    keyword,
    characterAliasesMap,
    creatorAliasesMap,
    keywordAliasesMap,
    creatorSuggestionMode = 'normalized',
    caseInsensitiveCreatorAliases = false,
  } = input
  const resolved = resolveCommissionAliasTerms({
    characterName,
    characterNameJa,
    characterNameZhTw,
    characterSearchAliases,
    creatorName,
    keyword,
    characterAliasesMap,
    creatorAliasesMap,
    keywordAliasesMap,
    caseInsensitiveCreatorAliases,
  })

  // Fall back to line-delimited serialization + parsing if any term contains a line break so
  // `buildCommissionSuggestionRows` stays 100% equivalent to `parseSuggestionRows(searchSuggestionText)`.
  if (hasLineBreakInTerms(
    characterName,
    commissionDate,
    resolved.rawCreatorName,
    resolved.normalizedCreatorName,
    resolved.characterAliases,
    resolved.creatorAliases,
    resolved.keywordTerms,
    resolved.keywordAliasTerms,
  )) {
    return parseSuggestionRows(buildCommissionSearchMetadata(input).searchSuggestionText)
  }

  return buildNormalizedSuggestionRowsFromResolvedTerms({
    characterName,
    commissionDate,
    ...resolved,
    creatorSuggestionMode,
  })
}

export function buildCommissionSearchMetadata({
  characterName,
  characterNameJa,
  characterNameZhTw,
  characterSearchAliases,
  commissionDate,
  creatorName,
  fileName,
  design,
  description,
  keyword,
  characterAliasesMap,
  creatorAliasesMap,
  keywordAliasesMap,
  creatorSuggestionMode = 'normalized',
  creatorSearchTextMode = 'normalized',
  includeDelimitedDate = false,
  includeSuggestions = true,
  caseInsensitiveCreatorAliases = false,
}: BuildCommissionSearchMetadataInput): CommissionSearchMetadata {
  const compactDate = commissionDate?.replaceAll('-', '') ?? ''
  const legacyIdentitySearchTerm = fileName && /^\d{8}(?:_|$)/.test(fileName)
    ? fileName
    : ''
  const resolved = resolveCommissionAliasTerms({
    characterName,
    characterNameJa,
    characterNameZhTw,
    characterSearchAliases,
    creatorName,
    keyword,
    characterAliasesMap,
    creatorAliasesMap,
    keywordAliasesMap,
    caseInsensitiveCreatorAliases,
  })
  const {
    characterAliases,
    rawCreatorName,
    normalizedCreatorName,
    creatorAliases,
    keywordTerms,
    keywordAliasTerms,
  } = resolved
  const keywordSearchText = keywordTerms.join(' ')
  const keywordAliasesSearchText = keywordAliasTerms.join(' ')
  const searchableDateTerms = commissionDate
    ? [
        ...(includeDelimitedDate
          ? [commissionDate]
          : []),
        compactDate,
        ...buildDateSearchTokensFromCompactDate(compactDate),
      ]
    : []
  const creatorSearchTerms = resolveCreatorSearchTerms(
    rawCreatorName,
    normalizedCreatorName,
    creatorSearchTextMode,
  )

  let searchSuggestionText = ''
  if (includeSuggestions) {
    const uniqueSuggestions = buildRawSuggestionRowsFromResolvedTerms({
      characterName,
      commissionDate,
      ...resolved,
      creatorSuggestionMode,
    })

    searchSuggestionText = Array.from(uniqueSuggestions.values(), entry => `${entry.source}\t${entry.term}`)
      .join('\n')
  }

  const trimmedDesign = design?.trim() ?? ''
  // Design links are external reference URLs; skip raw http(s) URLs so host/path fragments do not pollute text search.
  const searchableDesign = trimmedDesign && !/^https?:\/\//i.test(trimmedDesign)
    ? trimmedDesign
    : ''

  return {
    searchText: [
      characterName,
      ...characterAliases,
      ...creatorSearchTerms,
      ...creatorAliases,
      ...searchableDateTerms,
      ...(legacyIdentitySearchTerm
        ? [legacyIdentitySearchTerm]
        : []),
      searchableDesign,
      description ?? '',
      keywordSearchText,
      keywordAliasesSearchText,
    ]
      .join(' ')
      .toLowerCase(),
    searchSuggestionText,
  }
}
