const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'
// Apple spring deceleration shared across the search strip and mobile capsule morph.
const BAR_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'
const CONTENT_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const CONTRACT_MS = 280
const EXPAND_MS = 260

function prefersReducedMotion(win: Window) {
  return win.matchMedia?.(REDUCED_MOTION_QUERY).matches ?? false
}

function hasUsableWidth(rect: DOMRect | null | undefined): rect is DOMRect {
  return Boolean(rect && rect.width > 0 && rect.height > 0)
}

export interface SearchBarTransitionController {
  /**
   * Contracts `#search-browse-trigger` from the full active-bar width right-to-left back to its compact width,
   *  pulling the featured tag row smoothly into view right behind the contracting edge.
   */
  animateContractToIdle: (fromWidthPx: number) => boolean
  /** Expands `[data-search-active-pill]` smoothly left-to-right from the compact trigger width to full column width. */
  animateExpandToActive: (fromWidthPx: number) => boolean
  isAnimating: () => boolean
  cancel: () => void
}

export function createSearchBarTransition({
  popularRowEl,
  browseTriggerEl,
  keywordListEl,
  activePillEl,
  activeEditEl,
  clearBtnEl,
  win = window,
}: {
  popularRowEl: HTMLElement | null
  browseTriggerEl: HTMLElement | null
  keywordListEl: HTMLElement | null
  activePillEl: HTMLElement | null
  activeEditEl: HTMLElement | null
  clearBtnEl: HTMLElement | null
  win?: Window
}): SearchBarTransitionController {
  let activeAnimations: Animation[] = []
  let generation = 0
  let animating = false

  const clearInlineStyles = () => {
    if (popularRowEl) {
      popularRowEl.style.overflowX = ''
      popularRowEl.style.contain = ''
    }
    if (browseTriggerEl) {
      browseTriggerEl.style.overflow = ''
      browseTriggerEl.style.whiteSpace = ''
    }
    if (activePillEl) {
      activePillEl.style.overflow = ''
      activePillEl.style.contain = ''
    }
  }

  const cancel = () => {
    generation += 1
    animating = false
    for (const anim of activeAnimations) {
      try {
        anim.cancel()
      }
      catch {
        // Ignore already-cancelled animations.
      }
    }
    activeAnimations = []
    clearInlineStyles()
  }

  const animateContractToIdle = (fromWidthPx: number) => {
    cancel()
    if (
      !popularRowEl
      || !browseTriggerEl
      || typeof browseTriggerEl.animate !== 'function'
      || prefersReducedMotion(win)
      || fromWidthPx <= 0
    ) {
      return false
    }

    const triggerRect = browseTriggerEl.getBoundingClientRect()
    if (!hasUsableWidth(triggerRect) || fromWidthPx <= triggerRect.width + 8)
      return false

    const gen = ++generation
    animating = true

    // Clip horizontal overflow inside the 34px strip (without clipping vertical focus rings) and isolate layout
    // inside the strip so contracting the trigger button never reflows the commission listing below.
    popularRowEl.style.overflowX = 'clip'
    popularRowEl.style.contain = 'layout style'
    browseTriggerEl.style.overflow = 'hidden'
    browseTriggerEl.style.whiteSpace = 'nowrap'

    const anims: Animation[] = []
    const aTrigger = browseTriggerEl.animate(
      [
        { width: `${fromWidthPx}px` },
        { width: `${triggerRect.width}px` },
      ],
      { duration: CONTRACT_MS, easing: BAR_EASE },
    )
    anims.push(aTrigger)

    // Keep the search icon pinned at x = 12px while fading the trigger text & ⌘K badge immediately with no blank frame.
    for (const child of browseTriggerEl.children) {
      if (!(child instanceof HTMLElement) || child.tagName.toLowerCase() === 'svg')
        continue
      if (typeof child.animate !== 'function')
        continue
      anims.push(
        child.animate(
          [
            { opacity: 0 },
            { opacity: 1 },
          ],
          {
            duration: 160,
            delay: 0,
            fill: 'both',
            easing: 'ease-out',
          },
        ),
      )
    }

    // Flex reflow already pulls `#search-keyword-list` smoothly right-to-left behind the contracting trigger edge;
    // fade opacity only so there is no competing double horizontal motion.
    if (keywordListEl && typeof keywordListEl.animate === 'function') {
      anims.push(
        keywordListEl.animate(
          [
            { opacity: 0 },
            { opacity: 1 },
          ],
          {
            duration: 220,
            delay: 20,
            fill: 'both',
            easing: CONTENT_EASE,
          },
        ),
      )
    }

    activeAnimations = anims
    void aTrigger.finished.then(() => {
      if (gen === generation)
        cancel()
    }, () => {})
    return true
  }

  const animateExpandToActive = (fromWidthPx: number) => {
    cancel()
    if (
      !activePillEl
      || typeof activePillEl.animate !== 'function'
      || prefersReducedMotion(win)
      || fromWidthPx <= 0
    ) {
      return false
    }

    const activeRect = activePillEl.getBoundingClientRect()
    if (!hasUsableWidth(activeRect) || activeRect.width <= fromWidthPx + 8)
      return false

    const gen = ++generation
    animating = true

    activePillEl.style.overflow = 'hidden'
    activePillEl.style.contain = 'layout style'

    const anims: Animation[] = []
    const aPill = activePillEl.animate(
      [
        { width: `${fromWidthPx}px` },
        { width: `${activeRect.width}px` },
      ],
      { duration: EXPAND_MS, easing: BAR_EASE },
    )
    anims.push(aPill)

    if (activeEditEl) {
      for (const child of activeEditEl.children) {
        if (!(child instanceof HTMLElement) || child.tagName.toLowerCase() === 'svg')
          continue
        if (typeof child.animate !== 'function')
          continue
        anims.push(
          child.animate(
            [
              { opacity: 0 },
              { opacity: 1 },
            ],
            {
              duration: 160,
              delay: 40,
              fill: 'both',
              easing: 'ease-out',
            },
          ),
        )
      }
    }

    if (clearBtnEl && typeof clearBtnEl.animate === 'function') {
      anims.push(
        clearBtnEl.animate(
          [
            { opacity: 0, transform: 'scale(0.85)' },
            { opacity: 1, transform: 'scale(1)' },
          ],
          {
            duration: 160,
            delay: 60,
            fill: 'both',
            easing: CONTENT_EASE,
          },
        ),
      )
    }

    activeAnimations = anims
    void aPill.finished.then(() => {
      if (gen === generation)
        cancel()
    }, () => {})
    return true
  }

  return {
    animateContractToIdle,
    animateExpandToActive,
    isAnimating: () => animating,
    cancel,
  }
}
