import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { prefersReducedMotion } from '@lib/utils/prefersReducedMotion'

// Mirrors --ease-enter / --ease-exit in globals.css: the open uses the 240ms enter token, the close a quick exit.
export const SIDEBAR_DISCLOSURE_OPEN_MS = 240
export const SIDEBAR_DISCLOSURE_CLOSE_MS = 120
export const SIDEBAR_DISCLOSURE_OPEN_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'
export const SIDEBAR_DISCLOSURE_CLOSE_EASING = 'ease-in'

interface AnimateDisclosureOptions {
  clip: HTMLElement
  followers: HTMLElement[]
  open: boolean
  /**
   * Optional custom finisher for natural WAAPI completion (microtask). Receives a `cancel` callback so
   * callers can defer `animation.cancel()` until right after React commits `hidden=""` in a layout effect.
   */
  onFinish?: (cancel: () => void) => void
  onSettled?: () => void
  win?: Window
}

/**
 * Runs the GPU-only counter-translated disclosure slide (`transform + opacity` only; never height
 * or grid-row transitions, which WebKit lays out every frame on the main thread).
 * Returns a `cancel` handle that cancels any running WAAPI animations immediately without invoking
 * `onFinish`.
 */
export function animateSidebarDisclosureSlide({
  clip,
  followers,
  open,
  onFinish,
  onSettled,
  win = window,
}: AnimateDisclosureOptions): () => void {
  const content = clip.firstElementChild
  if (
    !(content instanceof HTMLElement)
    || typeof clip.animate !== 'function'
    || prefersReducedMotion(win)
  ) {
    onSettled?.()
    return () => {}
  }

  const height = clip.getBoundingClientRect().height
  if (height <= 0) {
    onSettled?.()
    return () => {}
  }

  const shut = { transform: `translateY(${-height}px)` }
  const counterShut = { transform: `translateY(${height}px)` }
  const rest = { transform: 'none' }
  const clipShut = { ...shut, opacity: 0 }
  const clipRest = { ...rest, opacity: 1 }
  const timing: KeyframeAnimationOptions = open
    ? { duration: SIDEBAR_DISCLOSURE_OPEN_MS, easing: SIDEBAR_DISCLOSURE_OPEN_EASING, fill: 'forwards' }
    : { duration: SIDEBAR_DISCLOSURE_CLOSE_MS, easing: SIDEBAR_DISCLOSURE_CLOSE_EASING, fill: 'forwards' }
  const frames = (closed: Keyframe, opened: Keyframe) => open
    ? [closed, opened]
    : [opened, closed]

  // The clip box moves while the content counter-moves and holds still, revealing the list like a
  // growing height without triggering layout; following siblings ride along in lockstep.
  const animations = [
    clip.animate(frames(clipShut, clipRest), timing),
    content.animate(frames(counterShut, rest), timing),
    ...followers.map(node => node.animate(frames(shut, rest), timing)),
  ]
  const untrackAnimations = animations.map(animation => homeUiStore.trackAnimation(animation))

  let settled = false
  let finishedNotified = false

  const cancelNow = () => {
    if (settled)
      return
    settled = true
    for (const untrack of untrackAnimations)
      untrack()
    for (const animation of animations) {
      try {
        animation.cancel()
      }
      catch {
        // Ignore already-cancelled animations.
      }
    }
    onSettled?.()
  }

  const handleNaturalFinish = () => {
    if (settled || finishedNotified)
      return
    finishedNotified = true
    if (onFinish) {
      onFinish(cancelNow)
      return
    }
    cancelNow()
  }

  // Finished promises resolve before the next paint so collapse and animation cancel land together.
  void Promise.all(animations.map(animation => animation.finished)).then(
    handleNaturalFinish,
    handleNaturalFinish,
  )
  return cancelNow
}

function collectFollowingSiblings(root: HTMLElement): HTMLElement[] {
  const followers: HTMLElement[] = []
  for (let node = root.nextElementSibling; node; node = node.nextElementSibling) {
    if (node instanceof HTMLElement)
      followers.push(node)
  }
  return followers
}

/**
 * Slides a Base UI `Collapsible` sidebar disclosure open/shut via GPU `transform + opacity` only.
 * On close, marks `[data-sidebar-disclosure-clip]` with `data-closing` so the `keepMounted` panel
 * remains laid out while sliding shut, then clears `data-closing` on settle so `[hidden]` applies.
 */
export function runCollapsibleDisclosureSlide({
  root,
  clip,
  open,
  onFinish,
  onSettled,
  win = window,
}: {
  root: HTMLElement
  clip: HTMLElement
  open: boolean
  onFinish?: (cancel: () => void) => void
  onSettled?: () => void
  win?: Window
}): () => void {
  if (!open) {
    clip.setAttribute('data-closing', '')
  }
  else {
    clip.removeAttribute('data-closing')
  }

  return animateSidebarDisclosureSlide({
    clip,
    followers: collectFollowingSiblings(root),
    open,
    win,
    onFinish,
    onSettled: () => {
      clip.removeAttribute('data-closing')
      onSettled?.()
    },
  })
}
