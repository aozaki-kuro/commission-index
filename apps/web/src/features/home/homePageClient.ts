import type { DeferredMounts } from '@features/home/homePageDeferredMounts'
import type { CommissionViewMode } from '@lib/navigation/homeLocation'
import { SiteMeta } from '@config/siteMeta'
import { mountImageFadeIn } from '@features/home/commission/imageFadeIn'
import { mountHomeHashTarget } from '@features/home/homeHashTarget'
import { mountHomeScrollRestore, revealRestoringShell } from '@features/home/homeScrollRestore'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import { trackRybbitEvent } from '@lib/analytics/track'
import { getHomeRoutePathname } from '@lib/navigation/homeLocation'
import { getHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { restoreScrollPosition } from '@lib/navigation/restoreScrollPosition'

type Cleanup = () => void
type Mount = () => Cleanup

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number
  cancelIdleCallback?: (handle: number) => void
}

const HOME_DEFERRED_MOUNT_TIMEOUT_MS = 1200
const HOME_DEFERRED_MOUNT_FALLBACK_DELAY_MS = 180
const EARLY_DEFERRED_TRIGGER_SELECTOR = [
  '#home-controls',
  '#character-list',
  '#commission-search',
  '[data-mobile-hamburger]',
  '[data-mobile-hamburger-inline-toggle]',
  '[data-mobile-view-tabs]',
  '[data-load-archived-characters]',
  '[data-commission-interest-key]',
].join(', ')
const INLINE_HAMBURGER_TOGGLE_SELECTOR = '[data-mobile-hamburger-inline-toggle="true"]'
const COMMISSION_LIST_ROOT_ID = '--------Commissions--------'

type DeferredMountName = keyof DeferredMounts

const DEFERRED_MOUNT_ORDER: readonly DeferredMountName[] = [
  'mountFloatingButtonsAutoHide',
]

export interface CommissionListHydrationHandleLike {
  dispose: () => void
}

interface HomePageClientDeps {
  mountHomeHashTarget: Mount
  mountHomeScrollRestore: Mount
  mountImageFadeIn: Mount
  restoreScrollPosition: (win: Window, position: { x: number, y: number }) => void
  // Dynamic chunk for vanilla deferred mounts (kept out of eager entry).
  loadDeferredMounts: () => Promise<Record<DeferredMountName, Mount>>
  // Dynamic chunk for React list hydration (kept strictly out of critical modulepreload).
  loadCommissionListHydration: (options: {
    container: HTMLElement
    disposeImageFadeIn: () => void
    trackInterestEvent: (properties: { readonly commission: string }) => void
    onClearSearchFilter: () => void
  }) => Promise<CommissionListHydrationHandleLike | null>
  scheduleDeferredMount: (task: () => void) => Cleanup
}

interface MountHomePageClientOptions {
  deps?: Partial<HomePageClientDeps & Record<DeferredMountName, Mount>>
}

function setMetaContent(doc: Document, selector: string, value: string): void {
  const el = doc.querySelector(selector)
  if (el instanceof HTMLMetaElement) {
    el.content = value
  }
}

/**
 * Keeps `<title>`, `canonical`, `og:url`, `og:title`, and `twitter:title` synchronized when
 * switching between Character and Timeline views in place without statically importing `homeLocale.ts`.
 */
function syncHeadMetadataForView(
  locale: 'en' | 'zh-tw' | 'ja',
  viewMode: CommissionViewMode,
  doc: Document = document,
): void {
  const canonicalUrl = new URL(getHomeRoutePathname(locale, viewMode), SiteMeta.canonicalUrl).toString()
  const canonicalLink = doc.querySelector('link[rel="canonical"]')
  if (canonicalLink instanceof HTMLLinkElement) {
    canonicalLink.href = canonicalUrl
  }
  setMetaContent(doc, 'meta[property="og:url"]', canonicalUrl)

  const listRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
  const nextTitle = viewMode === 'timeline'
    ? listRoot?.dataset.titleTimeline
    : listRoot?.dataset.titleCharacter
  if (nextTitle) {
    doc.title = nextTitle
    setMetaContent(doc, 'meta[property="og:title"]', nextTitle)
    setMetaContent(doc, 'meta[name="twitter:title"]', nextTitle)
  }
}

