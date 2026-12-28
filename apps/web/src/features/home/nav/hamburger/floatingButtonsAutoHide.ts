import { HAMBURGER_MENU_MOUNTED_CHANGE_EVENT, HAMBURGER_MENU_OPEN_CHANGE_EVENT } from '@features/home/events'
import { AGE_GATE_STATE_EVENT } from '@features/home/warning/ageGate'

const HAMBURGER_SELECTOR = '[data-mobile-hamburger="true"]'
const SEARCH_BROWSE_TRIGGER_SELECTOR = '#search-browse-trigger'
const SEARCH_SECTION_SELECTOR = '#commission-search'
const HIDDEN_ATTRIBUTE = 'data-floating-hidden'
const SEARCH_VISIBLE_ATTRIBUTE = 'data-floating-search-visible'
const DESKTOP_MEDIA_QUERY = '(min-width: 64rem)'

// Cumulative travel in one direction before the state flips; absorbs touch jitter.
const DIRECTION_THRESHOLD_PX = 8
const ALWAYS_SHOWN_TOP_PX = 16
const BOTTOM_TOLERANCE_PX = 1

// Prevent duplicate listener attachment when both the hydrated mobile island and deferred mounts invoke this helper.
const mountedRoots = new WeakSet<HTMLElement>()

interface MountFloatingButtonsAutoHideOptions {
  win?: Window
  doc?: Document
  onSearchVisibleChange?: (visible: boolean) => void
}

