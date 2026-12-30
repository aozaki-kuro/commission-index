import type { CharacterStatus, Commission, TimelineYearGroup } from '@commission-index/domain'
import type {
  CommissionDisplayModel,
  FrostPalette,
  HomeDisplayCatalog,
  ListingSectionProjection,
  OptimizedImageDescriptor,
} from '@lib/home/listingDisplayModel'
import type { SitePayload } from '@lib/sitePayload'
import type { GetImageResult, ImageMetadata, UnresolvedImageTransform } from 'astro'
import { cachedOutsideDev } from '@data/cachedOutsideDev'
import {
  COMMISSION_IMAGE_SIZES,
  COMMISSION_IMAGE_WIDTH,
  COMMISSION_INLINE_IMAGE_WIDTHS,
} from '@features/home/commission/commissionImageConstants'
import {
  getCharacterSectionHash,
  getCharacterSectionId,
  getCharacterTitleId,
  getCommissionEntryAnchorId,
} from '@lib/characters/nav'
import { getHomePageSharedData } from '@lib/home/buildSitePayload'
import {
  buildListingProjection,
  createCommissionDisplayModel,
  dedupeLegacyDateAnchors,
  HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
  normalizeOpeningPlatePublicIds,
} from '@lib/home/listingDisplayModel'
import { sampleImageFrostPalette } from '@lib/images/sampleImageFrostPalette'
import {
  resolveSourceImageByCommissionId,
  resolveSourceImageFilePathByCommissionId,
} from '@lib/images/sourceImageRegistry'
import { contentHash } from '@lib/utils/contentHash'
import { getImage } from 'astro:assets'

export interface HomeDisplayCatalogArtifact {
  readonly catalog: HomeDisplayCatalog
  readonly serialized: string
  readonly catalogVersion: string
  readonly schemaVersion: typeof HOME_DISPLAY_CATALOG_SCHEMA_VERSION
}

export type CommissionImageOptimizer = (
  options: UnresolvedImageTransform,
) => Promise<Pick<GetImageResult, 'src' | 'srcSet' | 'attributes' | 'options'>>

export interface HomeDisplayCatalogDeps {
  readonly payload: Pick<SitePayload, 'characterStatus' | 'commissionMap' | 'timelineGroups'> & {
    readonly openingPlatePublicIds?: readonly string[] | null
    readonly openingPlatePublicId?: string | null
  }
  readonly resolveSourceImage: (commissionId: number) => ImageMetadata | null
  readonly resolveSourceImageFilePath?: (commissionId: number) => string | null
  readonly sampleFrostPalette?: (filePath: string) => Promise<FrostPalette | undefined>
  readonly optimizeImage: CommissionImageOptimizer
  readonly getSectionId?: (characterName: string) => string
  readonly getTitleId?: (characterName: string) => string
  readonly getSectionHash?: (characterName: string) => string
  readonly getEntryAnchorId?: (characterName: string, publicId: string) => string
}

/**
 * Extracts strictly primitive `src`, `srcSet`, `sizes`, `width`, `height` values from Astro's
 * `GetImageResult` so lazy getters (like `get src()`) are materialized inside Astro's build
 * image-collection context and raw `ImageMetadata` objects can never leak into serialized output.
 */
export function extractOptimizedImageDescriptor(
  result: Pick<GetImageResult, 'src' | 'srcSet' | 'attributes' | 'options'>,
  sourceImage: Pick<ImageMetadata, 'width' | 'height'>,
  sizes: string = COMMISSION_IMAGE_SIZES,
): OptimizedImageDescriptor {
  const src = String(result.src)
  const srcSet = String(result.srcSet.attribute)
  const rawWidth = Number(result.attributes?.width ?? result.options?.width ?? sourceImage.width)
  const rawHeight = Number(result.attributes?.height ?? result.options?.height ?? sourceImage.height)
  const width = Number.isFinite(rawWidth) && rawWidth > 0
    ? Math.round(rawWidth)
    : sourceImage.width
  const height = Number.isFinite(rawHeight) && rawHeight > 0
    ? Math.round(rawHeight)
    : sourceImage.height

  return {
    src,
    srcSet,
    sizes: String(sizes),
    width,
    height,
  }
}

