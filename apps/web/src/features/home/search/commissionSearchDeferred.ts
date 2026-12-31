import type {
  CommissionSearchEntrySource,
  SearchCharacterMetadata,
  SearchEntryStatus,
} from '@features/home/search/commissionSearchIndex'
import { CANONICAL_UUID_PATTERN } from '@commission-index/domain'
import { COMMISSION_LIST_ROOT_ID } from '@features/home/listing/listingConstants'

const HOME_SEARCH_VERSION_URL = '/search/home-search-version-v2.json'
const PUBLIC_ID_PATTERN = CANONICAL_UUID_PATTERN
const YEAR_KEY_PATTERN = /^\d{4}$/

export interface HomeSearchEntryPayload {
  publicId: string
  sectionId: string
  characterId?: number
  status: SearchEntryStatus
  yearKey: string | null
  searchText: string
  searchSuggest?: string
}

export interface HomeSearchIndexData {
  readonly entries: CommissionSearchEntrySource[]
  readonly characters: SearchCharacterMetadata[]
}

export type SearchIndexLoadErrorKind = 'network' | 'version-mismatch' | 'invalid-payload'

export interface LoadHomeSearchEntriesOptions {
  /**
   * Public IDs belonging to the active display catalog / SSR document.
   * When provided and non-empty, entries fetched via 404 version-pointer fallback (or cache)
   * must match this exact set of `publicId`s before being adopted, preventing cross-release skew.
   */
  expectedPublicIds?: ReadonlySet<string> | null
}

export type SearchIndexLoadResult
  = | {
    readonly status: 'ready'
    readonly entries: CommissionSearchEntrySource[]
    readonly characters: SearchCharacterMetadata[]
    readonly isUnverifiedFallback: boolean
  }
  | {
    readonly status: 'error'
    readonly error: Error
    readonly kind: SearchIndexLoadErrorKind
    readonly retryable: true
  }

export type SearchIndexRevalidationResult
  = | { readonly ok: true }
    | { readonly ok: false, readonly error: SearchIndexVersionMismatchError }

export class SearchIndexVersionMismatchError extends Error {
  readonly kind: SearchIndexLoadErrorKind = 'version-mismatch'

  constructor(message = 'Search index entries do not match the active catalog version.') {
    super(message)
    this.name = 'SearchIndexVersionMismatchError'
  }
}

function readHomeSearchIndexVersion(doc?: Document): string | null {
  const resolvedDocument = doc ?? (typeof document !== 'undefined'
    ? document
    : null)
  return resolvedDocument?.getElementById(COMMISSION_LIST_ROOT_ID)?.dataset.searchIndexVersion || null
}

async function fetchFreshHomeSearchIndexVersion(): Promise<string | null> {
  try {
    const response = await fetch(HOME_SEARCH_VERSION_URL, { cache: 'no-store' })
    if (!response.ok)
      return null
    const payload = await response.json() as { v?: unknown }
    return typeof payload.v === 'string' && payload.v
      ? payload.v
      : null
  }
  catch {
    return null
  }
}

function buildHomeSearchIndexUrl(version: string | null = readHomeSearchIndexVersion()): string {
  // No unversioned route exists, so a missing version must fail loudly rather than 404 later.
  if (!version)
    throw new Error('Search index version is unavailable.')
  return `/search/home-search-entries-v2.${version}.json`
}

interface LoadedSearchEntries {
  entries: CommissionSearchEntrySource[]
  characters: SearchCharacterMetadata[]
  fromFallback: boolean
}

let searchEntriesRequestGeneration = 0
let cachedHomeSearchEntries: CommissionSearchEntrySource[] | null = null
let cachedHomeSearchCharacters: SearchCharacterMetadata[] = []
let cachedFromUnverifiedFallback = false
let inFlightHomeSearchEntriesPromise: Promise<LoadedSearchEntries> | null = null
let inFlightHomeSearchEntriesGeneration = 0
let lastHomeSearchIndexError: Error | null = null

function clearSearchEntriesCacheAndInFlight(): void {
  searchEntriesRequestGeneration += 1
  cachedHomeSearchEntries = null
  cachedHomeSearchCharacters = []
  cachedFromUnverifiedFallback = false
  inFlightHomeSearchEntriesPromise = null
  inFlightHomeSearchEntriesGeneration = 0
}

