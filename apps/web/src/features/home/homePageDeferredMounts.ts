import { mountFloatingButtonsAutoHide } from '@features/home/nav/hamburger/floatingButtonsAutoHide'

// Loaded by homePageClient.ts through one dynamic import() at idle, so none of these features sit in the eager
// entry chunk. Mount order lives in homePageClient.ts.
// DesktopSidebarNav, MobileNavCapsuleAndMenu, MobileViewModeTabs, and SearchSpotlightIsland hydrate directly
// via Astro `client:idle`; CommissionListView hydrates dynamically via `mountCommissionListHydration`.
export const deferredMounts = {
  mountFloatingButtonsAutoHide: () => mountFloatingButtonsAutoHide(),
} satisfies Record<string, () => () => void>

export type DeferredMounts = typeof deferredMounts
