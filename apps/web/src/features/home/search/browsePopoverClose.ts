// Below this width the browse popover is the full-screen panel (scoped CSS in CommissionSearchIsland.astro).
const FULL_SCREEN_QUERY = '(width < 48rem)'
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'
// Crisp macOS Spotlight pure-GPU curves (transform + opacity only — never layout width/height).
const SPOTLIGHT_OPEN_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const SPOTLIGHT_CLOSE_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'
const SPOTLIGHT_OPEN_MS = 210
const SPOTLIGHT_CLOSE_MS = 155
// Fallback hides if WAAPI / transitionend never fires (cancelled, offscreen, or unsupported environment).
const DESKTOP_FADE_FALLBACK_MS = 180
const DESKTOP_GPU_CLOSE_FALLBACK_MS = 230
const MOBILE_FADE_FALLBACK_MS = 300

function isOpen(popover: HTMLElement) {
  // Without popover support (jsdom) `:popover-open` never matches; treat it as open so the hide still runs.
  if (typeof popover.showPopover !== 'function')
    return true
  return popover.matches(':popover-open')
}

export interface MountBrowsePopoverCloseOptions {
  win?: Window
  doc?: Document
  /** Called once the popover has finished closing when focus should return to the opener or fallback trigger. */
  onRestoreFocus?: (opener: HTMLElement | null) => void
}

export interface BrowsePopoverCloseOptions {
  /** Restore focus to the opener (or fallback trigger) once closed. Set false on outside pointer clicks. */
  restoreFocus?: boolean
}