function isValidStatus(value: unknown): value is SearchEntryStatus {
  return value === 'active' || value === 'archived'
}

function isValidYearKey(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && YEAR_KEY_PATTERN.test(value))
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

export function entriesMatchExpectedPublicIds(
  entries: readonly CommissionSearchEntrySource[],
  expectedPublicIds: ReadonlySet<string>,
): boolean {
  if (entries.length !== expectedPublicIds.size)
    return false

  const seen = new Set<string>()
  for (const entry of entries) {
    if (!expectedPublicIds.has(entry.publicId) || seen.has(entry.publicId))
      return false
    seen.add(entry.publicId)
  }
  return seen.size === expectedPublicIds.size
}

function parseEntryArray(value: unknown): CommissionSearchEntrySource[] {
  if (!Array.isArray(value)) {
    throw new TypeError('Search index has an invalid entries list.')
  }

  return value.map((entry, id) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new TypeError('Search index has an invalid entry.')
    }
    const payload = entry as Partial<HomeSearchEntryPayload>
    if (
      typeof payload.publicId !== 'string'
      || !PUBLIC_ID_PATTERN.test(payload.publicId)
      || Object.hasOwn(payload, 'id')
      || Object.hasOwn(payload, 'fileName')
      || typeof payload.sectionId !== 'string'
      || payload.sectionId.length === 0
      || (payload.characterId !== undefined && !isPositiveSafeInteger(payload.characterId))
      || !isValidStatus(payload.status)
      || !isValidYearKey(payload.yearKey)
      || typeof payload.searchText !== 'string'
      || (payload.searchSuggest !== undefined && typeof payload.searchSuggest !== 'string')
    ) {
      throw new TypeError('Search index has an invalid public commission identity or entry data.')
    }

    return {
      id,
      publicId: payload.publicId,
      sectionId: payload.sectionId,
      ...(payload.characterId !== undefined
        ? { characterId: payload.characterId }
        : {}),
      status: payload.status,
      yearKey: payload.yearKey,
      searchText: payload.searchText,
      searchSuggest: payload.searchSuggest,
    }
  })
}

function parseCharactersArray(value: unknown): SearchCharacterMetadata[] {
  if (!Array.isArray(value)) {
    throw new TypeError('Search index has an invalid characters list.')
  }

  const seenIds = new Set<number>()
  return value.map((item) => {
    if (typeof item !== 'object' || item === null) {
      throw new TypeError('Search index has an invalid character metadata entry.')
    }
    const row = item as Partial<SearchCharacterMetadata>
    if (
      !isPositiveSafeInteger(row.id)
      || seenIds.has(row.id)
      || typeof row.sectionId !== 'string'
      || row.sectionId.length === 0
      || typeof row.name !== 'string'
      || row.name.length === 0
      || !isNullableString(row.nameJa)
      || !isNullableString(row.nameZhTw)
      || !Array.isArray(row.searchAliases)
      || row.searchAliases.some(alias => typeof alias !== 'string')
    ) {
      throw new TypeError('Search index has an invalid character metadata entry.')
    }
    seenIds.add(row.id)
    return {
      id: row.id,
      sectionId: row.sectionId,
      name: row.name,
      nameJa: row.nameJa,
      nameZhTw: row.nameZhTw,
      searchAliases: [...row.searchAliases],
    }
  })
}

export function parseHomeSearchIndexPayload(value: unknown): HomeSearchIndexData {
  if (Array.isArray(value)) {
    return {
      entries: parseEntryArray(value),
      characters: [],
    }
  }
  if (typeof value !== 'object' || value === null) {
    throw new TypeError('Search index has an invalid payload shape.')
  }
  const obj = value as { entries?: unknown, characters?: unknown }
  return {
    entries: parseEntryArray(obj.entries),
    characters: obj.characters === undefined
      ? []
      : parseCharactersArray(obj.characters),
  }
}

export function parseHomeSearchEntries(value: unknown): CommissionSearchEntrySource[] {
  return parseHomeSearchIndexPayload(value).entries
}

