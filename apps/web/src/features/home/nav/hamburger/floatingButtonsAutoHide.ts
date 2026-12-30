import { AGE_GATE_STATE_EVENT } from '@features/home/warning/ageGate'

const CORNER_LEFT_SELECTOR = '.corner-left'
const CORNER_RIGHT_SELECTOR = '.corner-right'
const SCROLLED_CLASS = 'is-scrolled'
const SCROLL_HIDDEN_CLASS = 'is-scroll-hidden'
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
  const corners = [cornerLeft, cornerRight].filter((el): el is HTMLElement => el !== null)
  if (corners.length === 0 || mountedDocs.has(doc))
    return () => {}

  mountedDocs.add(doc)

  const desktopMedia = typeof win.matchMedia === 'function'
    ? win.matchMedia(DESKTOP_MEDIA_QUERY)
    : null
  const isDesktop = () => desktopMedia?.matches ?? false

  const clampY = () => {
    const maxY = Math.max(0, doc.documentElement.scrollHeight - win.innerHeight)
    const rawY = Number.isFinite(win.scrollY)
      ? win.scrollY
      : 0
    return Math.max(0, Math.min(rawY, maxY))
  }

  let lastY = clampY()
  let active = false

  const setScrolled = (scrolled: boolean) => {
    for (const el of corners) {
      el.classList.toggle(SCROLLED_CLASS, scrolled)
    }
  }

  const setHidden = (hidden: boolean) => {
    for (const el of corners) {
      el.classList.toggle(SCROLL_HIDDEN_CLASS, hidden)
    }
  }

  const showNow = () => {
    lastY = clampY()
    setScrolled(lastY > SCROLLED_WASH_THRESHOLD_PX)
    setHidden(false)
  }

  const onScroll = () => {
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
    showNow()
    win.addEventListener('scroll', onScroll, { passive: true })
    win.addEventListener(AGE_GATE_STATE_EVENT, onAgeGateStateChange)
  }

  const detachMobile = () => {
    if (!active)
      return
    active = false
    win.removeEventListener('scroll', onScroll)
    win.removeEventListener(AGE_GATE_STATE_EVENT, onAgeGateStateChange)
    setScrolled(false)
    setHidden(false)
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
    mountedDocs.delete(doc)
  }
}
