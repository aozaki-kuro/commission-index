import {
  readCommissionViewMode,
  replaceCommissionViewModeInAddress,
  resolveCommissionViewModeFromElement,
} from '@features/home/commission/viewModeState'
import { COMMISSION_VIEW_MODE_CHANGE_EVENT } from '@features/home/events'
import { handleViewModeToggleClick } from '@features/home/nav/homeNavClick'
import { applyViewModeToggleClasses, MOBILE_VIEW_MODE_TAB_CLASSES } from '@features/home/nav/viewModeToggleClasses'

const TOGGLE_SELECTOR = MOBILE_VIEW_MODE_TAB_CLASSES.toggleSelector

function syncToggleButtonState(button: HTMLButtonElement, active: boolean) {
  if (button.getAttribute('role') === 'tab') {
    button.setAttribute('aria-selected', String(active))
    button.toggleAttribute('data-active', active)
    return
  }
  button.setAttribute('aria-pressed', String(active))
  applyViewModeToggleClasses(button, MOBILE_VIEW_MODE_TAB_CLASSES, active)
}

interface MountMobileViewModeTabsOptions {
  win?: Window
  doc?: Document
}

/**
 * Lightweight pre-hydration bridge for `[data-mobile-view-tabs="true"]`.
 * Handles taps that land before the `client:idle` React `MobileViewModeTabs` island hydrates
 * and yields immediately once `data-mobile-view-tabs-ready="true"` is set.
 */
export function mountMobileViewModeTabs({
  win = window,
  doc = document,
}: MountMobileViewModeTabsOptions = {}) {
  const root = doc.querySelector<HTMLElement>('[data-mobile-view-tabs="true"]')
  if (!root)
    return () => {}

  const syncByUrl = () => {
    if (root.dataset.mobileViewTabsReady === 'true')
      return
    const mode = readCommissionViewMode(win)
    const buttons = root.querySelectorAll<HTMLButtonElement>(TOGGLE_SELECTOR)
    buttons.forEach((button) => {
      const buttonMode = resolveCommissionViewModeFromElement(button)
      syncToggleButtonState(button, buttonMode === mode)
    })
  }

  const onClick = (event: MouseEvent) => {
    if (root.dataset.mobileViewTabsReady === 'true')
      return
    const target = event.target
    if (!(target instanceof Element))
      return

    const button = target.closest<HTMLButtonElement>(TOGGLE_SELECTOR)
    if (!button)
      return

    handleViewModeToggleClick(win, button, syncByUrl)
  }

  // Replay any tap recorded by the inline pre-hydration script before React hydrates.
  if (root.dataset.mobileViewTabsReady !== 'true') {
    const pending = root.dataset.pendingViewMode
    if (pending === 'character' || pending === 'timeline') {
      delete root.dataset.pendingViewMode
      if (pending !== readCommissionViewMode(win)) {
        replaceCommissionViewModeInAddress(win, pending)
      }
    }
  }

  root.addEventListener('click', onClick)
  win.addEventListener('popstate', syncByUrl)
  win.addEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, syncByUrl)
  syncByUrl()

  return () => {
    root.removeEventListener('click', onClick)
    win.removeEventListener('popstate', syncByUrl)
    win.removeEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, syncByUrl)
  }
}