export function getCachedHomeSearchEntries(): CommissionSearchEntrySource[] | null {
  return cachedHomeSearchEntries
}

export function getCachedHomeSearchCharacters(): SearchCharacterMetadata[] {
  return cachedHomeSearchCharacters
}

export function isHomeSearchEntriesUnverifiedFallback(): boolean {
  return cachedFromUnverifiedFallback
}

export function getHomeSearchIndexError(): Error | null {
  return lastHomeSearchIndexError
}

/** Clear cached search entries, fallback flag, last error, and in-flight fetch promise (for tests). */
export function resetHomeSearchEntriesCache(): void {
  clearSearchEntriesCacheAndInFlight()
  lastHomeSearchIndexError = null
}

/**
 * Revalidates already-cached search entries against the active catalog's `publicId` set once the
 * catalog finishes hydrating. On mismatch, immediately clears both cache and in-flight promise so
 * subsequent retries fetch cleanly instead of adopting cross-release entries.
 */
export function revalidateHomeSearchEntries(
  expectedPublicIds: ReadonlySet<string>,
): SearchIndexRevalidationResult {
  if (!cachedHomeSearchEntries || expectedPublicIds.size === 0) {
    return { ok: true }
  }

  if (entriesMatchExpectedPublicIds(cachedHomeSearchEntries, expectedPublicIds)) {
    cachedFromUnverifiedFallback = false
    lastHomeSearchIndexError = null
    return { ok: true }
  }

  const error = new SearchIndexVersionMismatchError()
  clearSearchEntriesCacheAndInFlight()
  lastHomeSearchIndexError = error
  return { ok: false, error }
}

function classifyLoadError(error: Error): SearchIndexLoadErrorKind {
  if (error instanceof SearchIndexVersionMismatchError)
    return 'version-mismatch'
  if (error instanceof TypeError && error.message.startsWith('Search index has an invalid'))
    return 'invalid-payload'
  return 'network'
}

function assertExpectedPublicIdsCompatibility(
  entries: readonly CommissionSearchEntrySource[],
  expectedPublicIds?: ReadonlySet<string> | null,
): boolean {
  if (!expectedPublicIds || expectedPublicIds.size === 0)
    return false
  if (!entriesMatchExpectedPublicIds(entries, expectedPublicIds)) {
    throw new SearchIndexVersionMismatchError()
  }
  return true
}

/**
 * Stale HTML names a hashed search-index file that a deploy replaced. On 404, fetch the current
 * version and retry once rather than failing the search index permanently.
 */
async function loadHomeSearchEntries(): Promise<LoadedSearchEntries> {
  const response = await fetch(buildHomeSearchIndexUrl())
  if (response.ok) {
    const parsed = parseHomeSearchIndexPayload(await response.json())
    return {
      entries: parsed.entries,
      characters: parsed.characters,
      fromFallback: false,
    }
  }
  if (response.status !== 404) {
    throw new Error(`Failed to load search index: ${response.status}`)
  }

  const freshVersion = await fetchFreshHomeSearchIndexVersion()
  if (!freshVersion) {
    throw new Error(`Failed to load search index: ${response.status}`)
  }

  const retryResponse = await fetch(buildHomeSearchIndexUrl(freshVersion))
  if (!retryResponse.ok) {
    throw new Error(`Failed to load search index: ${retryResponse.status}`)
  }
  const parsed = parseHomeSearchIndexPayload(await retryResponse.json())
  return {
    entries: parsed.entries,
    characters: parsed.characters,
    fromFallback: true,
  }
}

