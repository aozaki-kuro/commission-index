import type { WebLocale } from '@config/locales'
import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import { DEFAULT_WEB_LOCALE, resolveWebLocaleFromPathname } from '@config/locales'
import { HOME_SEARCH_ACTIVE_CHANGE_EVENT } from '@features/home/events'
import { COMMISSION_LIST_ROOT_ID } from '@features/home/listing/listingConstants'
import { parseHomeLocation } from '@lib/navigation/homeLocation'

export type HomeViewMode = 'character' | 'date'
export type SearchIndexStatus = 'idle' | 'loading' | 'ready' | 'error'
export type ListHydrationStatus = 'idle' | 'loading' | 'ready' | 'failed'

export interface HomeSearchProjection {
  readonly matchedPublicIds: ReadonlySet<string> | null
  readonly visibleSectionIds: ReadonlySet<string> | null
  readonly hasActiveSearch: boolean
  readonly hiddenArchivedMatchedCount: number
}

export interface HomeUiState extends HomeSearchProjection {
  readonly locale: WebLocale
  readonly localeMessages: HomeLocaleMessages | null
  readonly viewMode: HomeViewMode
  readonly archivedVisible: boolean
  readonly searchQuery: string
  readonly searchOpen: boolean
  readonly mobileMenuOpen: boolean
  readonly ageGateOpen: boolean
  readonly searchIndexStatus: SearchIndexStatus
  readonly listHydrationStatus: ListHydrationStatus
}

export type HomeUiInitialSnapshotInput = Partial<HomeUiState>

type Listener = () => void
type Cleanup = () => void

const EMPTY_SEARCH_PROJECTION: HomeSearchProjection = Object.freeze({
  matchedPublicIds: null,
  visibleSectionIds: null,
  hasActiveSearch: false,
  hiddenArchivedMatchedCount: 0,
})

const DEFAULT_HOME_UI_STATE: HomeUiState = Object.freeze({
  locale: DEFAULT_WEB_LOCALE,
  localeMessages: null,
  viewMode: 'character',
  archivedVisible: false,
  searchQuery: '',
  searchOpen: false,
  mobileMenuOpen: false,
  ageGateOpen: false,
  ...EMPTY_SEARCH_PROJECTION,
  searchIndexStatus: 'idle',
  listHydrationStatus: 'idle',
})

const TRANSIENT_OVERLAY_RESET: Pick<HomeUiState, 'searchOpen' | 'mobileMenuOpen' | 'ageGateOpen'> = {
  searchOpen: false,
  mobileMenuOpen: false,
  ageGateOpen: false,
}

