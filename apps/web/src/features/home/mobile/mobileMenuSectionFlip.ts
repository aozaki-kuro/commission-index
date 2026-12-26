import { prefersReducedMotion } from '@lib/utils/prefersReducedMotion'

export type CharacterSectionKey = 'active' | 'archived'

export interface CharacterSectionNode {
  key: CharacterSectionKey
  root: HTMLElement
  trigger: HTMLButtonElement | null
  panel: HTMLElement | null
  chevron: HTMLElement | null
}

// apple.com's menu curve. Only transform/opacity animate: WebKit cannot hand a height or grid-row transition to Core
// Animation, so on iPhone it laid out and repainted the full-screen panel on the main thread every frame.
const SECTION_SLIDE_MS = 320
const SECTION_FADE_MS = 240
const SECTION_EASING = 'cubic-bezier(0.4, 0, 0.6, 1)'
const CHARACTER_SECTION_SELECTOR = '[data-mobile-character-section]'
const CHARACTER_SECTION_TOGGLE_SELECTOR = '[data-mobile-character-section-toggle="true"]'

export function resolveCharacterSectionKey(value: string | null | undefined): CharacterSectionKey | null {
  if (value === 'active' || value === 'archived')
    return value
  return null
}

export function collectCharacterSections(root: ParentNode): CharacterSectionNode[] {
  return Array.from(root.querySelectorAll<HTMLElement>(CHARACTER_SECTION_SELECTOR), (section) => {
    const key = resolveCharacterSectionKey(section.dataset.mobileCharacterSection)
    if (!key)
      return null
    return {
      key,
      root: section,
      trigger: section.querySelector<HTMLButtonElement>(CHARACTER_SECTION_TOGGLE_SELECTOR),
      panel: section.querySelector<HTMLElement>(`[data-mobile-character-section-panel="${key}"]`),
      chevron: section.querySelector<HTMLElement>(
        '[data-mobile-character-section-chevron="true"]',
      ),
    }
  }).filter((section): section is CharacterSectionNode => Boolean(section))
}

/**
 * Collects elements below the first character section that ride along during a FLIP slide.
 * The language row is a staggered `[data-mobile-hamburger-row]` with its own CSS transform
 * transition (cancelling a WAAPI transform on it could restart that transition), so its
 * direct children move instead.
 */
export function collectSectionFollowers(
  characterSections: CharacterSectionNode[],
  navRoot: HTMLElement,
): HTMLElement[] {
  const sectionFollowers: HTMLElement[] = characterSections.slice(1).map(section => section.root)
  for (let sibling = navRoot.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
    sectionFollowers.push(...sibling.querySelectorAll<HTMLElement>(':scope > *'))
  }
  return sectionFollowers
}

export function syncCharacterSectionNodes(
  characterSections: CharacterSectionNode[],
  expanded: CharacterSectionKey | null,
) {
  characterSections.forEach((section) => {
    const isExpanded = section.key === expanded
    section.trigger?.setAttribute('aria-expanded', String(isExpanded))
    section.panel?.toggleAttribute('data-collapsed', !isExpanded)
    section.chevron?.classList.toggle('rotate-180', isExpanded)
  })
}

export interface CharacterSectionFlipOptions {
  panel: HTMLElement
  characterSections: CharacterSectionNode[]
  sectionFollowers: HTMLElement[]
  win: Window
  initialExpanded?: CharacterSectionKey | null
  trackAnimation?: (animation: Animation) => () => void
  onSettled?: () => void
}

export interface CharacterSectionFlipController {
  getExpanded: () => CharacterSectionKey | null
  slideTo: (nextExpanded: CharacterSectionKey | null) => boolean
  settle: () => void
}