export async function optimizeCommissionSourceImage(
  sourceImage: ImageMetadata,
  optimizeImage: CommissionImageOptimizer = getImage,
): Promise<OptimizedImageDescriptor> {
  const result = await optimizeImage({
    src: sourceImage,
    widths: COMMISSION_INLINE_IMAGE_WIDTHS,
    width: COMMISSION_IMAGE_WIDTH,
    format: 'webp',
    sizes: COMMISSION_IMAGE_SIZES,
  })
  return extractOptimizedImageDescriptor(result, sourceImage, COMMISSION_IMAGE_SIZES)
}

interface OrderedPublicCommissionEntry {
  readonly characterName: string
  readonly characterStatus: CharacterStatus
  readonly characterSectionId: string
  readonly elementId: string
  readonly commission: Commission
}

function buildCharacterSectionProjection(input: {
  readonly characterName: string
  readonly status: CharacterStatus
  readonly sectionId: string
  readonly titleId: string
  readonly sectionHash: string
  readonly commissionPublicIds: readonly string[]
}): ListingSectionProjection {
  return {
    kind: 'character',
    sectionId: input.sectionId,
    titleId: input.titleId,
    sectionHash: input.sectionHash,
    titleHash: `#${input.titleId}`,
    displayName: input.characterName,
    status: input.status,
    commissionPublicIds: input.commissionPublicIds,
    totalCommissions: input.commissionPublicIds.length,
  }
}

function buildTimelineSectionProjection(
  group: TimelineYearGroup,
  validPublicIds: ReadonlySet<string>,
): ListingSectionProjection | null {
  const commissionPublicIds = group.entries
    .filter(entry => entry.commission.Hidden !== true && validPublicIds.has(entry.commission.publicId))
    .map(entry => entry.commission.publicId)

  if (commissionPublicIds.length === 0)
    return null

  return {
    kind: 'timeline',
    sectionId: group.sectionId,
    titleId: group.titleId,
    sectionHash: group.navItem.sectionHash,
    titleHash: group.navItem.titleHash,
    displayName: group.yearKey,
    yearKey: group.yearKey,
    commissionPublicIds,
    totalCommissions: commissionPublicIds.length,
  }
}

/**
 * Pure injectable builder for the public home display catalog.
 * Always called inside Astro's prerender or static endpoint image-collection context in production.
 */
