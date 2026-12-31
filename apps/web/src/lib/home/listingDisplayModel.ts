import type { CharacterDisplayLocale, CharacterStatus, FrostPalette } from '@commission-index/domain'
import {
  buildCommissionSearchDomKey,
  MAX_OPENING_PLATE_POOL_SIZE,
  resolveCharacterDisplayName,
} from '@commission-index/domain'
import { buildCommissionImageAlt } from '@features/home/commission/commissionImageAlt'
import { selectDisplayLinks } from '@features/home/commission/linkDisplay'
import { formatCommissionDate } from '@lib/date/format'

export type ListingViewMode = 'character' | 'timeline'

export const HOME_DISPLAY_CATALOG_SCHEMA_VERSION = 2 as const
export { MAX_OPENING_PLATE_POOL_SIZE }

export type { FrostPalette }

export interface CharacterNames {
  readonly name: string
  readonly nameJa: string | null
  readonly nameZhTw: string | null
}

export interface OptimizedImageDescriptor {
  readonly src: string
  readonly srcSet: string
  readonly sizes: string
  readonly width: number
  readonly height: number
  /** Build-time 2x2 quadrant ambient hex colors (`[tl, tr, bl, br]`) for default-locked frosted plates. */
  readonly frostPalette?: FrostPalette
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
  readonly characterId: number
  readonly characterName: string
  readonly characterNames: CharacterNames
  readonly characterStatus: CharacterStatus
  readonly characterSectionId: string
  /** Canonical short-hash entry anchor (`<characterSectionId>-<shortHash>`). */
  readonly elementId: string
  /** Legacy lookup key (`<characterSectionId>::<publicId>`). */
  readonly searchKey: string
  /**
   * Deduplicated legacy date anchor (`<characterSectionId>-YYYYMMDD`), non-null only for the
   * first commission owning that `(characterSectionId, date)` slot in deterministic date order.
   */
  readonly legacyDateAnchorId: string | null
  /** Raw ISO date (`YYYY-MM-DD`) or `null` for undated commissions. */
  readonly commissionDate: string | null
  /** 4-digit year key (`YYYY`) when dated, or `null` for undated commissions. */
  readonly yearKey: string | null
  /** Trimmed creator name, or `''` when anonymous. */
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
  readonly characterId?: number
  readonly characterNames?: CharacterNames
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
  readonly openingPlateCandidates: readonly string[]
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
  readonly matchedArchivedCharacterCount: number
  readonly matchedArchivedCommissionCount: number
  readonly visibleMatchedCount: number
  readonly hiddenArchivedMatchedCount: number
  readonly totalMatchedCount: number
  readonly shouldAutoShowArchived: boolean
}

export interface HomeDisplayCatalog {
  readonly schemaVersion: typeof HOME_DISPLAY_CATALOG_SCHEMA_VERSION
  readonly catalogVersion: string
  readonly openingPlatePublicIds: readonly string[]
  readonly openingPlatePublicId: string | null
  readonly commissions: readonly CommissionDisplayModel[]
  readonly projection: ListingProjection
}

export interface ListingLocaleStrings {
  readonly anonymousCreator: string
  readonly designLink: string
  readonly sourceImageNotFound: string
  readonly toBeAnnounced: string
  readonly wantThis: string
  readonly wantThisTitle: string
  readonly wantThisRecorded: string
  readonly wantThisRecordedTitle: string
  readonly formatPartLabel: (partNumber: number) => string
}

export interface DerivedCommissionPresentation {
  readonly formattedDate: string
  readonly isoDate: string
  readonly creatorLabel: string
  readonly isAnonymousCreator: boolean
  readonly partLabel: string | null
  readonly quotedDescription: string | null
  /** Copyright line shown by `ImageCopyrightNotice` (`data-commission-alt`). */
  readonly copyrightText: string
  /** Descriptive alt for the `<img>` (never repeats copyright text). */
  readonly imageAlt: string
  readonly entryHash: string
}

export interface CreateCommissionDisplayModelInput {
  readonly publicId: string
  readonly characterId: number
  readonly characterName: string
  readonly characterNames?: CharacterNames
  readonly characterStatus: CharacterStatus
  readonly characterSectionId: string
  readonly elementId: string
  readonly legacyDateAnchorId?: string | null
  readonly commissionDate: string | null | undefined
  readonly creatorName: string | null | undefined
  readonly partNumber: number | null | undefined
  readonly description?: string | null
  readonly links: readonly string[]
  readonly designLink?: string | null
  readonly image: OptimizedImageDescriptor | null
}

