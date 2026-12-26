import type { HomeUiState, HomeUiStore } from './homeUiStoreCore'
import { useSyncExternalStore } from 'react'
import { homeUiStore } from './homeUiStoreCore'

export type { HomeUiState, HomeUiStore, HomeViewMode } from './homeUiStoreCore'

export {
  createHomeUiStore,
  getHomeUiState,
  homeUiStore,
  mountHomeUiStoreBridge,
  resetTransientHomeOverlays,
  setAgeGateOpen,
  setArchivedVisible,
  setFloatingSearchVisible,
  setHomeLocale,
  setHomeViewMode,
  setMobileMenuOpen,
  setSearchOpen,
  setSearchQuery,
  subscribeHomeUiState,
  toCommissionViewMode,
  toStoreViewMode,
} from './homeUiStoreCore'

export function useHomeUiState<T>(
  selector: (state: HomeUiState) => T,
  store: HomeUiStore = homeUiStore,
): T {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getSnapshot()),
    () => selector(store.getServerSnapshot()),
  )
}