export function createCharacterSectionFlipController({
  panel,
  characterSections,
  sectionFollowers,
  win,
  initialExpanded = 'active',
  trackAnimation,
  onSettled,
}: CharacterSectionFlipOptions): CharacterSectionFlipController {
  let expanded: CharacterSectionKey | null = initialExpanded
  let settleSlide: ((interrupted?: boolean) => void) | null = null

  // FLIP: measure, snap the layout, then slide everything back from where it was. A shutting list stays laid out
  // until its slide ends, so its data-collapsed lands at the end of the close.
  const slideTo = (nextExpanded: CharacterSectionKey | null): boolean => {
    const previous = expanded
    expanded = nextExpanded
    settleSlide?.(true)

    if (typeof panel.animate !== 'function' || prefersReducedMotion(win)) {
      syncCharacterSectionNodes(characterSections, expanded)
      return false
    }

    // Tops are in scroll-content coordinates: the snapped layout can be too short for the current scroll position.
    const readTops = () => sectionFollowers.map(node => node.getBoundingClientRect().top + panel.scrollTop)
    const scrollTop = panel.scrollTop
    const firstTops = readTops()
    syncCharacterSectionNodes(characterSections, expanded)
    const lastTops = readTops()
    const settledScrollTop = panel.scrollTop
    const closing = characterSections.filter(section => section.key === previous)
    closing.forEach(section => section.panel?.removeAttribute('data-collapsed'))
    panel.scrollTop = scrollTop
    const slideTops = readTops()
    // The browser clamps the scroll position when a shorter layout settles; carrying the whole panel down by that much
    // during the slide makes the clamp land invisibly. Rows keep their own CSS transform, so they are not carriers.
    const scrollShift = scrollTop - settledScrollTop
    const scrollCarriers = scrollShift > 0
      ? [...panel.children].filter((node): node is HTMLElement =>
          node instanceof HTMLElement && !node.hasAttribute('data-mobile-hamburger-row'))
      : []

    const slide: KeyframeAnimationOptions = { duration: SECTION_SLIDE_MS, easing: SECTION_EASING, fill: 'forwards' }
    const fade: KeyframeAnimationOptions = { duration: SECTION_FADE_MS, easing: SECTION_EASING, fill: 'forwards' }
    const animations: Animation[] = scrollCarriers.map(node => node.animate([
      { transform: 'none' },
      { transform: `translateY(${scrollShift}px)` },
    ], slide))

    sectionFollowers.forEach((node, index) => {
      const carried = scrollCarriers.some(carrier => carrier.contains(node))
      const from = firstTops[index] - slideTops[index]
      const to = lastTops[index] - slideTops[index] + (carried ? 0 : scrollShift)
      if (from === 0 && to === 0)
        return
      animations.push(node.animate([
        { transform: `translateY(${from}px)` },
        { transform: `translateY(${to}px)` },
      ], slide))
    })

    characterSections.forEach((section) => {
      const opening = section.key === expanded
      if (!opening && section.key !== previous)
        return
      const clip = section.panel?.firstElementChild
      const content = clip?.firstElementChild
      if (!section.panel || !(clip instanceof HTMLElement) || !(content instanceof HTMLElement))
        return
      // The clip box moves while the content counter-moves and holds still, so the list is revealed like a growing
      // height without laying anything out.
      const height = clip.getBoundingClientRect().height
      const clipFrames = [
        { transform: `translateY(${-height}px)` },
        { transform: 'none' },
      ]
      const contentFrames = [
        { transform: `translateY(${height}px)` },
        { transform: 'none' },
      ]
      const fadeFrames = [
        { opacity: 0 },
        { opacity: 1 },
      ]
      if (!opening) {
        clipFrames.reverse()
        contentFrames.reverse()
        fadeFrames.reverse()
      }
      animations.push(
        clip.animate(clipFrames, slide),
        content.animate(contentFrames, slide),
        section.panel.animate(fadeFrames, fade),
      )
    })

    const untrackCleanups = trackAnimation
      ? animations.map(animation => trackAnimation(animation))
      : []

    const settle = (interrupted = false) => {
      if (settleSlide !== settle)
        return
      settleSlide = null
      closing.forEach(section => section.panel?.setAttribute('data-collapsed', ''))
      untrackCleanups.forEach(untrack => untrack())
      animations.forEach((animation) => {
        try {
          animation.cancel()
        }
        catch {
          // Ignore already-cancelled animations in jsdom/browsers.
        }
      })
      if (!interrupted)
        onSettled?.()
    }
    settleSlide = settle
    // The finished promises resolve before the frame renders, so the collapse and the cancel paint together.
    void Promise.all(animations.map(animation => animation.finished)).then(() => settle(false), () => settle(false))
    return true
  }

  return {
    getExpanded: () => expanded,
    slideTo,
    settle: () => {
      settleSlide?.(false)
    },
  }
}