const defaultDeps: HomePageClientDeps = {
  mountHomeHashTarget: () => mountHomeHashTarget(),
  mountHomeScrollRestore: () => mountHomeScrollRestore(),
  mountImageFadeIn: () => mountImageFadeIn(),
  restoreScrollPosition,
  loadDeferredMounts: () => import('@features/home/homePageDeferredMounts').then(module => module.deferredMounts),
  loadCommissionListHydration: async ({
    container,
    disposeImageFadeIn,
    trackInterestEvent,
    onClearSearchFilter,
  }) => {
    const module = await import('@features/home/listing/mountCommissionListHydration')
    return module.mountCommissionListHydration({
      container,
      disposeImageFadeIn,
      trackInterestEvent,
      onClearSearchFilter,
    })
  },
  scheduleDeferredMount: (task) => {
    const idleWindow = window as IdleWindow
    if (typeof idleWindow.requestIdleCallback === 'function') {
      const handle = idleWindow.requestIdleCallback(task, {
        timeout: HOME_DEFERRED_MOUNT_TIMEOUT_MS,
      })
      return () => {
        idleWindow.cancelIdleCallback?.(handle)
      }
    }

    const timeoutHandle = window.setTimeout(task, HOME_DEFERRED_MOUNT_FALLBACK_DELAY_MS)
    return () => {
      window.clearTimeout(timeoutHandle)
    }
  },
}

