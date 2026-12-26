import type { CommissionViewMode } from '@features/home/commission/viewModeState'

export type HomeViewMode = 'character' | 'date'

export interface HomeUiState {
  readonly viewMode: HomeViewMode
  readonly archivedVisible: boolean
  readonly searchQuery: string
  readonly searchOpen: boolean
  readonly mobileMenuOpen: boolean
  readonly ageGateOpen: boolean
  readonly floatingSearchVisible: boolean
}

type Listener = () => void
type Cleanup = () => void

type IdleWindow = Window & {
  cancelIdleCallback?: (handle: number) => void
}

const OVERLAY_INERT_SELECTOR
  = '[data-base-ui-inert], [data-age-gate-inert], #mobile-character-menu[inert], #search-browse-popover[inert]'

const DEFAULT_HOME_UI_STATE: HomeUiState = Object.freeze({
  viewMode: 'character',
  archivedVisible: false,
  searchQuery: '',
  searchOpen: false,
  mobileMenuOpen: false,
  ageGateOpen: false,
  floatingSearchVisible: false,
})

const TRANSIENT_OVERLAY_RESET: Pick<HomeUiState, 'searchOpen' | 'mobileMenuOpen' | 'ageGateOpen'> = {
  searchOpen: false,
  mobileMenuOpen: false,
  ageGateOpen: false,
}

export function toStoreViewMode(mode: CommissionViewMode): HomeViewMode {
  return mode === 'timeline'
    ? 'date'
    : 'character'
}

export function toCommissionViewMode(mode: HomeViewMode): CommissionViewMode {
  return mode === 'date'
    ? 'timeline'
    : 'character'
}

function hasStateDiff(current: HomeUiState, partial: Partial<HomeUiState>): boolean {
  for (const key of Object.keys(partial) as Array<keyof HomeUiState>) {
    if (partial[key] !== undefined && !Object.is(current[key], partial[key])) {
      return true
    }
  }
  return false
}

export interface HomeUiStore {
  getSnapshot: () => HomeUiState
  getServerSnapshot: () => HomeUiState
  subscribe: (listener: Listener) => Cleanup
  patch: (partial: Partial<HomeUiState>) => void
  setViewMode: (viewMode: HomeViewMode) => void
  setArchivedVisible: (archivedVisible: boolean) => void
  setSearchQuery: (searchQuery: string) => void
  setSearchOpen: (searchOpen: boolean) => void
  setMobileMenuOpen: (mobileMenuOpen: boolean) => void
  setAgeGateOpen: (ageGateOpen: boolean) => void
  setFloatingSearchVisible: (floatingSearchVisible: boolean) => void
  resetTransientOverlays: () => void
  reset: () => void
  registerSwapCleanup: (cleanup: Cleanup) => Cleanup
  trackTimeout: (handle: number, win?: Window) => Cleanup
  trackIdleCallback: (handle: number, win?: Window) => Cleanup
  trackAnimation: (animation: Animation) => Cleanup
  teardownForSwap: (doc?: Document, win?: Window) => void
}

