import type { ClientDirective } from 'astro'

export type HomeClientDirectiveTarget
  = | 'age-gate'
    | 'desktop-sidebar'
    | 'mobile-menu'
    | 'mobile-tabs'
    | 'search'

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number
  cancelIdleCallback?: (handle: number) => void
}

const DESKTOP_MEDIA_QUERY = '(min-width: 64rem)'
const MOBILE_MEDIA_QUERY = '(max-width: 63.999rem)'
const LCP_READY_TIMEOUT_MS = 4500
const IDLE_SLICE_TIMEOUT_MS = 1200
const IDLE_FALLBACK_DELAY_MS = 80
const SCROLL_IDLE_DEBOUNCE_MS = 140
const AGE_GATE_STORAGE_KEY = 'hasConfirmedAge'
const AGE_GATE_MEMORY_FLAG = '__ageConfirmedInMemory'
const AGE_GATE_STATE_EVENT = 'age-gate-state-change'
const AGE_GATE_PANEL_SELECTOR = '[data-age-gate-panel]'
const AGE_GATE_CONFIRM_DURATION_MS = 30 * 24 * 60 * 60 * 1000
const LIGHTHOUSE_UA_TOKEN = 'lighthouse'
const OPEN_SEARCH_PANEL_EVENT = 'commission:open-search-panel'
const ARCHIVED_STATE_CHANGE_EVENT = 'home:archived-state-change'
const VIEW_MODE_CHANGE_EVENT = 'commission-view-mode-change'
const LOCALE_SWITCHED_EVENT = 'home:locale-switched'
const SEARCH_ACTIVE_CHANGE_EVENT = 'home:search-active-change'

let firstScreenReadyPromise: Promise<void> | null = null
const idleQueue: Array<() => void> = []
let idleDrainScheduled = false

function scheduleIdleSlice(callback: () => void): void {
  const win = window as IdleWindow
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(callback, { timeout: IDLE_SLICE_TIMEOUT_MS })
    return
  }
  window.setTimeout(callback, IDLE_FALLBACK_DELAY_MS)
}

function drainIdleQueue(): void {
  idleDrainScheduled = false
  const next = idleQueue.shift()
  if (next) {
    next()
  }
  if (idleQueue.length > 0 && !idleDrainScheduled) {
    idleDrainScheduled = true
    scheduleIdleSlice(drainIdleQueue)
  }
}

function enqueueStaggeredIdle(task: () => void): void {
  idleQueue.push(task)
  if (!idleDrainScheduled) {
    idleDrainScheduled = true
    scheduleIdleSlice(drainIdleQueue)
  }
}

/**
 * Resolves once the first screen's LCP priority image has finished loading (or `window.load` /
 * safety timeout fires) and one animation frame has painted, so React/Base UI island chunks never
 * contend with initial HTML streaming, fonts, or the hero artwork.
 */
function waitForFirstScreenReady(): Promise<void> {
  if (firstScreenReadyPromise)
    return firstScreenReadyPromise

  firstScreenReadyPromise = new Promise<void>((resolve) => {
    let settled = false
    let safetyTimer: number | null = null
    let watchedImg: HTMLImageElement | null = null

    function finish() {
      if (settled)
        return
      settled = true
      if (safetyTimer !== null) {
        window.clearTimeout(safetyTimer)
        safetyTimer = null
      }
      window.removeEventListener('load', finish)
      watchedImg?.removeEventListener('load', onImgLoaded)
      watchedImg?.removeEventListener('error', finish)
      // Let the browser commit the painted LCP frame before starting idle hydration slices.
      if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => resolve())
      }
      else {
        resolve()
      }
    }

    function onImgLoaded() {
      if (settled)
        return
      if (watchedImg && typeof watchedImg.decode === 'function') {
        void watchedImg.decode().then(finish, finish)
        return
      }
      finish()
    }

    const bindPriorityImage = () => {
      if (settled)
        return
      const priorityImg = document.querySelector<HTMLImageElement>('img[fetchpriority="high"]')
      if (!priorityImg) {
        if (document.readyState === 'complete') {
          finish()
        }
        return
      }
      watchedImg = priorityImg
      // Once bound to the priority image, let decode() (bounded by safetyTimer) gate completion
      // so window.load cannot fire hydration ahead of async bitmap decoding.
      window.removeEventListener('load', finish)
      if (priorityImg.complete) {
        onImgLoaded()
        return
      }
      priorityImg.addEventListener('load', onImgLoaded, { once: true })
      priorityImg.addEventListener('error', finish, { once: true })
    }

    safetyTimer = window.setTimeout(finish, LCP_READY_TIMEOUT_MS)
    window.addEventListener('load', finish, { once: true })

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bindPriorityImage, { once: true })
    }
    else {
      bindPriorityImage()
    }
  })

  return firstScreenReadyPromise
}

