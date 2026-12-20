export const OPEN_COMMISSION_SEARCH_PANEL_EVENT = 'commission:open-search-panel'

export interface OpenCommissionSearchPanelDetail {
  mode?: 'auto' | 'anchored' | 'spotlight'
  focusInput?: boolean
  appendSpace?: boolean
  showSuggestions?: boolean
  toggle?: boolean
}

interface JumpToCommissionSearchOptions {
  topGap?: number
  focusDelayMs?: number
  focusMode?: 'deferred' | 'immediate' | 'none'
}

const DEFAULT_TOP_GAP = 24
const DESKTOP_PANEL_QUERY = '(min-width: 48rem)'

function isSearchColumnInTopViewport(searchSection: HTMLElement | null) {
  if (!searchSection)
    return false
  const rect = searchSection.getBoundingClientRect()
  return rect.height > 0 && rect.bottom > 48 && rect.top >= 0 && rect.top < window.innerHeight * 0.65
}

export function resolveSearchPanelMode(
  requestedMode: OpenCommissionSearchPanelDetail['mode'] = 'auto',
  searchSection: HTMLElement | null = document.getElementById('commission-search'),
): 'anchored' | 'spotlight' {
  if (requestedMode === 'anchored' || requestedMode === 'spotlight')
    return requestedMode
  if (!window.matchMedia?.(DESKTOP_PANEL_QUERY).matches)
    return 'anchored'
  return isSearchColumnInTopViewport(searchSection)
    ? 'anchored'
    : 'spotlight'
}

export function openCommissionSearchPanel(detail: OpenCommissionSearchPanelDetail = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined')
    return false
  if (document.documentElement.dataset.ageGateOpen === 'true')
    return false

  const event = new CustomEvent<OpenCommissionSearchPanelDetail>(
    OPEN_COMMISSION_SEARCH_PANEL_EVENT,
    { detail, cancelable: true },
  )
  window.dispatchEvent(event)
  return event.defaultPrevented
}

export function jumpToCommissionSearch({
  topGap = DEFAULT_TOP_GAP,
  focusMode = 'deferred',
}: JumpToCommissionSearchOptions = {}) {
  const searchSection = document.getElementById('commission-search')
  if (!searchSection)
    return

  if (focusMode !== 'none') {
    // Omit explicit focusInput so desktop auto-focuses while mobile/touch keeps the chip wall unobstructed.
    const handled = openCommissionSearchPanel({
      mode: 'auto',
    })
    if (handled)
      return

    const popover = document.getElementById('search-browse-popover')
    if (popover && typeof popover.showPopover === 'function') {
      const resolvedMode = resolveSearchPanelMode('auto', searchSection)
      if (resolvedMode === 'spotlight')
        popover.setAttribute('data-search-panel-mode', 'spotlight')
      else
        popover.removeAttribute('data-search-panel-mode')
      if (!popover.matches(':popover-open'))
        popover.showPopover()
      return
    }
  }

  const prefersReducedMotion = typeof window !== 'undefined'
    && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
  const targetTop = Math.max(0, window.scrollY + searchSection.getBoundingClientRect().top - topGap)
  window.scrollTo({
    top: targetTop,
    behavior: prefersReducedMotion
      ? 'auto'
      : 'smooth',
  })
}
