import { AGE_GATE_STATE_EVENT } from '@features/home/warning/ageGate'

const CORNER_LEFT_SELECTOR = '.corner-left'
const CORNER_RIGHT_SELECTOR = '.corner-right'
const MOBILE_TOP_LANG_SELECTOR = '.mobile-top-lang'
const DIRECTORY_SELECTOR = '#directory'
const SCROLLED_CLASS = 'is-scrolled'
const SCROLL_HIDDEN_CLASS = 'is-scroll-hidden'
const DIRECTORY_VISIBLE_CLASS = 'is-directory-visible'
const DESKTOP_MEDIA_QUERY = '(min-width: 64rem)'

// Pure bare text at scroll-top (`<= 12px`), frosted paper wash past `12px`, hide on downward
// scroll past `72px` with a `6px` jitter deadzone, restore immediately on upward scroll.
const SCROLLED_WASH_THRESHOLD_PX = 12
const HIDE_START_SCROLL_Y_PX = 72
const DIRECTION_DEADZONE_PX = 6

const mountedDocs = new WeakSet<Document>()

interface MountFloatingButtonsAutoHideOptions {
  win?: Window
  doc?: Document
}

/**
 * Passive scroll-state controller for Afterlight mobile corner triggers (`Index` top-left,
 * `Find` + `◐` top-right):
 * - First screen while `#directory` is visible: hides redundant top-left `Index` (`is-directory-visible`).
 * - At scroll-top (`y <= 12px`): transparent bare text (`is-scrolled` off).
 * - Scrolled (`y > 12px`): subtle frosted paper wash (`is-scrolled` on, `border-radius: 0`).
 * - Downward scroll past `72px`: hides cleanly (`is-scroll-hidden` on; CSS `:not(:focus-within)` keeps keyboard focus visible).
 * - Upward scroll, `y <= 72px`, desktop breakpoint, or AgeGate close: restores immediately.
 */
