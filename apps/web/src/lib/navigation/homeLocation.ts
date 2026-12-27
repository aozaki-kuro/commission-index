import type { WebLocale } from '@config/locales'
import {
  DEFAULT_WEB_LOCALE,
  getWebLocalePathname,
  normalizeWebLocale,
  WEB_LOCALES,
} from '@config/locales'

export type CommissionViewMode = 'character' | 'timeline'

export type HomeHashKind
  = | 'empty'
    | 'character-section'
    | 'character-title'
    | 'commission-entry'
    | 'commission-legacy-uuid'
    | 'commission-legacy-date'
    | 'timeline-year'
    | 'timeline-year-title'

export interface HomeScrollSnapshot {
  pathname: string
  search: string
  view: CommissionViewMode
  locale: WebLocale
  query: string
  archivedVisible: boolean
  anchorPublicId: string | null
  anchorOffset: number | null
  x: number
  y: number
}

export interface ParsedHomeLocation {
  readonly locale: WebLocale
  readonly viewMode: CommissionViewMode
  readonly pathnameViewMode: CommissionViewMode
  readonly pathname: string
  readonly query: string
  readonly hash: string
  readonly hashKind: HomeHashKind
  readonly extraParams: ReadonlyArray<readonly [string, string]>
  readonly hasLegacyViewParam: boolean
  readonly legacyViewParam: string | null
  readonly needsLegacyRedirect: boolean
}

export interface BuildHomeLocationOptions {
  locale: WebLocale
  viewMode?: CommissionViewMode
  query?: string
  hash?: string
  extraParams?: ReadonlyArray<readonly [string, string]> | URLSearchParams
  origin?: string
}

export interface FilterHomeHashOptions {
  knownSectionIds?: ReadonlySet<string>
}

const DEFAULT_ORIGIN = 'https://crystallize.cc'
const WEB_LOCALE_SET = new Set<string>(WEB_LOCALES)
const TIMELINE_SEGMENT = 'timeline'
const VIEW_QUERY_PARAM = 'view'
const SEARCH_QUERY_PARAM = 'q'