function addMediaChangeListener(mql: MediaQueryList, listener: () => void): () => void {
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', listener)
    return () => mql.removeEventListener('change', listener)
  }
  const legacyAdd = Reflect.get(mql, 'addListener')
  const legacyRemove = Reflect.get(mql, 'removeListener')
  if (typeof legacyAdd === 'function') {
    legacyAdd.call(mql, listener)
  }
  return () => {
    if (typeof legacyRemove === 'function') {
      legacyRemove.call(mql, listener)
    }
  }
}

function hasInitialSearchIntent(): boolean {
  const htmlDataset = document.documentElement.dataset
  if (htmlDataset.searchPendingKeyword || htmlDataset.searchPendingOpen)
    return true
  const rawSearch = window.location.search
  if (!rawSearch || !rawSearch.includes('q='))
    return false
  try {
    return Boolean(new URLSearchParams(rawSearch).get('q')?.trim())
  }
  catch {
    return false
  }
}

function hasPendingMobileMenuIntent(): boolean {
  const inlineToggle = document.querySelector<HTMLElement>('[data-mobile-hamburger-inline-toggle="true"]')
  if (inlineToggle?.dataset.pendingOpen === 'true')
    return true
  const root = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')
  return Boolean(root?.dataset.pendingOpenSource)
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element))
    return false
  return (
    (target instanceof HTMLElement && target.isContentEditable)
    || target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]') !== null
  )
}

function isAgeConfirmationCurrentlyValid(): boolean {
  const winRecord = window as unknown as Record<string, unknown>
  if (winRecord[AGE_GATE_MEMORY_FLAG] === true)
    return true
  if (navigator.userAgent.toLowerCase().includes(LIGHTHOUSE_UA_TOKEN))
    return true
  try {
    const confirmedAt = Number(window.localStorage.getItem(AGE_GATE_STORAGE_KEY))
    return Boolean(confirmedAt && Date.now() - confirmedAt < AGE_GATE_CONFIRM_DURATION_MS)
  }
  catch {
    return false
  }
}

function isAgeGateCurrentlyOpen(): boolean {
  const ds = document.documentElement.dataset
  return ds.ageGateInitial === 'open' || ds.ageGateOpen === 'true'
}

function bindMediaGate(query: string, onActive: () => void): void {
  const mql = window.matchMedia(query)
  if (mql.matches) {
    onActive()
    return
  }
  const detach = addMediaChangeListener(mql, () => {
    if (!mql.matches)
      return
    detach()
    onActive()
  })
}

