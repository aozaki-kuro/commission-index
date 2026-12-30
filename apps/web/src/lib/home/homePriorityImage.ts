import type {
  HomeDisplayCatalog,
  ListingViewMode,
  OptimizedImageDescriptor,
} from '@lib/home/listingDisplayModel'
import { MAX_OPENING_PLATE_POOL_SIZE } from '@lib/home/listingDisplayModel'

export interface HomePriorityImage extends OptimizedImageDescriptor {
  readonly publicId: string
}

/**
 * Resolves the ordered 0..5 pre-optimized LCP `<link rel="preload" as="image">` descriptors for
 * the opening plate rotation pool directly from `HomeDisplayCatalog`, avoiding duplicate
 * `getImage()` calls at build time. Slot 0 matches the deterministic SSR/Lighthouse default.
 */
export function resolveOpeningPlatePreloadImagesFromCatalog(
  catalog: HomeDisplayCatalog,
  viewMode: ListingViewMode = 'character',
): readonly HomePriorityImage[] {
  const candidateIds = catalog.projection.openingPlateCandidates.length > 0
    ? catalog.projection.openingPlateCandidates
    : (catalog.projection.imagePriority[viewMode].priorityPublicId
        ? [catalog.projection.imagePriority[viewMode].priorityPublicId!]
        : [])

  if (candidateIds.length === 0)
    return []

  const commissionsById = new Map(
    catalog.commissions.map(entry => [entry.publicId, entry] as const),
  )
  const preloads: HomePriorityImage[] = []
  for (const publicId of candidateIds) {
    if (preloads.length >= MAX_OPENING_PLATE_POOL_SIZE)
      break
    const commission = commissionsById.get(publicId)
    if (!commission?.image)
      continue
    preloads.push({
      publicId: commission.publicId,
      ...commission.image,
    })
  }
  return preloads
}

/**
 * Resolves the slot-0 pre-optimized LCP `<link rel="preload" as="image">` descriptor for a view
 * directly from `HomeDisplayCatalog`.
 */
export function resolvePriorityImageFromCatalog(
  catalog: HomeDisplayCatalog,
  viewMode: ListingViewMode = 'character',
): HomePriorityImage | undefined {
  return resolveOpeningPlatePreloadImagesFromCatalog(catalog, viewMode)[0]
}
