import type { WebLocale } from '@config/locales'
import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import type { ViewSwitchScrollPlan, ViewSwitchTriggerSource } from '@lib/navigation/viewSwitchScroll'
import { readCommissionViewMode } from '@features/home/commission/viewModeState'
import { COMMISSION_VIEW_MODE_CHANGE_EVENT } from '@features/home/events'
import { COMMISSION_LIST_ROOT_ID } from '@features/home/listing/listingConstants'
import { persistOpeningPlateSlotForNavigation } from '@features/home/listing/openingPlateSlot'
import {
  animateCommissionPanelEnter,
  runAfterlightViewTransition,
  waitForCommissionListCommit,
} from '@features/home/motion/afterlightCoreMotion'
import { homeUiStore, toStoreViewMode } from '@features/home/store/homeUiStoreCore'
import { isUnmodifiedPrimaryClick } from '@lib/navigation/hashAnchor'
import {
  buildHomeLocaleSwitchUrl,
  buildHomeLocation,
  buildHomeViewSwitchUrl,
  parseHomeLocation,
} from '@lib/navigation/homeLocation'
import { getHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import {
  persistPreHydrationViewSwitchIntent,
  resolveViewSwitchScrollPlan,
} from '@lib/navigation/viewSwitchScroll'

/**
 * In-place view switching is enabled once React `<CommissionListView />` has hydrated the catalog
 * (`data-commission-list-hydrated="true"`), or in isolated test harnesses without a catalog root.
 * When catalog hydration failed (`"failed"`) or has not finished on a catalog-backed page, view
 * links fall back cleanly to native `<a href>` static route navigation.
 */
export function canSwitchViewInPlace(doc: Document = document): boolean {
  const listRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
  if (!listRoot || !listRoot.dataset.catalogVersion)
    return true
  return listRoot.dataset.commissionListHydrated === 'true'
}

export function commitInPlaceViewSwitch(
  win: Window,
  nextMode: CommissionViewMode,
  options?: {
    knownSectionIds?: ReadonlySet<string>
    source?: ViewSwitchTriggerSource
    scrollPlan?: ViewSwitchScrollPlan
    doc?: Document
  },
): void {
  const doc = options?.doc ?? win.document
  const applySwitch = () => {
    getHomeNavigationTransaction().commitViewSwitch(nextMode, options)
    homeUiStore.setViewMode(toStoreViewMode(nextMode))
    win.dispatchEvent(new Event(COMMISSION_VIEW_MODE_CHANGE_EVENT))
  }

  runAfterlightViewTransition({
    kind: 'view-switch',
    win,
    doc,
    update: () => {
      const waitPromise = waitForCommissionListCommit(win, doc, nextMode)
      applySwitch()
      return waitPromise
    },
    onReady: () => {
      animateCommissionPanelEnter(nextMode, win, doc)
    },
  })
}

/**
 * Builds canonical `<a href>` view-switch links: deterministic SSR/initial-hydration path before
 * mount, and `buildHomeViewSwitchUrl` post-hydration so `Ctrl/Cmd`/middle-click and degraded static
 * navigation preserve work-level `#hash`, `?q=`, and extra query params while dropping view-specific hashes.
 */
export function buildNavViewSwitchHref({
  isHydrated,
  locale,
  targetViewMode,
  searchQuery,
  knownSectionIds,
  win,
}: {
  isHydrated: boolean
  locale: WebLocale
  targetViewMode: CommissionViewMode
  searchQuery: string
  knownSectionIds?: ReadonlySet<string>
  win?: Window | null
}): string {
  if (!isHydrated || !win?.location?.href) {
    return buildHomeLocation({
      locale,
      viewMode: targetViewMode,
    })
  }

  const switchedHref = buildHomeViewSwitchUrl(win.location.href, targetViewMode, {
    knownSectionIds,
  })
  const parsed = parseHomeLocation(switchedHref)
  return buildHomeLocation({
    locale,
    viewMode: targetViewMode,
    query: searchQuery || parsed.query,
    hash: parsed.hash,
    extraParams: parsed.extraParams,
  })
}

export function buildNavLocaleSwitchHref({
  isHydrated,
  targetLocale,
  fallbackHref,
  viewMode,
  searchQuery,
  knownSectionIds,
  win,
}: {
  isHydrated: boolean
  targetLocale: WebLocale
  fallbackHref: string
  viewMode: CommissionViewMode
  searchQuery: string
  knownSectionIds?: ReadonlySet<string>
  win?: Window | null
}): string {
  if (!isHydrated || !win?.location?.href) {
    return fallbackHref
  }

  const switchedHref = buildHomeLocaleSwitchUrl(win.location.href, targetLocale, {
    knownSectionIds,
  })
  const parsed = parseHomeLocation(switchedHref)
  return buildHomeLocation({
    locale: targetLocale,
    viewMode,
    query: searchQuery || parsed.query,
    hash: parsed.hash,
    extraParams: parsed.extraParams,
  })
}

interface HandleViewModeLinkClickOptions {
  event: MouseEvent
  nextMode: CommissionViewMode
  source?: ViewSwitchTriggerSource
  knownSectionIds?: ReadonlySet<string>
  win?: Window
  doc?: Document
  beforeSwitch?: () => void
  onSameMode?: () => void
  onSwitched?: () => void
}

/**
 * Intercepts unmodified primary clicks on real `<a href>` view-switch links to switch views in place
 * when React list hydration is active; preserves `Ctrl/Cmd`/middle-click new-tab opens and degrades
 * to native static route navigation (carrying a one-shot pre-paint scroll intent) whenever catalog
 * hydration is unavailable or failed.
 */
export function handleViewModeLinkClick({
  event,
  nextMode,
  source = 'unknown',
  knownSectionIds,
  win = window,
  doc = document,
  beforeSwitch,
  onSameMode,
  onSwitched,
}: HandleViewModeLinkClickOptions): 'native' | 'same' | 'switched' {
  if (!isUnmodifiedPrimaryClick(event))
    return 'native'

  if (nextMode === readCommissionViewMode(win)) {
    event.preventDefault()
    onSameMode?.()
    return 'same'
  }

  // Capture scroll zone & offset before any caller-side teardown (e.g. unlocking mobile menu scroll).
  const scrollPlan = resolveViewSwitchScrollPlan({ win, doc, source })

  if (!canSwitchViewInPlace(doc)) {
    const anchor = event.currentTarget instanceof HTMLAnchorElement
      ? event.currentTarget
      : (event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('a[href]')
          : null)
    const targetHref = anchor?.getAttribute('href')
      ?? buildHomeViewSwitchUrl(win.location.href, nextMode, { knownSectionIds })
    persistPreHydrationViewSwitchIntent({
      targetHref,
      plan: scrollPlan,
      win,
    })
    persistOpeningPlateSlotForNavigation(doc, win)
    return 'native'
  }

  event.preventDefault()
  beforeSwitch?.()
  commitInPlaceViewSwitch(win, nextMode, {
    knownSectionIds,
    source,
    scrollPlan,
    doc,
  })
  onSwitched?.()
  return 'switched'
}