function ensureHomeSearchEntriesWithMeta(
  options?: LoadHomeSearchEntriesOptions,
): Promise<{
  entries: CommissionSearchEntrySource[]
  characters: SearchCharacterMetadata[]
  isUnverifiedFallback: boolean
}> {
  const expectedPublicIds = options?.expectedPublicIds

  if (cachedHomeSearchEntries) {
    try {
      const verified = assertExpectedPublicIdsCompatibility(cachedHomeSearchEntries, expectedPublicIds)
      if (verified) {
        cachedFromUnverifiedFallback = false
      }
    }
    catch (rawError: unknown) {
      const error = rawError instanceof Error
        ? rawError
        : new Error(String(rawError))
      clearSearchEntriesCacheAndInFlight()
      lastHomeSearchIndexError = error
      return Promise.reject(error)
    }
    return Promise.resolve({
      entries: cachedHomeSearchEntries,
      characters: cachedHomeSearchCharacters,
      isUnverifiedFallback: cachedFromUnverifiedFallback,
    })
  }

  let requestGen: number
  let activePromise: Promise<LoadedSearchEntries>

  if (!inFlightHomeSearchEntriesPromise) {
    searchEntriesRequestGeneration += 1
    requestGen = searchEntriesRequestGeneration
    lastHomeSearchIndexError = null
    const requestPromise = loadHomeSearchEntries()
      .catch((rawError: unknown) => {
        const error = rawError instanceof Error
          ? rawError
          : new Error(String(rawError))
        if (requestGen === searchEntriesRequestGeneration) {
          if (inFlightHomeSearchEntriesPromise === requestPromise) {
            inFlightHomeSearchEntriesPromise = null
            inFlightHomeSearchEntriesGeneration = 0
          }
          lastHomeSearchIndexError = error
        }
        throw error
      })
    inFlightHomeSearchEntriesPromise = requestPromise
    inFlightHomeSearchEntriesGeneration = requestGen
    activePromise = requestPromise
  }
  else {
    requestGen = inFlightHomeSearchEntriesGeneration
    activePromise = inFlightHomeSearchEntriesPromise
  }

  return activePromise.then(({ entries, characters, fromFallback }) => {
    let verified = false
    try {
      if (fromFallback || (expectedPublicIds && expectedPublicIds.size > 0)) {
        verified = assertExpectedPublicIdsCompatibility(entries, expectedPublicIds)
      }
    }
    catch (rawError: unknown) {
      const error = rawError instanceof Error
        ? rawError
        : new Error(String(rawError))
      if (requestGen === searchEntriesRequestGeneration) {
        clearSearchEntriesCacheAndInFlight()
        lastHomeSearchIndexError = error
      }
      throw error
    }

    const isUnverifiedFallback = fromFallback && !verified
    if (requestGen === searchEntriesRequestGeneration) {
      cachedHomeSearchEntries = entries
      cachedHomeSearchCharacters = characters
      cachedFromUnverifiedFallback = isUnverifiedFallback
      if (inFlightHomeSearchEntriesPromise === activePromise) {
        inFlightHomeSearchEntriesPromise = null
        inFlightHomeSearchEntriesGeneration = 0
      }
      lastHomeSearchIndexError = null
    }
    return { entries, characters, isUnverifiedFallback }
  })
}

export function ensureHomeSearchEntriesPromise(
  options?: LoadHomeSearchEntriesOptions,
): Promise<CommissionSearchEntrySource[]> {
  return ensureHomeSearchEntriesWithMeta(options).then(({ entries }) => entries)
}

/**
 * Loads the production search index without throwing unhandled rejections, returning a clean
 * recoverable error result when offline, when 404 recovery fails, or when a 404 fallback
 * returns entries from a different release than the active catalog.
 */
export async function loadHomeSearchEntriesSafe(
  options?: LoadHomeSearchEntriesOptions,
): Promise<SearchIndexLoadResult> {
  try {
    const { entries, characters, isUnverifiedFallback } = await ensureHomeSearchEntriesWithMeta(options)
    return {
      status: 'ready',
      entries,
      characters,
      isUnverifiedFallback,
    }
  }
  catch (rawError: unknown) {
    const error = rawError instanceof Error
      ? rawError
      : new Error(String(rawError))
    return {
      status: 'error',
      error,
      kind: classifyLoadError(error),
      retryable: true,
    }
  }
}

/**
 * Always clears both cached entries (even when non-empty) and any in-flight promise, then triggers
 * a fresh search-index fetch.
 */
export function retryHomeSearchEntries(
  options?: LoadHomeSearchEntriesOptions,
): Promise<SearchIndexLoadResult> {
  clearSearchEntriesCacheAndInFlight()
  lastHomeSearchIndexError = null
  return loadHomeSearchEntriesSafe(options)
}
