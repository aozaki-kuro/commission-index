import type { CharacterStatus } from '@commission-index/domain'
import type { WebLocale } from '@config/locales'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { HomeUiState, HomeViewMode } from '@features/home/store/homeUiStoreCore'
import { buildCommissionImageAlt } from '@features/home/commission/commissionImageAlt'
import { formatCommissionDate } from '@lib/date/format'

export type ListingViewMode = 'character' | 'timeline'

export const HOME_DISPLAY_CATALOG_SCHEMA_VERSION = 1 as const

export const COMMISSION_LIST_ROOT_ID = '--------Commissions--------'
export const COMMISSION_LIST_ROOT_SELECTOR = `#${COMMISSION_LIST_ROOT_ID}`
export const COMMISSION_LIST_HYDRATED_ATTR = 'data-commission-list-hydrated'

export interface OptimizedImageDescriptor {
  readonly src: string
  readonly srcSet: string
  readonly sizes: string
  readonly width: number
  readonly height: number
}

export interface CommissionDisplayLink {
  readonly type: string
  readonly url: string
}

export interface CommissionDisplayLinks {
  readonly mainLinks: readonly CommissionDisplayLink[]
  readonly designLink: string | null
  readonly hasPublishedLinks: boolean
}

export interface CommissionDisplayModel {
  readonly publicId: string
  readonly characterName: string
  readonly characterStatus: CharacterStatus
  readonly characterSectionId: string
  readonly elementId: string
  readonly searchKey: string
  readonly legacyDateAnchorId: string | null
  readonly commissionDate: string | null
  readonly yearKey: string | null
  readonly creatorName: string
  readonly partNumber: number | null
  readonly description: string
  readonly links: CommissionDisplayLinks
  readonly image: OptimizedImageDescriptor | null
}

export interface ListingSectionProjection {
  readonly kind: ListingViewMode
  readonly sectionId: string
  readonly titleId: string
  readonly sectionHash: string
  readonly titleHash: string
  readonly displayName: string
  readonly status?: CharacterStatus
  readonly yearKey?: string
  readonly commissionPublicIds: readonly string[]
  readonly totalCommissions: number
}

export interface ListingViewImagePriority {
  readonly priorityPublicId: string | null
  readonly eagerPublicId: string | null
}

export interface ListingProjection {
  readonly activeCharacterSections: readonly ListingSectionProjection[]
  readonly archivedCharacterSections: readonly ListingSectionProjection[]
  readonly timelineSections: readonly ListingSectionProjection[]
  readonly archivedCharacterCount: number
  readonly archivedCommissionCount: number
  readonly totalPublicCommissions: number
  readonly totalDatedCommissions: number
  readonly imagePriority: Readonly<Record<ListingViewMode, ListingViewImagePriority>>
}

export interface ListingResult {
  readonly viewMode: ListingViewMode
  readonly hasActiveSearch: boolean
  readonly matchedPublicIds: ReadonlySet<string> | null
  readonly visibleSectionIds: ReadonlySet<string>
  readonly matchedSectionIds: ReadonlySet<string>
  readonly availableNavSectionIds: ReadonlySet<string>
  readonly visibleActiveSectionCount: number
  readonly visibleArchivedSectionCount: number
  readonly visibleMatchedCount: number
  readonly hiddenArchivedMatchedCount: number
  readonly totalMatchedCount: number
  readonly shouldAutoShowArchived: boolean
  readonly showArchivedPlaceholder: boolean
  readonly showArchivedDivider: boolean
}

export interface HomeDisplayCatalog {
  readonly schemaVersion: typeof HOME_DISPLAY_CATALOG_SCHEMA_VERSION
  readonly catalogVersion: string
  readonly commissions: readonly CommissionDisplayModel[]
  readonly projection: ListingProjection
}

export interface DerivedCommissionPresentation {
  readonly formattedDate: string
  readonly isoDate: string
  readonly creatorLabel: string
  readonly isAnonymousCreator: boolean
  readonly partLabel: string | null
  readonly quotedDescription: string | null
  readonly copyrightText: string
  readonly imageAlt: string
  readonly entryHash: string
}

