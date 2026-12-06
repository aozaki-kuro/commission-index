import { HAMBURGER_MENU_MOUNTED_CHANGE_EVENT } from '@features/home/events'

const HAMBURGER_SELECTOR = '[data-mobile-hamburger="true"]'
const KEYWORD_ROOT_SELECTOR = '[data-mobile-keyword-button-root="true"]'
const SEARCH_BROWSE_TRIGGER_SELECTOR = '#search-browse-trigger'
const AGE_GATE_ROOT_SELECTOR = '[data-age-gate-root]'
const HIDDEN_ATTRIBUTE = 'data-floating-hidden'
const SEARCH_VISIBLE_ATTRIBUTE = 'data-floating-search-visible'

// Cumulative travel in one direction before the state flips; absorbs touch jitter.
const DIRECTION_THRESHOLD_PX = 8
const ALWAYS_SHOWN_TOP_PX = 16
const BOTTOM_TOLERANCE_PX = 1

interface MountFloatingButtonsAutoHideOptions {
  win?: Window
  doc?: Document
}

function isAgeGateOpen(doc: Document) {
  if (doc.documentElement.dataset.ageGateOpen === 'true')
    return true
  return doc.querySelector<HTMLElement>(AGE_GATE_ROOT_SELECTOR)?.dataset.state === 'open'
}

export function mountFloatingButtonsAutoHide({
  win = window,
  doc = document,
}: MountFloatingButtonsAutoHideOptions = {}) {
  const hamburger = doc.querySelector<HTMLElement>(HAMBURGER_SELECTOR)
  const keywordRoot = doc.querySelector<HTMLElement>(KEYWORD_ROOT_SELECTOR)
  const searchBrowseTrigger = doc.querySelector<HTMLElement>(SEARCH_BROWSE_TRIGGER_SELECTOR)
  const roots = [hamburger, keywordRoot].filter((root): root is HTMLElement => root !== null)
  if (roots.length === 0)
    return () => {}

  let lastY = win.scrollY
  let travel = 0
  let rafId: number | null = null
  let observer: IntersectionObserver | null = null

  const hasKeywordKeyboardFocus = () => {
    if (!keywordRoot)
      return false
    const active = doc.activeElement
    return Boolean(active && keywordRoot.contains(active) && active.matches(':focus-visible'))
  }

  const isSearchBrowseTriggerInViewport = () => {
    if (!searchBrowseTrigger)
      return false
    const rect = searchBrowseTrigger.getBoundingClientRect()
    return rect.height > 0 && rect.bottom > 0 && rect.top < win.innerHeight
  }

  const syncSearchVisible = () => {
    if (!keywordRoot)
      return
    if (!searchBrowseTrigger) {
      keywordRoot.removeAttribute(SEARCH_VISIBLE_ATTRIBUTE)
      return
    }
    keywordRoot.toggleAttribute(
      SEARCH_VISIBLE_ATTRIBUTE,
      isSearchBrowseTriggerInViewport() && !hasKeywordKeyboardFocus(),
    )
  }

  const setHidden = (hidden: boolean) => {
    for (const root of roots)
      root.toggleAttribute(HIDDEN_ATTRIBUTE, hidden)
  }

  const showNow = () => {
    travel = 0
    setHidden(false)
    syncSearchVisible()
  }

  // Hiding must never strand a keyboard user or cover an open surface.
  const isPinnedVisible = () => {
    if (hamburger?.dataset.mobileHamburgerMounted === 'true' || hamburger?.dataset.mobileHamburgerOpen === 'true')
      return true
    const active = doc.activeElement
    // Pointer taps also focus buttons/summaries (Chrome) and scrolling never blurs them, so only
    // keyboard-originated focus may pin; otherwise one toggle tap would disable auto-hide for good.
    if (active && roots.some(root => root.contains(active)) && active.matches(':focus-visible'))
      return true
    return isAgeGateOpen(doc)
  }

  const update = () => {
    rafId = null
    syncSearchVisible()
    const y = win.scrollY
    const delta = y - lastY
    lastY = y

    const atBottom = y + win.innerHeight >= doc.documentElement.scrollHeight - BOTTOM_TOLERANCE_PX
    if (y <= ALWAYS_SHOWN_TOP_PX || atBottom || isPinnedVisible()) {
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

  syncSearchVisible()
  if (keywordRoot && searchBrowseTrigger && typeof IntersectionObserver === 'function') {
    observer = new IntersectionObserver(() => {
      syncSearchVisible()
    })
    observer.observe(searchBrowseTrigger)
  }

  win.addEventListener('scroll', onScroll, { passive: true })
  win.addEventListener('resize', syncSearchVisible, { passive: true })
  win.addEventListener(HAMBURGER_MENU_MOUNTED_CHANGE_EVENT, showNow)
  for (const root of roots)
    root.addEventListener('focusin', showNow)
  keywordRoot?.addEventListener('focusout', syncSearchVisible)

  return () => {
    observer?.disconnect()
    observer = null
    win.removeEventListener('scroll', onScroll)
    win.removeEventListener('resize', syncSearchVisible)
    win.removeEventListener(HAMBURGER_MENU_MOUNTED_CHANGE_EVENT, showNow)
    for (const root of roots)
      root.removeEventListener('focusin', showNow)
    keywordRoot?.removeEventListener('focusout', syncSearchVisible)
    if (rafId !== null)
      win.cancelAnimationFrame(rafId)
    rafId = null
  }
}
