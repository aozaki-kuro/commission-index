import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import type { CommissionListCommittedDetail } from '@features/home/listing/listingContracts'
import { COMMISSION_LIST_COMMITTED_EVENT, COMMISSION_LIST_ROOT_ID } from '@features/home/listing/listingConstants'
import { prefersReducedMotion } from '@lib/utils/prefersReducedMotion'

export type AfterlightTransitionKind = 'view-switch' | 'theme' | 'locale'

interface ViewTransitionLike {
  finished: Promise<void>
  ready: Promise<void>
  updateCallbackDone: Promise<void>
  skipTransition?: () => void
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void | Promise<void>) => ViewTransitionLike
}

export interface AfterlightViewTransitionOptions {
  kind: AfterlightTransitionKind
  update: () => void | Promise<void>
  win?: Window
  doc?: Document
  onBeforeStart?: () => void
  onReady?: () => void
  onFinished?: () => void
}

export interface AfterlightViewTransitionResult {
  usedViewTransition: boolean
  updateDone: Promise<void>
  finished: Promise<void>
}

const APPLE_ENTER_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'
const APPLE_EXIT_EASING = 'cubic-bezier(0.4, 0, 0.2, 1)'
const ARCHIVED_DIR_EXPAND_MS = 300
const ARCHIVED_DIR_COLLAPSE_MS = 190
const OPENING_PLATE_EXPAND_MS = 300
const OPENING_PLATE_COLLAPSE_MS = 200
const SEARCH_PANEL_REVEAL_MS = 240
const THEME_GLYPH_FLIP_MS = 360
const COMMIT_WAIT_TIMEOUT_MS = 120

const activeTransitions = new WeakMap<Document, ViewTransitionLike>()

function supportsWaapi(el: Element): el is HTMLElement & { animate: Element['animate'] } {
  return typeof (el as HTMLElement).animate === 'function'
}

/**
 * Runs a DOM state update inside `document.startViewTransition()` when supported and motion is
 * enabled, scoping `html[data-vt-kind]` for tailored CSS transitions and always cleaning up on
 * completion or interruption. Falls back synchronously in jsdom, reduced-motion, or hidden tabs.
 */
export function runAfterlightViewTransition({
  kind,
  update,
  win = window,
  doc = win.document,
  onBeforeStart,
  onReady,
  onFinished,
}: AfterlightViewTransitionOptions): AfterlightViewTransitionResult {
  const vtDoc = doc as DocumentWithViewTransition
  const canAnimate = typeof vtDoc.startViewTransition === 'function'
    && !prefersReducedMotion(win)
    && doc.visibilityState !== 'hidden'

  if (!canAnimate) {
    onBeforeStart?.()
    const maybePromise = update()
    const updateDone = Promise.resolve(maybePromise).then(() => {
      onReady?.()
      onFinished?.()
    })
    return {
      usedViewTransition: false,
      updateDone,
      finished: updateDone,
    }
  }

  const prev = activeTransitions.get(doc)
  if (prev) {
    try {
      prev.skipTransition?.()
    }
    catch {
      // Ignore if previous transition already settled.
    }
  }

  doc.documentElement.dataset.vtKind = kind
  onBeforeStart?.()

  let vt: ViewTransitionLike
  try {
    vt = vtDoc.startViewTransition!(() => update())
  }
  catch {
    delete doc.documentElement.dataset.vtKind
    const fallbackDone = Promise.resolve(update()).then(() => {
      onReady?.()
      onFinished?.()
    })
    return {
      usedViewTransition: false,
      updateDone: fallbackDone,
      finished: fallbackDone,
    }
  }

  activeTransitions.set(doc, vt)

  vt.ready.then(
    () => {
      if (activeTransitions.get(doc) === vt) {
        onReady?.()
      }
    },
    () => {
      // Transition skipped or aborted before ready; finished handler still cleans up.
    },
  )

  const finished = vt.finished.catch(() => {}).finally(() => {
    if (activeTransitions.get(doc) === vt) {
      activeTransitions.delete(doc)
      delete doc.documentElement.dataset.vtKind
    }
    onFinished?.()
  })

  const updateDone = vt.updateCallbackDone.catch(() => {})

  return {
    usedViewTransition: true,
    updateDone,
    finished,
  }
}

/**
 * Resolves right after React `<CommissionListView />` commits the requested `viewMode` (and any
 * synchronous `COMMISSION_LIST_COMMITTED_EVENT` scroll-restore listener finishes), capped by a
 * short timeout so a View Transition can never stall.
 */
export function waitForCommissionListCommit(
  win: Window,
  doc: Document,
  expectedViewMode: CommissionViewMode,
  timeoutMs = COMMIT_WAIT_TIMEOUT_MS,
): Promise<void> {
  const listRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
  if (!listRoot || listRoot.dataset.commissionListHydrated !== 'true') {
    return Promise.resolve()
  }

  return new Promise<void>((resolve) => {
    let settled = false
    let timerId: ReturnType<typeof setTimeout> | null = null

    function finish() {
      if (settled)
        return
      settled = true
      win.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted)
      if (timerId !== null) {
        clearTimeout(timerId)
        timerId = null
      }
      // Yield one microtask so synchronous scroll-restore listeners registered on the same event
      // finish before `startViewTransition` captures the new-state snapshot.
      void Promise.resolve().then(resolve)
    }

    function onCommitted(event: Event) {
      const detail = (event as CustomEvent<Partial<CommissionListCommittedDetail> | undefined>).detail
      if (detail?.viewMode && detail.viewMode !== expectedViewMode)
        return
      finish()
    }

    win.addEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted)
    timerId = setTimeout(finish, timeoutMs)
  })
}

