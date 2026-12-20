export const OPEN_COMMISSION_SEARCH_PANEL_EVENT = 'commission:open-search-panel'

export interface OpenCommissionSearchPanelDetail {
  focusInput?: boolean
  focusCursor?: 'select' | 'end'
  showSuggestions?: boolean
  toggle?: boolean
}

interface JumpToCommissionSearchOptions {
  topGap?: number
  focusDelayMs?: number
  focusMode?: 'deferred' | 'immediate' | 'none'
}

const DEFAULT_TOP_GAP = 24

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
    const handled = openCommissionSearchPanel()
    if (handled)
      return

    const popover = document.getElementById('search-browse-popover')
    if (popover && typeof popover.showPopover === 'function') {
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
