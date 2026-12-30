import type { CommissionListCommittedDetail } from '@features/home/listing/listingContracts'
import type { CommissionViewMode } from '@lib/navigation/homeLocation'
import { SiteMeta } from '@config/siteMeta'
import {
  ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT,
  ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { mountImageFadeIn } from '@features/home/commission/imageFadeIn'
import { HOME_LOCALE_SWITCHED_EVENT } from '@features/home/events'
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
import { mountAfterlightChrome } from '@features/home/mobile/afterlightChromeClient'
import { homeUiStore, setListHydrationStatus } from '@features/home/store/homeUiStoreCore'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import { trackRybbitEvent } from '@lib/analytics/track'
import { getHashTarget } from '@lib/navigation/hashAnchor'
import { getHomeRoutePathname, parseHomeLocation } from '@lib/navigation/homeLocation'
import { getHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { OPEN_COMMISSION_SEARCH_PANEL_EVENT } from '@lib/navigation/jumpToCommissionSearch'
import { restoreScrollPosition } from '@lib/navigation/restoreScrollPosition'
import { resolveListEntryScrollY } from '@lib/navigation/viewSwitchScroll'

type Cleanup = () => void
type Mount = () => Cleanup

const EARLY_DEFERRED_TRIGGER_SELECTOR = [
  '#home-controls',
  '#mobile-top-lang [data-locale]',
  '#corner-right [data-locale]',
  '#directory [data-view-mode]',
  '#index-dialog [data-view-mode]',
  '#index-dialog [data-locale]',
  '#commission-search',
  '[data-open-find]',
  '[data-index-to-find]',
  '[data-index-edit-find]',
  '[data-archived-directory-char-link]',
  '[data-mobile-hamburger]',
  '[data-mobile-hamburger-inline-toggle]',
  '[data-mobile-keyword-trigger]',
  '[data-mobile-view-tabs]',
  '[data-load-archived-characters]',
  '[data-commission-interest-key]',
].join(', ')
const INLINE_HAMBURGER_TOGGLE_SELECTOR = '[data-mobile-hamburger-inline-toggle="true"]'
const MOBILE_HAMBURGER_ROOT_SELECTOR = '[data-mobile-hamburger="true"]'

function isEditableShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element))
    return false
  return (
    (target instanceof HTMLElement && target.isContentEditable)
    || target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]') !== null
  )
}