/**
 * Tactile 180deg flip on the theme toggle glyph (`◐`) synchronized with light/dark switches.
 */
export function animateThemeGlyphFlip(
  toDark: boolean,
  win: Window = window,
  doc: Document = win.document,
): void {
  if (prefersReducedMotion(win))
    return
  const glyph = doc.querySelector<HTMLElement>('#theme-corner-btn .theme-glyph')
  if (!glyph || !supportsWaapi(glyph))
    return

  for (const anim of glyph.getAnimations?.() ?? []) {
    anim.cancel()
  }

  const fromDeg = toDark ? 0 : 180
  const toDeg = toDark ? 180 : 360
  glyph.animate(
    [
      { transform: `rotate(${fromDeg}deg) scale(0.92)` },
      { transform: `rotate(${toDeg}deg) scale(1)` },
    ],
    {
      duration: THEME_GLYPH_FLIP_MS,
      easing: APPLE_ENTER_EASING,
    },
  )
}

/**
 * Lightweight compositor dissolve for the incoming commission panel on user-triggered view
 * switches, avoiding full-document GPU snapshots of tall 147-card lists on mobile WebKit.
 */
export function animateCommissionPanelEnter(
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
      { opacity: 0.15, transform: 'translateY(6px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ],
    {
      duration: 260,
      easing: APPLE_ENTER_EASING,
    },
  )
}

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

const SUPPRESS_OPENING_PLATE_FLIP_KEY = 'suppressOpeningPlateFlip'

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
    // readers under `prefers-reduced-motion` when `[overflow-anchor:none]` is active.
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

export interface ArchivedDirectoryFlipController {
  toggle: (nextExpanded: boolean) => void
  cancel: () => void
}

/**
 * Pure GPU compositor FLIP controller for the inline `Archived N` directory list (`#dir-archived-list`).
 * Animates only `transform` and `opacity` (zero `height` / `grid-template-rows` layout animation),
 * gliding `.dir-foot` (including the directory floor hairline), the commission listing, and the
 * colophon footer smoothly into place on both expand and collapse, with safe mid-flight reversal.
 */
export function createArchivedDirectoryFlipController({
  win = window,
  doc = win.document,
  listId,
}: {
  win?: Window
  doc?: Document
  listId: string
}): ArchivedDirectoryFlipController {
  let runningAnimations: Animation[] = []
  let collapseRunId = 0

  const getFollowers = (): HTMLElement[] => {
    const els: Array<HTMLElement | null> = [
      doc.querySelector<HTMLElement>('#directory .dir-foot'),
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

  const toggle = (nextExpanded: boolean) => {
    const list = doc.getElementById(listId)
    if (!list)
      return

    const canAnimate = !prefersReducedMotion(win) && supportsWaapi(list)
    const dirFoot = doc.querySelector<HTMLElement>('#directory .dir-foot')
    const wasAnimating = runningAnimations.length > 0

    // Sample current visual geometry & opacity BEFORE cancelling active WAAPI animations so
    // mid-flight reversals continue smoothly from the exact on-screen position instead of jumping.
    const visualBeforeTop = canAnimate && dirFoot
      ? dirFoot.getBoundingClientRect().top
      : 0
    const rawVisualOpacity = canAnimate && !list.hidden
      ? Number.parseFloat(win.getComputedStyle(list).opacity)
      : 0
    const visualOpacity = Number.isFinite(rawVisualOpacity)
      ? Math.max(0, Math.min(1, rawVisualOpacity))
      : (list.hidden ? 0 : 1)

    cancel()

    if (nextExpanded) {
      const startOpacity = wasAnimating && !list.hidden
        ? visualOpacity
        : 0
      list.hidden = false

      if (!canAnimate)
        return

      const targetTop = dirFoot
        ? dirFoot.getBoundingClientRect().top
        : 0
      const deltaY = targetTop - visualBeforeTop
      const startLiftPx = Math.round(-8 * (1 - startOpacity))

      const nextAnims: Animation[] = [
        list.animate(
          [
            { opacity: startOpacity, transform: `translateY(${startLiftPx}px)` },
            { opacity: 1, transform: 'translateY(0)' },
          ],
          {
            duration: ARCHIVED_DIR_EXPAND_MS,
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
                duration: ARCHIVED_DIR_EXPAND_MS,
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

    // Collapse
    if (!canAnimate || list.hidden) {
      list.hidden = true
      return
    }

    const layoutExpandedTop = dirFoot
      ? dirFoot.getBoundingClientRect().top
      : 0
    // Measure exact collapsed layout position synchronously without painting the hidden frame.
    list.hidden = true
    const collapsedTop = dirFoot
      ? dirFoot.getBoundingClientRect().top
      : 0
    const endOffset = collapsedTop - layoutExpandedTop
    if (Math.abs(endOffset) <= 0.5) {
      return
    }
    list.hidden = false

    const startOffset = wasAnimating
      ? visualBeforeTop - layoutExpandedTop
      : 0
    const startOpacity = wasAnimating
      ? visualOpacity
      : 1
    const runId = ++collapseRunId
    const nextAnims: Animation[] = [
      list.animate(
        [
          { opacity: startOpacity, transform: 'translateY(0)' },
          { opacity: 0, transform: 'translateY(-6px)' },
        ],
        {
          duration: ARCHIVED_DIR_COLLAPSE_MS,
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
            duration: ARCHIVED_DIR_COLLAPSE_MS,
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
      list.hidden = true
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

  return { toggle, cancel }
}
