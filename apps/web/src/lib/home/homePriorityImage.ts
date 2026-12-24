import { cachedOutsideDev } from '@data/cachedOutsideDev'
import {
  COMMISSION_IMAGE_SIZES,
  COMMISSION_IMAGE_WIDTH,
  COMMISSION_INLINE_IMAGE_WIDTHS,
} from '@features/home/commission/commissionImageConstants'
import { getHomePageSharedData } from '@lib/home/buildSitePayload'
import { getImage } from 'astro:assets'

/** Module-scoped so all locale home pages reuse the single LCP `getImage()` promise during build. */
export const getHomePriorityImage = cachedOutsideDev(() => {
  const { firstSourceImage } = getHomePageSharedData()
  return firstSourceImage
    ? getImage({
        src: firstSourceImage,
        widths: COMMISSION_INLINE_IMAGE_WIDTHS,
        width: COMMISSION_IMAGE_WIDTH,
        format: 'webp',
        sizes: COMMISSION_IMAGE_SIZES,
      }).then(image => ({
        src: image.src,
        srcSet: image.srcSet.attribute,
        sizes: COMMISSION_IMAGE_SIZES,
      }))
    : Promise.resolve(undefined)
})
