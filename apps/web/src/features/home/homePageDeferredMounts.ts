import { mountMobileViewModeTabs } from '@features/home/commission/mobileViewModeTabs'
import { mountUnpublishedInterestButtons } from '@features/home/commission/unpublishedInterestClient'
import { mountFloatingButtonsAutoHide } from '@features/home/nav/hamburger/floatingButtonsAutoHide'
import { mountMobileHamburgerMenu } from '@features/home/nav/hamburger/mobileHamburgerMenu'
import { mountSidebarNavEnhancer } from '@features/home/nav/sidebarNavEnhancer'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import { trackRybbitEvent } from '@lib/analytics/track'

// Loaded by homePageClient.ts through one dynamic import() at idle, so none of these features sit in the eager
// entry chunk. Mount order lives in homePageClient.ts.
export const deferredMounts = {
  mountSidebarNavEnhancer: () => mountSidebarNavEnhancer(),
  mountMobileHamburgerMenu: () => mountMobileHamburgerMenu(),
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
