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
 * gliding `.dir-floor` (the single bottom hairline anchor), the commission listing, and the
 * colophon footer smoothly into place on both expand and collapse while `.dir-tools` and
 * `.dir-modes` remain motionless, with safe mid-flight reversal.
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

  const getFloorAnchor = (): HTMLElement | null =>
    doc.querySelector<HTMLElement>('#directory .dir-floor')
    ?? doc.querySelector<HTMLElement>('#directory .dir-foot')

  const getFollowers = (): HTMLElement[] => {
    const els: Array<HTMLElement | null> = [
      getFloorAnchor(),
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
    const dirFloor = getFloorAnchor()
    const wasAnimating = runningAnimations.length > 0

    // Sample current visual geometry & opacity BEFORE cancelling active WAAPI animations so
    // mid-flight reversals continue smoothly from the exact on-screen position instead of jumping.
    const visualBeforeTop = canAnimate && dirFloor
      ? dirFloor.getBoundingClientRect().top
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

      const targetTop = dirFloor
        ? dirFloor.getBoundingClientRect().top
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

    const layoutExpandedTop = dirFloor
      ? dirFloor.getBoundingClientRect().top
      : 0
    // Measure exact collapsed layout position synchronously without painting the hidden frame.
    list.hidden = true
    const collapsedTop = dirFloor
      ? dirFloor.getBoundingClientRect().top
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

const INDEX_ARCHIVED_EXPAND_MS = 280
const INDEX_ARCHIVED_COLLAPSE_MS = 200
const INDEX_ARCHIVED_FADE_IN_MS = 220
const INDEX_ARCHIVED_FADE_OUT_MS = 150

function parseComputedTranslateY(el: HTMLElement, win: Window): number {
  const raw = win.getComputedStyle(el).transform
  if (!raw || raw === 'none')
    return 0
  if (raw.startsWith('matrix3d(')) {
    const parts = raw.slice(9, -1).split(',')
    const ty = Number.parseFloat(parts[13] ?? '0')
    return Number.isFinite(ty)
      ? ty
      : 0
  }
  if (raw.startsWith('matrix(')) {
    const parts = raw.slice(7, -1).split(',')
    const ty = Number.parseFloat(parts[5] ?? '0')
    return Number.isFinite(ty)
      ? ty
      : 0
  }
  return 0
}

/**
 * Pure GPU compositor counter-translated disclosure controller for `#index-archived-list` inside
 * `#index-dialog` (works seamlessly on both mobile adaptive-height sheet and desktop 100dvh book-TOC
 * sidebar). Animates strictly `transform` and `opacity` — never `height` or `grid-template-rows` —
 * matching the pre-redesign Hamburger / Sidebar GPU curtain technique with mid-flight reversal and
 * scroll-clamp compensation.
 */
export function createIndexArchivedFlipController({
  win = window,
  doc = win.document,
  dialogId,
  listId,
}: {
  win?: Window
  doc?: Document
  dialogId: string
  listId: string
}): ArchivedDirectoryFlipController {
  let runningAnimations: Animation[] = []
  let collapseRunId = 0

  const getTopCarriers = (dialog: HTMLElement): HTMLElement[] => {
    const candidates: Array<HTMLElement | null> = [
      dialog.querySelector<HTMLElement>('.index-sheet-top'),
      dialog.querySelector<HTMLElement>('.index-sheet-modes'),
      dialog.querySelector<HTMLElement>('#index-sheet-filter'),
      dialog.querySelector<HTMLElement>('#index-names-character'),
      dialog.querySelector<HTMLElement>('#index-archived-annex'),
    ]
    return candidates.filter((el): el is HTMLElement => el !== null && !el.hidden)
  }

  const setListInert = (list: HTMLElement, value: boolean) => {
    list.inert = value
    if (value) {
      list.setAttribute('inert', '')
    }
    else {
      list.removeAttribute('inert')
    }
  }

  const finishDialogTransformTransition = (dialog: HTMLElement) => {
    if (typeof dialog.getAnimations !== 'function')
      return
    for (const anim of dialog.getAnimations()) {
      if ('transitionProperty' in anim && (anim as { transitionProperty?: string }).transitionProperty === 'transform') {
        try {
          anim.finish()
        }
        catch {
          // Ignore transitions that cannot finish synchronously.
        }
      }
    }
  }

  const evacuateFocusFromList = (dialog: HTMLElement, list: HTMLElement) => {
    if (doc.activeElement && list.contains(doc.activeElement)) {
      const toggleBtn = dialog.querySelector<HTMLElement>('[data-toggle-index-archived="true"]')
      toggleBtn?.focus({ preventScroll: true })
    }
  }

  const clearAnimatingAttr = () => {
    const list = doc.getElementById(listId)
    if (list) {
      delete list.dataset.animating
      setListInert(list, false)
    }
    const dialog = doc.getElementById(dialogId)
    if (dialog) {
      delete dialog.dataset.archivedAnimating
    }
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
    clearAnimatingAttr()
  }

  const toggle = (nextExpanded: boolean) => {
    const dialog = doc.getElementById(dialogId)
    const list = doc.getElementById(listId)
    if (!dialog || !list)
      return

    const content = list.querySelector<HTMLElement>('[data-index-archived-content="true"]')
    const foot = dialog.querySelector<HTMLElement>('.index-sheet-foot')
    const annex = dialog.querySelector<HTMLElement>('#index-archived-annex')
    const canAnimate = !prefersReducedMotion(win) && supportsWaapi(list)
    const wasAnimating = runningAnimations.length > 0

    // Sample live compositor state BEFORE cancelling active animations so rapid reversals
    // continue from each element's exact on-screen transform & opacity (including scrollShift).
    let sampledDialogTy = 0
    let sampledTopTy = 0
    let sampledFootTy = 0
    let sampledClipTy = 0
    let sampledContentTy = 0
    let sampledOpacity = list.hidden
      ? 0
      : 1
    if (canAnimate && wasAnimating && !list.hidden) {
      sampledDialogTy = parseComputedTranslateY(dialog, win)
      sampledTopTy = annex
        ? parseComputedTranslateY(annex, win)
        : 0
      sampledFootTy = foot
        ? parseComputedTranslateY(foot, win)
        : 0
      sampledClipTy = parseComputedTranslateY(list, win)
      sampledContentTy = content
        ? parseComputedTranslateY(content, win)
        : 0
      const opacityEl = content ?? list
      const rawOpacity = Number.parseFloat(win.getComputedStyle(opacityEl).opacity)
      if (Number.isFinite(rawOpacity)) {
        sampledOpacity = Math.max(0, Math.min(1, rawOpacity))
      }
    }

    cancel()

    if (!nextExpanded) {
      evacuateFocusFromList(dialog, list)
    }

    if (!canAnimate) {
      setListInert(list, false)
      list.hidden = !nextExpanded
      return
    }

    // Settle any in-flight dialog entrance CSS transform transition before measuring/animating
    // so dialog WAAPI transform never fights the sheet's opening transition.
    finishDialogTransformTransition(dialog)

    const readFootContentTop = () =>
      foot
        ? foot.getBoundingClientRect().top + dialog.scrollTop
        : 0

    if (nextExpanded) {
      const wasHidden = list.hidden
      const scrollTopBefore = dialog.scrollTop
      let collapsedDialogH = 0
      let collapsedFootTop = 0

      if (wasHidden) {
        collapsedDialogH = dialog.getBoundingClientRect().height
        collapsedFootTop = readFootContentTop()
        list.hidden = false
      }
      else {
        list.hidden = true
        collapsedDialogH = dialog.getBoundingClientRect().height
        collapsedFootTop = readFootContentTop()
        list.hidden = false
        dialog.scrollTop = scrollTopBefore
      }

      setListInert(list, false)

      const expandedDialogH = dialog.getBoundingClientRect().height
      const expandedFootTop = readFootContentTop()
      const clipH = list.getBoundingClientRect().height
      const deltaDialogH = expandedDialogH - collapsedDialogH
      const deltaFoot = expandedFootTop - collapsedFootTop

      if (clipH <= 0.5 && Math.abs(deltaDialogH) <= 0.5 && Math.abs(deltaFoot) <= 0.5)
        return

      const isReversing = wasAnimating && !wasHidden
      let openFraction = 0
      if (isReversing) {
        openFraction = content && clipH > 0
          ? Math.max(0, Math.min(1, 1 - sampledContentTy / clipH))
          : sampledOpacity
      }
      const closedFraction = 1 - openFraction
      const startOpacity = isReversing
        ? sampledOpacity
        : 0
      const startDialogTy = isReversing
        ? sampledDialogTy
        : -deltaDialogH
      const startTopTy = isReversing
        ? sampledTopTy
        : deltaDialogH
      const startFootTy = isReversing
        ? sampledFootTy
        : (deltaDialogH - deltaFoot)
      const startClipTy = isReversing
        ? sampledClipTy
        : -clipH
      const startContentTy = isReversing
        ? sampledContentTy
        : clipH

      const hasSlideMotion = Math.abs(startDialogTy) > 0.5
        || Math.abs(startTopTy) > 0.5
        || Math.abs(startFootTy) > 0.5
        || Math.abs(startClipTy) > 0.5
        || Math.abs(startContentTy) > 0.5
      if (!hasSlideMotion && startOpacity >= 0.99)
        return

      const slideDuration = Math.max(
        120,
        Math.round(INDEX_ARCHIVED_EXPAND_MS * Math.max(closedFraction, 0.35)),
      )
      const fadeDuration = Math.max(
        90,
        Math.round(INDEX_ARCHIVED_FADE_IN_MS * Math.max(1 - startOpacity, 0.35)),
      )
      const slideTiming: KeyframeAnimationOptions = {
        duration: slideDuration,
        easing: APPLE_ENTER_EASING,
      }
      const fadeTiming: KeyframeAnimationOptions = {
        duration: fadeDuration,
        easing: APPLE_ENTER_EASING,
      }

      list.dataset.animating = 'true'
      if (Math.abs(startDialogTy) > 0.5 && dialog.scrollTop === 0) {
        dialog.dataset.archivedAnimating = 'true'
      }
      const nextAnims: Animation[] = []

      if (Math.abs(startDialogTy) > 0.5 && supportsWaapi(dialog)) {
        nextAnims.push(
          dialog.animate(
            [
              { transform: `translateY(${startDialogTy}px)` },
              { transform: 'translateY(0)' },
            ],
            slideTiming,
          ),
        )
      }

      if (Math.abs(startTopTy) > 0.5) {
        for (const carrier of getTopCarriers(dialog)) {
          if (!supportsWaapi(carrier))
            continue
          nextAnims.push(
            carrier.animate(
              [
                { transform: `translateY(${startTopTy}px)` },
                { transform: 'translateY(0)' },
              ],
              slideTiming,
            ),
          )
        }
      }

      if (content && clipH > 0.5 && supportsWaapi(content)) {
        if (Math.abs(startClipTy) > 0.5) {
          nextAnims.push(
            list.animate(
              [
                { transform: `translateY(${startClipTy}px)` },
                { transform: 'translateY(0)' },
              ],
              slideTiming,
            ),
          )
        }
        if (Math.abs(startContentTy) > 0.5) {
          nextAnims.push(
            content.animate(
              [
                { transform: `translateY(${startContentTy}px)` },
                { transform: 'translateY(0)' },
              ],
              slideTiming,
            ),
          )
        }
        if (startOpacity < 0.99) {
          nextAnims.push(
            content.animate(
              [
                { opacity: startOpacity },
                { opacity: 1 },
              ],
              fadeTiming,
            ),
          )
        }
      }
      else {
        nextAnims.push(
          list.animate(
            [
              { opacity: startOpacity, transform: `translateY(${Math.round(-8 * closedFraction)}px)` },
              { opacity: 1, transform: 'translateY(0)' },
            ],
            slideTiming,
          ),
        )
      }

      if (foot && Math.abs(startFootTy) > 0.5 && supportsWaapi(foot)) {
        nextAnims.push(
          foot.animate(
            [
              { transform: `translateY(${startFootTy}px)` },
              { transform: 'translateY(0)' },
            ],
            slideTiming,
          ),
        )
      }

      if (nextAnims.length === 0) {
        clearAnimatingAttr()
        return
      }

      runningAnimations = nextAnims
      void Promise.allSettled(nextAnims.map(anim => anim.finished)).then(() => {
        if (runningAnimations === nextAnims) {
          runningAnimations = []
          clearAnimatingAttr()
        }
      })
      return
    }

    // Collapse
    if (list.hidden)
      return

    const scrollTopBefore = dialog.scrollTop
    const expandedDialogH = dialog.getBoundingClientRect().height
    const expandedFootTop = readFootContentTop()
    const clipH = list.getBoundingClientRect().height

    // Measure exact collapsed layout & scroll clamp synchronously without painting the hidden frame.
    list.hidden = true
    const collapsedDialogH = dialog.getBoundingClientRect().height
    const collapsedFootTop = readFootContentTop()
    const settledScrollTop = dialog.scrollTop
    const deltaDialogH = expandedDialogH - collapsedDialogH
    const deltaFoot = expandedFootTop - collapsedFootTop
    const scrollShift = Math.max(0, scrollTopBefore - settledScrollTop)

    if (clipH <= 0.5 && Math.abs(deltaDialogH) <= 0.5 && Math.abs(deltaFoot) <= 0.5) {
      setListInert(list, false)
      return
    }
    list.hidden = false
    dialog.scrollTop = scrollTopBefore

    // Mark the collapsing list inert so Tab cannot re-enter clipped links while sliding shut.
    setListInert(list, true)

    let openFraction = 1
    if (wasAnimating) {
      openFraction = content && clipH > 0
        ? Math.max(0, Math.min(1, 1 - sampledContentTy / clipH))
        : sampledOpacity
    }
    const startOpacity = wasAnimating
      ? sampledOpacity
      : 1
    const startDialogTy = wasAnimating
      ? sampledDialogTy
      : 0
    const startTopTy = wasAnimating
      ? sampledTopTy
      : 0
    const startFootTy = wasAnimating
      ? sampledFootTy
      : 0
    const startClipTy = wasAnimating
      ? sampledClipTy
      : 0
    const startContentTy = wasAnimating
      ? sampledContentTy
      : 0

    const endDialogTy = -deltaDialogH
    const endTopTy = deltaDialogH + scrollShift
    const endFootTy = deltaDialogH + scrollShift - deltaFoot
    const endClipTy = -clipH
    const endContentTy = clipH

    if (
      Math.abs(endDialogTy - startDialogTy) <= 0.5
      && Math.abs(endTopTy - startTopTy) <= 0.5
      && Math.abs(endFootTy - startFootTy) <= 0.5
      && Math.abs(endClipTy - startClipTy) <= 0.5
      && Math.abs(endContentTy - startContentTy) <= 0.5
      && startOpacity <= 0.01
    ) {
      list.hidden = true
      setListInert(list, false)
      return
    }

    const slideDuration = Math.max(
      100,
      Math.round(INDEX_ARCHIVED_COLLAPSE_MS * Math.max(openFraction, 0.35)),
    )
    const fadeDuration = Math.max(
      80,
      Math.round(INDEX_ARCHIVED_FADE_OUT_MS * Math.max(startOpacity, 0.35)),
    )
    const slideTiming: KeyframeAnimationOptions = {
      duration: slideDuration,
      easing: APPLE_EXIT_EASING,
      fill: 'forwards',
    }
    const fadeTiming: KeyframeAnimationOptions = {
      duration: fadeDuration,
      easing: APPLE_EXIT_EASING,
      fill: 'forwards',
    }

    const runId = ++collapseRunId
    list.dataset.animating = 'true'
    if ((Math.abs(startDialogTy) > 0.5 || Math.abs(endDialogTy) > 0.5) && dialog.scrollTop === 0) {
      dialog.dataset.archivedAnimating = 'true'
    }
    const nextAnims: Animation[] = []

    if ((Math.abs(startDialogTy) > 0.5 || Math.abs(endDialogTy) > 0.5) && supportsWaapi(dialog)) {
      nextAnims.push(
        dialog.animate(
          [
            { transform: `translateY(${startDialogTy}px)` },
            { transform: `translateY(${endDialogTy}px)` },
          ],
          slideTiming,
        ),
      )
    }

    if (Math.abs(startTopTy) > 0.5 || Math.abs(endTopTy) > 0.5) {
      for (const carrier of getTopCarriers(dialog)) {
        if (!supportsWaapi(carrier))
          continue
        nextAnims.push(
          carrier.animate(
            [
              { transform: `translateY(${startTopTy}px)` },
              { transform: `translateY(${endTopTy}px)` },
            ],
            slideTiming,
          ),
        )
      }
    }

    if (content && clipH > 0.5 && supportsWaapi(content)) {
      nextAnims.push(
        list.animate(
          [
            { transform: `translateY(${startClipTy}px)` },
            { transform: `translateY(${endClipTy}px)` },
          ],
          slideTiming,
        ),
        content.animate(
          [
            { transform: `translateY(${startContentTy}px)` },
            { transform: `translateY(${endContentTy}px)` },
          ],
          slideTiming,
        ),
        content.animate(
          [
            { opacity: startOpacity },
            { opacity: 0 },
          ],
          fadeTiming,
        ),
      )
    }
    else {
      nextAnims.push(
        list.animate(
          [
            { opacity: startOpacity, transform: 'translateY(0)' },
            { opacity: 0, transform: 'translateY(-6px)' },
          ],
          slideTiming,
        ),
      )
    }

    if (foot && (Math.abs(startFootTy) > 0.5 || Math.abs(endFootTy) > 0.5) && supportsWaapi(foot)) {
      nextAnims.push(
        foot.animate(
          [
            { transform: `translateY(${startFootTy}px)` },
            { transform: `translateY(${endFootTy}px)` },
          ],
          slideTiming,
        ),
      )
    }

    runningAnimations = nextAnims
    void Promise.allSettled(nextAnims.map(anim => anim.finished)).then(() => {
      if (runId !== collapseRunId)
        return
      list.hidden = true
      clearAnimatingAttr()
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
