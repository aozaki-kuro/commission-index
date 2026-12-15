import type { SuggestionSource } from './search'
import { normalizeCharacterAliasKey } from './characterAliases'
import { normalizeCreatorName } from './creatorAliases'
import { buildDateSearchTokensFromCompactDate } from './dateSearch'
import { normalizeKeywordAliasKey, splitKeywordTerms } from './keywordAliases'

export type CreatorMode = 'normalized' | 'raw'
export type CreatorSearchTextMode = CreatorMode | 'both'

export interface BuildCommissionSearchMetadataInput {
  characterName: string
  commissionDate: string | null
  creatorName: string | null
  // Optional: admin search indexes the internal asset key, the public site does not (its identity is publicId).
  fileName?: string
  design?: string | null
  description?: string | null
  keyword?: string | null
  characterAliasesMap?: Map<string, string[]>
  creatorAliasesMap?: Map<string, string[]>
  keywordAliasesMap?: Map<string, string[]>
  creatorSuggestionMode?: CreatorMode
  creatorSearchTextMode?: CreatorSearchTextMode
  includeDelimitedDate?: boolean
  includeSuggestions?: boolean
  caseInsensitiveCreatorAliases?: boolean
}

export interface CommissionSearchMetadata {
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

export function buildCommissionSearchMetadata({
  characterName,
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
  const characterAliasKey = normalizeCharacterAliasKey(characterName)
  const characterAliases
    = characterAliasKey && characterAliasesMap
      ? (characterAliasesMap.get(characterAliasKey) ?? [])
      : []
  const rawCreatorName = creatorName?.trim() || null
  const legacyIdentitySearchTerm = fileName && /^\d{8}(?:_|$)/.test(fileName)
    ? fileName
    : ''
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
    const year = commissionDate?.slice(0, 4) ?? ''
    const month = commissionDate?.slice(5, 7) ?? ''
    const creatorSuggestionTerm = resolveCreatorSuggestionTerm(
      rawCreatorName,
      normalizedCreatorName,
      creatorSuggestionMode,
    )
    const uniqueSuggestions = new Map<string, { source: SuggestionSource, term: string }>()
    const addSuggestion = (source: SuggestionSource, term: string) => {
      const normalizedTerm = normalizeSuggestionKey(term)
      if (!normalizedTerm || uniqueSuggestions.has(normalizedTerm))
        return
      uniqueSuggestions.set(normalizedTerm, { source, term })
    }

    addSuggestion('Character', characterName)
    for (const alias of characterAliases) addSuggestion('Character', alias)
    if (year && month)
      addSuggestion('Date', `${year}/${month}`)
    if (creatorSuggestionTerm)
      addSuggestion('Creator', creatorSuggestionTerm)
    for (const alias of creatorAliases) addSuggestion('Creator', alias)
    for (const term of keywordTerms) addSuggestion('Keyword', term)
    for (const term of keywordAliasTerms) addSuggestion('Keyword', term)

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