export function createHomeUiStore(initial?: Partial<HomeUiState>): HomeUiStore {
  let state: HomeUiState = Object.freeze({
    ...DEFAULT_HOME_UI_STATE,
    ...initial,
  })
  const listeners = new Set<Listener>()
  const swapCleanups = new Set<Cleanup>()

  const notify = () => {
    for (const listener of [...listeners]) {
      listener()
    }
  }

  const patch = (partial: Partial<HomeUiState>) => {
    if (!hasStateDiff(state, partial))
      return
    state = Object.freeze({
      ...state,
      ...partial,
    })
    notify()
  }

  const registerSwapCleanup = (cleanup: Cleanup): Cleanup => {
    swapCleanups.add(cleanup)
    return () => {
      swapCleanups.delete(cleanup)
    }
  }

  const trackTimeout = (handle: number, win?: Window): Cleanup => {
    const resolvedWin = win ?? (typeof window !== 'undefined'
      ? window
      : null)
    let active = true
    const clear = () => {
      if (!active)
        return
      active = false
      resolvedWin?.clearTimeout(handle)
    }
    const unregister = registerSwapCleanup(clear)
    return () => {
      active = false
      unregister()
    }
  }

  const trackIdleCallback = (handle: number, win?: Window): Cleanup => {
    const resolvedWin = (win ?? (typeof window !== 'undefined'
      ? window
      : null)) as IdleWindow | null
    let active = true
    const cancel = () => {
      if (!active)
        return
      active = false
      resolvedWin?.cancelIdleCallback?.(handle)
    }
    const unregister = registerSwapCleanup(cancel)
    return () => {
      active = false
      unregister()
    }
  }

  const trackAnimation = (animation: Animation): Cleanup => {
    let active = true
    const cancel = () => {
      if (!active)
        return
      active = false
      try {
        animation.cancel()
      }
      catch {
        // Ignore already-cancelled animations in jsdom/browsers.
      }
    }
    const unregister = registerSwapCleanup(cancel)
    return () => {
      active = false
      unregister()
    }
  }

  const teardownForSwap = (doc?: Document) => {
    const resolvedDoc = doc ?? (typeof document !== 'undefined'
      ? document
      : null)

    // 1. Reset transient overlay open states synchronously so Base UI portals close before swap.
    patch(TRANSIENT_OVERLAY_RESET)

    // 2. Run and clear all registered swap cleanups (timers, rAFs, WAAPI animations, rICs, portals).
    const cleanups = [...swapCleanups]
    swapCleanups.clear()
    for (const cleanup of cleanups) {
      try {
        cleanup()
      }
      catch {
        // One failing cleanup must not prevent scroll-lock/inert release.
      }
    }

    if (!resolvedDoc)
      return

    // 3. Release <html> / <body> scroll locks and transient age-gate attributes.
    const html = resolvedDoc.documentElement
    html.classList.remove('overflow-hidden', 'touch-none')
    html.style.removeProperty('overflow')
    resolvedDoc.body?.style.removeProperty('overflow')
    delete html.dataset.ageGateOpen
    delete html.dataset.ageGateInitial

    // 4. Clear inert attributes owned by overlays/portals before Astro swaps the document,
    // without touching unrelated inert elements outside overlay ownership.
    for (const element of resolvedDoc.querySelectorAll<HTMLElement>(OVERLAY_INERT_SELECTOR)) {
      element.removeAttribute('inert')
      delete element.dataset.ageGateInert
    }
  }

  return {
    getSnapshot: () => state,
    getServerSnapshot: () => DEFAULT_HOME_UI_STATE,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    patch,
    setViewMode: viewMode => patch({ viewMode }),
    setArchivedVisible: archivedVisible => patch({ archivedVisible }),
    setSearchQuery: searchQuery => patch({ searchQuery }),
    setSearchOpen: searchOpen => patch({ searchOpen }),
    setMobileMenuOpen: mobileMenuOpen => patch({ mobileMenuOpen }),
    setAgeGateOpen: ageGateOpen => patch({ ageGateOpen }),
    setFloatingSearchVisible: floatingSearchVisible => patch({ floatingSearchVisible }),
    resetTransientOverlays: () => patch(TRANSIENT_OVERLAY_RESET),
    reset: () => {
      swapCleanups.clear()
      patch(DEFAULT_HOME_UI_STATE)
    },
    registerSwapCleanup,
    trackTimeout,
    trackIdleCallback,
    trackAnimation,
    teardownForSwap,
  }
}

export const homeUiStore: HomeUiStore = createHomeUiStore()

export function getHomeUiState(): HomeUiState {
  return homeUiStore.getSnapshot()
}

export function subscribeHomeUiState(listener: Listener): Cleanup {
  return homeUiStore.subscribe(listener)
}

export function setHomeViewMode(mode: HomeViewMode): void {
  homeUiStore.setViewMode(mode)
}

export function setArchivedVisible(visible: boolean): void {
  homeUiStore.setArchivedVisible(visible)
}

export function setSearchQuery(query: string): void {
  homeUiStore.setSearchQuery(query)
}

export function setSearchOpen(open: boolean): void {
  homeUiStore.setSearchOpen(open)
}

