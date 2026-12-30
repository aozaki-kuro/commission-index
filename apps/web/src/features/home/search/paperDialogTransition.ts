// Modern Web Guidance top-layer modal <dialog> transitions and Safari light-dismiss fallback.
// Supports `@starting-style` + `transition-behavior: allow-discrete` + `overlay`, with a
// `data-closing` + `getAnimations()` fallback for Safari/Firefox where discrete `display`
// or `overlay` transitions are not yet supported.

const CLOSE_FALLBACK_TIMEOUT_MS = 320
const POINTER_FOCUS_ATTR = 'data-pointer-focus'

/**
 * Restores DOM focus back to a dialog opener without triggering a spurious `:focus-visible`
 * outline ring when the dialog was opened and dismissed purely by pointer/touch (Safari & Chrome
 * otherwise treat async programmatic `.focus()` after animated dialog close as keyboard focus).
 * Clears immediately on `blur` or the next non-modifier `keydown` so keyboard rings stay intact.
 */
export function restoreFocusToOpener(
  opener: HTMLElement | null | undefined,
  options: {
    suppressFocusRing?: boolean
    doc?: Document
  } = {},
): void {
  if (!opener || !opener.isConnected)
    return

  const targetEl = opener
  const doc = options.doc ?? targetEl.ownerDocument ?? document
  if (options.suppressFocusRing) {
    targetEl.setAttribute(POINTER_FOCUS_ATTR, 'true')
    targetEl.focus({ preventScroll: true })
    if (doc.activeElement !== targetEl) {
      targetEl.removeAttribute(POINTER_FOCUS_ATTR)
      return
    }
    const controller = new AbortController()
    const clear = () => {
      targetEl.removeAttribute(POINTER_FOCUS_ATTR)
      controller.abort()
    }
    targetEl.addEventListener('blur', clear, { once: true, signal: controller.signal })
    doc.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key === 'Shift' || event.key === 'Control' || event.key === 'Alt' || event.key === 'Meta')
        return
      clear()
    }, { capture: true, signal: controller.signal })
    return
  }

  targetEl.removeAttribute(POINTER_FOCUS_ATTR)
  targetEl.focus({ preventScroll: true })
}

type WindowWithCss = Window & { CSS?: typeof globalThis.CSS }

let cachedSupportsDisplayTransition: boolean | undefined

export function resetTopLayerTransitionCache(): void {
  cachedSupportsDisplayTransition = undefined
}

/**
 * Reliably probes discrete `display` transition support (detects Firefox bug 1882408 where
 * `CSS.supports('transition-behavior', 'allow-discrete')` returns true without transitioning `display`).
 */
export function canTransitionDisplay(
  win: Window = window,
  doc: Document = win.document,
): boolean {
  if (cachedSupportsDisplayTransition !== undefined)
    return cachedSupportsDisplayTransition

  const cssApi = (win as WindowWithCss).CSS
  if (!cssApi?.supports?.('transition-behavior', 'allow-discrete') || !doc.body) {
    return false
  }

  const probe = doc.createElement('div')
  // Shorthand is intentional: browsers lacking allow-discrete drop the declaration so display: none
  // applies immediately. `!important` guards against reduced-motion global overrides.
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;'
  doc.body.appendChild(probe)
  void win.getComputedStyle(probe).display
  probe.style.display = 'none'
  cachedSupportsDisplayTransition = win.getComputedStyle(probe).display === 'block'
  probe.remove()
  return cachedSupportsDisplayTransition
}

export function supportsTopLayerExit(
  win: Window = window,
  doc: Document = win.document,
): boolean {
  const cssApi = (win as WindowWithCss).CSS
  return Boolean(cssApi?.supports?.('overlay', 'auto') && canTransitionDisplay(win, doc))
}

/**
 * Closes a modal `<dialog>` cleanly, running the `data-closing` exit fallback when the browser
 * lacks native `overlay` + discrete `display` transitions. Safe against mid-close reopens.
 */
