import type { CommissionListCommittedDetail } from '@features/home/listing/listingContracts'
import type { CommissionViewMode } from '@lib/navigation/homeLocation'
import { SiteMeta } from '@config/siteMeta'
import { mountImageFadeIn } from '@features/home/commission/imageFadeIn'
import { mountHomeHashTarget } from '@features/home/homeHashTarget'
import {
  mountHomeScrollRestore,
  restoreHistoryScrollSnapshot,
  revealRestoringShell,
} from '@features/home/homeScrollRestore'
import {
  COMMISSION_LIST_COMMITTED_EVENT,
  COMMISSION_LIST_RETRY_EVENT,
  COMMISSION_LIST_ROOT_ID,
} from '@features/home/listing/listingConstants'
import { homeUiStore, setListHydrationStatus } from '@features/home/store/homeUiStoreCore'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import { trackRybbitEvent } from '@lib/analytics/track'
import { getHomeRoutePathname, parseHomeLocation } from '@lib/navigation/homeLocation'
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
const HOME_DEFERRED_LOAD_FALLBACK_MS = 4500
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

export interface CommissionListHydrationHandleLike {
  dispose: () => void
}

export interface CommissionListHydrationRequestOptions {
  container: HTMLElement
  signal: AbortSignal
  disposeImageFadeIn: () => void
  trackInterestEvent: (properties: { readonly commission: string }) => void
  onClearSearchFilter: () => void
}

interface HomePageClientDeps {
  mountHomeHashTarget: Mount
  mountHomeScrollRestore: Mount
  mountImageFadeIn: Mount
  restoreScrollPosition: (win: Window, position: { x: number, y: number }) => void
  restoreHistoryScrollSnapshot: typeof restoreHistoryScrollSnapshot
  // Dynamic chunk for React list hydration (kept strictly out of critical modulepreload).
  loadCommissionListHydration: (
    options: CommissionListHydrationRequestOptions,
  ) => Promise<CommissionListHydrationHandleLike | null>
  retryCommissionListHydration: (
    options: CommissionListHydrationRequestOptions,
  ) => Promise<CommissionListHydrationHandleLike | null>
  scheduleDeferredMount: (task: () => void) => Cleanup
}

