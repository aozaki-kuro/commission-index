import type { ReactNode } from 'react'
import type {
  HomeSearchProjection,
  HomeUiInitialSnapshotInput,
  HomeUiState,
  HomeUiStore,
  HomeViewMode,
  ListHydrationStatus,
  SearchIndexStatus,
} from './homeUiStoreCore'
import { createContext, createElement, use, useRef, useSyncExternalStore } from 'react'
import { homeUiStore } from './homeUiStoreCore'

export type {
  HomeSearchProjection,
  HomeUiInitialSnapshotInput,
  HomeUiState,
  HomeUiStore,
  HomeViewMode,
  ListHydrationStatus,
  SearchIndexStatus,
}

export {
  clearSearchProjection,
  createHomeUiStore,
  createInitialHomeUiSnapshot,
  getHomeUiState,
  homeUiStore,
  mountHomeUiStoreBridge,
  resetTransientHomeOverlays,
  setAgeGateOpen,
  setArchivedVisible,
  setHomeLocale,
  setHomeUiServerSnapshot,
  setHomeViewMode,
  setListHydrationStatus,
  setMobileMenuOpen,
  setSearchIndexStatus,
  setSearchOpen,
  setSearchProjection,
  setSearchQuery,
  subscribeHomeUiState,
  toCommissionViewMode,
  toStoreViewMode,
} from './homeUiStoreCore'

const HomeUiStoreContext = createContext<HomeUiStore>(homeUiStore)
const HomeUiServerSnapshotContext = createContext<HomeUiState | null>(null)

const subscribeNoop = () => () => {}
const getHydratedClientSnapshot = () => true
const getHydratedServerSnapshot = () => false

export function useIsHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNoop,
    getHydratedClientSnapshot,
    getHydratedServerSnapshot,
  )
}

export interface HomeUiStoreProviderProps {
  store?: HomeUiStore
  initialSnapshot?: HomeUiState
  children?: ReactNode
}

/**
 * Provides a scoped `HomeUiStore` and/or route-specific immutable SSR snapshot
 * so concurrent SSR renders and `hydrateRoot` calls never rely on English/character defaults.
 */
export function HomeUiStoreProvider({
  store,
  initialSnapshot,
  children,
}: HomeUiStoreProviderProps): ReactNode {
  const parentStore = use(HomeUiStoreContext)
  const parentSnapshot = use(HomeUiServerSnapshotContext)
  const resolvedStore = store ?? parentStore
  const resolvedSnapshot = initialSnapshot ?? parentSnapshot

  return createElement(
    HomeUiStoreContext,
    { value: resolvedStore },
    createElement(
      HomeUiServerSnapshotContext,
      { value: resolvedSnapshot },
      children,
    ),
  )
}

export function useHomeUiStore(): HomeUiStore {
  return use(HomeUiStoreContext)
}

export function useHomeUiState<T>(
  selector: (state: HomeUiState) => T,
  store?: HomeUiStore,
  serverSnapshot?: HomeUiState,
): T {
  const contextStore = use(HomeUiStoreContext)
  const contextServerSnapshot = use(HomeUiServerSnapshotContext)
  const resolvedStore = store ?? contextStore
  const resolvedServerSnapshot = serverSnapshot ?? contextServerSnapshot

  return useSyncExternalStore(
    resolvedStore.subscribe,
    () => selector(resolvedStore.getSnapshot()),
    () => selector(resolvedServerSnapshot ?? resolvedStore.getServerSnapshot()),
  )
}

function shallowEqualRecord<T extends Record<string, unknown>>(a: T, b: T): boolean {
  const keys = Object.keys(a) as Array<keyof T>
  if (keys.length !== Object.keys(b).length)
    return false
  for (const key of keys) {
    if (!Object.is(a[key], b[key]))
      return false
  }
  return true
}

/**
 * Shallow-equal selective subscription over `HomeUiStore`, avoiding unnecessary React renders
 * when unrelated store keys (`searchOpen`, `mobileMenuOpen`, raw `searchQuery`, status flags) flip.
 */
export function useHomeUiSelector<T extends Record<string, unknown>>(
  selector: (state: HomeUiState) => T,
  store?: HomeUiStore,
  serverSnapshot?: HomeUiState,
): T {
  const contextStore = use(HomeUiStoreContext)
  const contextServerSnapshot = use(HomeUiServerSnapshotContext)
  const resolvedStore = store ?? contextStore
  const resolvedServerSnapshot = serverSnapshot ?? contextServerSnapshot
  const cachedClientRef = useRef<{ source: HomeUiState, selector: (state: HomeUiState) => T, slice: T } | null>(null)
  const cachedServerRef = useRef<{ source: HomeUiState, selector: (state: HomeUiState) => T, slice: T } | null>(null)

  const selectCached = (
    source: HomeUiState,
    cacheRef: { current: { source: HomeUiState, selector: (state: HomeUiState) => T, slice: T } | null },
  ): T => {
    const cached = cacheRef.current
    if (cached && cached.source === source && cached.selector === selector)
      return cached.slice
    const next = selector(source)
    if (cached && shallowEqualRecord(cached.slice, next)) {
      cacheRef.current = { source, selector, slice: cached.slice }
      return cached.slice
    }
    cacheRef.current = { source, selector, slice: next }
    return next
  }

  return useSyncExternalStore(
    resolvedStore.subscribe,
    () => selectCached(resolvedStore.getSnapshot(), cachedClientRef),
    () => selectCached(resolvedServerSnapshot ?? resolvedStore.getServerSnapshot(), cachedServerRef),
  )
}