export function mountFloatingButtonsAutoHide({
  win = window,
  doc = document,
  onSearchVisibleChange,
}: MountFloatingButtonsAutoHideOptions = {}) {
  const hamburger = doc.querySelector<HTMLElement>(HAMBURGER_SELECTOR)
  const primaryAnchor = doc.querySelector<HTMLElement>(SEARCH_BROWSE_TRIGGER_SELECTOR)
  const fallbackAnchor = doc.querySelector<HTMLElement>(SEARCH_SECTION_SELECTOR)
  const topControlAnchor = primaryAnchor ?? fallbackAnchor
  if (!hamburger || mountedRoots.has(hamburger))
    return () => {}

  mountedRoots.add(hamburger)

  const desktopMedia = typeof win.matchMedia === 'function'
    ? win.matchMedia(DESKTOP_MEDIA_QUERY)
    : null
  const isDesktop = () => desktopMedia?.matches ?? false

  let lastY = win.scrollY
  let travel = 0
  let rafId: number | null = null
  let observer: IntersectionObserver | null = null
  let active = false

  const isHamburgerActive = () =>
    hamburger.dataset.mobileHamburgerMounted === 'true'
    || hamburger.dataset.mobileHamburgerOpen === 'true'

  const isHamburgerOpen = () =>
    hamburger.dataset.mobileHamburgerOpen === 'true'

  const hasRootKeyboardFocus = (focusTarget: EventTarget | null = doc.activeElement) => {
    if (!(focusTarget instanceof Element))
      return false
    return hamburger.contains(focusTarget) && focusTarget.matches(':focus-visible')
  }

  // Keep the floating capsule hidden until the top search/tags row has scrolled past the top edge of the viewport;
  // checking bottom > 0 also prevents a flash on short phones where the tag row starts just below the initial fold.
  // When an active search swaps out #search-browse-trigger for #search-active-bar, fall back to #commission-search.
  const isTopControlNotScrolledPast = () => {
    if (primaryAnchor) {
      const rect = primaryAnchor.getBoundingClientRect()
      if (rect.height > 0)
        return rect.bottom > 0
    }
    if (!fallbackAnchor)
      return false
    const rect = fallbackAnchor.getBoundingClientRect()
    return rect.height > 0 && rect.bottom > 0
  }

  const syncSearchVisible = (focusTarget: EventTarget | null = doc.activeElement) => {
    const topVisible = isTopControlNotScrolledPast()
    const nextSearchVisible = topVisible && !isHamburgerOpen() && !hasRootKeyboardFocus(focusTarget)
    hamburger.toggleAttribute(SEARCH_VISIBLE_ATTRIBUTE, nextSearchVisible)
    onSearchVisibleChange?.(nextSearchVisible)
  }

  const setHidden = (hidden: boolean) => {
    hamburger.toggleAttribute(HIDDEN_ATTRIBUTE, hidden)
  }

  const showNow = () => {
    travel = 0
    setHidden(false)
    syncSearchVisible()
  }

  const onRootFocusOut = (event: FocusEvent) => {
    syncSearchVisible(event.relatedTarget)
  }

  // Hiding must never strand a keyboard user or cover an open surface.
  const isPinnedVisible = () => {
    if (isHamburgerActive())
      return true
    const activeEl = doc.activeElement
    // Pointer taps also focus buttons/summaries (Chrome) and scrolling never blurs them, so only
    // keyboard-originated focus may pin; otherwise one toggle tap would disable auto-hide for good.
    if (activeEl && hamburger.contains(activeEl) && activeEl.matches(':focus-visible'))
      return true
    return false
  }

  const update = () => {
    rafId = null
    if (!active)
      return
    syncSearchVisible()
    const y = win.scrollY
    const delta = y - lastY
    lastY = y

    const atBottom = y + win.innerHeight >= doc.documentElement.scrollHeight - BOTTOM_TOLERANCE_PX
    if (y <= ALWAYS_SHOWN_TOP_PX || atBottom || isPinnedVisible() || doc.documentElement.dataset.ageGateOpen === 'true') {
      showNow()
      return
    }

    // A repeated scroll event at the same offset must not reset the running travel.
    if (delta === 0)
      return

    // A direction reversal restarts the count so only sustained travel flips the state.
    travel = Math.sign(delta) === Math.sign(travel)
      ? travel + delta
      : delta
    if (travel >= DIRECTION_THRESHOLD_PX) {
      travel = 0
      setHidden(true)
    }
    else if (travel <= -DIRECTION_THRESHOLD_PX) {
      showNow()
    }
  }

  const onScroll = () => {
    if (rafId !== null)
      return
    rafId = win.requestAnimationFrame(update)
  }

  const onResize = () => {
    syncSearchVisible()
  }

  // When the bottom AgeGate dock finishes its 150ms exit mid-page, clear any stale
  // `data-floating-hidden` accumulated from earlier downward scrolling so the capsule rises cleanly.
  const onAgeGateStateChange = (event: Event) => {
    const detail = (event as CustomEvent<{ open?: boolean } | undefined>).detail
    if (detail?.open === false) {
      showNow()
    }
  }

  const attachMobile = () => {
    if (active)
      return
    active = true
    lastY = win.scrollY
    showNow()
    if (topControlAnchor && typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(() => {
        syncSearchVisible()
      })
      observer.observe(topControlAnchor)
      if (fallbackAnchor && fallbackAnchor !== topControlAnchor)
        observer.observe(fallbackAnchor)
    }
    win.addEventListener('scroll', onScroll, { passive: true })
    win.addEventListener('resize', onResize, { passive: true })
    win.addEventListener(HAMBURGER_MENU_MOUNTED_CHANGE_EVENT, showNow)
    win.addEventListener(HAMBURGER_MENU_OPEN_CHANGE_EVENT, showNow)
    win.addEventListener(AGE_GATE_STATE_EVENT, onAgeGateStateChange)
    hamburger.addEventListener('focusin', showNow)
    hamburger.addEventListener('focusout', onRootFocusOut)
  }

  const detachMobile = () => {
    if (!active)
      return
    active = false
    observer?.disconnect()
    observer = null
    win.removeEventListener('scroll', onScroll)
    win.removeEventListener('resize', onResize)
    win.removeEventListener(HAMBURGER_MENU_MOUNTED_CHANGE_EVENT, showNow)
    win.removeEventListener(HAMBURGER_MENU_OPEN_CHANGE_EVENT, showNow)
    win.removeEventListener(AGE_GATE_STATE_EVENT, onAgeGateStateChange)
    hamburger.removeEventListener('focusin', showNow)
    hamburger.removeEventListener('focusout', onRootFocusOut)
    if (rafId !== null)
      win.cancelAnimationFrame(rafId)
    rafId = null
  }

  const onDesktopMediaChange = (event: MediaQueryListEvent) => {
    if (event.matches)
      detachMobile()
    else
      attachMobile()
  }

  if (!isDesktop())
    attachMobile()
  desktopMedia?.addEventListener?.('change', onDesktopMediaChange)

  return () => {
    desktopMedia?.removeEventListener?.('change', onDesktopMediaChange)
    detachMobile()
    mountedRoots.delete(hamburger)
  }
}