interface MountHomePageClientOptions {
  deps?: Partial<HomePageClientDeps>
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
  restoreHistoryScrollSnapshot,
  loadCommissionListHydration: async ({
    container,
    signal,
    disposeImageFadeIn,
    trackInterestEvent,
    onClearSearchFilter,
  }) => {
    const module = await import('@features/home/listing/mountCommissionListHydration')
    return module.mountCommissionListHydration({
      container,
      signal,
      disposeImageFadeIn,
      trackInterestEvent,
      onClearSearchFilter,
    })
  },
  retryCommissionListHydration: async ({
    container,
    signal,
    disposeImageFadeIn,
    trackInterestEvent,
    onClearSearchFilter,
  }) => {
    const module = await import('@features/home/listing/mountCommissionListHydration')
    return module.retryCommissionListHydration({
      container,
      signal,
      disposeImageFadeIn,
      trackInterestEvent,
      onClearSearchFilter,
    })
  },
  scheduleDeferredMount: (task) => {
    const idleWindow = window as IdleWindow
    const scheduleIdle = (): Cleanup => {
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
    }

    // Wait for the LCP priority image (or window load, with a bounded fallback) before kicking off
    // idle list hydration + catalog fetch so React/catalog downloads never contend with the first-screen
    // artwork; early user interaction or initial ?q= intent still cancels this wait and starts immediately.
    if (document.readyState === 'complete') {
      return scheduleIdle()
    }

    let cancelIdle: Cleanup | null = null
    let loadFallbackTimer: number | null = null
    let startedIdle = false
    const priorityImg = document.querySelector<HTMLImageElement>('img[fetchpriority="high"]')

    const startIdleOnce = () => {
      if (startedIdle)
        return
      startedIdle = true
      window.removeEventListener('load', startIdleOnce)
      priorityImg?.removeEventListener('load', startIdleOnce)
      priorityImg?.removeEventListener('error', startIdleOnce)
      if (loadFallbackTimer !== null) {
        window.clearTimeout(loadFallbackTimer)
        loadFallbackTimer = null
      }
      cancelIdle = scheduleIdle()
    }

    if (priorityImg && priorityImg.complete) {
      return scheduleIdle()
    }

    window.addEventListener('load', startIdleOnce, { once: true })
    priorityImg?.addEventListener('load', startIdleOnce, { once: true })
    priorityImg?.addEventListener('error', startIdleOnce, { once: true })
    loadFallbackTimer = window.setTimeout(startIdleOnce, HOME_DEFERRED_LOAD_FALLBACK_MS)
    return () => {
      startedIdle = true
      window.removeEventListener('load', startIdleOnce)
      priorityImg?.removeEventListener('load', startIdleOnce)
      priorityImg?.removeEventListener('error', startIdleOnce)
      if (loadFallbackTimer !== null) {
        window.clearTimeout(loadFallbackTimer)
        loadFallbackTimer = null
      }
      cancelIdle?.()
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
  let listHydrationStarted = false
  let imageFadeInCleanup: Cleanup | null = null
  let hydrationAbortController: AbortController | null = null
  let activeHydrationHandle: CommissionListHydrationHandleLike | null = null
  let hydrationRunId = 0
  let cancelPendingScroll: Cleanup | null = null

  const cancelPendingViewScroll = () => {
    const cancel = cancelPendingScroll
    cancelPendingScroll = null
    cancel?.()
  }

  const scheduleViewScrollAfterCommit = ({
    targetY,
    expectedViewMode,
    expectedNavSeq,
  }: {
    targetY: number
    expectedViewMode: CommissionViewMode
    expectedNavSeq: number
  }) => {
    cancelPendingViewScroll()
    const listRoot = document.getElementById(COMMISSION_LIST_ROOT_ID)
    const isListHydrated = listRoot?.dataset.commissionListHydrated === 'true'
    const isSeqCurrent = () => getHomeNavigationTransaction().getSequence() === expectedNavSeq
    let done = false
    let rafId: number | null = null

    const cleanupListeners = () => {
      window.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onListCommitted)
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
      cancelPendingScroll = null
    }

    function applyScroll() {
      if (done || disposed)
        return
      if (!isSeqCurrent()) {
        done = true
        cleanupListeners()
        return
      }
      done = true
      cleanupListeners()
      deps.restoreScrollPosition(window, { x: window.scrollX, y: targetY })
    }

    function onListCommitted(event: Event) {
      if (done || disposed)
        return
      if (!isSeqCurrent()) {
        done = true
        cleanupListeners()
        return
      }
      const detail = (event as CustomEvent<Partial<CommissionListCommittedDetail> | undefined>).detail
      if (detail?.viewMode && detail.viewMode !== expectedViewMode)
        return
      const activePanel = document.querySelector<HTMLElement>(
        '[data-commission-view-panel][data-commission-view-active="true"]',
      )
      if (activePanel?.dataset.commissionViewPanel && activePanel.dataset.commissionViewPanel !== expectedViewMode)
        return
      applyScroll()
    }

    if (isListHydrated) {
      window.addEventListener(COMMISSION_LIST_COMMITTED_EVENT, onListCommitted)
    }

    // Fallback rAF ensures scroll still restores if the list is unhydrated or already committed.
    rafId = window.requestAnimationFrame(() => {
      rafId = null
      applyScroll()
    })

    cancelPendingScroll = () => {
      done = true
      cleanupListeners()
    }
  }

  const disposeImageFadeInOnce = () => {
    const cleanup = imageFadeInCleanup
    imageFadeInCleanup = null
    cleanup?.()
  }

  const disposeActiveHydrationHandle = () => {
    const handle = activeHydrationHandle
    activeHydrationHandle = null
    handle?.dispose()
  }

  const cleanupAll = () => {
    cancelPendingViewScroll()
    hydrationAbortController?.abort()
    hydrationAbortController = null
    disposeActiveHydrationHandle()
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

  const runListHydration = (mode: 'mount' | 'retry') => {
    if (disposed)
      return
    if (mode === 'mount' && listHydrationStarted)
      return
    const container = document.getElementById(COMMISSION_LIST_ROOT_ID)
    if (!container || !container.dataset.catalogVersion)
      return
    if (
      mode === 'retry'
      && (
        homeUiStore.getSnapshot().listHydrationStatus === 'ready'
        || container.dataset.commissionListHydrated === 'true'
      )
    ) {
      return
    }

    listHydrationStarted = true
    hydrationRunId += 1
    const runId = hydrationRunId

    hydrationAbortController?.abort()
    const abortController = new AbortController()
    hydrationAbortController = abortController
    setListHydrationStatus('loading')

    const loader = mode === 'retry'
      ? deps.retryCommissionListHydration
      : deps.loadCommissionListHydration

    loader({
      container,
      signal: abortController.signal,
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
      if (disposed || abortController.signal.aborted || runId !== hydrationRunId) {
        if (handle !== activeHydrationHandle) {
          handle.dispose()
        }
        return
      }
      if (handle === activeHydrationHandle)
        return
      disposeActiveHydrationHandle()
      activeHydrationHandle = handle
    }, (error: unknown) => {
      if (disposed || abortController.signal.aborted || runId !== hydrationRunId)
        return
      listHydrationStarted = false
      container.dataset.commissionListHydrated = 'failed'
      setListHydrationStatus('failed')
      console.error('[home] commission list hydration failed to load', error)
    })
  }

  const startDeferredLoad = () => {
    if (disposed)
      return

    cancelDeferredMount?.()
    cancelDeferredMount = null
    detachEarlyTriggers()
    runListHydration('mount')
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

    const onListRetryRequest = () => {
      runListHydration('retry')
    }
    window.addEventListener(COMMISSION_LIST_RETRY_EVENT, onListRetryRequest)
    cleanups.push(() => {
      window.removeEventListener(COMMISSION_LIST_RETRY_EVENT, onListRetryRequest)
    })

    // Keep head metadata (<title>, canonical, og:url) accurate and restore per-entry history
    // snapshots or target view scrollY after React commits DOM (never touching scroll on locale/bfcache).
    const unsubNavHead = getHomeNavigationTransaction().subscribe((event) => {
      if (event.viewChanged || event.reason === 'view' || event.reason === 'popstate') {
        syncHeadMetadataForView(event.location.locale, event.location.viewMode, document)
      }

      if (event.reason === 'locale' || event.reason === 'bfcache')
        return

      if (
        event.reason === 'popstate'
        && !event.location.hash
        && event.historyScrollSnapshot !== null
      ) {
        cancelPendingViewScroll()
        const snapshot = event.historyScrollSnapshot
        const needsArchivedChange = snapshot.view === 'character'
          && snapshot.archivedVisible
          && !homeUiStore.getSnapshot().archivedVisible
        const awaitListCommit = event.viewChanged
          || event.queryChanged
          || event.localeChanged
          || needsArchivedChange
        cancelPendingScroll = deps.restoreHistoryScrollSnapshot(snapshot, {
          win: window,
          doc: document,
          awaitListCommit,
          expectedNavSeq: event.seq,
          expectedState: {
            viewMode: event.location.viewMode,
            ...(snapshot.view === 'character' && snapshot.archivedVisible
              ? { archivedVisible: true }
              : {}),
            hasActiveSearch: Boolean(event.location.query.trim()),
            query: event.location.query,
          },
          restoreScrollPosition: deps.restoreScrollPosition,
        })
        return
      }

      if (
        (event.reason === 'view' || (event.reason === 'popstate' && event.viewChanged))
        && !event.location.hash
        && event.restoreScrollY !== null
      ) {
        scheduleViewScrollAfterCommit({
          targetY: event.restoreScrollY,
          expectedViewMode: event.location.viewMode,
          expectedNavSeq: event.seq,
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
      = parseHomeLocation(window.location.href).query.trim().length > 0
        || Boolean(document.documentElement.dataset.searchPendingKeyword)
        || Boolean(document.documentElement.dataset.searchPendingOpen)
        || document.querySelector<HTMLElement>(INLINE_HAMBURGER_TOGGLE_SELECTOR)?.dataset.pendingOpen === 'true'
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
