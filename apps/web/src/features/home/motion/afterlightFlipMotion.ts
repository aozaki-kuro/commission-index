import { prefersReducedMotion } from '@lib/utils/prefersReducedMotion'
import { APPLE_ENTER_EASING, APPLE_EXIT_EASING, supportsWaapi } from './afterlightCoreMotion'

const ARCHIVED_DIR_EXPAND_MS = 300
const ARCHIVED_DIR_COLLAPSE_MS = 190
const INDEX_ARCHIVED_EXPAND_MS = 280
const INDEX_ARCHIVED_COLLAPSE_MS = 200
const INDEX_ARCHIVED_FADE_IN_MS = 220
const INDEX_ARCHIVED_FADE_OUT_MS = 150

export interface ArchivedDirectoryFlipController {
  toggle: (nextExpanded: boolean) => void
  cancel: () => void
}

/**
 * Pure GPU compositor FLIP controller for the inline `Archived N` directory list (`#dir-archived-list`).
 * Animates only `transform` and `opacity` (zero `height` / `grid-template-rows` layout animation),
 * gliding `.dir-floor` (the single bottom hairline anchor), the commission listing, and the
 * colophon footer smoothly into place on both expand and collapse while `.dir-modes` remains
 * motionless, with safe mid-flight reversal.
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
