import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import { prefersReducedMotion } from '@lib/utils/prefersReducedMotion'
import { APPLE_ENTER_EASING, APPLE_EXIT_EASING, supportsWaapi } from './afterlightCoreMotion'

const OPENING_PLATE_EXPAND_MS = 300
const OPENING_PLATE_COLLAPSE_MS = 200
const SEARCH_PANEL_REVEAL_MS = 240
const SUPPRESS_OPENING_PLATE_FLIP_KEY = 'suppressOpeningPlateFlip'

/**
 * Subtle compositor opacity dissolve for the active commission panel when toggling between
 * gallery mode and active search results. Uses opacity only so it composes cleanly inside
 * `[data-home-scroll-restore-shell="true"]` while `#opening-plate` FLIP animates `transform`.
 */
export function animateSearchPanelTransition(
  expectedViewMode?: CommissionViewMode,
  win: Window = window,
  doc: Document = win.document,
): void {
  if (prefersReducedMotion(win))
    return
  const panel = doc.querySelector<HTMLElement>('[data-commission-view-panel][data-commission-view-active="true"]')
  if (!panel || !supportsWaapi(panel))
    return
  if (expectedViewMode && panel.dataset.commissionViewPanel !== expectedViewMode)
    return

  for (const anim of panel.getAnimations?.() ?? []) {
    anim.cancel()
  }

  panel.animate(
    [
      { opacity: 0.25 },
      { opacity: 1 },
    ],
    {
      duration: SEARCH_PANEL_REVEAL_MS,
      easing: APPLE_ENTER_EASING,
    },
  )
}

export function suppressNextOpeningPlateFlip(doc: Document = document): void {
  doc.documentElement.dataset[SUPPRESS_OPENING_PLATE_FLIP_KEY] = 'true'
}

export function consumeOpeningPlateFlipSuppression(doc: Document = document): boolean {
  if (doc.documentElement.dataset[SUPPRESS_OPENING_PLATE_FLIP_KEY] !== 'true')
    return false
  delete doc.documentElement.dataset[SUPPRESS_OPENING_PLATE_FLIP_KEY]
  return true
}

export interface OpeningPlateFlipController {
  setHidden: (nextHidden: boolean, options?: { immediate?: boolean }) => void
  cancel: () => void
}

/**
 * Pure GPU compositor FLIP controller for `#opening-plate` when entering or clearing search.
 * Keeps `#opening-plate` (and its decoded LCP `<img>`) mounted in the DOM, animating only
 * `transform` and `opacity` on the plate and its downstream followers (`#directory`,
 * `#commission-search`, listing shell, `.colophon-footer`), with safe mid-flight reversal and
 * off-screen viewport guarding so deep-scroll search clears never yank the reader's viewport.
 */
