import {
  demoteLockedCommissionDom,
  promoteLockedCommissionDom,
} from '@features/home/commission/commissionImageKey'
import { COMMISSION_LIST_ROOT_ID, OPENING_PLATE_ROOT_ID } from '@features/home/listing/listingConstants'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import { trackRybbitEvent } from '@lib/analytics/track'
import {
  AGE_CONFIRMED_ATTR,
  AGE_CONFIRMED_INITIAL_ATTR,
  AGE_GATE_ATTR,
  AGE_GATE_BOUND_ATTR,
  AGE_GATE_CLOSING_ATTR,
  AGE_GATE_EARLY_CONFIRMED_ATTR,
  AGE_GATE_SHOWN_TRACKED_ATTR,
  AGE_GATE_STATE_EVENT,
  CONFIRMED_AGE_KEY,
  CONFIRMED_IN_MEMORY_FLAG,
  hasValidAgeConfirmation,
  readStoredAgeConfirmation,
  writeStoredAgeConfirmation,
} from './ageGate'

export { AGE_GATE_STATE_EVENT }

const AGE_CONFIRM_EVENT = 'age-confirm-changed'
const BAR_ANCHOR_SELECTOR = '[data-age-gate-bar-anchor="true"]'
const BAR_SELECTOR = '[data-age-gate-bar="true"]'
const DOCK_EXIT_DURATION_MS = 280
// Covers the 900ms CTA nudge ring and the 950ms reduced-motion static ring.
const NUDGE_DURATION_MS = 950

function checkIsConfirmed(win: Window): boolean {
  const memoryFlags = win as unknown as Record<string, unknown>
  return hasValidAgeConfirmation({
    userAgent: win.navigator.userAgent,
    storedValue: readStoredAgeConfirmation(() => win.localStorage),
    now: Date.now(),
    confirmedInMemory: memoryFlags[CONFIRMED_IN_MEMORY_FLAG] === true,
  })
}

