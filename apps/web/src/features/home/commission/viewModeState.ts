import type { CommissionViewMode } from '@lib/navigation/homeLocation'
import type { NavigationCommitEvent } from '@lib/navigation/homeNavigationTransaction'
import { COMMISSION_VIEW_MODE_CHANGE_EVENT } from '@features/home/events'
import { homeUiStore, toStoreViewMode } from '@features/home/store/homeUiStoreCore'
import { buildHomeViewSwitchUrl, parseHomeLocation } from '@lib/navigation/homeLocation'
import {
  createHomeNavigationTransaction,
  getHomeNavigationTransaction,
} from '@lib/navigation/homeNavigationTransaction'

export type { CommissionViewMode }

export function readCommissionViewMode(win: Window = window): CommissionViewMode {
  return parseHomeLocation(win.location.href).viewMode
}

export function resolveCommissionViewModeFromElement(target: Element | null): CommissionViewMode | null {
  if (!target)
    return null

  const mode = target.getAttribute('data-view-mode')
  if (mode === 'character' || mode === 'timeline')
    return mode
  return null
}

export function replaceCommissionViewModeInAddress(win: Window, mode: CommissionViewMode) {
  const nextUrl = buildHomeViewSwitchUrl(win.location.href, mode)
  const currentUrl = `${win.location.pathname}${win.location.search}${win.location.hash}`

  if (nextUrl !== currentUrl) {
    win.history.replaceState(win.history.state, '', nextUrl)
  }
  homeUiStore.setViewMode(toStoreViewMode(mode))
  win.dispatchEvent(new Event(COMMISSION_VIEW_MODE_CHANGE_EVENT))
}

export function pushCommissionViewModeInAddress(
  win: Window,
  mode: CommissionViewMode,
): NavigationCommitEvent {
  const tx = typeof window !== 'undefined' && win === window
    ? getHomeNavigationTransaction()
    : createHomeNavigationTransaction({ win })
  const commit = tx.commitViewSwitch(mode)
  homeUiStore.setViewMode(toStoreViewMode(mode))
  win.dispatchEvent(new Event(COMMISSION_VIEW_MODE_CHANGE_EVENT))
  return commit
}

export function subscribeCommissionViewMode(
  onChange: (mode: CommissionViewMode) => void,
  win: Window = window,
): () => void {
  const notify = () => onChange(readCommissionViewMode(win))
  win.addEventListener('popstate', notify)
  win.addEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, notify)
  return () => {
    win.removeEventListener('popstate', notify)
    win.removeEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, notify)
  }
}
