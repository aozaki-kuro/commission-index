import type { ClientDirective } from 'astro'

export type HomeClientDirectiveTarget = 'search'

const OPEN_SEARCH_PANEL_EVENT = 'commission:open-search-panel'
const LOCALE_SWITCHED_EVENT = 'home:locale-switched'
const SEARCH_TRIGGER_SELECTOR = '[data-open-find="true"], [data-mobile-keyword-trigger="true"], [data-index-to-find="true"], [data-index-edit-find="true"]'

function hasInitialSearchIntent(): boolean {
  const preBoot = (window as Window & {
    __homePreBootQueue?: { searchOpen?: unknown }
  }).__homePreBootQueue
  if (preBoot?.searchOpen)
    return true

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

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element))
    return false
  return (
    (target instanceof HTMLElement && target.isContentEditable)
    || target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]') !== null
  )
}

/**
 * Custom Astro client directive (`client:home="search"`) that keeps frame-0 React hydration at
 * strictly zero on `scrollY === 0` (and stays unloaded when opening pure-SSR `Index`) and wakes
 * `SearchSpotlightIsland` only on explicit search intent (`Find`, `Cmd/Ctrl+K`, `/`, `?q=`, or locale switch).
 */
const homeClientDirective: ClientDirective = (load, _options, el) => {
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
    if (eventTarget instanceof Element && eventTarget.closest(SEARCH_TRIGGER_SELECTOR)) {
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
}

export default homeClientDirective