export interface DeriveListingResultInput {
  readonly projection: ListingProjection
  readonly viewMode: ListingViewMode
  readonly archivedVisible: boolean
  readonly hasActiveSearch: boolean
  readonly matchedPublicIds: ReadonlySet<string> | null
}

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

const LEGACY_COMMISSION_UUID_ANCHOR_PATTERN
  = /^(.+)-commission-([\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12})$/i

export const getCharacterTitleAnchorId = (sectionId: string): string => `title-${sectionId}`

export const getTimelineYearSectionId = (yearKey: string): string => `timeline-year-${yearKey}`

export const getTimelineYearTitleId = (yearKey: string): string => `title-${getTimelineYearSectionId(yearKey)}`

export function buildLegacyUuidAnchorId(characterSectionId: string, publicId: string): string {
  return `${characterSectionId}-commission-${publicId}`
}

export function buildLegacyDateAnchorId(
  characterSectionId: string,
  commissionDate: string | null | undefined,
  elementId?: string,
): string | null {
  const trimmedDate = commissionDate?.trim() ?? ''
  if (!trimmedDate)
    return null

  const compactDate = trimmedDate.replaceAll('-', '')
  if (!compactDate)
    return null

  const candidate = `${characterSectionId}-${compactDate}`
  if (elementId && candidate === elementId)
    return null

  return candidate
}

/**
 * Deduplicates `<characterSectionId>-YYYYMMDD` legacy date anchors in caller order
 * so only the first commission for each `(characterSectionId, YYYYMMDD)` owns the anchor.
 */
export function dedupeLegacyDateAnchors<
  T extends {
    readonly publicId: string
    readonly characterSectionId: string
    readonly commissionDate: string | null | undefined
    readonly elementId: string
  },
>(entries: readonly T[]): Map<string, string | null> {
  const seen = new Set<string>()
  const anchors = new Map<string, string | null>()

  for (const entry of entries) {
    const candidate = buildLegacyDateAnchorId(
      entry.characterSectionId,
      entry.commissionDate,
      entry.elementId,
    )
    if (candidate && !seen.has(candidate)) {
      seen.add(candidate)
      anchors.set(entry.publicId, candidate)
    }
    else {
      anchors.set(entry.publicId, null)
    }
  }

  return anchors
}

export function createCommissionDisplayModel(input: CreateCommissionDisplayModelInput): CommissionDisplayModel {
  const normalizedDate = input.commissionDate?.trim() || null
  const yearKey = normalizedDate
    ? normalizedDate.slice(0, 4)
    : null
  const creatorName = input.creatorName?.trim() ?? ''
  const selectedLinks = selectDisplayLinks({
    links: [...input.links],
    designLink: input.designLink,
  })
  const legacyDateAnchorId = input.legacyDateAnchorId !== undefined
    ? input.legacyDateAnchorId
    : buildLegacyDateAnchorId(input.characterSectionId, normalizedDate, input.elementId)

  const characterNames: CharacterNames = input.characterNames ?? {
    name: input.characterName,
    nameJa: null,
    nameZhTw: null,
  }

  return {
    publicId: input.publicId,
    characterId: input.characterId,
    characterName: characterNames.name,
    characterNames,
    characterStatus: input.characterStatus,
    characterSectionId: input.characterSectionId,
    elementId: input.elementId,
    searchKey: buildCommissionSearchDomKey(input.characterSectionId, input.publicId),
    legacyDateAnchorId,
    commissionDate: normalizedDate,
    yearKey,
    creatorName,
    partNumber: input.partNumber ?? null,
    description: input.description ?? '',
    links: {
      mainLinks: selectedLinks.mainLinks,
      designLink: selectedLinks.designLink,
      hasPublishedLinks: selectedLinks.mainLinks.length > 0,
    },
    image: input.image,
  }
}

