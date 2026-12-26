import { COMMISSION_VIEW_MODE_CHANGE_EVENT } from '@features/home/events'
import { homeUiStore, toStoreViewMode } from '@features/home/store/homeUiStoreCore'

export type CommissionViewMode = 'character' | 'timeline'

const VIEW_MODE_QUERY_PARAM = 'view'

function parseCommissionViewModeFromSearch(search: string): CommissionViewMode {
  return new URLSearchParams(search).get(VIEW_MODE_QUERY_PARAM) === 'timeline'
    ? 'timeline'
    : 'character'
}

export function readCommissionViewMode(win: Window = window): CommissionViewMode {
  return parseCommissionViewModeFromSearch(win.location.search)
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
  const url = new URL(win.location.href)
  if (mode === 'timeline') {
    url.searchParams.set('view', 'timeline')
  }
  else {
    url.searchParams.delete('view')
  }

  win.history.replaceState(win.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  homeUiStore.setViewMode(toStoreViewMode(mode))
  win.dispatchEvent(new Event(COMMISSION_VIEW_MODE_CHANGE_EVENT))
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