// Drives unified centered Spotlight pure-GPU (`transform + opacity`) enter/exit animations on desktop/tablet
// (`>= 48rem`) and smooth full-screen `data-closing` fades on mobile (`< 48rem`). Switching a closed hydrated
// popover from `auto` to `manual` lets our `pointerdown` listener smoothly dismiss outside and `::backdrop`
// clicks in Safari/Firefox (which lack CSS `overlay` transitions) while keeping pre-hydration SSR HTML working.
export function mountBrowsePopoverClose(
  popover: HTMLElement,
  {
    win = window,
    doc = document,
    onRestoreFocus,
  }: MountBrowsePopoverCloseOptions = {},
) {
  const surface = popover.querySelector<HTMLElement>('[data-browse-surface="true"]')
  const originalPopoverAttr = popover.getAttribute('popover')

  let fallbackTimer: ReturnType<typeof setTimeout> | null = null
  let activeAnimation: Animation | null = null
  let animGeneration = 0
  let lastOpener: HTMLElement | null = null
  let pendingRestoreFocus = false

  const isMobileSheet = () => win.matchMedia?.(FULL_SCREEN_QUERY).matches ?? false
  const prefersReducedMotion = () => win.matchMedia?.(REDUCED_MOTION_QUERY).matches ?? false
  const canRunDesktopGpuAnim = () =>
    typeof popover.animate === 'function'
    && typeof popover.showPopover === 'function'
    && !isMobileSheet()
    && !prefersReducedMotion()

  const enableManualPopoverMode = () => {
    if (
      typeof popover.showPopover === 'function'
      && !isOpen(popover)
      && popover.getAttribute('popover') !== 'manual'
    ) {
      popover.setAttribute('popover', 'manual')
    }
  }

  const clearTimer = () => {
    if (fallbackTimer) {
      clearTimeout(fallbackTimer)
      fallbackTimer = null
    }
  }

  const cancelGpuAnimation = () => {
    animGeneration += 1
    if (activeAnimation) {
      try {
        activeAnimation.cancel()
      }
      catch {
        // Ignore already-cancelled animations in synthetic environments.
      }
      activeAnimation = null
    }
    popover.removeAttribute('data-gpu-anim')
  }

  const captureCurrentTransformAndOpacity = () => {
    const cs = win.getComputedStyle(popover)
    return {
      transform: cs.transform && cs.transform !== 'none'
        ? cs.transform
        : 'translateY(0px) scale(1)',
      opacity: Number.isFinite(Number.parseFloat(cs.opacity))
        ? Number.parseFloat(cs.opacity)
        : 1,
    }
  }

  const captureOpener = () => {
    const active = doc.activeElement
    lastOpener = active instanceof HTMLElement && active !== doc.body && !popover.contains(active)
      ? active
      : null
  }

  const cancelClose = () => {
    clearTimer()
    cancelGpuAnimation()
    popover.removeAttribute('data-closing')
    popover.inert = false
    pendingRestoreFocus = false
  }

  const blurActiveInside = () => {
    const active = doc.activeElement
    if (active instanceof HTMLElement && popover.contains(active))
      active.blur()
  }

  const finish = () => {
    const shouldRestore = pendingRestoreFocus
    const opener = lastOpener
    lastOpener = null
    // A native path may have closed it during the transition; hiding twice throws.
    if (isOpen(popover))
      popover.hidePopover()
    cancelClose()
    enableManualPopoverMode()
    if (shouldRestore) {
      onRestoreFocus?.(opener)
    }
  }

  const open = (showFn: () => void) => {
    const isReversingClose = popover.hasAttribute('data-closing') && isOpen(popover)
    const liveState = isReversingClose && canRunDesktopGpuAnim()
      ? captureCurrentTransformAndOpacity()
      : null

    if (!isReversingClose)
      captureOpener()

    if (popover.hasAttribute('data-closing'))
      cancelClose()
    else
      cancelGpuAnimation()

    showFn()

    if (!canRunDesktopGpuAnim())
      return

    const gen = ++animGeneration
    popover.setAttribute('data-gpu-anim', 'open')
    const anim = popover.animate(
      [
        {
          transform: liveState?.transform ?? 'translateY(-7px) scale(0.978)',
          opacity: liveState?.opacity ?? 0,
        },
        {
          transform: 'translateY(0px) scale(1)',
          opacity: 1,
        },
      ],
      { duration: SPOTLIGHT_OPEN_MS, easing: SPOTLIGHT_OPEN_EASE },
    )

    activeAnimation = anim
    void anim.finished.then(() => {
      if (gen === animGeneration)
        cancelGpuAnimation()
    }, () => {})
  }

  const close = (options: BrowsePopoverCloseOptions = {}) => {
    if (popover.hasAttribute('data-closing') || !isOpen(popover))
      return

    const active = doc.activeElement
    const hadFocusInside = active instanceof HTMLElement && popover.contains(active)
    const wantRestore = Boolean(options.restoreFocus)
      && (hadFocusInside || active === doc.body || active === null)
    pendingRestoreFocus = wantRestore

    // Mark inert while dissolving so keyboard Tab cannot land inside fading-out controls, and blur focused
    // inputs so mobile dismisses the virtual keyboard and desktop never shows a blinking caret.
    popover.inert = true
    blurActiveInside()

    // Environments without real Popover API (jsdom) or reduced-motion close immediately with no timer delay.
    if (typeof popover.showPopover !== 'function' || prefersReducedMotion()) {
      finish()
      return
    }

    const mobile = isMobileSheet()
    const canGpu = !mobile && canRunDesktopGpuAnim()
    const liveState = canGpu && popover.getAttribute('data-gpu-anim') === 'open'
      ? captureCurrentTransformAndOpacity()
      : null

    cancelGpuAnimation()
    popover.setAttribute('data-closing', '')

    if (canGpu) {
      const gen = ++animGeneration
      popover.setAttribute('data-gpu-anim', 'close')
      // Single unified GPU layer: card, header, chips, and footer tuck away together -> zero white flash.
      const anim = popover.animate(
        [
          {
            transform: liveState?.transform ?? 'translateY(0px) scale(1)',
            opacity: liveState?.opacity ?? 1,
          },
          {
            transform: 'translateY(-4px) scale(0.985)',
            opacity: 0,
          },
        ],
        { duration: SPOTLIGHT_CLOSE_MS, easing: SPOTLIGHT_CLOSE_EASE, fill: 'forwards' },
      )

      activeAnimation = anim
      fallbackTimer = setTimeout(finish, DESKTOP_GPU_CLOSE_FALLBACK_MS)
      void anim.finished.then(() => {
        if (gen === animGeneration)
          finish()
      }, () => {})
      return
    }

    fallbackTimer = setTimeout(
      finish,
      mobile
        ? MOBILE_FADE_FALLBACK_MS
        : DESKTOP_FADE_FALLBACK_MS,
    )
  }

  const onTransitionEnd = (event: Event) => {
    // Chip hover transitions bubble up from inside the panel.
    const isSurface = event.target instanceof Element && event.target.hasAttribute('data-browse-surface')
    if ((event.target === popover || isSurface) && (event as TransitionEvent).propertyName === 'opacity'
      && popover.hasAttribute('data-closing')
      && !popover.hasAttribute('data-gpu-anim')) {
      finish()
    }
  }

  const onClick = (event: Event) => {
    if (!(event.target as Element).closest('[data-browse-close]'))
      return
    // Cancels the button's popovertarget hide, which would cut the panel on WebKit.
    event.preventDefault()
    close({ restoreFocus: true })
  }

  // Intercept Escape at the document level so both desktop Spotlight and mobile sheet run the smooth exit.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.key !== 'Escape' || !isOpen(popover))
      return
    event.preventDefault()
    close({ restoreFocus: true })
  }

  // Unified outside / ::backdrop click light-dismiss on desktop (backdrop clicks target `popover` itself, not
  // `[data-browse-surface]`).
  const onDocumentPointerDown = (event: PointerEvent) => {
    if (!isOpen(popover) || popover.hasAttribute('data-closing') || isMobileSheet())
      return
    const target = event.target
    if (!(target instanceof Element))
      return
    // Do not dismiss when grabbing the viewport scrollbar.
    if (target === doc.documentElement && event.clientX >= doc.documentElement.clientWidth)
      return
    if (surface
      ? surface.contains(target)
      : popover.contains(target)) {
      return
    }
    if (target.closest('#search-browse-trigger, #search-active-edit, [data-mobile-keyword-trigger="true"], [data-browse-close="true"]'))
      return
    close({ restoreFocus: false })
  }

  const onBeforeToggle = (event: Event) => {
    if ((event as ToggleEvent).newState === 'open' && !popover.hasAttribute('data-closing')) {
      captureOpener()
    }
  }

  const onToggle = (event: Event) => {
    if ((event as ToggleEvent).newState === 'closed') {
      const shouldRestore = pendingRestoreFocus
      const opener = lastOpener
      lastOpener = null
      cancelClose()
      enableManualPopoverMode()
      if (shouldRestore) {
        onRestoreFocus?.(opener)
      }
    }
  }

  enableManualPopoverMode()
  popover.addEventListener('beforetoggle', onBeforeToggle)
  popover.addEventListener('transitionend', onTransitionEnd)
  popover.addEventListener('click', onClick)
  popover.addEventListener('toggle', onToggle)
  doc.addEventListener('keydown', onKeyDown)
  doc.addEventListener('pointerdown', onDocumentPointerDown)

  return {
    open,
    close,
    cancelClose,
    isClosing: () => popover.hasAttribute('data-closing'),
    dispose() {
      cancelClose()
      lastOpener = null
      if (typeof popover.showPopover === 'function') {
        if (originalPopoverAttr !== null)
          popover.setAttribute('popover', originalPopoverAttr)
        else
          popover.removeAttribute('popover')
      }
      popover.removeEventListener('beforetoggle', onBeforeToggle)
      popover.removeEventListener('transitionend', onTransitionEnd)
      popover.removeEventListener('click', onClick)
      popover.removeEventListener('toggle', onToggle)
      doc.removeEventListener('keydown', onKeyDown)
      doc.removeEventListener('pointerdown', onDocumentPointerDown)
    },
  }
}