export function deriveCommissionPresentation(
  entry: Pick<
    CommissionDisplayModel,
    'characterName' | 'commissionDate' | 'yearKey' | 'creatorName' | 'partNumber' | 'description' | 'elementId'
  > & { readonly characterNames?: CharacterNames },
  localeStrings: Pick<ListingLocaleStrings, 'anonymousCreator' | 'formatPartLabel'>,
  locale?: string,
): DerivedCommissionPresentation {
  const formattedDate = formatCommissionDate(entry.commissionDate)
  // Derived from the validated display date so unparseable raw values never reach <time datetime>.
  const isoDate = formattedDate.replaceAll('/', '-')
  const trimmedCreator = entry.creatorName.trim()
  const isAnonymousCreator = !trimmedCreator
  const creatorLabel = trimmedCreator || localeStrings.anonymousCreator
  const partLabel = entry.partNumber == null
    ? null
    : localeStrings.formatPartLabel(entry.partNumber)
  const quotedDescription = entry.description
    ? `"${entry.description}"`
    : null
  const year = entry.yearKey ?? (entry.commissionDate?.slice(0, 4) ?? '')
  const copyrightText = year
    ? `© ${year} ${creatorLabel} & Crystallize`
    : `${creatorLabel} & Crystallize`
  const resolvedLocale: CharacterDisplayLocale = locale === 'ja' || locale === 'zh-tw'
    ? locale
    : 'en'
  const resolvedCharacterName = resolveCharacterDisplayName(
    entry.characterNames ?? { name: entry.characterName },
    resolvedLocale,
  ).text
  const imageAlt = buildCommissionImageAlt({
    characterName: resolvedCharacterName,
    creatorLabel,
    dateLabel: formattedDate,
    partLabel,
    locale,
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

/**
 * Normalizes an opening plate pool (`openingPlatePublicIds`, falling back to legacy single
 * `openingPlatePublicId` when only the legacy field is present) to unique non-empty IDs,
 * preserving caller order and capping at `MAX_OPENING_PLATE_POOL_SIZE` (5).
 */
export function normalizeOpeningPlatePublicIds(
  openingPlatePublicIds?: readonly unknown[] | null,
  openingPlatePublicId?: string | null,
): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  const push = (value: unknown) => {
    if (result.length >= MAX_OPENING_PLATE_POOL_SIZE)
      return
    if (typeof value !== 'string')
      return
    const trimmed = value.trim()
    if (!trimmed || seen.has(trimmed))
      return
    seen.add(trimmed)
    result.push(trimmed)
  }

  if (Array.isArray(openingPlatePublicIds)) {
    for (const id of openingPlatePublicIds) {
      push(id)
    }
    return result
  }

  if (openingPlatePublicId != null) {
    push(openingPlatePublicId)
  }
  return result
}

export interface ResolveOpeningPlateCandidatesInput {
  readonly openingPlatePublicIds?: readonly string[] | null
  readonly openingPlatePublicId?: string | null
  readonly activeCharacterSections: readonly ListingSectionProjection[]
  readonly archivedCharacterSections: readonly ListingSectionProjection[]
  readonly timelineSections: readonly ListingSectionProjection[]
  readonly hasImage: (publicId: string) => boolean
  readonly getDate: (publicId: string) => string | null | undefined
}

/**
 * Resolves the shared 0..5 opening lead plate candidate pool used identically across both
 * `character` and `timeline` views:
 * 1. Normalizes `openingPlatePublicIds` (falling back to `[openingPlatePublicId]` if only the
 *    legacy field is present), filters to unique visible public works (active OR archived) that
 *    have an image, and caps at 5.
 * 2. If non-empty, returns those 1..5 curated publicIds in order.
 * 3. Otherwise, falls back deterministically to `[autoPriorityPublicId]` — the newest visible
 *    dated work with an image (tie-breaking by `timelineSections` order, then character order;
 *    falling back to the first visible undated work with an image only if no dated work has one),
 *    or `[]` if no visible work has an image.
 */
export function resolveOpeningPlateCandidates(
  input: ResolveOpeningPlateCandidatesInput,
): readonly string[] {
  const publicIdSet = new Set<string>()
  const candidateOrder: string[] = []
  const pushUnique = (sections: readonly ListingSectionProjection[]) => {
    for (const section of sections) {
      for (const publicId of section.commissionPublicIds) {
        if (!publicIdSet.has(publicId)) {
          publicIdSet.add(publicId)
          candidateOrder.push(publicId)
        }
      }
    }
  }

  // Timeline order first so same-date ties deterministically pick the newest entry in
  // `sortCommissionsByDate` order across active + archived characters.
  pushUnique(input.timelineSections)
  pushUnique(input.activeCharacterSections)
  pushUnique(input.archivedCharacterSections)

  const curatedIds = normalizeOpeningPlatePublicIds(
    input.openingPlatePublicIds,
    input.openingPlatePublicId,
  ).filter(id => publicIdSet.has(id) && input.hasImage(id))

  if (curatedIds.length > 0) {
    return curatedIds
  }

  let bestDatedId: string | null = null
  let bestDate = ''
  let firstWithImage: string | null = null

  for (const publicId of candidateOrder) {
    if (!input.hasImage(publicId))
      continue
    if (firstWithImage === null) {
      firstWithImage = publicId
    }
    const date = input.getDate(publicId)?.trim() || ''
    if (date && (!bestDate || date > bestDate)) {
      bestDatedId = publicId
      bestDate = date
    }
  }

  const autoId = bestDatedId ?? firstWithImage
  return autoId
    ? [autoId]
    : []
}

/**
 * Resolves the deterministic slot-0 opening lead plate `publicId` used identically across both
 * `character` and `timeline` views.
 */
export function resolveOpeningPlatePublicId(
  input: ResolveOpeningPlateCandidatesInput,
): string | null {
  return resolveOpeningPlateCandidates(input)[0] ?? null
}

/**
 * Resolves `priorityPublicId` (the opening lead plate, optionally shared across views via
 * `priorityPublicIdOverride`) and `eagerPublicId` (the first visible gallery image in `sections`)
 * for a single view.
 */
export function resolveViewImagePriority(
  sections: readonly ListingSectionProjection[],
  hasImage: (publicId: string) => boolean,
  getDate?: (publicId: string) => string | null | undefined,
  priorityPublicIdOverride?: string | null,
): ListingViewImagePriority {
  const orderedIds: string[] = []
  for (const section of sections) {
    for (const publicId of section.commissionPublicIds) {
      if (hasImage(publicId)) {
        orderedIds.push(publicId)
      }
    }
  }

  const eagerPublicId = orderedIds[0] ?? null

  if (priorityPublicIdOverride !== undefined) {
    return {
      priorityPublicId: priorityPublicIdOverride,
      eagerPublicId,
    }
  }

  if (orderedIds.length === 0) {
    return { priorityPublicId: null, eagerPublicId: null }
  }

  let priorityPublicId = orderedIds[0]!
  if (getDate) {
    let bestDate = getDate(priorityPublicId)?.trim() || ''
    for (let i = 1; i < orderedIds.length; i += 1) {
      const candidateId = orderedIds[i]!
      const candidateDate = getDate(candidateId)?.trim() || ''
      if (candidateDate && (!bestDate || candidateDate > bestDate)) {
        priorityPublicId = candidateId
        bestDate = candidateDate
      }
    }
  }

  return { priorityPublicId, eagerPublicId }
}

export function buildListingProjection(input: {
  readonly activeCharacterSections: readonly ListingSectionProjection[]
  readonly archivedCharacterSections: readonly ListingSectionProjection[]
  readonly timelineSections: readonly ListingSectionProjection[]
  readonly commissionsById: ReadonlyMap<
    string,
    Pick<CommissionDisplayModel, 'image'> & { readonly commissionDate?: string | null }
  >
  readonly openingPlatePublicIds?: readonly string[] | null
  readonly openingPlatePublicId?: string | null
}): ListingProjection {
  const hasImage = (publicId: string) => Boolean(input.commissionsById.get(publicId)?.image)
  const getDate = (publicId: string) => input.commissionsById.get(publicId)?.commissionDate ?? null
  const openingPlateCandidates = resolveOpeningPlateCandidates({
    openingPlatePublicIds: input.openingPlatePublicIds,
    openingPlatePublicId: input.openingPlatePublicId,
    activeCharacterSections: input.activeCharacterSections,
    archivedCharacterSections: input.archivedCharacterSections,
    timelineSections: input.timelineSections,
    hasImage,
    getDate,
  })
  const sharedOpeningPlatePublicId = openingPlateCandidates[0] ?? null
  const archivedCharacterCount = input.archivedCharacterSections.length
  const archivedCommissionCount = input.archivedCharacterSections.reduce(
    (sum, section) => sum + section.totalCommissions,
    0,
  )
  const activeCommissionCount = input.activeCharacterSections.reduce(
    (sum, section) => sum + section.totalCommissions,
    0,
  )
  const totalDatedCommissions = input.timelineSections.reduce(
    (sum, section) => sum + section.totalCommissions,
    0,
  )

  return {
    activeCharacterSections: input.activeCharacterSections,
    archivedCharacterSections: input.archivedCharacterSections,
    timelineSections: input.timelineSections,
    archivedCharacterCount,
    archivedCommissionCount,
    totalPublicCommissions: activeCommissionCount + archivedCommissionCount,
    totalDatedCommissions,
    openingPlateCandidates,
    imagePriority: {
      // Both views share the exact same opening plate slot 0; `eagerPublicId` is each view's
      // first visible gallery image (active sections on Character, timeline sections on Timeline).
      character: resolveViewImagePriority(
        input.activeCharacterSections,
        hasImage,
        getDate,
        sharedOpeningPlatePublicId,
      ),
      timeline: resolveViewImagePriority(
        input.timelineSections,
        hasImage,
        getDate,
        sharedOpeningPlatePublicId,
      ),
    },
  }
}

export function indexCommissionsByPublicId(
  commissions: readonly CommissionDisplayModel[],
): ReadonlyMap<string, CommissionDisplayModel> {
  return new Map(commissions.map(commission => [commission.publicId, commission] as const))
}

export function deriveListingResult({
  projection,
  viewMode,
  archivedVisible,
  hasActiveSearch,
  matchedPublicIds,
}: DeriveListingResultInput): ListingResult {
  const visibleSectionIds = new Set<string>()
  const matchedSectionIds = new Set<string>()
  const availableNavSectionIds = new Set<string>()
  const effectiveSearch = hasActiveSearch && matchedPublicIds !== null

  if (viewMode === 'timeline') {
    let visibleMatchedCount = 0

    for (const section of projection.timelineSections) {
      if (!effectiveSearch) {
        visibleSectionIds.add(section.sectionId)
        matchedSectionIds.add(section.sectionId)
        availableNavSectionIds.add(section.sectionId)
        visibleMatchedCount += section.totalCommissions
        continue
      }

      let sectionMatches = 0
      for (const publicId of section.commissionPublicIds) {
        if (matchedPublicIds.has(publicId)) {
          sectionMatches += 1
        }
      }

      if (sectionMatches > 0) {
        visibleSectionIds.add(section.sectionId)
        matchedSectionIds.add(section.sectionId)
        availableNavSectionIds.add(section.sectionId)
        visibleMatchedCount += sectionMatches
      }
    }

    return {
      viewMode,
      hasActiveSearch: effectiveSearch,
      matchedPublicIds: effectiveSearch
        ? matchedPublicIds
        : null,
      visibleSectionIds,
      matchedSectionIds,
      availableNavSectionIds,
      visibleActiveSectionCount: visibleSectionIds.size,
      visibleArchivedSectionCount: 0,
      matchedArchivedCharacterCount: 0,
      matchedArchivedCommissionCount: 0,
      visibleMatchedCount,
      hiddenArchivedMatchedCount: 0,
      totalMatchedCount: visibleMatchedCount,
      shouldAutoShowArchived: false,
    }
  }

  let visibleActiveSectionCount = 0
  let visibleArchivedSectionCount = 0
  let matchedArchivedCharacterCount = 0
  let matchedArchivedCommissionCount = 0
  let visibleMatchedCount = 0
  let hiddenArchivedMatchedCount = 0
  let totalMatchedCount = 0

  for (const section of projection.activeCharacterSections) {
    if (!effectiveSearch) {
      visibleSectionIds.add(section.sectionId)
      matchedSectionIds.add(section.sectionId)
      availableNavSectionIds.add(section.sectionId)
      visibleActiveSectionCount += 1
      visibleMatchedCount += section.totalCommissions
      totalMatchedCount += section.totalCommissions
      continue
    }

    let sectionMatches = 0
    for (const publicId of section.commissionPublicIds) {
      if (matchedPublicIds.has(publicId)) {
        sectionMatches += 1
      }
    }

    if (sectionMatches > 0) {
      visibleSectionIds.add(section.sectionId)
      matchedSectionIds.add(section.sectionId)
      availableNavSectionIds.add(section.sectionId)
      visibleActiveSectionCount += 1
      visibleMatchedCount += sectionMatches
      totalMatchedCount += sectionMatches
    }
  }

  for (const section of projection.archivedCharacterSections) {
    if (!effectiveSearch) {
      matchedSectionIds.add(section.sectionId)
      // Clicking an archived character nav link expands archived, so idle links stay available.
      availableNavSectionIds.add(section.sectionId)
      matchedArchivedCharacterCount += 1
      matchedArchivedCommissionCount += section.totalCommissions
      totalMatchedCount += section.totalCommissions
      if (archivedVisible) {
        visibleSectionIds.add(section.sectionId)
        visibleArchivedSectionCount += 1
        visibleMatchedCount += section.totalCommissions
      }
      continue
    }

    let sectionMatches = 0
    for (const publicId of section.commissionPublicIds) {
      if (matchedPublicIds.has(publicId)) {
        sectionMatches += 1
      }
    }

    if (sectionMatches > 0) {
      matchedSectionIds.add(section.sectionId)
      availableNavSectionIds.add(section.sectionId)
      matchedArchivedCharacterCount += 1
      matchedArchivedCommissionCount += sectionMatches
      totalMatchedCount += sectionMatches
      if (archivedVisible) {
        visibleSectionIds.add(section.sectionId)
        visibleArchivedSectionCount += 1
        visibleMatchedCount += sectionMatches
      }
      else {
        hiddenArchivedMatchedCount += sectionMatches
      }
    }
  }

  return {
    viewMode,
    hasActiveSearch: effectiveSearch,
    matchedPublicIds: effectiveSearch
      ? matchedPublicIds
      : null,
    visibleSectionIds,
    matchedSectionIds,
    availableNavSectionIds,
    visibleActiveSectionCount,
    visibleArchivedSectionCount,
    matchedArchivedCharacterCount,
    matchedArchivedCommissionCount,
    visibleMatchedCount,
    hiddenArchivedMatchedCount,
    totalMatchedCount,
    shouldAutoShowArchived: false,
  }
}

function decodeAnchorId(rawHashOrId: string): string {
  const stripped = rawHashOrId.startsWith('#')
    ? rawHashOrId.slice(1)
    : rawHashOrId
  if (!stripped)
    return ''

  try {
    return decodeURIComponent(stripped)
  }
  catch {
    return ''
  }
}

/**
 * Resolves any of the 7 supported public anchor formats against the active view's projection:
 * `#<sectionId>`, `#title-<sectionId>`, `#<sectionId>-<shortHash>`,
 * `#<sectionId>-commission-<uuid>` (with rename fallback by UUID),
 * `#<sectionId>-YYYYMMDD`, `#timeline-year-YYYY`, `#title-timeline-year-YYYY`.
 */
export function resolveListingAnchor(
  projection: ListingProjection,
  commissionsById: ReadonlyMap<string, CommissionDisplayModel>,
  viewMode: ListingViewMode,
  rawHashOrId: string,
): ResolvedListingAnchor | null {
  const id = decodeAnchorId(rawHashOrId)
  if (!id)
    return null

  const activeSections = viewMode === 'timeline'
    ? projection.timelineSections
    : [
        ...projection.activeCharacterSections,
        ...projection.archivedCharacterSections,
      ]

  for (const section of activeSections) {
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

  const sectionByPublicId = new Map<string, string>()
  for (const section of activeSections) {
    for (const publicId of section.commissionPublicIds) {
      sectionByPublicId.set(publicId, section.sectionId)
    }
  }

  const toResolvedCommission = (entry: CommissionDisplayModel): ResolvedListingAnchor | null => {
    const activeSectionId = sectionByPublicId.get(entry.publicId)
    if (!activeSectionId)
      return null

    return {
      kind: 'commission',
      publicId: entry.publicId,
      sectionId: activeSectionId,
      elementId: entry.elementId,
      legacyDateAnchorId: entry.legacyDateAnchorId,
      characterStatus: entry.characterStatus,
    }
  }

  // 1. Canonical short-hash anchor (`<sectionId>-<shortHash>`) or deduplicated legacy date anchor (`<sectionId>-YYYYMMDD`).
  for (const publicId of sectionByPublicId.keys()) {
    const entry = commissionsById.get(publicId)
    if (!entry)
      continue

    if (entry.elementId === id || entry.legacyDateAnchorId === id) {
      return toResolvedCommission(entry)
    }
  }

  // 2. Legacy UUID anchor (`<sectionId>-commission-<uuid>`), preferring exact section+UUID match before rename fallback.
  const legacyUuidMatch = LEGACY_COMMISSION_UUID_ANCHOR_PATTERN.exec(id)
  if (legacyUuidMatch) {
    const [, legacySectionId, rawUuid] = legacyUuidMatch
    const normalizedUuid = rawUuid.toLowerCase()
    let fallbackEntry: CommissionDisplayModel | null = null

    for (const publicId of sectionByPublicId.keys()) {
      const entry = commissionsById.get(publicId)
      if (!entry || entry.publicId.toLowerCase() !== normalizedUuid)
        continue

      if (entry.characterSectionId === legacySectionId) {
        return toResolvedCommission(entry)
      }
      fallbackEntry ??= entry
    }

    if (fallbackEntry) {
      return toResolvedCommission(fallbackEntry)
    }
  }

  return null
}

export function getHomeDisplayCatalogPath(catalogVersion: string): string {
  return `/catalog/home-display-catalog.${encodeURIComponent(catalogVersion)}.json`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function isValidCharacterNames(value: unknown, expectedName?: string): value is CharacterNames {
  if (!isRecord(value))
    return false
  if (!isNonEmptyString(value.name))
    return false
  if (expectedName !== undefined && value.name !== expectedName)
    return false
  return isNullableString(value.nameJa) && isNullableString(value.nameZhTw)
}

function isValidCharacterStatus(value: unknown): value is CharacterStatus {
  return value === 'active' || value === 'archived'
}

function isValidDisplayLink(value: unknown): value is CommissionDisplayLink {
  if (!isRecord(value))
    return false
  return isNonEmptyString(value.type) && isNonEmptyString(value.url)
}

function isValidDisplayLinks(value: unknown): value is CommissionDisplayLinks {
  if (!isRecord(value))
    return false
  if (!Array.isArray(value.mainLinks) || !value.mainLinks.every(isValidDisplayLink))
    return false
  if (!isNullableString(value.designLink))
    return false
  if (typeof value.hasPublishedLinks !== 'boolean')
    return false
  return true
}

const FROST_HEX_COLOR_PATTERN = /^#[\da-f]{3,6}$/i

function isValidFrostPalette(value: unknown): value is FrostPalette {
  return (
    Array.isArray(value)
    && value.length === 4
    && value.every(entry => typeof entry === 'string' && FROST_HEX_COLOR_PATTERN.test(entry))
  )
}

function isValidOptimizedImageDescriptor(value: unknown): value is OptimizedImageDescriptor {
  if (!isRecord(value))
    return false
  const validFrost = value.frostPalette === undefined || isValidFrostPalette(value.frostPalette)
  return (
    isNonEmptyString(value.src)
    && typeof value.srcSet === 'string'
    && typeof value.sizes === 'string'
    && typeof value.width === 'number'
    && Number.isFinite(value.width)
    && value.width > 0
    && typeof value.height === 'number'
    && Number.isFinite(value.height)
    && value.height > 0
    && validFrost
  )
}

function isValidCommissionDisplayModel(value: unknown): value is CommissionDisplayModel {
  if (!isRecord(value))
    return false

  const validPartNumber = value.partNumber === null
    || (typeof value.partNumber === 'number' && Number.isFinite(value.partNumber))
  const validImage = value.image === null || isValidOptimizedImageDescriptor(value.image)
  const validDateYearPair = value.commissionDate === null
    ? value.yearKey === null
    : (isNonEmptyString(value.commissionDate) && isNonEmptyString(value.yearKey))

  return (
    isNonEmptyString(value.publicId)
    && isPositiveSafeInteger(value.characterId)
    && isNonEmptyString(value.characterName)
    && isValidCharacterNames(value.characterNames, value.characterName)
    && isValidCharacterStatus(value.characterStatus)
    && isNonEmptyString(value.characterSectionId)
    && isNonEmptyString(value.elementId)
    && isNonEmptyString(value.searchKey)
    && isNullableString(value.legacyDateAnchorId)
    && validDateYearPair
    && typeof value.creatorName === 'string'
    && validPartNumber
    && typeof value.description === 'string'
    && isValidDisplayLinks(value.links)
    && validImage
  )
}

function isValidSectionProjection(
  value: unknown,
  expectedKind: ListingViewMode,
  expectedStatus: CharacterStatus | undefined,
  commissionsById: ReadonlyMap<string, CommissionDisplayModel>,
): value is ListingSectionProjection {
  if (!isRecord(value))
    return false

  if (value.kind !== expectedKind)
    return false

  if (expectedKind === 'character') {
    if (
      value.status !== expectedStatus
      || !isPositiveSafeInteger(value.characterId)
      || !isNonEmptyString(value.displayName)
      || !isValidCharacterNames(value.characterNames, value.displayName)
    ) {
      return false
    }
  }
  else if (!isNonEmptyString(value.yearKey)) {
    return false
  }

  if (
    !isNonEmptyString(value.sectionId)
    || !isNonEmptyString(value.titleId)
    || !isNonEmptyString(value.sectionHash)
    || !isNonEmptyString(value.titleHash)
    || !isNonEmptyString(value.displayName)
    || !Array.isArray(value.commissionPublicIds)
    || !isNonNegativeInteger(value.totalCommissions)
    || value.totalCommissions !== value.commissionPublicIds.length
  ) {
    return false
  }

  for (const publicId of value.commissionPublicIds) {
    if (!isNonEmptyString(publicId) || !commissionsById.has(publicId))
      return false
  }

  return true
}

function isViewPriority(
  value: unknown,
  commissionsById: ReadonlyMap<string, CommissionDisplayModel>,
): value is ListingViewImagePriority {
  if (!isRecord(value))
    return false
  const validPriority = value.priorityPublicId === null
    || (isNonEmptyString(value.priorityPublicId) && commissionsById.has(value.priorityPublicId))
  const validEager = value.eagerPublicId === null
    || (isNonEmptyString(value.eagerPublicId) && commissionsById.has(value.eagerPublicId))
  return validPriority && validEager
}

function isValidOpeningPlateIdList(
  value: unknown,
  commissionsById: ReadonlyMap<string, CommissionDisplayModel>,
): value is readonly string[] {
  if (!Array.isArray(value) || value.length > MAX_OPENING_PLATE_POOL_SIZE)
    return false
  const seen = new Set<string>()
  for (const id of value) {
    if (!isNonEmptyString(id) || seen.has(id) || !commissionsById.has(id))
      return false
    seen.add(id)
  }
  return true
}

export function isValidHomeDisplayCatalog(
  value: unknown,
  expectedVersion?: string,
): value is HomeDisplayCatalog {
  if (!isRecord(value))
    return false

  if (value.schemaVersion !== HOME_DISPLAY_CATALOG_SCHEMA_VERSION)
    return false

  if (!isNonEmptyString(value.catalogVersion))
    return false

  if (expectedVersion !== undefined && value.catalogVersion !== expectedVersion)
    return false

  if (!Array.isArray(value.commissions))
    return false

  const commissionsById = new Map<string, CommissionDisplayModel>()
  let expectedArchivedCommissionCount = 0
  let expectedDatedCommissionCount = 0

  for (const item of value.commissions) {
    if (!isValidCommissionDisplayModel(item))
      return false
    if (commissionsById.has(item.publicId))
      return false
    commissionsById.set(item.publicId, item)
    if (item.characterStatus === 'archived') {
      expectedArchivedCommissionCount += 1
    }
    if (item.commissionDate !== null) {
      expectedDatedCommissionCount += 1
    }
  }

  if (!isValidOpeningPlateIdList(value.openingPlatePublicIds, commissionsById))
    return false

  const expectedLegacyOpeningPlateId = value.openingPlatePublicIds[0] ?? null
  if (value.openingPlatePublicId !== expectedLegacyOpeningPlateId)
    return false

  if (!isRecord(value.projection))
    return false

  const { projection } = value
  if (
    !Array.isArray(projection.activeCharacterSections)
    || !Array.isArray(projection.archivedCharacterSections)
    || !Array.isArray(projection.timelineSections)
    || !isNonNegativeInteger(projection.archivedCharacterCount)
    || !isNonNegativeInteger(projection.archivedCommissionCount)
    || !isNonNegativeInteger(projection.totalPublicCommissions)
    || !isNonNegativeInteger(projection.totalDatedCommissions)
    || projection.archivedCharacterCount !== projection.archivedCharacterSections.length
    || projection.archivedCommissionCount !== expectedArchivedCommissionCount
    || projection.totalPublicCommissions !== commissionsById.size
    || projection.totalDatedCommissions !== expectedDatedCommissionCount
    || !isValidOpeningPlateIdList(projection.openingPlateCandidates, commissionsById)
    || !isRecord(projection.imagePriority)
    || !isViewPriority(projection.imagePriority.character, commissionsById)
    || !isViewPriority(projection.imagePriority.timeline, commissionsById)
  ) {
    return false
  }

  const seenCharacterSectionIds = new Set<string>()
  const seenCharacterIds = new Set<number>()
  const coveredCharacterPublicIds = new Set<string>()
  const validateCharacterSections = (
    sections: readonly unknown[],
    expectedStatus: CharacterStatus,
  ): boolean => {
    for (const section of sections) {
      if (!isValidSectionProjection(section, 'character', expectedStatus, commissionsById))
        return false
      if (
        seenCharacterSectionIds.has(section.sectionId)
        || section.characterId === undefined
        || seenCharacterIds.has(section.characterId)
      ) {
        return false
      }
      seenCharacterSectionIds.add(section.sectionId)
      seenCharacterIds.add(section.characterId)

      for (const publicId of section.commissionPublicIds) {
        if (coveredCharacterPublicIds.has(publicId))
          return false
        const commission = commissionsById.get(publicId)
        if (
          !commission
          || commission.characterId !== section.characterId
          || commission.characterStatus !== expectedStatus
          || commission.characterSectionId !== section.sectionId
        ) {
          return false
        }
        coveredCharacterPublicIds.add(publicId)
      }
    }
    return true
  }

  if (
    !validateCharacterSections(projection.activeCharacterSections, 'active')
    || !validateCharacterSections(projection.archivedCharacterSections, 'archived')
    || coveredCharacterPublicIds.size !== commissionsById.size
  ) {
    return false
  }

  const seenTimelineSectionIds = new Set<string>()
  const coveredTimelinePublicIds = new Set<string>()
  for (const section of projection.timelineSections) {
    if (!isValidSectionProjection(section, 'timeline', undefined, commissionsById))
      return false
    if (seenTimelineSectionIds.has(section.sectionId))
      return false
    seenTimelineSectionIds.add(section.sectionId)

    for (const publicId of section.commissionPublicIds) {
      if (coveredTimelinePublicIds.has(publicId))
        return false
      const commission = commissionsById.get(publicId)
      if (
        !commission
        || commission.commissionDate === null
        || commission.yearKey !== section.yearKey
      ) {
        return false
      }
      coveredTimelinePublicIds.add(publicId)
    }
  }

  if (coveredTimelinePublicIds.size !== expectedDatedCommissionCount)
    return false

  return true
}