export function mountHomePageClient({ deps: depsOverrides }: MountHomePageClientOptions = {}) {
  const deps = {
    ...defaultDeps,
    ...depsOverrides,
  }
  const cleanups: Cleanup[] = []
  let cancelDeferredMount: Cleanup | null = null
  let disposed = false
  let deferredLoading = false
  let deferredMounted = false
  let listHydrationStarted = false
  let imageFadeInCleanup: Cleanup | null = null
  let viewScrollRafId: number | null = null

  const cancelPendingViewScroll = () => {
    if (viewScrollRafId !== null) {
      window.cancelAnimationFrame(viewScrollRafId)
      viewScrollRafId = null
    }
  }

  const disposeImageFadeInOnce = () => {
    const cleanup = imageFadeInCleanup
    imageFadeInCleanup = null
    cleanup?.()
  }

  const cleanupAll = () => {
    cancelPendingViewScroll()
    disposeImageFadeInOnce()
    while (cleanups.length > 0) {
      cleanups.pop()?.()
    }
  }

  const detachEarlyTriggers = () => {
    document.removeEventListener('pointerdown', onEarlyInteraction, true)
    document.removeEventListener('keydown', onEarlyInteraction, true)
    document.removeEventListener('click', onEarlyInlineHamburgerClick, true)
  }

  const startListHydration = () => {
    if (disposed || listHydrationStarted)
      return
    const container = document.getElementById(COMMISSION_LIST_ROOT_ID)
    if (!container || !container.dataset.catalogVersion)
      return

    listHydrationStarted = true
    deps.loadCommissionListHydration({
      container,
      disposeImageFadeIn: disposeImageFadeInOnce,
      trackInterestEvent: (properties) => {
        trackRybbitEvent(ANALYTICS_EVENTS.iWantToSeeIt, {
          commission: properties.commission,
        })
      },
      onClearSearchFilter: () => {
        homeUiStore.setSearchQuery('')
        homeUiStore.clearSearchProjection()
        getHomeNavigationTransaction().clearSearchQuery()
      },
    }).then((handle) => {
      if (!handle)
        return
      if (disposed) {
        handle.dispose()
        return
      }
      cleanups.push(() => handle.dispose())
    }, (error: unknown) => {
      listHydrationStarted = false
      console.error('[home] commission list hydration failed to load', error)
    })
  }

  const startDeferredLoad = () => {
    if (disposed)
      return

    startListHydration()

    if (deferredLoading || deferredMounted)
      return
    deferredLoading = true
    cancelDeferredMount?.()
    cancelDeferredMount = null

    deps.loadDeferredMounts().then((loaded) => {
      deferredLoading = false
      // A teardown can occur while the chunk loads; mounting now would leak listeners.
      if (disposed || deferredMounted)
        return
      deferredMounted = true
      detachEarlyTriggers()
      // Deferred features are independent; one failing must not tear down the critical mounts.
      for (const name of DEFERRED_MOUNT_ORDER) {
        try {
          cleanups.push((depsOverrides?.[name] ?? loaded[name])())
        }
        catch (error) {
          console.error('[home] deferred mount failed', error)
        }
      }
    }, (error: unknown) => {
      deferredLoading = false
      console.error('[home] deferred mounts failed to load', error)
    })
  }

  function onEarlyInteraction(event: Event) {
    if (!(event.target instanceof Element) || !event.target.closest(EARLY_DEFERRED_TRIGGER_SELECTOR))
      return
    startDeferredLoad()
  }

  function onEarlyInlineHamburgerClick(event: Event) {
    if (!(event.target instanceof Element))
      return
    const trigger = event.target.closest<HTMLElement>(INLINE_HAMBURGER_TOGGLE_SELECTOR)
    if (!trigger)
      return
    trigger.dataset.pendingOpen = 'true'
    startDeferredLoad()
  }

  try {
    cleanups.push(
      deps.mountHomeHashTarget(),
      deps.mountHomeScrollRestore(),
    )
    imageFadeInCleanup = deps.mountImageFadeIn()

    // Keep head metadata (<title>, canonical, og:url) accurate and restore target view scrollY
    // on in-place view switches & view-changing popstate (never touching scroll on locale/bfcache).
    const unsubNavHead = getHomeNavigationTransaction().subscribe((event) => {
      if (event.viewChanged || event.reason === 'view' || event.reason === 'popstate') {
        syncHeadMetadataForView(event.location.locale, event.location.viewMode, document)
      }

      if (
        (event.reason === 'view' || (event.reason === 'popstate' && event.viewChanged))
        && !event.location.hash
        && event.restoreScrollY !== null
      ) {
        cancelPendingViewScroll()
        const targetY = event.restoreScrollY
        viewScrollRafId = window.requestAnimationFrame(() => {
          viewScrollRafId = null
          if (disposed)
            return
          deps.restoreScrollPosition(window, { x: window.scrollX, y: targetY })
        })
      }
      else if (event.reason === 'view' || event.reason === 'popstate') {
        cancelPendingViewScroll()
      }
    })
    cleanups.push(unsubNavHead)

    document.addEventListener('pointerdown', onEarlyInteraction, true)
    document.addEventListener('keydown', onEarlyInteraction, true)
    document.addEventListener('click', onEarlyInlineHamburgerClick, true)

    const hasPendingPreHydrationIntent
      = document.querySelector<HTMLElement>(INLINE_HAMBURGER_TOGGLE_SELECTOR)?.dataset.pendingOpen === 'true'
        || Boolean(document.querySelector('[data-commission-interest-key][data-pending-interest="true"]'))
        || Boolean(document.querySelector('[data-commission-view-panel="character"][data-archived-visibility="visible"]'))

    if (hasPendingPreHydrationIntent) {
      startDeferredLoad()
    }
    else {
      cancelDeferredMount = deps.scheduleDeferredMount(() => {
        cancelDeferredMount = null
        startDeferredLoad()
      })
    }
  }
  catch (error) {
    detachEarlyTriggers()
    cancelDeferredMount?.()
    cancelDeferredMount = null
    cleanupAll()
    // The inline pre-paint script may have hidden the listing for a scroll restore that will now never run.
    revealRestoringShell(window)
    throw error
  }

  return () => {
    disposed = true
    detachEarlyTriggers()
    cancelDeferredMount?.()
    cancelDeferredMount = null
    cleanupAll()
  }
}