export function createInitialHomeUiSnapshot(initial?: HomeUiInitialSnapshotInput): HomeUiState {
  if (!initial)
    return DEFAULT_HOME_UI_STATE

  return Object.freeze({
    ...DEFAULT_HOME_UI_STATE,
    ...initial,
  })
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

function areReadonlySetsEqual(
  left: ReadonlySet<string> | null,
  right: ReadonlySet<string> | null,
): boolean {
  if (left === right)
    return true
  if (!left || !right || left.size !== right.size)
    return false
  for (const value of left) {
    if (!right.has(value))
      return false
  }
  return true
}

function mergeStatePatch(current: HomeUiState, partial: Partial<HomeUiState>): HomeUiState | null {
  let changed = false
  const normalizedPartial: Partial<Record<keyof HomeUiState, unknown>> = {}

  for (const key of Object.keys(partial) as Array<keyof HomeUiState>) {
    const incoming = partial[key]
    if (incoming === undefined)
      continue

    if (key === 'matchedPublicIds' || key === 'visibleSectionIds') {
      const currentSet = current[key]
      const incomingSet = incoming as ReadonlySet<string> | null
      if (!areReadonlySetsEqual(currentSet, incomingSet)) {
        normalizedPartial[key] = incomingSet
        changed = true
      }
      continue
    }

    if (!Object.is(current[key], incoming)) {
      normalizedPartial[key] = incoming
      changed = true
    }
  }

  if (!changed)
    return null

  return Object.freeze({
    ...current,
    ...(normalizedPartial as Partial<HomeUiState>),
  })
}

function resolveViewModeFromLocation(location: Pick<Location, 'pathname' | 'search'>): HomeViewMode {
  return toStoreViewMode(parseHomeLocation(`${location.pathname}${location.search}`).viewMode)
}

export interface HomeUiStore {
  getSnapshot: () => HomeUiState
  getServerSnapshot: () => HomeUiState
  setServerSnapshot: (snapshot: HomeUiState | HomeUiInitialSnapshotInput) => HomeUiState
  subscribe: (listener: Listener) => Cleanup
  patch: (partial: Partial<HomeUiState>) => void
  setLocale: (locale: WebLocale, localeMessages: HomeLocaleMessages | null) => void
  setViewMode: (viewMode: HomeViewMode) => void
  setArchivedVisible: (archivedVisible: boolean) => void
  setSearchQuery: (searchQuery: string) => void
  setSearchOpen: (searchOpen: boolean) => void
  setMobileMenuOpen: (mobileMenuOpen: boolean) => void
  setAgeGateOpen: (ageGateOpen: boolean) => void
  setSearchProjection: (projection: HomeSearchProjection) => void
  clearSearchProjection: () => void
  setSearchIndexStatus: (searchIndexStatus: SearchIndexStatus) => void
  setListHydrationStatus: (listHydrationStatus: ListHydrationStatus) => void
  resetTransientOverlays: () => void
  reset: () => void
}

export function createHomeUiStore(initial?: HomeUiInitialSnapshotInput): HomeUiStore {
  const initialSnapshot = createInitialHomeUiSnapshot(initial)
  let state: HomeUiState = initialSnapshot
  let serverSnapshot: HomeUiState = initialSnapshot
  const listeners = new Set<Listener>()

  const notify = () => {
    for (const listener of [...listeners]) {
      listener()
    }
  }

  const patch = (partial: Partial<HomeUiState>) => {
    const nextState = mergeStatePatch(state, partial)
    if (!nextState)
      return
    state = nextState
    notify()
  }

  return {
    getSnapshot: () => state,
    getServerSnapshot: () => serverSnapshot,
    setServerSnapshot: (snapshot) => {
      const next = createInitialHomeUiSnapshot(snapshot)
      serverSnapshot = next
      return next
    },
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
    setSearchProjection: projection => patch(projection),
    clearSearchProjection: () => patch(EMPTY_SEARCH_PROJECTION),
    setSearchIndexStatus: searchIndexStatus => patch({ searchIndexStatus }),
    setListHydrationStatus: listHydrationStatus => patch({ listHydrationStatus }),
    resetTransientOverlays: () => patch(TRANSIENT_OVERLAY_RESET),
    reset: () => {
      serverSnapshot = initialSnapshot
      patch(initialSnapshot)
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

export function setHomeUiServerSnapshot(snapshot: HomeUiState | HomeUiInitialSnapshotInput): HomeUiState {
  return homeUiStore.setServerSnapshot(snapshot)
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

export function setSearchProjection(projection: HomeSearchProjection): void {
  homeUiStore.setSearchProjection(projection)
}

export function clearSearchProjection(): void {
  homeUiStore.clearSearchProjection()
}

export function setSearchIndexStatus(status: SearchIndexStatus): void {
  homeUiStore.setSearchIndexStatus(status)
}

export function setListHydrationStatus(status: ListHydrationStatus): void {
  homeUiStore.setListHydrationStatus(status)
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
 * and URL state (canonical `/timeline/` routes, legacy `?view=timeline`, `?q=`, locale pathname).
 */
export function mountHomeUiStoreBridge({
  store = homeUiStore,
  win = window,
  doc = document,
}: HomeUiStoreBridgeOptions = {}): Cleanup {
  const syncFromAddressAndDom = () => {
    const params = new URLSearchParams(win.location.search)
    const locale = resolveWebLocaleFromPathname(win.location.pathname)
    const viewMode = resolveViewModeFromLocation(win.location)
    const searchQuery = params.get('q') ?? ''
    const characterPanel = doc.querySelector<HTMLElement>('[data-commission-view-panel="character"]')
    const archivedVisible = characterPanel?.dataset.archivedVisibility === 'visible'
    const ageGateOpen = doc.documentElement.dataset.ageGateOpen === 'true'
      || doc.documentElement.dataset.ageGateInitial === 'open'
    const listingRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
    const hydratedAttr = listingRoot?.dataset.commissionListHydrated
    const listHydrationStatus: ListHydrationStatus | undefined = hydratedAttr === 'true'
      ? 'ready'
      : hydratedAttr === 'failed'
        ? 'failed'
        : undefined

    store.patch({
      locale,
      viewMode,
      archivedVisible,
      searchQuery,
      ageGateOpen,
      ...(listHydrationStatus !== undefined
        ? { listHydrationStatus }
        : {}),
    })
  }

  const syncViewModeFromAddress = () => {
    store.setViewMode(resolveViewModeFromLocation(win.location))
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

  let lastHasActiveSearch = store.getSnapshot().hasActiveSearch
  const unsubscribeStore = store.subscribe(() => {
    const nextHasActiveSearch = store.getSnapshot().hasActiveSearch
    if (nextHasActiveSearch === lastHasActiveSearch)
      return
    lastHasActiveSearch = nextHasActiveSearch
    if (nextHasActiveSearch) {
      win.dispatchEvent(new CustomEvent(HOME_SEARCH_ACTIVE_CHANGE_EVENT, {
        detail: { active: true },
      }))
    }
  })

  win.addEventListener('popstate', syncViewModeFromAddress)
  win.addEventListener('commission-view-mode-change', syncViewModeFromAddress)
  win.addEventListener('home:archived-state-change', onArchivedStateChange)
  win.addEventListener('hamburger-menu-open-change', onHamburgerOpenChange)
  win.addEventListener('age-gate-state-change', onAgeGateStateChange)

  return () => {
    unsubscribeStore()
    win.removeEventListener('popstate', syncViewModeFromAddress)
    win.removeEventListener('commission-view-mode-change', syncViewModeFromAddress)
    win.removeEventListener('home:archived-state-change', onArchivedStateChange)
    win.removeEventListener('hamburger-menu-open-change', onHamburgerOpenChange)
    win.removeEventListener('age-gate-state-change', onAgeGateStateChange)
  }
}
