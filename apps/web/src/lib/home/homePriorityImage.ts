import type {
  HomeDisplayCatalog,
  ListingViewMode,
  OptimizedImageDescriptor,
} from '@lib/home/listingDisplayModel'

export interface HomePriorityImage extends OptimizedImageDescriptor {
  readonly publicId: string
}

/**
 * Resolves the pre-optimized LCP `<link rel="preload" as="image">` descriptor for a view directly
 * from `HomeDisplayCatalog`, avoiding duplicate `getImage()` calls at build time.
 */
export function resolvePriorityImageFromCatalog(
  catalog: HomeDisplayCatalog,
  viewMode: ListingViewMode = 'character',
): HomePriorityImage | undefined {
  const priorityPublicId = catalog.projection.imagePriority[viewMode].priorityPublicId
  if (!priorityPublicId)
    return undefined

  const commission = catalog.commissions.find(entry => entry.publicId === priorityPublicId)
  if (!commission?.image)
    return undefined

  return {
    publicId: commission.publicId,
    ...commission.image,
  }
}
