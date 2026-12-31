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

export const APPLE_ENTER_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'
export const APPLE_EXIT_EASING = 'cubic-bezier(0.4, 0, 0.2, 1)'
const THEME_GLYPH_FLIP_MS = 360
const COMMIT_WAIT_TIMEOUT_MS = 120

const activeTransitions = new WeakMap<Document, ViewTransitionLike>()

export function supportsWaapi(el: Element): el is HTMLElement & { animate: Element['animate'] } {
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