export function setMobileMenuOpen(open: boolean): void {
  homeUiStore.setMobileMenuOpen(open)
}

export function setAgeGateOpen(open: boolean): void {
  homeUiStore.setAgeGateOpen(open)
}

export function setFloatingSearchVisible(visible: boolean): void {
  homeUiStore.setFloatingSearchVisible(visible)
}

export function resetTransientHomeOverlays(): void {
  homeUiStore.resetTransientOverlays()
}

interface HomeUiStoreBridgeOptions {
  store?: HomeUiStore
  win?: Window
  doc?: Document
}

/**
 * Keeps the browser-scoped `homeUiStore` synchronized with legacy Phase 3 DOM/window events,
 * URL query state (`?view=timeline`, `?q=`), and Astro `<ClientRouter />` `astro:before-swap` teardown.
 */
export function mountHomeUiStoreBridge({
  store = homeUiStore,
  win = window,
  doc = document,
}: HomeUiStoreBridgeOptions = {}): Cleanup {
  const syncFromAddressAndDom = () => {
    const params = new URLSearchParams(win.location.search)
    const viewMode: HomeViewMode = params.get('view') === 'timeline'
      ? 'date'
      : 'character'
    const searchQuery = params.get('q') ?? ''
    const characterPanel = doc.querySelector<HTMLElement>('[data-commission-view-panel="character"]')
    const archivedVisible = characterPanel?.dataset.archivedVisibility === 'visible'
    const ageGateOpen = doc.documentElement.dataset.ageGateOpen === 'true'
      || doc.documentElement.dataset.ageGateInitial === 'open'

    store.patch({
      viewMode,
      archivedVisible,
      searchQuery,
      ageGateOpen,
    })
  }

  const syncViewModeFromAddress = () => {
    const viewMode: HomeViewMode = new URLSearchParams(win.location.search).get('view') === 'timeline'
      ? 'date'
      : 'character'
    store.setViewMode(viewMode)
  }

  const onArchivedStateChange = (event: Event) => {
    const detail = (event as CustomEvent<{ visibility?: string }>).detail
    if (detail?.visibility === 'visible' || detail?.visibility === 'hidden') {
      store.setArchivedVisible(detail.visibility === 'visible')
    }
  }

  const onHamburgerOpenChange = (event: Event) => {
    const detail = (event as CustomEvent<{ open?: boolean }>).detail
    if (typeof detail?.open === 'boolean') {
      store.setMobileMenuOpen(detail.open)
    }
  }

  const onAgeGateStateChange = (event: Event) => {
    const detail = (event as CustomEvent<{ open?: boolean }>).detail
    if (typeof detail?.open === 'boolean') {
      store.setAgeGateOpen(detail.open)
    }
  }

  const onBeforeSwap = () => {
    store.teardownForSwap(doc, win)
  }

  syncFromAddressAndDom()

  win.addEventListener('popstate', syncViewModeFromAddress)
  win.addEventListener('commission-view-mode-change', syncViewModeFromAddress)
  win.addEventListener('home:archived-state-change', onArchivedStateChange)
  win.addEventListener('hamburger-menu-open-change', onHamburgerOpenChange)
  win.addEventListener('age-gate-state-change', onAgeGateStateChange)
  doc.addEventListener('astro:before-swap', onBeforeSwap)

  return () => {
    win.removeEventListener('popstate', syncViewModeFromAddress)
    win.removeEventListener('commission-view-mode-change', syncViewModeFromAddress)
    win.removeEventListener('home:archived-state-change', onArchivedStateChange)
    win.removeEventListener('hamburger-menu-open-change', onHamburgerOpenChange)
    win.removeEventListener('age-gate-state-change', onAgeGateStateChange)
    doc.removeEventListener('astro:before-swap', onBeforeSwap)
    // Explicitly tear down on cleanup too: `bindSoftNavMount` registers its own `astro:before-swap`
    // listener before `astro:page-load` mounts this bridge, so removing `onBeforeSwap` above would
    // otherwise prevent teardown from firing during `<ClientRouter />` soft navigation.
    store.teardownForSwap(doc, win)
  }
}