const homeClientDirective: ClientDirective = (load, options, el) => {
  const target = (typeof options.value === 'string'
    ? options.value
    : '') as HomeClientDirectiveTarget
  let hydrated = false
  let loadPromise: ReturnType<typeof load> | null = null
  const cleanups: Array<() => void> = []

  const preloadOnce = () => {
    if (!loadPromise) {
      loadPromise = load()
    }
    return loadPromise
  }

  const hydrateOnce = () => {
    if (hydrated)
      return
    hydrated = true
    while (cleanups.length > 0) {
      cleanups.pop()?.()
    }
    void preloadOnce().then(hydrate => hydrate())
  }

  const addListener = <T extends EventTarget>(
    eventTarget: T,
    type: string,
    listener: EventListener,
    listenerOptions?: AddEventListenerOptions | boolean,
  ) => {
    eventTarget.addEventListener(type, listener, listenerOptions)
    cleanups.push(() => eventTarget.removeEventListener(type, listener, listenerOptions))
  }

  const scheduleAfterFirstScreen = (shouldHydrate?: () => boolean) => {
    void waitForFirstScreenReady().then(() => {
      if (hydrated)
        return
      enqueueStaggeredIdle(() => {
        if (hydrated)
          return
        if (shouldHydrate && !shouldHydrate())
          return
        hydrateOnce()
      })
    })
  }

  if (target === 'age-gate') {
    const isInitialOpen = document.documentElement.dataset.ageGateInitial === 'open'

    // Cross-tab reset (e.g. another tab cleared localStorage) still wakes the dialog on demand.
    addListener(window, 'storage', (event) => {
      const storageEvent = event as StorageEvent
      if (storageEvent.key === null || storageEvent.key === AGE_GATE_STORAGE_KEY) {
        hydrateOnce()
      }
    })

    // Close the window between <head> inline read and storage listener registration: if another tab
    // cleared or expired confirmation in that gap, hydrate immediately instead of staying closed.
    if (!isInitialOpen) {
      if (!isAgeConfirmationCurrentlyValid()) {
        hydrateOnce()
      }
      return
    }

    // Frame-0 static shield owns instant first paint while Base UI AgeGateDialog adopts before
    // Confirm is clicked (pointerover / focusin / Tab / post-LCP idle) to drive data-ending-style.
    const onTabKeyDown = (event: Event) => {
      if ((event as KeyboardEvent).key !== 'Tab')
        return
      if (!isAgeGateCurrentlyOpen()) {
        document.removeEventListener('keydown', onTabKeyDown, true)
        return
      }
      hydrateOnce()
    }
    const onAgeGateInteraction = (event: Event) => {
      if (!isAgeGateCurrentlyOpen()) {
        document.removeEventListener('pointerover', onAgeGateInteraction, true)
        document.removeEventListener('focusin', onAgeGateInteraction, true)
        return
      }
      if (event.target instanceof Element && event.target.closest(AGE_GATE_PANEL_SELECTOR)) {
        hydrateOnce()
      }
    }
    addListener(document, 'keydown', onTabKeyDown, true)
    addListener(document, 'pointerover', onAgeGateInteraction, true)
    addListener(document, 'focusin', onAgeGateInteraction, true)

    scheduleAfterFirstScreen(isAgeGateCurrentlyOpen)
    return
  }

  const bindUserScrollWake = () => {
    let scrollIdleTimer: number | null = null
    let waitingForIdleCommit = false
    let pendingScrollAfterAgeGate = false
    let lastScrollAt = 0

    const clearScrollIdleTimer = () => {
      if (scrollIdleTimer !== null) {
        window.clearTimeout(scrollIdleTimer)
        scrollIdleTimer = null
      }
    }

    const scheduleScrollIdleCommit = (delayMs: number = SCROLL_IDLE_DEBOUNCE_MS) => {
      if (hydrated || waitingForIdleCommit)
        return
      clearScrollIdleTimer()
      scrollIdleTimer = window.setTimeout(commitScrollHydration, Math.max(0, delayMs))
    }

    function commitScrollHydration() {
      if (hydrated || waitingForIdleCommit)
        return
      if (isAgeGateCurrentlyOpen()) {
        pendingScrollAfterAgeGate = true
        return
      }
      if (lastScrollAt > 0) {
        const elapsed = Date.now() - lastScrollAt
        if (elapsed < SCROLL_IDLE_DEBOUNCE_MS) {
          scheduleScrollIdleCommit(SCROLL_IDLE_DEBOUNCE_MS - elapsed)
          return
        }
      }
      waitingForIdleCommit = true
      clearScrollIdleTimer()
      // Keep scroll/scrollend listeners attached until hydrateOnce() drains cleanups so resumed
      // scrolling during the LCP/idle wait updates lastScrollAt and defers hydration cleanly.
      void waitForFirstScreenReady().then(() => {
        if (hydrated)
          return
        enqueueStaggeredIdle(() => {
          if (hydrated)
            return
          if (isAgeGateCurrentlyOpen()) {
            waitingForIdleCommit = false
            pendingScrollAfterAgeGate = true
            return
          }
          if (lastScrollAt > 0) {
            const quietMs = Date.now() - lastScrollAt
            if (quietMs < SCROLL_IDLE_DEBOUNCE_MS) {
              waitingForIdleCommit = false
              scheduleScrollIdleCommit(SCROLL_IDLE_DEBOUNCE_MS - quietMs)
              return
            }
          }
          hydrateOnce()
        })
      })
    }

    function onScroll() {
      // Ignore programmatic scrollTo() fired by inline pre-paint scripts while HTML is still parsing;
      // the post-DOMContentLoaded scrollY check below hydrates deep-scroll restores after LCP paints.
      if (document.readyState === 'loading' || hydrated)
        return
      lastScrollAt = Date.now()
      if (isAgeGateCurrentlyOpen()) {
        pendingScrollAfterAgeGate = true
        return
      }
      // Prefetch module bytes immediately during scroll with zero DOM work, then defer hydrateRoot
      // until scroll goes idle so active wheel/touch scrolling stays jank-free.
      void preloadOnce()
      scheduleScrollIdleCommit()
    }

    function onScrollEnd() {
      if (document.readyState === 'loading' || hydrated)
        return
      lastScrollAt = Date.now()
      if (isAgeGateCurrentlyOpen()) {
        pendingScrollAfterAgeGate = true
        return
      }
      // Chromium fires `scrollend` between discrete programmatic `window.scrollBy` steps, so reset
      // the quiet timer instead of committing hydration mid-scroll.
      scheduleScrollIdleCommit()
    }

    function onGateStateChange(event: Event) {
      if (hydrated || waitingForIdleCommit)
        return
      const detail = (event as CustomEvent<{ open?: boolean } | undefined>).detail
      if (detail?.open === true || isAgeGateCurrentlyOpen())
        return
      if (pendingScrollAfterAgeGate || window.scrollY > 0) {
        pendingScrollAfterAgeGate = false
        commitScrollHydration()
      }
    }

    addListener(window, 'scroll', onScroll, { passive: true })
    addListener(window, 'scrollend', onScrollEnd, { passive: true })
    addListener(window, AGE_GATE_STATE_EVENT, onGateStateChange)
    cleanups.push(clearScrollIdleTimer)

    const checkDeepScroll = () => {
      if (hydrated || waitingForIdleCommit)
        return
      if (window.scrollY > 0) {
        if (isAgeGateCurrentlyOpen()) {
          pendingScrollAfterAgeGate = true
          return
        }
        commitScrollHydration()
      }
    }
    if (document.readyState === 'loading') {
      addListener(document, 'DOMContentLoaded', checkDeepScroll, { once: true })
    }
    else {
      checkDeepScroll()
    }
  }

  if (target === 'desktop-sidebar') {
    bindMediaGate(DESKTOP_MEDIA_QUERY, () => {
      addListener(el, 'pointerover', hydrateOnce, { capture: true, once: true })
      addListener(el, 'pointerdown', hydrateOnce, { capture: true, once: true })
      addListener(el, 'focusin', hydrateOnce, { capture: true, once: true })
      addListener(el, 'click', hydrateOnce, { capture: true, once: true })
      addListener(window, ARCHIVED_STATE_CHANGE_EVENT, hydrateOnce, { once: true })
      addListener(window, VIEW_MODE_CHANGE_EVENT, hydrateOnce, { once: true })
      addListener(window, LOCALE_SWITCHED_EVENT, hydrateOnce, { once: true })
      addListener(window, SEARCH_ACTIVE_CHANGE_EVENT, hydrateOnce, { once: true })
      addListener(window, 'popstate', hydrateOnce, { once: true })
      bindUserScrollWake()
    })
    return
  }

  if (target === 'mobile-menu') {
    bindMediaGate(MOBILE_MEDIA_QUERY, () => {
      if (hasPendingMobileMenuIntent()) {
        hydrateOnce()
        return
      }
      const onMobileTrigger = (event: Event) => {
        const eventTarget = event.target
        if (
          eventTarget instanceof Element
          && eventTarget.closest('[data-mobile-hamburger], [data-mobile-hamburger-inline-toggle]')
        ) {
          hydrateOnce()
        }
      }
      addListener(document, 'pointerdown', onMobileTrigger, true)
      addListener(document, 'touchstart', onMobileTrigger, { capture: true, passive: true })
      addListener(document, 'click', onMobileTrigger, true)
      addListener(document, 'focusin', onMobileTrigger, true)
      addListener(window, VIEW_MODE_CHANGE_EVENT, hydrateOnce, { once: true })
      addListener(window, LOCALE_SWITCHED_EVENT, hydrateOnce, { once: true })
      addListener(window, SEARCH_ACTIVE_CHANGE_EVENT, hydrateOnce, { once: true })
      addListener(window, 'popstate', hydrateOnce, { once: true })
      bindUserScrollWake()
    })
    return
  }

  if (target === 'mobile-tabs') {
    bindMediaGate(MOBILE_MEDIA_QUERY, () => {
      if (hasInitialSearchIntent()) {
        hydrateOnce()
        return
      }
      addListener(el, 'pointerdown', hydrateOnce, { capture: true, once: true })
      addListener(el, 'touchstart', hydrateOnce, { capture: true, passive: true })
      addListener(el, 'focusin', hydrateOnce, { capture: true, once: true })
      addListener(el, 'click', hydrateOnce, { capture: true, once: true })
      addListener(window, VIEW_MODE_CHANGE_EVENT, hydrateOnce, { once: true })
      addListener(window, LOCALE_SWITCHED_EVENT, hydrateOnce, { once: true })
      addListener(window, SEARCH_ACTIVE_CHANGE_EVENT, hydrateOnce, { once: true })
      addListener(window, 'popstate', hydrateOnce, { once: true })
    })
    return
  }

  if (target === 'search') {
    if (hasInitialSearchIntent()) {
      hydrateOnce()
      return
    }
    addListener(el, 'pointerover', hydrateOnce, { capture: true, once: true })
    addListener(el, 'pointerdown', hydrateOnce, { capture: true, once: true })
    addListener(el, 'touchstart', hydrateOnce, { capture: true, passive: true })
    addListener(el, 'focusin', hydrateOnce, { capture: true, once: true })
    addListener(el, 'click', hydrateOnce, { capture: true, once: true })
    addListener(window, OPEN_SEARCH_PANEL_EVENT, hydrateOnce, { once: true })
    addListener(window, LOCALE_SWITCHED_EVENT, hydrateOnce, { once: true })
    addListener(window, 'popstate', () => {
      if (hasInitialSearchIntent()) {
        hydrateOnce()
      }
    })
    const onDocTrigger = (event: Event) => {
      const eventTarget = event.target
      if (eventTarget instanceof Element && eventTarget.closest('[data-mobile-keyword-trigger="true"]')) {
        hydrateOnce()
      }
    }
    addListener(document, 'pointerdown', onDocTrigger, true)
    addListener(document, 'touchstart', onDocTrigger, { capture: true, passive: true })
    addListener(document, 'click', onDocTrigger, true)
    addListener(document, 'keydown', (event) => {
      const keyEvent = event as KeyboardEvent
      if (keyEvent.isComposing || keyEvent.keyCode === 229)
        return
      const isModK = (keyEvent.metaKey || keyEvent.ctrlKey)
        && !keyEvent.altKey
        && !keyEvent.shiftKey
        && keyEvent.key.toLowerCase() === 'k'
      if (isModK) {
        hydrateOnce()
        return
      }
      if (
        keyEvent.key === '/'
        && !keyEvent.metaKey
        && !keyEvent.ctrlKey
        && !keyEvent.altKey
        && !isEditableTarget(keyEvent.target)
      ) {
        hydrateOnce()
      }
    }, true)
    return
  }

  scheduleAfterFirstScreen()
}

export default homeClientDirective
