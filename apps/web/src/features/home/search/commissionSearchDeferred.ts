import type { CommissionSearchEntrySource } from '@features/home/search/commissionSearchIndex'
import {
  CANONICAL_UUID_PATTERN,
  collapseAliasKeywordVariants,
  createSeededRandom,
  dedupeKeywords,
  getPopularKeywordBatch,
  MAX_FEATURED_KEYWORDS,
  MAX_VISIBLE_POPULAR_KEYWORDS,
  shuffleKeywords,
} from '@commission-index/domain'
import { buildPopularKeywordPoolFromSuggestTexts } from '@lib/search/popularKeywords'

export {
  collapseAliasKeywordVariants,
  createSeededRandom,
  dedupeKeywords,
  getPopularKeywordBatch,
  MAX_FEATURED_KEYWORDS,
  MAX_VISIBLE_POPULAR_KEYWORDS,
  shuffleKeywords,
}

export const COMMISSION_ENTRY_SELECTOR = '[data-commission-entry="true"]'

const HOME_ROOT_ID = '--------Commissions--------'
const HOME_SEARCH_VERSION_URL = '/search/home-search-version.json'

export function readHomeSearchIndexVersion(doc?: Document): string | null {
  const resolvedDocument = doc ?? (typeof document !== 'undefined'
    ? document
    : null)
  return resolvedDocument?.getElementById(HOME_ROOT_ID)?.dataset.searchIndexVersion || null
}

export async function fetchFreshHomeSearchIndexVersion(): Promise<string | null> {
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

export function buildHomeSearchIndexUrl(version: string | null = readHomeSearchIndexVersion()) {
  // No unversioned route exists, so a missing version must fail loudly rather than 404 later.
  if (!version)
    throw new Error('Search index version is unavailable.')
  return `/search/home-search-entries.${version}.json`
}

let cachedHomeSearchEntries: CommissionSearchEntrySource[] | null = null
let homeSearchEntriesPromise: Promise<CommissionSearchEntrySource[]> | null = null

interface HomeSearchEntryPayload {
  publicId: string
  domKey: string
  searchText: string
  searchSuggest?: string
}

const PUBLIC_ID_PATTERN = CANONICAL_UUID_PATTERN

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
      || typeof payload.domKey !== 'string'
      || typeof payload.searchText !== 'string'
      || (payload.searchSuggest !== undefined && typeof payload.searchSuggest !== 'string')
    ) {
      throw new TypeError('Search index has an invalid public commission identity or entry data.')
    }

    return {
      id,
      publicId: payload.publicId,
      domKey: payload.domKey,
      searchText: payload.searchText,
      searchSuggest: payload.searchSuggest,
    }
  })
}

export function getCachedHomeSearchEntries() {
  return cachedHomeSearchEntries
}

/**
 * Stale HTML names a hashed search-index file that a deploy replaced. On 404, fetch the current
 * version and retry once rather than failing the search index permanently.
 */
async function loadHomeSearchEntries(): Promise<CommissionSearchEntrySource[]> {
  const response = await fetch(buildHomeSearchIndexUrl())
  if (response.ok) {
    return parseHomeSearchEntries(await response.json())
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
  return parseHomeSearchEntries(await retryResponse.json())
}

export function ensureHomeSearchEntriesPromise() {
  if (cachedHomeSearchEntries) {
    return Promise.resolve(cachedHomeSearchEntries)
  }

  if (!homeSearchEntriesPromise) {
    homeSearchEntriesPromise = loadHomeSearchEntries()
      .then((entries) => {
        cachedHomeSearchEntries = entries
        return entries
      })
      .catch((error) => {
        homeSearchEntriesPromise = null
        throw error
      })
  }

  return homeSearchEntriesPromise
}

export function buildSearchEntriesFromDom(): CommissionSearchEntrySource[] {
  if (typeof document === 'undefined')
    return []

  const entriesByKey = new Map<string, Omit<CommissionSearchEntrySource, 'id'>>()
  document.querySelectorAll<HTMLElement>(COMMISSION_ENTRY_SELECTOR).forEach((element) => {
    const domKey = element.dataset.commissionSearchKey
    const searchText = element.dataset.searchText
    if (!domKey || !searchText || entriesByKey.has(domKey))
      return

    entriesByKey.set(domKey, {
      domKey,
      searchText,
      searchSuggest: element.dataset.searchSuggest,
    })
  })

  return Array.from(entriesByKey.values(), (entry, id) => ({
    id,
    ...entry,
  }))
}

export function buildPopularKeywordPoolFromEntries(entries: CommissionSearchEntrySource[]) {
  return buildPopularKeywordPoolFromSuggestTexts(
    entries
      .map(entry => entry.searchSuggest ?? '')
      .filter((suggestText): suggestText is string => Boolean(suggestText)),
  )
}
