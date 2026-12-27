import type { CommissionSearchEntrySource, SearchEntryStatus } from '@features/home/search/commissionSearchIndex'
import {
  buildPopularKeywordPoolFromSuggestTexts,
  CANONICAL_UUID_PATTERN,
} from '@commission-index/domain'

const DEFAULT_MAX_POPULAR_KEYWORDS = 36
const HOME_ROOT_ID = '--------Commissions--------'
const HOME_SEARCH_VERSION_URL = '/search/home-search-version.json'
const PUBLIC_ID_PATTERN = CANONICAL_UUID_PATTERN
const YEAR_KEY_PATTERN = /^\d{4}$/

export interface HomeSearchEntryPayload {
  publicId: string
  domKey: string
  sectionId: string
  status: SearchEntryStatus
  yearKey: string | null
  searchText: string
  searchSuggest?: string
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
  = | { readonly status: 'ready', readonly entries: CommissionSearchEntrySource[] }
    | {
      readonly status: 'error'
      readonly error: Error
      readonly kind: SearchIndexLoadErrorKind
      readonly retryable: true
    }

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
  return resolvedDocument?.getElementById(HOME_ROOT_ID)?.dataset.searchIndexVersion || null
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
  return `/search/home-search-entries.${version}.json`
}

let cachedHomeSearchEntries: CommissionSearchEntrySource[] | null = null
let homeSearchEntriesPromise: Promise<LoadedSearchEntries> | null = null
let lastHomeSearchIndexError: Error | null = null

interface LoadedSearchEntries {
  entries: CommissionSearchEntrySource[]
  fromFallback: boolean
}

function isValidStatus(value: unknown): value is SearchEntryStatus {
  return value === 'active' || value === 'archived'
}

function isValidYearKey(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && YEAR_KEY_PATTERN.test(value))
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

export function parseHomeSearchEntries(value: unknown): CommissionSearchEntrySource[] {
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
      || typeof payload.domKey !== 'string'
      || typeof payload.sectionId !== 'string'
      || payload.sectionId.length === 0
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
      domKey: payload.domKey,
      sectionId: payload.sectionId,
      status: payload.status,
      yearKey: payload.yearKey,
      searchText: payload.searchText,
      searchSuggest: payload.searchSuggest,
    }
  })
}

export function getCachedHomeSearchEntries(): CommissionSearchEntrySource[] | null {
  return cachedHomeSearchEntries
}

export function getHomeSearchIndexError(): Error | null {
  return lastHomeSearchIndexError
}

/** Clear cached search entries, last error, and in-flight fetch promise (for tests). */
export function resetHomeSearchEntriesCache(): void {
  cachedHomeSearchEntries = null
  homeSearchEntriesPromise = null
  lastHomeSearchIndexError = null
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
): void {
  if (!expectedPublicIds || expectedPublicIds.size === 0)
    return
  if (!entriesMatchExpectedPublicIds(entries, expectedPublicIds)) {
    throw new SearchIndexVersionMismatchError()
  }
}

/**
 * Stale HTML names a hashed search-index file that a deploy replaced. On 404, fetch the current
 * version and retry once rather than failing the search index permanently.
 */
async function loadHomeSearchEntries(): Promise<LoadedSearchEntries> {
  const response = await fetch(buildHomeSearchIndexUrl())
  if (response.ok) {
    return {
      entries: parseHomeSearchEntries(await response.json()),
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
  return {
    entries: parseHomeSearchEntries(await retryResponse.json()),
    fromFallback: true,
  }
}

export function ensureHomeSearchEntriesPromise(
  options?: LoadHomeSearchEntriesOptions,
): Promise<CommissionSearchEntrySource[]> {
  const expectedPublicIds = options?.expectedPublicIds

  if (cachedHomeSearchEntries) {
    try {
      assertExpectedPublicIdsCompatibility(cachedHomeSearchEntries, expectedPublicIds)
    }
    catch (rawError: unknown) {
      const error = rawError instanceof Error
        ? rawError
        : new Error(String(rawError))
      lastHomeSearchIndexError = error
      return Promise.reject(error)
    }
    return Promise.resolve(cachedHomeSearchEntries)
  }

  if (!homeSearchEntriesPromise) {
    lastHomeSearchIndexError = null
    homeSearchEntriesPromise = loadHomeSearchEntries()
      .catch((rawError: unknown) => {
        const error = rawError instanceof Error
          ? rawError
          : new Error(String(rawError))
        homeSearchEntriesPromise = null
        lastHomeSearchIndexError = error
        throw error
      })
  }

  return homeSearchEntriesPromise.then(({ entries, fromFallback }) => {
    try {
      if (fromFallback || (expectedPublicIds && expectedPublicIds.size > 0)) {
        assertExpectedPublicIdsCompatibility(entries, expectedPublicIds)
      }
    }
    catch (rawError: unknown) {
      const error = rawError instanceof Error
        ? rawError
        : new Error(String(rawError))
      homeSearchEntriesPromise = null
      lastHomeSearchIndexError = error
      throw error
    }

    cachedHomeSearchEntries = entries
    lastHomeSearchIndexError = null
    return entries
  })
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
    const entries = await ensureHomeSearchEntriesPromise(options)
    return { status: 'ready', entries }
  }
  catch (rawError: unknown) {
    const error = rawError instanceof Error
      ? rawError
      : new Error(String(rawError))
    lastHomeSearchIndexError = error
    return {
      status: 'error',
      error,
      kind: classifyLoadError(error),
      retryable: true,
    }
  }
}

/**
 * Clears any previous load failure and triggers a fresh search-index fetch.
 */
export function retryHomeSearchEntries(
  options?: LoadHomeSearchEntriesOptions,
): Promise<SearchIndexLoadResult> {
  if (!cachedHomeSearchEntries) {
    homeSearchEntriesPromise = null
    lastHomeSearchIndexError = null
  }
  return loadHomeSearchEntriesSafe(options)
}

export function buildPopularKeywordPoolFromEntries(entries: readonly CommissionSearchEntrySource[]): string[] {
  return buildPopularKeywordPoolFromSuggestTexts(
    entries
      .map(entry => entry.searchSuggest ?? '')
      .filter((suggestText): suggestText is string => Boolean(suggestText)),
    DEFAULT_MAX_POPULAR_KEYWORDS,
  )
}