const TIMELINE_YEAR_SECTION_PATTERN = /^timeline-year-\d{4}$/
const TIMELINE_YEAR_TITLE_PATTERN = /^title-timeline-year-\d{4}$/
const CHARACTER_TITLE_PATTERN = /^title-.+$/
const LEGACY_COMMISSION_UUID_PATTERN
  = /^.+-commission-[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i
const LEGACY_COMMISSION_DATE_PATTERN
  = /^.+-\d{4}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/
const COMMISSION_ENTRY_SHORT_HASH_PATTERN = /^.+-[0-9a-f]{7,32}(?:-\d+)?$/

function toUrl(input: string | URL): URL {
  if (input instanceof URL)
    return input
  try {
    return new URL(input, DEFAULT_ORIGIN)
  }
  catch {
    return new URL('/', DEFAULT_ORIGIN)
  }
}

function decodeHashFragment(rawHash: string): string {
  const withoutPrefix = rawHash.startsWith('#')
    ? rawHash.slice(1)
    : rawHash
  if (!withoutPrefix)
    return ''
  try {
    return decodeURIComponent(withoutPrefix)
  }
  catch {
    return withoutPrefix
  }
}

function normalizeHashString(rawHash?: string | null): string {
  if (!rawHash)
    return ''
  const trimmed = rawHash.trim()
  if (!trimmed || trimmed === '#')
    return ''
  return trimmed.startsWith('#')
    ? trimmed
    : `#${trimmed}`
}

function parseRoutePathname(pathname: string): {
  locale: WebLocale
  pathnameViewMode: CommissionViewMode
} {
  const segments = pathname
    .split('/')
    .map(segment => segment.trim().toLowerCase())
    .filter(Boolean)

  if (segments.length === 0) {
    return { locale: DEFAULT_WEB_LOCALE, pathnameViewMode: 'character' }
  }

  const [first, second] = segments
  if (first === TIMELINE_SEGMENT && segments.length === 1) {
    return { locale: DEFAULT_WEB_LOCALE, pathnameViewMode: 'timeline' }
  }

  if (first && WEB_LOCALE_SET.has(first)) {
    const locale = first as WebLocale
    const pathnameViewMode: CommissionViewMode = second === TIMELINE_SEGMENT && segments.length === 2
      ? 'timeline'
      : 'character'
    return { locale, pathnameViewMode }
  }

  return { locale: DEFAULT_WEB_LOCALE, pathnameViewMode: 'character' }
}

/**
 * Returns the canonical trailing-slash pathname for any of the 6 static home routes:
 * `/`, `/timeline/`, `/zh-tw/`, `/zh-tw/timeline/`, `/ja/`, `/ja/timeline/`.
 */
export function getHomeRoutePathname(
  locale: WebLocale,
  viewMode: CommissionViewMode = 'character',
): string {
  const basePath = getWebLocalePathname(normalizeWebLocale(locale))
  return viewMode === 'timeline'
    ? `${basePath}${TIMELINE_SEGMENT}/`
    : basePath
}

/**
 * Classifies a URL hash fragment against all 7 home anchor formats.
 */
export function classifyHomeHash(
  hash: string,
  knownSectionIds?: ReadonlySet<string>,
): HomeHashKind {
  const decoded = decodeHashFragment(hash)
  if (!decoded)
    return 'empty'

  if (TIMELINE_YEAR_SECTION_PATTERN.test(decoded))
    return 'timeline-year'
  if (TIMELINE_YEAR_TITLE_PATTERN.test(decoded))
    return 'timeline-year-title'
  if (CHARACTER_TITLE_PATTERN.test(decoded))
    return 'character-title'
  if (LEGACY_COMMISSION_UUID_PATTERN.test(decoded))
    return 'commission-legacy-uuid'

  if (knownSectionIds?.has(decoded))
    return 'character-section'

  if (LEGACY_COMMISSION_DATE_PATTERN.test(decoded))
    return 'commission-legacy-date'
  if (COMMISSION_ENTRY_SHORT_HASH_PATTERN.test(decoded))
    return 'commission-entry'

  return 'character-section'
}

/**
 * True when the hash targets a single commission work (current short hash, legacy UUID, or legacy date).
 * Work-level hashes remain meaningful across Character <-> Timeline view switches.
 */
export function isWorkLevelHash(
  hash: string,
  knownSectionIds?: ReadonlySet<string>,
): boolean {
  const kind = classifyHomeHash(hash, knownSectionIds)
  return (
    kind === 'commission-entry'
    || kind === 'commission-legacy-uuid'
    || kind === 'commission-legacy-date'
  )
}

/**
 * Filters a hash when transitioning between views:
 * - Cross-view switches keep only work-level hashes (`#<sectionId>-<shortHash>`, legacy UUID, legacy date)
 *   and drop view-specific section (`#<sectionId>`, `#title-<sectionId>`) and year (`#timeline-year-YYYY`,
 *   `#title-timeline-year-YYYY`) hashes.
 * - Same-view transitions (e.g. locale switching) preserve valid hashes while dropping hashes that explicitly
 *   belong to the opposite view.
 */
export function filterHashForViewSwitch(
  hash: string,
  fromView: CommissionViewMode,
  toView: CommissionViewMode,
  knownSectionIds?: ReadonlySet<string>,
): string {
  const normalized = normalizeHashString(hash)
  if (!normalized)
    return ''

  const kind = classifyHomeHash(normalized, knownSectionIds)
  if (kind === 'empty')
    return ''

  if (isWorkLevelHash(normalized, knownSectionIds))
    return normalized

  if (fromView !== toView) {
    return ''
  }

  if (toView === 'character') {
    return kind === 'timeline-year' || kind === 'timeline-year-title'
      ? ''
      : normalized
  }

  if (kind === 'character-title')
    return ''
  if (kind === 'character-section' && knownSectionIds?.has(decodeHashFragment(normalized)))
    return ''

  return normalized
}

/**
 * Parses any home URL (absolute or relative, canonical 6-route or legacy `?view=timeline`) into a normalized,
 * immutable location descriptor. Path-based `/timeline/` routes always win over conflicting legacy `?view=` params.
 */
export function parseHomeLocation(input: string | URL): ParsedHomeLocation {
  const url = toUrl(input)
  const { locale, pathnameViewMode } = parseRoutePathname(url.pathname)
  const hasLegacyViewParam = url.searchParams.has(VIEW_QUERY_PARAM)
  const legacyViewParam = url.searchParams.get(VIEW_QUERY_PARAM)

  // Path route precedence prevents redirect loops when both `/timeline/` and `?view=` appear.
  const viewMode: CommissionViewMode = pathnameViewMode === 'timeline'
    ? 'timeline'
    : legacyViewParam === TIMELINE_SEGMENT
      ? 'timeline'
      : 'character'

  const needsLegacyRedirect = pathnameViewMode === 'character' && legacyViewParam === TIMELINE_SEGMENT
  const query = url.searchParams.get(SEARCH_QUERY_PARAM) ?? ''
  const hash = normalizeHashString(url.hash)
  const extraParams: Array<readonly [string, string]> = []

  for (const [key, value] of url.searchParams.entries()) {
    if (key === VIEW_QUERY_PARAM || key === SEARCH_QUERY_PARAM)
      continue
    extraParams.push([key, value])
  }

  return Object.freeze({
    locale,
    viewMode,
    pathnameViewMode,
    pathname: getHomeRoutePathname(locale, viewMode),
    query,
    hash,
    hashKind: classifyHomeHash(hash),
    extraParams: Object.freeze(extraParams),
    hasLegacyViewParam,
    legacyViewParam,
    needsLegacyRedirect,
  })
}

/**
 * Builds a canonical 6-route home URL (`pathname + search + hash`, or absolute when `origin` is provided).
 * Never re-emits legacy `?view=timeline`; trims whitespace-only queries.
 */
export function buildHomeLocation({
  locale,
  viewMode = 'character',
  query = '',
  hash = '',
  extraParams,
  origin,
}: BuildHomeLocationOptions): string {
  const pathname = getHomeRoutePathname(locale, viewMode)
  const params = new URLSearchParams()

  if (extraParams) {
    const entries = extraParams instanceof URLSearchParams
      ? extraParams.entries()
      : extraParams
    for (const [key, value] of entries) {
      if (key === VIEW_QUERY_PARAM || key === SEARCH_QUERY_PARAM)
        continue
      params.append(key, value)
    }
  }

  if (query.trim().length > 0) {
    params.set(SEARCH_QUERY_PARAM, query)
  }

  const serializedSearch = params.toString()
  const search = serializedSearch
    ? `?${serializedSearch}`
    : ''
  const normalizedHash = normalizeHashString(hash)
  const relativeUrl = `${pathname}${search}${normalizedHash}`

  if (!origin)
    return relativeUrl

  return `${origin.replace(/\/+$/, '')}${relativeUrl}`
}

/**
 * Builds the canonical URL for switching locale while preserving current viewMode, query, extra params, and valid hash.
 */
export function buildHomeLocaleSwitchUrl(
  currentHref: string | URL,
  nextLocale: WebLocale,
  options?: FilterHomeHashOptions,
): string {
  const parsed = parseHomeLocation(currentHref)
  const hash = filterHashForViewSwitch(
    parsed.hash,
    parsed.viewMode,
    parsed.viewMode,
    options?.knownSectionIds,
  )
  return buildHomeLocation({
    locale: normalizeWebLocale(nextLocale),
    viewMode: parsed.viewMode,
    query: parsed.query,
    hash,
    extraParams: parsed.extraParams,
  })
}

/**
 * Builds the canonical URL for switching viewMode while preserving locale, query, extra params, and filtering
 * view-specific hashes (keeping work-level hashes, dropping section/year hashes across views).
 */
export function buildHomeViewSwitchUrl(
  currentHref: string | URL,
  nextViewMode: CommissionViewMode,
  options?: FilterHomeHashOptions,
): string {
  const parsed = parseHomeLocation(currentHref)
  const hash = filterHashForViewSwitch(
    parsed.hash,
    parsed.viewMode,
    nextViewMode,
    options?.knownSectionIds,
  )
  return buildHomeLocation({
    locale: parsed.locale,
    viewMode: nextViewMode,
    query: parsed.query,
    hash,
    extraParams: parsed.extraParams,
  })
}

/**
 * Updates only `?q=` while preserving the current pathname, all other query params, and `#hash`.
 * Returns a relative `pathname + search + hash` string.
 */
export function buildHomeSearchUrl(currentHref: string | URL, rawQuery: string): string {
  const url = new URL(toUrl(currentHref).href)
  if (rawQuery.trim().length > 0) {
    url.searchParams.set(SEARCH_QUERY_PARAM, rawQuery)
  }
  else {
    url.searchParams.delete(SEARCH_QUERY_PARAM)
  }
  return `${url.pathname}${url.search}${url.hash}`
}

/**
 * Returns the canonical `/<locale>/timeline/` redirect target for legacy `?view=timeline` URLs on character routes,
 * stripping only `view` while preserving all other query params and `#hash`. Returns `null` when no redirect is needed
 * (including already-canonical `/timeline/` routes, preventing redirect loops).
 */
export function buildLegacyTimelineRedirectUrl(currentHref: string | URL): string | null {
  const parsed = parseHomeLocation(currentHref)
  if (!parsed.needsLegacyRedirect)
    return null

  const url = toUrl(currentHref)
  const nextParams = new URLSearchParams()
  for (const [key, value] of url.searchParams.entries()) {
    if (key === VIEW_QUERY_PARAM)
      continue
    nextParams.append(key, value)
  }
  const serializedSearch = nextParams.toString()
  const search = serializedSearch
    ? `?${serializedSearch}`
    : ''
  const pathname = getHomeRoutePathname(parsed.locale, 'timeline')
  return `${pathname}${search}${parsed.hash}`
}