export async function createHomeDisplayCatalogArtifact(
  deps: HomeDisplayCatalogDeps,
): Promise<HomeDisplayCatalogArtifact> {
  const {
    payload,
    resolveSourceImage,
    resolveSourceImageFilePath,
    sampleFrostPalette = sampleImageFrostPalette,
    optimizeImage,
    getSectionId = getCharacterSectionId,
    getTitleId = getCharacterTitleId,
    getSectionHash = getCharacterSectionHash,
    getEntryAnchorId = getCommissionEntryAnchorId,
  } = deps

  const orderedEntries: OrderedPublicCommissionEntry[] = []
  const activeCharacterSections: ListingSectionProjection[] = []
  const archivedCharacterSections: ListingSectionProjection[] = []

  const collectStatusGroup = (
    characters: ReadonlyArray<{ readonly DisplayName: string }>,
    status: CharacterStatus,
    targetSections: ListingSectionProjection[],
  ) => {
    for (const character of characters) {
      const characterName = character.DisplayName
      const sectionId = getSectionId(characterName)
      const titleId = getTitleId(characterName)
      const sectionHash = getSectionHash(characterName)
      const rawCommissions = payload.commissionMap.get(characterName)?.Commissions ?? []
      const visibleCommissions = rawCommissions.filter(commission => commission.Hidden !== true)
      const commissionPublicIds: string[] = []

      for (const commission of visibleCommissions) {
        const elementId = getEntryAnchorId(characterName, commission.publicId)
        commissionPublicIds.push(commission.publicId)
        orderedEntries.push({
          characterName,
          characterStatus: status,
          characterSectionId: sectionId,
          elementId,
          commission,
        })
      }

      targetSections.push(buildCharacterSectionProjection({
        characterName,
        status,
        sectionId,
        titleId,
        sectionHash,
        commissionPublicIds,
      }))
    }
  }

  collectStatusGroup(payload.characterStatus.active, 'active', activeCharacterSections)
  collectStatusGroup(payload.characterStatus.archived, 'archived', archivedCharacterSections)

  // Deduplicate `<characterSectionId>-YYYYMMDD` in deterministic `sortCommissionsByDate` order
  // so both character and timeline views agree on the owning entry with zero duplicate DOM IDs.
  const legacyDateAnchors = dedupeLegacyDateAnchors(
    orderedEntries.map(entry => ({
      publicId: entry.commission.publicId,
      characterSectionId: entry.characterSectionId,
      commissionDate: entry.commission.commissionDate,
      elementId: entry.elementId,
    })),
  )

  const commissions: CommissionDisplayModel[] = await Promise.all(
    orderedEntries.map(async (entry) => {
      const sourceImage = resolveSourceImage(entry.commission.id)
      const optimized = sourceImage
        ? await optimizeCommissionSourceImage(sourceImage, optimizeImage)
        : null
      const sourceFilePath = optimized && resolveSourceImageFilePath
        ? resolveSourceImageFilePath(entry.commission.id)
        : null
      const frostPalette = sourceFilePath
        ? await sampleFrostPalette(sourceFilePath)
        : undefined
      const image = optimized
        ? (frostPalette
            ? { ...optimized, frostPalette }
            : optimized)
        : null

      return createCommissionDisplayModel({
        publicId: entry.commission.publicId,
        characterName: entry.characterName,
        characterStatus: entry.characterStatus,
        characterSectionId: entry.characterSectionId,
        elementId: entry.elementId,
        legacyDateAnchorId: legacyDateAnchors.get(entry.commission.publicId) ?? null,
        commissionDate: entry.commission.commissionDate,
        creatorName: entry.commission.creatorName,
        partNumber: entry.commission.partNumber,
        description: entry.commission.Description,
        links: entry.commission.Links,
        designLink: entry.commission.Design,
        image,
      })
    }),
  )

  const commissionsById = new Map(commissions.map(item => [item.publicId, item] as const))
  const validPublicIds = new Set(commissionsById.keys())
  const timelineSections = payload.timelineGroups
    .map(group => buildTimelineSectionProjection(group, validPublicIds))
    .filter((section): section is ListingSectionProjection => section !== null)

  // Filter curated pool to visible commissions with images so Hidden/deleted IDs never leak
  // into the public display catalog JSON.
  const openingPlatePublicIds = normalizeOpeningPlatePublicIds(
    payload.openingPlatePublicIds,
    payload.openingPlatePublicId,
  ).filter(id => Boolean(commissionsById.get(id)?.image))
  const openingPlatePublicId = openingPlatePublicIds[0] ?? null

  const projection = buildListingProjection({
    activeCharacterSections,
    archivedCharacterSections,
    timelineSections,
    commissionsById,
    openingPlatePublicIds,
    openingPlatePublicId,
  })

  const catalogBody = {
    schemaVersion: HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
    openingPlatePublicIds,
    openingPlatePublicId,
    commissions,
    projection,
  }
  const catalogVersion = contentHash(JSON.stringify(catalogBody))
  const catalog: HomeDisplayCatalog = {
    schemaVersion: HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
    catalogVersion,
    openingPlatePublicIds,
    openingPlatePublicId,
    commissions,
    projection,
  }
  const serialized = JSON.stringify(catalog)

  return {
    catalog,
    serialized,
    catalogVersion,
    schemaVersion: HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
  }
}

/**
 * Builds the immutable public display catalog inside Astro's prerender/endpoint image-collection
 * context. Cached outside dev so all 6 static HTML routes and the static catalog JSON endpoint
 * share one identical artifact and content hash.
 */
export const buildHomeDisplayCatalogArtifact: () => Promise<HomeDisplayCatalogArtifact> = cachedOutsideDev(() => {
  const { payload } = getHomePageSharedData()
  return createHomeDisplayCatalogArtifact({
    payload,
    resolveSourceImage: resolveSourceImageByCommissionId,
    resolveSourceImageFilePath: resolveSourceImageFilePathByCommissionId,
    optimizeImage: getImage,
  })
})