export type CommissionPresentation = DerivedCommissionPresentation

export type ResolvedListingAnchor
  = | {
    readonly kind: 'section'
    readonly sectionId: string
    readonly elementId: string
    readonly status?: CharacterStatus
  }
  | {
    readonly kind: 'commission'
    readonly publicId: string
    readonly sectionId: string
    readonly elementId: string
    readonly legacyDateAnchorId: string | null
    readonly characterStatus: CharacterStatus
  }

export interface HomeUiListingSlice {
  readonly locale: WebLocale
  readonly localeMessages: HomeLocaleMessages | null
  readonly viewMode: ListingViewMode
  readonly archivedVisible: boolean
  readonly matchedPublicIds: ReadonlySet<string> | null
  readonly visibleSectionIds: ReadonlySet<string> | null
  readonly hasActiveSearch: boolean
  readonly hiddenArchivedMatchedCount: number
}

export interface HiddenHashTargetNoticeCopy {
  readonly message: string
  readonly clearActionLabel: string
}

const HIDDEN_HASH_NOTICE_COPY: Record<WebLocale, HiddenHashTargetNoticeCopy> = {
  'en': {
    message: 'Target hidden by active filter — clear filter to view.',
    clearActionLabel: 'Clear filter',
  },
  'zh-tw': {
    message: '目標已被目前的篩選條件隱藏，清除篩選即可查看。',
    clearActionLabel: '清除篩選',
  },
  'ja': {
    message: '対象は現在のフィルターにより非表示になっています。フィルターを解除すると表示されます。',
    clearActionLabel: 'フィルターを解除',
  },
}

const LEGACY_UUID_HASH_PATTERN
  = /^.+-commission-([\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12})$/i

export function getHiddenHashNoticeCopy(locale: WebLocale): HiddenHashTargetNoticeCopy {
  return HIDDEN_HASH_NOTICE_COPY[locale]
}

export function fromStoreViewMode(mode: HomeViewMode): ListingViewMode {
  return mode === 'date'
    ? 'timeline'
    : 'character'
}

export function toStoreViewMode(mode: ListingViewMode): HomeViewMode {
  return mode === 'timeline'
    ? 'date'
    : 'character'
}

export function getHomeDisplayCatalogPath(catalogVersion: string): string {
  return `/catalog/home-display-catalog.${encodeURIComponent(catalogVersion)}.json`
}

export function indexCommissionsByPublicId(
  commissions: readonly CommissionDisplayModel[],
): ReadonlyMap<string, CommissionDisplayModel> {
  const map = new Map<string, CommissionDisplayModel>()
  for (const commission of commissions) {
    map.set(commission.publicId, commission)
  }
  return map
}

export function deriveCommissionPresentation(
  entry: Pick<
    CommissionDisplayModel,
    'characterName' | 'commissionDate' | 'creatorName' | 'partNumber' | 'description' | 'elementId'
  >,
  listingMessages: Pick<
    HomeLocaleMessages['listing'],
    'anonymousCreator' | 'formatPartLabel'
  >,
): CommissionPresentation {
  const formattedDate = formatCommissionDate(entry.commissionDate)
  const isoDate = formattedDate.replaceAll('/', '-')
  const year = entry.commissionDate?.slice(0, 4) ?? ''
  const trimmedCreator = entry.creatorName.trim()
  const isAnonymousCreator = trimmedCreator.length === 0
  const creatorLabel = isAnonymousCreator
    ? listingMessages.anonymousCreator
    : trimmedCreator
  const partLabel = entry.partNumber == null
    ? null
    : listingMessages.formatPartLabel(entry.partNumber)
  const quotedDescription = entry.description
    ? `"${entry.description}"`
    : null
  const copyrightText = year
    ? `© ${year} ${creatorLabel} & Crystallize`
    : `${creatorLabel} & Crystallize`
  const imageAlt = buildCommissionImageAlt({
    characterName: entry.characterName,
    creatorLabel,
    dateLabel: formattedDate,
    partLabel,
  })

  return {
    formattedDate,
    isoDate,
    creatorLabel,
    isAnonymousCreator,
    partLabel,
    quotedDescription,
    copyrightText,
    imageAlt,
    entryHash: `#${entry.elementId}`,
  }
}

