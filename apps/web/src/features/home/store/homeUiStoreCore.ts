import type { WebLocale } from '@config/locales'
import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import { DEFAULT_WEB_LOCALE, resolveWebLocaleFromPathname } from '@config/locales'

export type HomeViewMode = 'character' | 'date'

export interface HomeUiState {
  readonly locale: WebLocale
  readonly localeMessages: HomeLocaleMessages | null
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

const DEFAULT_HOME_UI_STATE: HomeUiState = Object.freeze({
  locale: DEFAULT_WEB_LOCALE,
  localeMessages: null,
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
  setLocale: (locale: WebLocale, localeMessages: HomeLocaleMessages | null) => void
  setViewMode: (viewMode: HomeViewMode) => void
  setArchivedVisible: (archivedVisible: boolean) => void
  setSearchQuery: (searchQuery: string) => void
  setSearchOpen: (searchOpen: boolean) => void
  setMobileMenuOpen: (mobileMenuOpen: boolean) => void
  setAgeGateOpen: (ageGateOpen: boolean) => void
  setFloatingSearchVisible: (floatingSearchVisible: boolean) => void
  resetTransientOverlays: () => void
  reset: () => void
}

export function createHomeUiStore(initial?: Partial<HomeUiState>): HomeUiStore {
  let state: HomeUiState = Object.freeze({
    ...DEFAULT_HOME_UI_STATE,
    ...initial,
  })
  const listeners = new Set<Listener>()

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
    setLocale: (locale, localeMessages) => patch({ locale, localeMessages }),
    setViewMode: viewMode => patch({ viewMode }),
    setArchivedVisible: archivedVisible => patch({ archivedVisible }),
    setSearchQuery: searchQuery => patch({ searchQuery }),
    setSearchOpen: searchOpen => patch({ searchOpen }),
    setMobileMenuOpen: mobileMenuOpen => patch({ mobileMenuOpen }),
    setAgeGateOpen: ageGateOpen => patch({ ageGateOpen }),
    setFloatingSearchVisible: floatingSearchVisible => patch({ floatingSearchVisible }),
    resetTransientOverlays: () => patch(TRANSIENT_OVERLAY_RESET),
    reset: () => {
      patch(DEFAULT_HOME_UI_STATE)
    },
  }
}

export const homeUiStore: HomeUiStore = createHomeUiStore()

export function getHomeUiState(): HomeUiState {
  return homeUiStore.getSnapshot()
}

export function subscribeHomeUiState(listener: Listener): Cleanup {
  return homeUiStore.subscribe(listener)
}

export function setHomeLocale(locale: WebLocale, localeMessages: HomeLocaleMessages | null): void {
  homeUiStore.setLocale(locale, localeMessages)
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
 * Keeps the browser-scoped `homeUiStore` synchronized with DOM/window events
 * and URL query state (`?view=timeline`, `?q=`, locale pathname).
 */
export function mountHomeUiStoreBridge({
  store = homeUiStore,
  win = window,
  doc = document,
}: HomeUiStoreBridgeOptions = {}): Cleanup {
  const syncFromAddressAndDom = () => {
    const params = new URLSearchParams(win.location.search)
    const locale = resolveWebLocaleFromPathname(win.location.pathname)
    const viewMode: HomeViewMode = params.get('view') === 'timeline'
      ? 'date'
      : 'character'
    const searchQuery = params.get('q') ?? ''
    const characterPanel = doc.querySelector<HTMLElement>('[data-commission-view-panel="character"]')
    const archivedVisible = characterPanel?.dataset.archivedVisibility === 'visible'
    const ageGateOpen = doc.documentElement.dataset.ageGateOpen === 'true'
      || doc.documentElement.dataset.ageGateInitial === 'open'

    store.patch({
      locale,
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

  syncFromAddressAndDom()

  win.addEventListener('popstate', syncViewModeFromAddress)
  win.addEventListener('commission-view-mode-change', syncViewModeFromAddress)
  win.addEventListener('home:archived-state-change', onArchivedStateChange)
  win.addEventListener('hamburger-menu-open-change', onHamburgerOpenChange)
  win.addEventListener('age-gate-state-change', onAgeGateStateChange)

  return () => {
    win.removeEventListener('popstate', syncViewModeFromAddress)
    win.removeEventListener('commission-view-mode-change', syncViewModeFromAddress)
    win.removeEventListener('home:archived-state-change', onArchivedStateChange)
    win.removeEventListener('hamburger-menu-open-change', onHamburgerOpenChange)
    win.removeEventListener('age-gate-state-change', onAgeGateStateChange)
  }
}