function isGlobalSearchShortcut(event: KeyboardEvent): boolean {
  if (event.isComposing || event.keyCode === 229)
    return false
  const isModK = (event.metaKey || event.ctrlKey)
    && !event.altKey
    && !event.shiftKey
    && event.key.toLowerCase() === 'k'
  if (isModK)
    return true
  return (
    event.key === '/'
    && !event.metaKey
    && !event.ctrlKey
    && !event.altKey
    && !isEditableShortcutTarget(event.target)
  )
}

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
  mountAfterlightChrome: Mount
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
  // Optional scheduler override for tests; in production list hydration is strictly intent-driven
  // (zero React/catalog network or hydrateRoot overhead on cold start until the visitor interacts).
  scheduleDeferredMount?: (task: () => void) => Cleanup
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
  mountAfterlightChrome: () => mountAfterlightChrome(),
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
    recomputeListEntry = false,
  }: {
    targetY: number
    expectedViewMode: CommissionViewMode
    expectedNavSeq: number
    recomputeListEntry?: boolean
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
      const resolvedTargetY = recomputeListEntry
        ? (resolveListEntryScrollY(window, document) || targetY)
        : targetY
      deps.restoreScrollPosition(window, { x: window.scrollX, y: resolvedTargetY })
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
    document.removeEventListener('pointerover', onEarlyInteraction, true)
    document.removeEventListener('pointerdown', onEarlyInteraction, true)
    document.removeEventListener('touchstart', onEarlyInteraction, true)
    document.removeEventListener('focusin', onEarlyInteraction, true)
    document.removeEventListener('click', onEarlyInteraction, true)
    document.removeEventListener('keydown', onEarlyKeyDown, true)
    window.removeEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, startDeferredLoad)
    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, startDeferredLoad)
    window.removeEventListener(ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT, startDeferredLoad)
    window.removeEventListener(HOME_LOCALE_SWITCHED_EVENT, startDeferredLoad)
    window.removeEventListener('popstate', startDeferredLoad)
    window.removeEventListener('hashchange', onEarlyHashChange)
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

  function startDeferredLoad() {
    if (disposed)
      return

    cancelDeferredMount?.()
    cancelDeferredMount = null
    detachEarlyTriggers()
    runListHydration('mount')
  }

  function onEarlyInteraction(event: Event) {
    if (!(event.target instanceof Element))
      return
    if (event.target.closest('[data-open-index="true"]'))
      return
    if (event.type === 'focusin' && event.target.closest('#index-dialog[data-opening="true"]'))
      return
    if (!event.target.closest(EARLY_DEFERRED_TRIGGER_SELECTOR))
      return
    if (event.type === 'click') {
      const inlineTrigger = event.target.closest<HTMLElement>(INLINE_HAMBURGER_TOGGLE_SELECTOR)
      if (inlineTrigger) {
        inlineTrigger.dataset.pendingOpen = 'true'
      }
    }
    startDeferredLoad()
  }

  function onEarlyKeyDown(event: KeyboardEvent) {
    if (isGlobalSearchShortcut(event)) {
      startDeferredLoad()
      return
    }
    if (event.target instanceof Element && !event.target.closest('[data-open-index="true"]') && event.target.closest(EARLY_DEFERRED_TRIGGER_SELECTOR)) {
      startDeferredLoad()
    }
  }

  function onEarlyHashChange() {
    const hash = window.location.hash
    if (!hash || getHashTarget(hash, document))
      return
    if (document.querySelector('[data-archived-sections-container="true"]')) {
      startDeferredLoad()
    }
  }

  try {
    cleanups.push(
      deps.mountAfterlightChrome(),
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
          recomputeListEntry: event.reason === 'view',
        })
      }
      else if (event.reason === 'view' || event.reason === 'popstate') {
        cancelPendingViewScroll()
      }
    })
    cleanups.push(unsubNavHead)

    document.addEventListener('pointerover', onEarlyInteraction, true)
    document.addEventListener('pointerdown', onEarlyInteraction, true)
    document.addEventListener('touchstart', onEarlyInteraction, { capture: true, passive: true })
    document.addEventListener('focusin', onEarlyInteraction, true)
    document.addEventListener('click', onEarlyInteraction, true)
    document.addEventListener('keydown', onEarlyKeyDown, true)
    window.addEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, startDeferredLoad)
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, startDeferredLoad)
    window.addEventListener(ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT, startDeferredLoad)
    window.addEventListener(HOME_LOCALE_SWITCHED_EVENT, startDeferredLoad)
    window.addEventListener('popstate', startDeferredLoad)
    window.addEventListener('hashchange', onEarlyHashChange)

    const initialLocation = parseHomeLocation(window.location.href)
    const listRoot = document.getElementById(COMMISSION_LIST_ROOT_ID)
    const preBoot = (window as Window & {
      __homePreBootQueue?: {
        searchOpen?: unknown
        archivedState?: 'open' | 'closed' | null
        archivedJump?: boolean
      }
    }).__homePreBootQueue
    const archivedPendingState = preBoot?.archivedState
      ?? document.documentElement.dataset.archivedPendingState
      ?? document.documentElement.dataset.archivedPendingIntent
    const hasPendingArchivedOpen = archivedPendingState === 'open'
      || Boolean(preBoot?.archivedJump && archivedPendingState !== 'closed')
      || (listRoot?.dataset.archivedPendingExpand === 'true' && archivedPendingState !== 'closed')
    const hasUnresolvedArchivedHash = Boolean(
      initialLocation.viewMode === 'character'
      && initialLocation.hash
      && !getHashTarget(initialLocation.hash, document)
      && document.querySelector('[data-archived-sections-container="true"]'),
    )
    const hasPendingPreHydrationIntent
      = initialLocation.query.trim().length > 0
        || Boolean(preBoot?.searchOpen)
        || Boolean(document.documentElement.dataset.searchPendingKeyword)
        || Boolean(document.documentElement.dataset.searchPendingOpen)
        || document.querySelector<HTMLElement>(INLINE_HAMBURGER_TOGGLE_SELECTOR)?.dataset.pendingOpen === 'true'
        || Boolean(document.querySelector<HTMLElement>(MOBILE_HAMBURGER_ROOT_SELECTOR)?.dataset.pendingOpenSource)
        || Boolean(document.querySelector('[data-commission-interest-key][data-pending-interest="true"]'))
        || Boolean(document.querySelector('[data-commission-view-panel="character"][data-archived-visibility="visible"]'))
        || hasPendingArchivedOpen
        || hasUnresolvedArchivedHash

    if (hasPendingPreHydrationIntent) {
      startDeferredLoad()
    }
    else if (deps.scheduleDeferredMount) {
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
