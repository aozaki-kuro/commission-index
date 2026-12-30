import type { WebLocale } from '@config/locales'
import type { ArchivedCharactersVisibility } from '@features/home/commission/archivedCharactersState'
import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import type { trackRybbitEvent } from '@lib/analytics/track'
import type { scrollToHashTargetFromHrefWithoutHash } from '@lib/navigation/hashAnchor'
import type { ViewSwitchScrollPlan, ViewSwitchTriggerSource } from '@lib/navigation/viewSwitchScroll'
import { isArchivedCharactersVisible } from '@features/home/commission/archivedCharactersState'
import { readCommissionViewMode } from '@features/home/commission/viewModeState'
import { COMMISSION_VIEW_MODE_CHANGE_EVENT } from '@features/home/events'
import {
  COMMISSION_LIST_RETRY_EVENT,
  COMMISSION_LIST_ROOT_ID,
} from '@features/home/listing/listingConstants'
import { persistOpeningPlateSlotForNavigation } from '@features/home/listing/openingPlateSlot'
import {
  animateCommissionPanelEnter,
  runAfterlightViewTransition,
  waitForCommissionListCommit,
} from '@features/home/motion/afterlightMotion'
import { homeUiStore, toStoreViewMode } from '@features/home/store/homeUiStoreCore'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import {
  bypassHomeContentVisibility,
  isUnmodifiedPrimaryClick,
} from '@lib/navigation/hashAnchor'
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
import { revealArchivedHomeNavTarget } from './homeNavTargetClient'

// Shared by the desktop sidebar, mobile hamburger, and mobile view tabs; each call site keeps its own
// follow-up (the sidebar clears the hash a frame later, the hamburger closes the menu).

type HomeNavLayout = 'desktop' | 'mobile'

export const DISABLED_SECTION_LINK_CLASS
  = 'pointer-events-none opacity-70 aria-disabled:text-gray-500 dark:aria-disabled:text-gray-400'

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

export function trackHomeNavUsed(
  win: Window,
  trackEvent: typeof trackRybbitEvent,
  source: 'character_link' | 'search_link',
  layout: HomeNavLayout,
) {
  trackEvent(ANALYTICS_EVENTS.sidebarNavUsed, {
    source,
    layout,
    view_mode: readCommissionViewMode(win),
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

interface HomeNavCharacterLinkClickOptions {
  event: MouseEvent
  link: HTMLAnchorElement
  isArchivedLink: boolean
  layout: HomeNavLayout
  win: Window
  doc: Document
  deps: {
    trackEvent: typeof trackRybbitEvent
    scrollToHashWithoutWrite: typeof scrollToHashTargetFromHrefWithoutHash
    requestArchivedVisibility: (win: Window, visibility: ArchivedCharactersVisibility) => void
  }
  /** Runs after the revealed archived target has been scrolled to. */
  onArchivedVisible: () => void
  signal?: AbortSignal
}

/**
 * Character link click (already filtered to unmodified primary clicks). An archived link while archived is collapsed
 * reveals it and then scrolls without writing the hash; a disabled link does nothing; in the timeline view the link is
 * intercepted and scrolled to, otherwise the browser follows the hash.
 */
export function handleHomeNavCharacterLinkClick({
  event,
  link,
  isArchivedLink,
  layout,
  win,
  doc,
  deps,
  onArchivedVisible,
  signal,
}: HomeNavCharacterLinkClickOptions): 'revealed' | 'disabled' | 'navigated' {
  const href = link.getAttribute('href')
  const trackClick = () => {
    trackHomeNavUsed(win, deps.trackEvent, 'character_link', layout)
  }

  if (link.getAttribute('aria-disabled') === 'true') {
    event.preventDefault()
    return 'disabled'
  }

  bypassHomeContentVisibility(doc)

  const listRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
  const isListHydrated = listRoot?.dataset.commissionListHydrated === 'true'
  const isHydrationFailed = listRoot?.dataset.commissionListHydrated === 'failed'
  const archivedContainer = doc.querySelector<HTMLElement>('[data-archived-sections-container="true"]')
  const hasArchivedSectionsInDom = Boolean(archivedContainer && archivedContainer.children.length > 0)
  const needsArchivedMount = Boolean(archivedContainer) && !hasArchivedSectionsInDom
  const shouldRevealArchived
    = isArchivedLink
      && (
        needsArchivedMount
        || (!isArchivedCharactersVisible(doc) && (!homeUiStore.getSnapshot().archivedVisible || isHydrationFailed))
      )

  if (shouldRevealArchived) {
    event.preventDefault()
    if (isListHydrated || !hasArchivedSectionsInDom) {
      revealArchivedHomeNavTarget({
        onVisible: () => {
          deps.scrollToHashWithoutWrite(href)
          onArchivedVisible()
        },
        requestArchivedVisibility: (targetWin, visibility) => {
          homeUiStore.setArchivedVisible(visibility === 'visible')
          if (listRoot && !isListHydrated && visibility === 'visible') {
            listRoot.dataset.archivedPendingExpand = 'true'
          }
          deps.requestArchivedVisibility(targetWin, visibility)
          if (listRoot?.dataset.commissionListHydrated === 'failed' && visibility === 'visible') {
            targetWin.dispatchEvent(new Event(COMMISSION_LIST_RETRY_EVENT))
          }
        },
        win,
        signal,
      })
    }
    else {
      // Pre-hydration or catalog-404 fallback: reveal the archived DOM container directly so
      // clicking an archived nav link works even before React list hydration completes.
      const characterPanel = doc.querySelector<HTMLElement>('[data-commission-view-panel="character"]')
      const archivedContainer = characterPanel?.querySelector<HTMLElement>('[data-archived-sections-container="true"]')
      if (characterPanel && archivedContainer) {
        const archivedDetails = archivedContainer.closest<HTMLDetailsElement>('details')
        if (archivedDetails) {
          archivedDetails.open = true
        }
        archivedContainer.classList.remove('hidden')
        characterPanel.querySelector('[data-archived-divider="true"]')?.classList.remove('hidden')
        characterPanel.querySelector('[data-archived-sections-placeholder="true"]')?.classList.add('hidden')
        characterPanel.dataset.archivedVisibility = 'visible'
      }
      homeUiStore.setArchivedVisible(true)
      deps.requestArchivedVisibility(win, 'visible')
      if (!signal?.aborted) {
        win.requestAnimationFrame(() => {
          if (signal?.aborted)
            return
          deps.scrollToHashWithoutWrite(href)
          onArchivedVisible()
        })
      }
    }
    trackClick()
    return 'revealed'
  }

  if (readCommissionViewMode(win) === 'timeline') {
    event.preventDefault()
    deps.scrollToHashWithoutWrite(href)
  }

  trackClick()
  return 'navigated'
}