function prefersReducedMotion(win: Window): boolean {
  return typeof win.matchMedia === 'function'
    && win.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Pure vanilla TS controller for the fixed bottom Afterlight AgeGate bar & frosted exhibition plates.
 * - Out-of-flow `position: fixed` bar guarantees structurally 0 CLS across confirm, cross-tab
 *   sync, and mid-page unlock with zero scroll compensation needed.
 * - Promotes/demotes both `#opening-plate` and `#--------Commissions--------` before React hydrates.
 * - Triggers a borderless rose wash (`::before`) and 1px -> 3px rose underline bloom (`::after`)
 *   on `[data-age-gate-confirm]` when a visitor clicks a locked plate (restarted via
 *   `getComputedStyle`, never calling `.focus()`).
 */
export function mountAgeGateController(
  win: Window = window,
  doc: Document = document,
): (() => void) | null {
  const barAnchor = doc.querySelector<HTMLElement>(BAR_ANCHOR_SELECTOR)
  if (!barAnchor)
    return null

  const bar = barAnchor.querySelector<HTMLElement>(BAR_SELECTOR)
  const confirmButton = barAnchor.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')
  if (!bar || !confirmButton)
    return null

  let exitTimerId: number | null = null
  let nudgeTimerId: number | null = null
  let lastPublishedOpen: boolean | null = null

  const clearExitTimer = () => {
    if (exitTimerId !== null) {
      win.clearTimeout(exitTimerId)
      exitTimerId = null
    }
  }

  const clearNudge = () => {
    if (nudgeTimerId !== null) {
      win.clearTimeout(nudgeTimerId)
      nudgeTimerId = null
    }
    delete bar.dataset.nudge
  }

  const syncPreHydrationCapsuleInert = (locked: boolean) => {
    const hamburger = doc.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')
    if (!hamburger || hamburger.dataset.mobileHamburgerIslandReady === 'true')
      return
    hamburger.querySelector<HTMLElement>('[data-mobile-floating-capsule="true"]')?.toggleAttribute('inert', locked)
  }

  const publishOpenState = (open: boolean) => {
    doc.documentElement.dataset.ageGateOpen = open ? 'true' : 'false'
    doc.documentElement.dataset[AGE_GATE_ATTR] = open ? 'locked' : 'open'
    homeUiStore.setAgeGateOpen(open)
    syncPreHydrationCapsuleInert(open)
    if (lastPublishedOpen === open)
      return
    lastPublishedOpen = open
    win.dispatchEvent(new CustomEvent(AGE_GATE_STATE_EVENT, {
      detail: { open },
    }))
  }

  const trackShownOnce = () => {
    if (doc.documentElement.dataset[AGE_GATE_SHOWN_TRACKED_ATTR] === 'true')
      return
    doc.documentElement.dataset[AGE_GATE_SHOWN_TRACKED_ATTR] = 'true'
    trackRybbitEvent(ANALYTICS_EVENTS.ageGate, { action: 'shown' })
  }

  const promoteUnhydratedPlates = () => {
    const listRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
    const listHydrated = listRoot?.dataset.commissionListHydrated === 'true'
    if (listHydrated)
      return
    const openingPlate = doc.getElementById(OPENING_PLATE_ROOT_ID)
    if (openingPlate) {
      // On first-time confirmation the HTML body is already parsed, so promoting the active
      // slot's in-DOM `<img>` synchronously with `fetchpriority="high"` & `loading="eager"`
      // starts the LCP fetch immediately without injecting a redundant post-parse `<link rel="preload">`.
      promoteLockedCommissionDom(openingPlate)
    }
    if (listRoot) {
      promoteLockedCommissionDom(listRoot)
    }
  }

  const demoteUnhydratedPlates = () => {
    const listRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
    const listHydrated = listRoot?.dataset.commissionListHydrated === 'true'
    if (listHydrated)
      return
    const lockedAlt = barAnchor.dataset.ageGateLockedAlt || 'Age-restricted preview'
    const openingPlate = doc.getElementById(OPENING_PLATE_ROOT_ID)
    if (openingPlate) {
      demoteLockedCommissionDom(openingPlate, lockedAlt)
    }
    if (listRoot) {
      demoteLockedCommissionDom(listRoot, lockedAlt)
    }
  }

  const applyConfirmedState = (options: { animateDockExit: boolean }) => {
    clearExitTimer()
    clearNudge()
    const html = doc.documentElement
    html.dataset[AGE_CONFIRMED_ATTR] = 'true'
    html.dataset.ageGateOpen = 'false'
    html.dataset[AGE_GATE_ATTR] = 'open'
    homeUiStore.setAgeGateOpen(false)

    promoteUnhydratedPlates()

    if (options.animateDockExit && !prefersReducedMotion(win)) {
      html.dataset[AGE_GATE_CLOSING_ATTR] = 'true'
      exitTimerId = win.setTimeout(() => {
        exitTimerId = null
        delete doc.documentElement.dataset[AGE_GATE_CLOSING_ATTR]
        publishOpenState(false)
      }, DOCK_EXIT_DURATION_MS)
      return
    }

    delete html.dataset[AGE_GATE_CLOSING_ATTR]
    publishOpenState(false)
  }

  const applyLockedState = () => {
    clearExitTimer()
    clearNudge()
    const html = doc.documentElement
    delete html.dataset[AGE_CONFIRMED_ATTR]
    delete html.dataset[AGE_CONFIRMED_INITIAL_ATTR]
    delete html.dataset[AGE_GATE_CLOSING_ATTR]
    html.dataset[AGE_GATE_ATTR] = 'locked'

    demoteUnhydratedPlates()

    trackShownOnce()
    publishOpenState(true)
  }

  const syncFromStorage = () => {
    if (checkIsConfirmed(win)) {
      if (doc.documentElement.dataset[AGE_GATE_CLOSING_ATTR] === 'true')
        return
      if (doc.documentElement.dataset[AGE_CONFIRMED_ATTR] !== 'true') {
        applyConfirmedState({ animateDockExit: false })
      }
      else {
        publishOpenState(false)
      }
    }
    else {
      applyLockedState()
    }
  }

  const onConfirm = () => {
    if (doc.documentElement.dataset[AGE_CONFIRMED_ATTR] === 'true')
      return
    trackShownOnce()
    trackRybbitEvent(ANALYTICS_EVENTS.ageGate, { action: 'confirmed' })
    const persisted = writeStoredAgeConfirmation(() => win.localStorage, String(Date.now()))
    if (!persisted) {
      const memoryFlags = win as unknown as Record<string, unknown>
      memoryFlags[CONFIRMED_IN_MEMORY_FLAG] = true
    }
    applyConfirmedState({ animateDockExit: true })
    win.dispatchEvent(new Event(AGE_CONFIRM_EVENT))
  }

  const scheduleNudgeClear = () => {
    if (nudgeTimerId !== null) {
      win.clearTimeout(nudgeTimerId)
    }
    nudgeTimerId = win.setTimeout(() => {
      nudgeTimerId = null
      delete bar.dataset.nudge
    }, NUDGE_DURATION_MS)
  }

  const onDocumentClick = (event: MouseEvent) => {
    const html = doc.documentElement
    if (
      html.dataset[AGE_CONFIRMED_ATTR] === 'true'
      || html.dataset[AGE_GATE_CLOSING_ATTR] === 'true'
      || html.dataset.searchPanelOpen === 'true'
      || html.dataset.mobileMenuOpen === 'true'
    ) {
      return
    }
    const target = event.target
    if (!(target instanceof Element) || !target.closest('[data-commission-veil="true"]')) {
      return
    }

    if (bar.dataset.nudge === 'true') {
      delete bar.dataset.nudge
      // Style-only flush (no layout) so Chromium/WebKit commit removal before restarting both
      // `afterlight-nudge` (`::before` wash) and `afterlight-nudge-line` (`::after` hairline).
      void win.getComputedStyle(confirmButton, '::before').animationName
      void win.getComputedStyle(confirmButton, '::after').animationName
    }
    bar.dataset.nudge = 'true'
    scheduleNudgeClear()
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== CONFIRMED_AGE_KEY)
      return
    syncFromStorage()
  }

  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) {
      syncFromStorage()
    }
  }

  const onConfirmEvent = () => {
    syncFromStorage()
  }

  // Initial sync closes any gap between `head-start` inline read and DOMContentLoaded,
  // and adopts any pre-boot early tap captured by `AgeGateScript.astro`'s inline listener
  // after re-verifying that confirmation was not revoked in another tab before boot.
  barAnchor.dataset[AGE_GATE_BOUND_ATTR] = 'true'
  if (doc.documentElement.dataset[AGE_GATE_EARLY_CONFIRMED_ATTR] === 'true') {
    delete doc.documentElement.dataset[AGE_GATE_EARLY_CONFIRMED_ATTR]
    if (checkIsConfirmed(win)) {
      trackShownOnce()
      trackRybbitEvent(ANALYTICS_EVENTS.ageGate, { action: 'confirmed' })
      const stillClosing = doc.documentElement.dataset[AGE_GATE_CLOSING_ATTR] === 'true'
      applyConfirmedState({ animateDockExit: stillClosing })
      win.dispatchEvent(new Event(AGE_CONFIRM_EVENT))
    }
    else {
      applyLockedState()
    }
  }
  else {
    syncFromStorage()
  }

  const unsubscribeOverlayStore = homeUiStore.subscribe(() => {
    const { searchOpen, mobileMenuOpen } = homeUiStore.getSnapshot()
    if (searchOpen || mobileMenuOpen) {
      clearNudge()
    }
  })

  confirmButton.addEventListener('click', onConfirm)
  doc.addEventListener('click', onDocumentClick)
  win.addEventListener('storage', onStorage)
  win.addEventListener('pageshow', onPageShow)
  win.addEventListener(AGE_CONFIRM_EVENT, onConfirmEvent)

  return () => {
    delete barAnchor.dataset[AGE_GATE_BOUND_ATTR]
    clearExitTimer()
    clearNudge()
    unsubscribeOverlayStore()
    confirmButton.removeEventListener('click', onConfirm)
    doc.removeEventListener('click', onDocumentClick)
    win.removeEventListener('storage', onStorage)
    win.removeEventListener('pageshow', onPageShow)
    win.removeEventListener(AGE_CONFIRM_EVENT, onConfirmEvent)
  }
}

export const mountAgeGatePreHydrationShield = mountAgeGateController
