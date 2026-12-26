import { prefersReducedMotion } from '@lib/utils/prefersReducedMotion'

// Below this width the browse popover is the full-screen panel (scoped CSS in CommissionSearchIsland.astro).
const FULL_SCREEN_QUERY = '(width < 48rem)'
// Crisp macOS Spotlight pure-GPU curves (transform + opacity only — never layout width/height).
const SPOTLIGHT_OPEN_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const SPOTLIGHT_CLOSE_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'
const SPOTLIGHT_OPEN_MS = 210
const SPOTLIGHT_CLOSE_MS = 155
// Fallback hides if WAAPI / transitionend never fires (cancelled, offscreen, or unsupported environment).
const DESKTOP_FADE_FALLBACK_MS = 180
const DESKTOP_GPU_CLOSE_FALLBACK_MS = 230
const MOBILE_FADE_FALLBACK_MS = 300

export interface SpotlightTransitionController {
  /** Runs the 210ms pure-GPU desktop Spotlight enter (reversing mid-flight close if needed). */
  animateOpen: (popup: HTMLElement | null, backdrop?: HTMLElement | null) => void
  /** Runs the 155ms desktop unified-layer GPU exit or 220ms mobile surface fade before invoking onComplete. */
  animateClose: (
    popup: HTMLElement | null,
    backdrop: HTMLElement | null,
    onComplete: () => void,
  ) => void
  isClosing: () => boolean
  cancel: (popup?: HTMLElement | null, backdrop?: HTMLElement | null) => void
  dispose: (popup?: HTMLElement | null, backdrop?: HTMLElement | null) => void
}

interface CreateSpotlightTransitionOptions {
  win?: Window
  doc?: Document
  trackAnimation?: (animation: Animation) => () => void
  /**
   * When true (used with Base UI Dialog), `animateClose` keeps `fill: 'forwards'` WAAPI, `data-closing`,
   * `data-gpu-anim`, and `inert` intact when invoking `onComplete` so the popup never snaps back to
   * `opacity: 1` before Base UI applies `hidden`; the caller invokes `cancel()` in `onOpenChangeComplete(false)`.
   */
  deferCleanup?: boolean
}

/**
 * Pure-GPU Spotlight (`>= 48rem`) and mobile sheet (`< 48rem`) transition controller for Base UI Dialog.
 * Preserves the exact 210ms enter / 155ms unified-layer exit WAAPI choreography, lockstep backdrop fade,
 * mid-flight interruption/reversal from computed transform & opacity, `data-closing` inner-DOM freeze,
 * and mobile `[data-browse-surface]` opacity fade.
 */