export function deriveListingResult({
  projection,
  viewMode,
  archivedVisible,
  hasActiveSearch,
  matchedPublicIds,
}: {
  projection: ListingProjection
  viewMode: ListingViewMode
  archivedVisible: boolean
  hasActiveSearch: boolean
  matchedPublicIds: ReadonlySet<string> | null
}): ListingResult {
  const effectiveMatched = hasActiveSearch
    ? (matchedPublicIds ?? new Set<string>())
    : null
  const visibleSectionIds = new Set<string>()
  const matchedSectionIds = new Set<string>()
  const availableNavSectionIds = new Set<string>()

  let visibleActiveSectionCount = 0
  let visibleArchivedSectionCount = 0
  let visibleMatchedCount = 0
  let hiddenArchivedMatchedCount = 0
  let totalMatchedCount = 0

  if (viewMode === 'timeline') {
    for (const section of projection.timelineSections) {
      let sectionMatches = 0
      for (const publicId of section.commissionPublicIds) {
        if (!effectiveMatched || effectiveMatched.has(publicId)) {
          sectionMatches += 1
        }
      }
      if (!effectiveMatched || sectionMatches > 0) {
        visibleSectionIds.add(section.sectionId)
        matchedSectionIds.add(section.sectionId)
        availableNavSectionIds.add(section.sectionId)
        visibleActiveSectionCount += 1
      }
      visibleMatchedCount += sectionMatches
      totalMatchedCount += sectionMatches
    }

    return {
      viewMode,
      hasActiveSearch,
      matchedPublicIds: effectiveMatched,
      visibleSectionIds,
      matchedSectionIds,
      availableNavSectionIds,
      visibleActiveSectionCount,
      visibleArchivedSectionCount: 0,
      visibleMatchedCount,
      hiddenArchivedMatchedCount: 0,
      totalMatchedCount,
      shouldAutoShowArchived: false,
      showArchivedPlaceholder: false,
      showArchivedDivider: false,
    }
  }

  for (const section of projection.activeCharacterSections) {
    let sectionMatches = 0
    for (const publicId of section.commissionPublicIds) {
      if (!effectiveMatched || effectiveMatched.has(publicId)) {
        sectionMatches += 1
      }
    }
    const isVisible = !effectiveMatched || sectionMatches > 0
    if (isVisible) {
      visibleSectionIds.add(section.sectionId)
      matchedSectionIds.add(section.sectionId)
      availableNavSectionIds.add(section.sectionId)
      visibleActiveSectionCount += 1
    }
    visibleMatchedCount += sectionMatches
    totalMatchedCount += sectionMatches
  }

  for (const section of projection.archivedCharacterSections) {
    let sectionMatches = 0
    for (const publicId of section.commissionPublicIds) {
      if (!effectiveMatched || effectiveMatched.has(publicId)) {
        sectionMatches += 1
      }
    }
    const isMatched = !effectiveMatched || sectionMatches > 0
    if (isMatched) {
      matchedSectionIds.add(section.sectionId)
      availableNavSectionIds.add(section.sectionId)
      if (archivedVisible) {
        visibleSectionIds.add(section.sectionId)
        visibleArchivedSectionCount += 1
      }
    }
    totalMatchedCount += sectionMatches
    if (archivedVisible) {
      visibleMatchedCount += sectionMatches
    }
    else {
      hiddenArchivedMatchedCount += sectionMatches
    }
  }

  const hasArchived = projection.archivedCharacterSections.length > 0
  const shouldAutoShowArchived
    = hasActiveSearch && !archivedVisible && visibleMatchedCount === 0 && hiddenArchivedMatchedCount > 0
  const showArchivedPlaceholder
    = hasArchived && !archivedVisible && (!hasActiveSearch || hiddenArchivedMatchedCount > 0)
  const showArchivedDivider
    = hasArchived
      && archivedVisible
      && (!hasActiveSearch || (visibleActiveSectionCount > 0 && visibleArchivedSectionCount > 0))

  return {
    viewMode,
    hasActiveSearch,
    matchedPublicIds: effectiveMatched,
    visibleSectionIds,
    matchedSectionIds,
    availableNavSectionIds,
    visibleActiveSectionCount,
    visibleArchivedSectionCount,
    visibleMatchedCount,
    hiddenArchivedMatchedCount,
    totalMatchedCount,
    shouldAutoShowArchived,
    showArchivedPlaceholder,
    showArchivedDivider,
  }
}