export function createOpeningPlateFlipController({
  win = window,
  doc = win.document,
  plateId = 'opening-plate',
}: {
  win?: Window
  doc?: Document
  plateId?: string
} = {}): OpeningPlateFlipController {
  let runningAnimations: Animation[] = []
  let collapseRunId = 0

  const getFollowers = (): HTMLElement[] => {
    const els: Array<HTMLElement | null> = [
      doc.getElementById('directory'),
      doc.getElementById('commission-search'),
      doc.querySelector<HTMLElement>('[data-home-scroll-restore-shell="true"]'),
      doc.querySelector<HTMLElement>('.colophon-footer'),
    ]
    return els.filter((el): el is HTMLElement => el !== null)
  }

  const cancel = () => {
    collapseRunId += 1
    for (const anim of runningAnimations) {
      try {
        anim.cancel()
      }
      catch {
        // Ignore already-finished animations.
      }
    }
    runningAnimations = []
  }

  const setHidden = (nextHidden: boolean, options: { immediate?: boolean } = {}) => {
    const plate = doc.getElementById(plateId)
    if (!plate)
      return

    const anchor = doc.getElementById('directory')
    const wasAnimating = runningAnimations.length > 0

    if (options.immediate) {
      cancel()
      plate.hidden = nextHidden
      return
    }

    const viewportH = win.innerHeight || 800

    const applyHiddenWithScrollCompensation = (targetHidden: boolean) => {
      if (!anchor) {
        plate.hidden = targetHidden
        return
      }
      const beforeTop = anchor.getBoundingClientRect().top
      plate.hidden = targetHidden
      const afterTop = anchor.getBoundingClientRect().top
      const shiftY = afterTop - beforeTop
      if (Math.abs(shiftY) > 0.5 && typeof win.scrollBy === 'function') {
        win.scrollBy(0, shiftY)
      }
    }

    // Viewport guard: skip FLIP when the opening region is completely off-screen above/below so
    // clearing or starting search deep in the gallery never yanks the reader's active view.
    // Runs BEFORE the reduced-motion / WAAPI gate so off-screen scroll compensation still protects
    // readers under `prefers-reduced-motion` when `overflow-anchor: none` is active.
    if (!wasAnimating) {
      if (nextHidden && !plate.hidden) {
        const plateRect = plate.getBoundingClientRect()
        if (plateRect.bottom <= 0) {
          applyHiddenWithScrollCompensation(true)
          return
        }
        if (plateRect.height <= 0 || plateRect.top >= viewportH) {
          plate.hidden = true
          return
        }
      }
      else if (!nextHidden && plate.hidden) {
        const anchorRect = anchor?.getBoundingClientRect()
        if (anchorRect && anchorRect.top < -240) {
          applyHiddenWithScrollCompensation(false)
          return
        }
        if (anchorRect && anchorRect.top >= viewportH) {
          plate.hidden = false
          return
        }
      }
    }

    const canAnimate = !prefersReducedMotion(win) && supportsWaapi(plate)
    if (!canAnimate) {
      cancel()
      plate.hidden = nextHidden
      return
    }

    const visualBeforeTop = anchor
      ? anchor.getBoundingClientRect().top
      : 0
    const computedPlate = !plate.hidden
      ? win.getComputedStyle(plate)
      : null
    const rawVisualOpacity = computedPlate
      ? Number.parseFloat(computedPlate.opacity)
      : 0
    const visualOpacity = Number.isFinite(rawVisualOpacity)
      ? Math.max(0, Math.min(1, rawVisualOpacity))
      : (plate.hidden ? 0 : 1)
    const visualPlateTransform = wasAnimating
      && computedPlate?.transform
      && computedPlate.transform !== 'none'
      ? computedPlate.transform
      : 'translateY(0) scale(1)'

    cancel()

    if (!nextHidden) {
      if (!plate.hidden && !wasAnimating)
        return
      const startOpacity = wasAnimating && !plate.hidden
        ? visualOpacity
        : 0
      plate.hidden = false

      const targetTop = anchor
        ? anchor.getBoundingClientRect().top
        : 0
      const deltaY = targetTop - visualBeforeTop
      const startLiftPx = Math.round(-10 * (1 - startOpacity))
      const startScale = Number((0.992 + 0.008 * startOpacity).toFixed(4))

      const nextAnims: Animation[] = [
        plate.animate(
          [
            { opacity: startOpacity, transform: `translateY(${startLiftPx}px) scale(${startScale})` },
            { opacity: 1, transform: 'translateY(0) scale(1)' },
          ],
          {
            duration: OPENING_PLATE_EXPAND_MS,
            easing: APPLE_ENTER_EASING,
          },
        ),
      ]

      if (Math.abs(deltaY) > 0.5) {
        for (const follower of getFollowers()) {
          if (!supportsWaapi(follower))
            continue
          nextAnims.push(
            follower.animate(
              [
                { transform: `translateY(${-deltaY}px)` },
                { transform: 'translateY(0)' },
              ],
              {
                duration: OPENING_PLATE_EXPAND_MS,
                easing: APPLE_ENTER_EASING,
              },
            ),
          )
        }
      }

      runningAnimations = nextAnims
      void Promise.allSettled(nextAnims.map(anim => anim.finished)).then(() => {
        if (runningAnimations === nextAnims) {
          runningAnimations = []
        }
      })
      return
    }

    // Collapse `#opening-plate` smoothly on search entry.
    if (plate.hidden)
      return

    const layoutExpandedTop = anchor
      ? anchor.getBoundingClientRect().top
      : 0
    // Measure exact collapsed layout position synchronously without painting the hidden frame.
    plate.hidden = true
    const collapsedTop = anchor
      ? anchor.getBoundingClientRect().top
      : 0
    const endOffset = collapsedTop - layoutExpandedTop
    if (Math.abs(endOffset) <= 0.5) {
      return
    }
    plate.hidden = false

    const startOffset = wasAnimating
      ? visualBeforeTop - layoutExpandedTop
      : 0
    const startOpacity = wasAnimating
      ? visualOpacity
      : 1
    const runId = ++collapseRunId

    const nextAnims: Animation[] = [
      plate.animate(
        [
          { opacity: startOpacity, transform: visualPlateTransform },
          { opacity: 0, transform: 'translateY(-8px) scale(0.992)' },
        ],
        {
          duration: OPENING_PLATE_COLLAPSE_MS,
          easing: APPLE_EXIT_EASING,
          fill: 'forwards',
        },
      ),
    ]

    for (const follower of getFollowers()) {
      if (!supportsWaapi(follower))
        continue
      nextAnims.push(
        follower.animate(
          [
            { transform: `translateY(${startOffset}px)` },
            { transform: `translateY(${endOffset}px)` },
          ],
          {
            duration: OPENING_PLATE_COLLAPSE_MS,
            easing: APPLE_EXIT_EASING,
            fill: 'forwards',
          },
        ),
      )
    }

    runningAnimations = nextAnims
    void Promise.allSettled(nextAnims.map(anim => anim.finished)).then(() => {
      if (runId !== collapseRunId)
        return
      plate.hidden = true
      for (const anim of nextAnims) {
        try {
          anim.cancel()
        }
        catch {
          // Ignore already-cancelled animations.
        }
      }
      if (runningAnimations === nextAnims) {
        runningAnimations = []
      }
    })
  }

  return { setHidden, cancel }
}