export function createSpotlightTransition({
  win = window,
  doc = document,
  trackAnimation,
  deferCleanup = false,
}: CreateSpotlightTransitionOptions = {}): SpotlightTransitionController {
  let activeAnimations: Animation[] = []
  let untrackAnimations: Array<() => void> = []
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null
  let transitionTarget: HTMLElement | null = null
  let transitionListener: ((event: Event) => void) | null = null
  let animGeneration = 0
  let closing = false

  const isMobileSheet = () => win.matchMedia?.(FULL_SCREEN_QUERY).matches ?? false
  const isReducedMotion = () => prefersReducedMotion(win)
  const canRunDesktopGpuAnim = (popup: HTMLElement) =>
    typeof popup.animate === 'function'
    && !isMobileSheet()
    && !isReducedMotion()

  const clearTimer = () => {
    if (fallbackTimer) {
      clearTimeout(fallbackTimer)
      fallbackTimer = null
    }
  }

  const clearTransitionListener = () => {
    if (transitionTarget && transitionListener) {
      transitionTarget.removeEventListener('transitionend', transitionListener)
    }
    transitionTarget = null
    transitionListener = null
  }

  const cancelAnimations = (popup?: HTMLElement | null, backdrop?: HTMLElement | null) => {
    animGeneration += 1
    for (const untrack of untrackAnimations) {
      untrack()
    }
    untrackAnimations = []
    for (const anim of activeAnimations) {
      try {
        anim.cancel()
      }
      catch {
        // Ignore already-cancelled animations in synthetic environments.
      }
    }
    activeAnimations = []
    popup?.removeAttribute('data-gpu-anim')
    backdrop?.removeAttribute('data-gpu-anim')
  }

  const registerAnim = (anim: Animation) => {
    activeAnimations.push(anim)
    if (trackAnimation) {
      untrackAnimations.push(trackAnimation(anim))
    }
  }

  const captureLiveTransformAndOpacity = (el: HTMLElement) => {
    const cs = win.getComputedStyle(el)
    return {
      transform: cs.transform && cs.transform !== 'none'
        ? cs.transform
        : 'translateY(0px) scale(1)',
      opacity: Number.isFinite(Number.parseFloat(cs.opacity))
        ? Number.parseFloat(cs.opacity)
        : 1,
    }
  }

  const captureLiveOpacity = (el: HTMLElement | null | undefined, fallback: number) => {
    if (!el)
      return fallback
    const parsed = Number.parseFloat(win.getComputedStyle(el).opacity)
    return Number.isFinite(parsed)
      ? parsed
      : fallback
  }

  const blurActiveInside = (popup: HTMLElement) => {
    const active = doc.activeElement
    if (active instanceof HTMLElement && popup.contains(active)) {
      active.blur()
    }
  }

  const cancel = (popup?: HTMLElement | null, backdrop?: HTMLElement | null) => {
    clearTimer()
    clearTransitionListener()
    cancelAnimations(popup, backdrop)
    closing = false
    if (popup) {
      popup.removeAttribute('data-closing')
      popup.inert = false
    }
    backdrop?.removeAttribute('data-closing')
  }

  const animateOpen = (popup: HTMLElement | null, backdrop: HTMLElement | null = null) => {
    if (!popup)
      return

    const isReversingClose = closing || popup.hasAttribute('data-closing')
    const canGpu = canRunDesktopGpuAnim(popup)
    const liveState = isReversingClose && canGpu
      ? captureLiveTransformAndOpacity(popup)
      : null
    const liveBackdropOpacity = isReversingClose && canGpu && backdrop
      ? captureLiveOpacity(backdrop, 0)
      : null

    cancel(popup, backdrop)

    if (!canGpu)
      return

    const gen = ++animGeneration
    popup.setAttribute('data-gpu-anim', 'open')
    const popupAnim = popup.animate(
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
      { duration: SPOTLIGHT_OPEN_MS, easing: SPOTLIGHT_OPEN_EASE, fill: 'backwards' },
    )
    registerAnim(popupAnim)

    if (backdrop && typeof backdrop.animate === 'function') {
      backdrop.setAttribute('data-gpu-anim', 'open')
      const backdropAnim = backdrop.animate(
        [
          { opacity: liveBackdropOpacity ?? 0 },
          { opacity: 1 },
        ],
        { duration: SPOTLIGHT_OPEN_MS, easing: SPOTLIGHT_OPEN_EASE, fill: 'backwards' },
      )
      registerAnim(backdropAnim)
    }

    void popupAnim.finished.then(() => {
      if (gen === animGeneration) {
        cancelAnimations(popup, backdrop)
      }
    }, () => {})
  }

  const animateClose = (
    popup: HTMLElement | null,
    backdrop: HTMLElement | null,
    onComplete: () => void,
  ) => {
    if (closing)
      return

    if (!popup) {
      onComplete()
      return
    }

    // Mark inert while dissolving so keyboard Tab cannot land inside fading-out controls, and blur focused
    // inputs so mobile dismisses the virtual keyboard and desktop never shows a blinking caret.
    popup.inert = true
    blurActiveInside(popup)

    const mobile = isMobileSheet()
    const reduced = isReducedMotion()

    // Reduced-motion or desktop environments without WAAPI (e.g. jsdom) finish immediately with no timer delay.
    if (reduced || (!mobile && typeof popup.animate !== 'function')) {
      cancel(popup, backdrop)
      onComplete()
      return
    }

    const canGpu = !mobile && canRunDesktopGpuAnim(popup)
    const isReversingOpen = popup.getAttribute('data-gpu-anim') === 'open'
    const liveState = canGpu && isReversingOpen
      ? captureLiveTransformAndOpacity(popup)
      : null
    const liveBackdropOpacity = canGpu && isReversingOpen && backdrop
      ? captureLiveOpacity(backdrop, 1)
      : null

    cancelAnimations(popup, backdrop)
    clearTimer()
    clearTransitionListener()

    closing = true
    popup.setAttribute('data-closing', '')
    backdrop?.setAttribute('data-closing', '')

    let finished = false
    const finish = () => {
      if (finished)
        return
      finished = true
      if (deferCleanup) {
        clearTimer()
        clearTransitionListener()
        closing = false
        onComplete()
        return
      }
      cancel(popup, backdrop)
      onComplete()
    }

    if (canGpu) {
      const gen = ++animGeneration
      popup.setAttribute('data-gpu-anim', 'close')
      // Single unified GPU layer: card, header, chips, and footer tuck away together -> zero white flash.
      const popupAnim = popup.animate(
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
      registerAnim(popupAnim)

      if (backdrop && typeof backdrop.animate === 'function') {
        backdrop.setAttribute('data-gpu-anim', 'close')
        const backdropAnim = backdrop.animate(
          [
            { opacity: liveBackdropOpacity ?? 1 },
            { opacity: 0 },
          ],
          { duration: SPOTLIGHT_CLOSE_MS, easing: SPOTLIGHT_CLOSE_EASE, fill: 'forwards' },
        )
        registerAnim(backdropAnim)
      }

      fallbackTimer = setTimeout(finish, DESKTOP_GPU_CLOSE_FALLBACK_MS)
      void popupAnim.finished.then(() => {
        if (gen === animGeneration) {
          finish()
        }
      }, () => {})
      return
    }

    // Mobile full-screen sheet: `[data-browse-surface]` fades opacity over 220ms ease-out.
    const onTransitionEnd = (event: Event) => {
      const isSurface = event.target instanceof Element && event.target.hasAttribute('data-browse-surface')
      if (
        (event.target === popup || isSurface)
        && (event as TransitionEvent).propertyName === 'opacity'
        && closing
        && !popup.hasAttribute('data-gpu-anim')
      ) {
        finish()
      }
    }
    transitionTarget = popup
    transitionListener = onTransitionEnd
    popup.addEventListener('transitionend', onTransitionEnd)
    fallbackTimer = setTimeout(
      finish,
      mobile
        ? MOBILE_FADE_FALLBACK_MS
        : DESKTOP_FADE_FALLBACK_MS,
    )
  }

  return {
    animateOpen,
    animateClose,
    isClosing: () => closing,
    cancel,
    dispose: cancel,
  }
}