export function mountFloatingButtonsAutoHide({
  win = window,
  doc = win.document,
}: MountFloatingButtonsAutoHideOptions = {}): () => void {
  const cornerLeft = doc.querySelector<HTMLElement>(CORNER_LEFT_SELECTOR)
  const cornerRight = doc.querySelector<HTMLElement>(CORNER_RIGHT_SELECTOR)
  const mobileTopLang = doc.querySelector<HTMLElement>(MOBILE_TOP_LANG_SELECTOR)
  const corners = [cornerLeft, cornerRight].filter((el): el is HTMLElement => el !== null)
  if (corners.length === 0 || mountedDocs.has(doc))
    return () => {}

  mountedDocs.add(doc)

  const desktopMedia = typeof win.matchMedia === 'function'
    ? win.matchMedia(DESKTOP_MEDIA_QUERY)
    : null
  const isDesktop = () => desktopMedia?.matches ?? false

  const clampY = () => {
    const rawY = Number.isFinite(win.scrollY)
      ? win.scrollY
      : 0
    if (rawY <= 0)
      return 0
    const maxY = Math.max(0, doc.documentElement.scrollHeight - win.innerHeight)
    return Math.min(rawY, maxY)
  }

  let lastY = clampY()
  let active = false
  let directoryVisible = false
  let directoryObserver: IntersectionObserver | null = null
  let transitionEnableRafId: number | null = null
  let scrollRafId: number | null = null
  let lastScrolled: boolean | null = null
  let lastHidden: boolean | null = null

  const setScrolled = (scrolled: boolean) => {
    if (lastScrolled === scrolled)
      return
    lastScrolled = scrolled
    for (const el of corners) {
      el.classList.toggle(SCROLLED_CLASS, scrolled)
    }
  }

  const setHidden = (hidden: boolean) => {
    if (lastHidden === hidden)
      return
    lastHidden = hidden
    for (const el of corners) {
      el.classList.toggle(SCROLL_HIDDEN_CLASS, hidden)
    }
  }

  const hasCornerLeftKeyboardFocus = (): boolean => {
    if (!cornerLeft)
      return false
    const activeEl = doc.activeElement
    if (!(activeEl instanceof HTMLElement) || !cornerLeft.contains(activeEl))
      return false
    return activeEl.dataset.pointerFocus !== 'true'
  }

  const syncMobileTopLangVisibility = (visible: boolean) => {
    if (!mobileTopLang)
      return
    const inert = !visible
    mobileTopLang.inert = inert
    if (inert) {
      mobileTopLang.setAttribute('inert', '')
      mobileTopLang.setAttribute('aria-hidden', 'true')
    }
    else {
      mobileTopLang.removeAttribute('inert')
      mobileTopLang.removeAttribute('aria-hidden')
    }
  }

  const setDirectoryVisible = (visible: boolean) => {
    directoryVisible = visible
    cornerLeft?.classList.toggle(DIRECTORY_VISIBLE_CLASS, visible)
    syncMobileTopLangVisibility(visible && !hasCornerLeftKeyboardFocus())
  }

  const onCornerLeftFocusIn = () => {
    if (!active)
      return
    syncMobileTopLangVisibility(directoryVisible && !hasCornerLeftKeyboardFocus())
  }

  const onCornerLeftFocusOut = (event: FocusEvent) => {
    if (!active)
      return
    const nextTarget = event.relatedTarget
    const staysFocusedWithKeyboard = nextTarget instanceof HTMLElement
      && Boolean(cornerLeft?.contains(nextTarget))
      && nextTarget.dataset.pointerFocus !== 'true'
    syncMobileTopLangVisibility(directoryVisible && !staysFocusedWithKeyboard)
  }

  const disconnectDirectoryObserver = () => {
    directoryObserver?.disconnect()
    directoryObserver = null
  }

  const detachDirectoryObserver = () => {
    disconnectDirectoryObserver()
    setDirectoryVisible(false)
  }

  const attachDirectoryObserver = () => {
    // Disconnect any previous observer WITHOUT stripping `is-directory-visible` before
    // `getBoundingClientRect()` (which forces a style recalc and would otherwise flash `Index`).
    disconnectDirectoryObserver()
    if (!cornerLeft)
      return
    const directoryEl = doc.querySelector<HTMLElement>(DIRECTORY_SELECTOR)
    if (!directoryEl) {
      setDirectoryVisible(false)
      return
    }

    const rect = directoryEl.getBoundingClientRect()
    const hasLayoutBox = rect.height > 0 || rect.top !== 0 || rect.bottom !== 0
    if (hasLayoutBox) {
      setDirectoryVisible(rect.bottom > 0 && rect.top < win.innerHeight)
    }

    const winWithIo = win as Window & { IntersectionObserver?: typeof IntersectionObserver }
    const ObserverCtor = winWithIo.IntersectionObserver
      ?? (typeof IntersectionObserver !== 'undefined'
        ? IntersectionObserver
        : undefined)
    if (typeof ObserverCtor !== 'function')
      return

    const observer = new ObserverCtor((entries) => {
      if (!active)
        return
      const latest = entries[entries.length - 1]
      if (latest) {
        setDirectoryVisible(latest.isIntersecting)
      }
    }, { threshold: 0 })
    directoryObserver = observer
    observer.observe(directoryEl)
  }

  const cancelPendingScrollRaf = () => {
    if (scrollRafId !== null && typeof win.cancelAnimationFrame === 'function') {
      win.cancelAnimationFrame(scrollRafId)
      scrollRafId = null
    }
  }

  const showNow = () => {
    cancelPendingScrollRaf()
    lastY = clampY()
    setScrolled(lastY > SCROLLED_WASH_THRESHOLD_PX)
    setHidden(false)
  }

  const processScroll = () => {
    if (!active)
      return
    const y = clampY()
    setScrolled(y > SCROLLED_WASH_THRESHOLD_PX)

    if (y <= HIDE_START_SCROLL_Y_PX) {
      setHidden(false)
      lastY = y
      return
    }

    if (Math.abs(y - lastY) < DIRECTION_DEADZONE_PX)
      return

    setHidden(y > lastY)
    lastY = y
  }

  const onScroll = () => {
    if (!active)
      return
    if (typeof win.requestAnimationFrame !== 'function') {
      processScroll()
      return
    }
    if (scrollRafId !== null)
      return
    scrollRafId = win.requestAnimationFrame(() => {
      scrollRafId = null
      processScroll()
    })
  }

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
    // Read `#directory` geometry BEFORE mutating corner `classList` in `showNow()` to avoid forced layout.
    attachDirectoryObserver()
    showNow()
    win.addEventListener('scroll', onScroll, { passive: true })
    win.addEventListener(AGE_GATE_STATE_EVENT, onAgeGateStateChange)
    cornerLeft?.addEventListener('focusin', onCornerLeftFocusIn)
    cornerLeft?.addEventListener('focusout', onCornerLeftFocusOut)
  }

  const detachMobile = () => {
    if (!active)
      return
    active = false
    cancelPendingScrollRaf()
    win.removeEventListener('scroll', onScroll)
    win.removeEventListener(AGE_GATE_STATE_EVENT, onAgeGateStateChange)
    cornerLeft?.removeEventListener('focusin', onCornerLeftFocusIn)
    cornerLeft?.removeEventListener('focusout', onCornerLeftFocusOut)
    detachDirectoryObserver()
    setScrolled(false)
    setHidden(false)
    syncMobileTopLangVisibility(true)
  }

  const onDesktopMediaChange = (event: MediaQueryListEvent) => {
    if (event.matches)
      detachMobile()
    else
      attachMobile()
  }

  if (!isDesktop())
    attachMobile()
  delete doc.documentElement.dataset.cornerBoot
  if (typeof win.requestAnimationFrame === 'function') {
    transitionEnableRafId = win.requestAnimationFrame(() => {
      transitionEnableRafId = null
      doc.documentElement.dataset.cornerTransitions = 'on'
    })
  }
  else {
    doc.documentElement.dataset.cornerTransitions = 'on'
  }
  desktopMedia?.addEventListener?.('change', onDesktopMediaChange)

  return () => {
    if (transitionEnableRafId !== null && typeof win.cancelAnimationFrame === 'function') {
      win.cancelAnimationFrame(transitionEnableRafId)
      transitionEnableRafId = null
    }
    delete doc.documentElement.dataset.cornerTransitions
    desktopMedia?.removeEventListener?.('change', onDesktopMediaChange)
    detachMobile()
    mountedDocs.delete(doc)
  }
}