export async function closeDialogAnimated(
  dialog: HTMLDialogElement,
  options: {
    win?: Window
    doc?: Document
    timeoutMs?: number
    supportsExit?: () => boolean
  } = {},
): Promise<void> {
  const win = options.win ?? window
  const doc = options.doc ?? win.document
  const timeoutMs = options.timeoutMs ?? CLOSE_FALLBACK_TIMEOUT_MS
  const hasNativeExit = options.supportsExit
    ? options.supportsExit()
    : supportsTopLayerExit(win, doc)

  if (!dialog.open) {
    dialog.removeAttribute('data-closing')
    return
  }

  if (!hasNativeExit) {
    if (dialog.hasAttribute('data-closing'))
      return

    dialog.setAttribute('data-closing', '')
    const animations = typeof dialog.getAnimations === 'function'
      ? dialog.getAnimations({ subtree: true })
      : []

    if (animations.length > 0) {
      let timeoutId: ReturnType<typeof setTimeout> | null = null
      try {
        await Promise.race([
          Promise.allSettled(animations.map(anim => anim.finished)),
          new Promise<void>((resolve) => {
            timeoutId = setTimeout(resolve, timeoutMs)
          }),
        ])
      }
      finally {
        if (timeoutId !== null)
          clearTimeout(timeoutId)
      }
    }

    // Reopened while exit animation was running: abort close.
    if (!dialog.hasAttribute('data-closing'))
      return
    dialog.removeAttribute('data-closing')
  }

  if (dialog.open) {
    if (typeof dialog.close === 'function') {
      dialog.close()
    }
    else {
      dialog.removeAttribute('open')
      dialog.dispatchEvent(new Event('close'))
    }
  }
}

export function isPointInsideRect(
  x: number,
  y: number,
  rect: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
): boolean {
  return rect.top <= y && y <= rect.bottom && rect.left <= x && x <= rect.right
}

/**
 * Light-dismiss handler for fullscreen modal `<dialog closedby="any">` overlays.
 * - When `contentSelector` (e.g. `.paper-dialog-inner`) is provided, ALWAYS runs even when
 *   `closedBy` is natively supported because a fullscreen `<dialog>` treats blank frosted margins
 *   around the inner column as inside the dialog box.
 * - Requires BOTH `pointerdown` and `pointerup` outside the inner content bounds so dragging a text
 *   selection from inside the dialog out onto the margin never dismisses it accidentally.
 */
export function attachDialogLightDismissFallback(
  dialog: HTMLDialogElement,
  options: {
    contentSelector?: string
    onDismiss: () => void
    forceFallback?: boolean
  },
): () => void {
  const supportsClosedBy = !options.forceFallback
    && typeof HTMLDialogElement !== 'undefined'
    && 'closedBy' in HTMLDialogElement.prototype

  if (!options.contentSelector && supportsClosedBy)
    return () => {}

  let startedOutside = false

  const isEventOutside = (event: PointerEvent | MouseEvent): boolean => {
    const contentEl = options.contentSelector
      ? dialog.querySelector<HTMLElement>(options.contentSelector)
      : null
    const targetBox = contentEl ?? dialog
    if (contentEl && event.target instanceof Node && contentEl.contains(event.target)) {
      return false
    }
    if (!contentEl && event.target !== dialog) {
      return false
    }
    const rect = targetBox.getBoundingClientRect()
    return !isPointInsideRect(event.clientX, event.clientY, rect)
  }

  const onPointerDown = (event: PointerEvent) => {
    if (!dialog.open || event.button !== 0) {
      startedOutside = false
      return
    }
    startedOutside = isEventOutside(event)
  }

  const onPointerUp = (event: PointerEvent) => {
    const wasOutside = startedOutside
    startedOutside = false
    if (!wasOutside || !dialog.open)
      return
    if (isEventOutside(event)) {
      options.onDismiss()
    }
  }

  const onPointerCancel = () => {
    startedOutside = false
  }

  dialog.addEventListener('pointerdown', onPointerDown)
  dialog.addEventListener('pointerup', onPointerUp)
  dialog.addEventListener('pointercancel', onPointerCancel)

  return () => {
    startedOutside = false
    dialog.removeEventListener('pointerdown', onPointerDown)
    dialog.removeEventListener('pointerup', onPointerUp)
    dialog.removeEventListener('pointercancel', onPointerCancel)
  }
}
