import { mountMobileViewModeTabs } from '@features/home/commission/mobileViewModeTabs'
import { mountUnpublishedInterestButtons } from '@features/home/commission/unpublishedInterestClient'
import { mountFloatingButtonsAutoHide } from '@features/home/nav/hamburger/floatingButtonsAutoHide'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import { trackRybbitEvent } from '@lib/analytics/track'

// Loaded by homePageClient.ts through one dynamic import() at idle, so none of these features sit in the eager
// entry chunk. Mount order lives in homePageClient.ts.
// DesktopSidebarNav, MobileNavCapsuleAndMenu, and SearchSpotlightIsland hydrate directly via Astro `client:idle`.
export const deferredMounts = {
  mountMobileViewModeTabs: () => mountMobileViewModeTabs(),
  mountUnpublishedInterestButtons: () =>
    mountUnpublishedInterestButtons({
      trackEvent: (properties) => {
        trackRybbitEvent(ANALYTICS_EVENTS.iWantToSeeIt, {
          commission: properties.commission,
        })
      },
    }),
  mountFloatingButtonsAutoHide: () => mountFloatingButtonsAutoHide(),
} satisfies Record<string, () => () => void>

export type DeferredMounts = typeof deferredMounts