function decodeHashToken(rawHashOrId: string): string {
  const stripped = rawHashOrId.startsWith('#')
    ? rawHashOrId.slice(1)
    : rawHashOrId
  if (!stripped)
    return ''
  try {
    return decodeURIComponent(stripped)
  }
  catch {
    return stripped
  }
}

/**
 * Resolves all 7 supported anchor formats against the current view projection.
 */
export function resolveListingAnchor(
  projection: ListingProjection,
  commissionsById: ReadonlyMap<string, CommissionDisplayModel>,
  viewMode: ListingViewMode,
  rawHashOrId: string,
): ResolvedListingAnchor | null {
  const id = decodeHashToken(rawHashOrId)
  if (!id)
    return null

  const sections = viewMode === 'timeline'
    ? projection.timelineSections
    : [
        ...projection.activeCharacterSections,
        ...projection.archivedCharacterSections,
      ]

  for (const section of sections) {
    if (section.sectionId === id) {
      return {
        kind: 'section',
        sectionId: section.sectionId,
        elementId: section.sectionId,
        status: section.status,
      }
    }
    if (section.titleId === id) {
      return {
        kind: 'section',
        sectionId: section.sectionId,
        elementId: section.titleId,
        status: section.status,
      }
    }
  }

  // Check work-level anchors in sections of the active view.
  const legacyUuidMatch = LEGACY_UUID_HASH_PATTERN.exec(id)
  const legacyPublicId = legacyUuidMatch?.[1]?.toLowerCase() ?? null

  for (const section of sections) {
    for (const publicId of section.commissionPublicIds) {
      const entry = commissionsById.get(publicId)
      if (!entry)
        continue
      if (entry.elementId === id) {
        return {
          kind: 'commission',
          publicId: entry.publicId,
          sectionId: section.sectionId,
          elementId: entry.elementId,
          legacyDateAnchorId: entry.legacyDateAnchorId,
          characterStatus: entry.characterStatus,
        }
      }
      if (entry.legacyDateAnchorId && entry.legacyDateAnchorId === id) {
        return {
          kind: 'commission',
          publicId: entry.publicId,
          sectionId: section.sectionId,
          elementId: entry.legacyDateAnchorId,
          legacyDateAnchorId: entry.legacyDateAnchorId,
          characterStatus: entry.characterStatus,
        }
      }
      if (legacyPublicId && entry.publicId.toLowerCase() === legacyPublicId) {
        return {
          kind: 'commission',
          publicId: entry.publicId,
          sectionId: section.sectionId,
          elementId: entry.elementId,
          legacyDateAnchorId: entry.legacyDateAnchorId,
          characterStatus: entry.characterStatus,
        }
      }
    }
  }

  return null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidImageDescriptor(value: unknown): value is OptimizedImageDescriptor {
  if (!isRecord(value))
    return false
  return (
    typeof value.src === 'string'
    && value.src.length > 0
    && typeof value.srcSet === 'string'
    && typeof value.sizes === 'string'
    && typeof value.width === 'number'
    && Number.isFinite(value.width)
    && typeof value.height === 'number'
    && Number.isFinite(value.height)
  )
}

function isValidCommissionDisplayModel(value: unknown): value is CommissionDisplayModel {
  if (!isRecord(value))
    return false
  if (
    typeof value.publicId !== 'string'
    || value.publicId.length === 0
    || typeof value.characterName !== 'string'
    || (value.characterStatus !== 'active' && value.characterStatus !== 'archived')
    || typeof value.characterSectionId !== 'string'
    || typeof value.elementId !== 'string'
    || typeof value.searchKey !== 'string'
    || (value.legacyDateAnchorId !== null && typeof value.legacyDateAnchorId !== 'string')
    || (value.commissionDate !== null && typeof value.commissionDate !== 'string')
    || (value.yearKey !== null && typeof value.yearKey !== 'string')
    || typeof value.creatorName !== 'string'
    || (value.partNumber !== null && typeof value.partNumber !== 'number')
    || typeof value.description !== 'string'
    || !isRecord(value.links)
    || !Array.isArray(value.links.mainLinks)
    || (value.links.designLink !== null && typeof value.links.designLink !== 'string')
    || typeof value.links.hasPublishedLinks !== 'boolean'
  ) {
    return false
  }
  if (value.image !== null && !isValidImageDescriptor(value.image))
    return false
  return true
}

function isValidSectionProjection(value: unknown): value is ListingSectionProjection {
  if (!isRecord(value))
    return false
  return (
    (value.kind === 'character' || value.kind === 'timeline')
    && typeof value.sectionId === 'string'
    && typeof value.titleId === 'string'
    && typeof value.sectionHash === 'string'
    && typeof value.titleHash === 'string'
    && typeof value.displayName === 'string'
    && Array.isArray(value.commissionPublicIds)
    && value.commissionPublicIds.every(item => typeof item === 'string')
    && typeof value.totalCommissions === 'number'
  )
}

export function isValidHomeDisplayCatalog(
  value: unknown,
  expectedVersion?: string,
): value is HomeDisplayCatalog {
  if (!isRecord(value))
    return false
  if (value.schemaVersion !== HOME_DISPLAY_CATALOG_SCHEMA_VERSION)
    return false
  if (typeof value.catalogVersion !== 'string' || value.catalogVersion.length === 0)
    return false
  if (expectedVersion !== undefined && value.catalogVersion !== expectedVersion)
    return false
  if (!Array.isArray(value.commissions) || !value.commissions.every(isValidCommissionDisplayModel))
    return false
  if (!isRecord(value.projection))
    return false

  const projection = value.projection
  if (
    !Array.isArray(projection.activeCharacterSections)
    || !projection.activeCharacterSections.every(isValidSectionProjection)
    || !Array.isArray(projection.archivedCharacterSections)
    || !projection.archivedCharacterSections.every(isValidSectionProjection)
    || !Array.isArray(projection.timelineSections)
    || !projection.timelineSections.every(isValidSectionProjection)
    || typeof projection.archivedCharacterCount !== 'number'
    || typeof projection.archivedCommissionCount !== 'number'
    || typeof projection.totalPublicCommissions !== 'number'
    || typeof projection.totalDatedCommissions !== 'number'
    || !isRecord(projection.imagePriority)
    || !isRecord(projection.imagePriority.character)
    || !isRecord(projection.imagePriority.timeline)
  ) {
    return false
  }

  return true
}

type ExtendedHomeUiState = HomeUiState & {
  readonly matchedPublicIds?: ReadonlySet<string> | null
  readonly visibleSectionIds?: ReadonlySet<string> | null
  readonly hasActiveSearch?: boolean
  readonly hiddenArchivedMatchedCount?: number
}

export function readHomeUiListingSlice(state: HomeUiState): HomeUiListingSlice {
  const extended = state as ExtendedHomeUiState
  return {
    locale: state.locale,
    localeMessages: state.localeMessages,
    viewMode: fromStoreViewMode(state.viewMode),
    archivedVisible: state.archivedVisible,
    matchedPublicIds: extended.matchedPublicIds ?? null,
    visibleSectionIds: extended.visibleSectionIds ?? null,
    hasActiveSearch: Boolean(extended.hasActiveSearch),
    hiddenArchivedMatchedCount: extended.hiddenArchivedMatchedCount ?? 0,
  }
}
