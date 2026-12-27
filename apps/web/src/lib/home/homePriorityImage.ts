import type { Commission } from '@commission-index/domain'
import type { ListingViewMode, OptimizedImageDescriptor } from '@lib/home/listingDisplayModel'
import type { CommissionImageOptimizer } from '@lib/pipeline/homeDisplayCatalog'
import type { SitePayload } from '@lib/sitePayload'
import type { ImageMetadata } from 'astro'
import { cachedOutsideDev } from '@data/cachedOutsideDev'
import { getHomePageSharedData } from '@lib/home/buildSitePayload'
import { resolveSourceImageByCommissionId } from '@lib/images/sourceImageRegistry'
import { optimizeCommissionSourceImage } from '@lib/pipeline/homeDisplayCatalog'
import { getImage } from 'astro:assets'

export interface HomePriorityImage extends OptimizedImageDescriptor {
  readonly publicId: string
}

export interface HomeViewPriorityImages {
  readonly viewMode: ListingViewMode
  readonly priority: HomePriorityImage | null
  readonly eager: HomePriorityImage | null
  readonly priorityPublicId: string | null
  readonly eagerPublicId: string | null
}

interface PriorityImageCandidate {
  readonly publicId: string
  readonly sourceImage: ImageMetadata
}

export interface SelectViewPriorityCandidatesInput {
  readonly viewMode: ListingViewMode
  readonly payload: Pick<SitePayload, 'characterStatus' | 'commissionMap' | 'timelineGroups'>
  readonly resolveSourceImage: (commissionId: number) => ImageMetadata | null
}

function collectOrderedViewCommissions(
  viewMode: ListingViewMode,
  payload: Pick<SitePayload, 'characterStatus' | 'commissionMap' | 'timelineGroups'>,
): Array<Pick<Commission, 'id' | 'publicId' | 'Hidden'>> {
  if (viewMode === 'timeline') {
    return payload.timelineGroups.flatMap(group => group.entries.map(entry => entry.commission))
  }

  // Only active characters are visible on initial load; archived starts collapsed.
  return payload.characterStatus.active.flatMap(
    character => payload.commissionMap.get(character.DisplayName)?.Commissions ?? [],
  )
}

/**
 * Selects the 1st (`priority`) and 2nd (`eager`) visible commissions with source images for a view.
 * Traverses across group boundaries so a 1-item first group still promotes the 2nd visible image
 * (first item of the next non-empty group) to `eager`.
 */
export function selectViewPriorityCandidates({
  viewMode,
  payload,
  resolveSourceImage,
}: SelectViewPriorityCandidatesInput): {
  readonly priority: PriorityImageCandidate | null
  readonly eager: PriorityImageCandidate | null
} {
  let priority: PriorityImageCandidate | null = null
  let eager: PriorityImageCandidate | null = null

  for (const commission of collectOrderedViewCommissions(viewMode, payload)) {
    if (commission.Hidden === true)
      continue

    const sourceImage = resolveSourceImage(commission.id)
    if (!sourceImage)
      continue

    const candidate: PriorityImageCandidate = {
      publicId: commission.publicId,
      sourceImage,
    }
    if (priority === null) {
      priority = candidate
    }
    else {
      eager = candidate
      break
    }
  }

  return { priority, eager }
}

export async function resolveHomeViewPriorityImages(input: SelectViewPriorityCandidatesInput & {
  readonly optimizeImage?: CommissionImageOptimizer
}): Promise<HomeViewPriorityImages> {
  const { priority: priorityCandidate, eager: eagerCandidate } = selectViewPriorityCandidates(input)
  const optimize = input.optimizeImage ?? getImage

  const [priorityDescriptor, eagerDescriptor] = await Promise.all([
    priorityCandidate
      ? optimizeCommissionSourceImage(priorityCandidate.sourceImage, optimize)
      : Promise.resolve(null),
    eagerCandidate
      ? optimizeCommissionSourceImage(eagerCandidate.sourceImage, optimize)
      : Promise.resolve(null),
  ])

  const priority: HomePriorityImage | null = priorityCandidate && priorityDescriptor
    ? { publicId: priorityCandidate.publicId, ...priorityDescriptor }
    : null
  const eager: HomePriorityImage | null = eagerCandidate && eagerDescriptor
    ? { publicId: eagerCandidate.publicId, ...eagerDescriptor }
    : null

  return {
    viewMode: input.viewMode,
    priority,
    eager,
    priorityPublicId: priority?.publicId ?? null,
    eagerPublicId: eager?.publicId ?? null,
  }
}

/**
 * Lazily memoizes per-view promises outside dev so all locale routes for the same view share
 * one `getImage()` resolution while dev always re-reads updated `generated/*` data.
 */
const getViewPriorityCache = cachedOutsideDev(
  () => new Map<ListingViewMode, Promise<HomeViewPriorityImages>>(),
)

export function getHomeViewPriorityImages(
  viewMode: ListingViewMode = 'character',
): Promise<HomeViewPriorityImages> {
  const cache = getViewPriorityCache()
  const existing = cache.get(viewMode)
  if (existing)
    return existing

  const { payload } = getHomePageSharedData()
  const promise = resolveHomeViewPriorityImages({
    viewMode,
    payload,
    resolveSourceImage: resolveSourceImageByCommissionId,
    optimizeImage: getImage,
  })
  cache.set(viewMode, promise)
  return promise
}

export async function getHomePriorityImage(
  viewMode: ListingViewMode = 'character',
): Promise<HomePriorityImage | undefined> {
  const { priority } = await getHomeViewPriorityImages(viewMode)
  return priority ?? undefined
}
