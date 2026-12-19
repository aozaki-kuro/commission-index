import type { ArchivedCharactersVisibility } from '@features/home/commission/archivedCharactersState'
import {
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
  isArchivedCharactersVisible,
  requestArchivedCharactersVisibility,
} from '@features/home/commission/archivedCharactersState'
import {
  readCommissionViewMode,
  resolveCommissionViewModeFromElement,
} from '@features/home/commission/viewModeState'
import {
  COMMISSION_VIEW_MODE_CHANGE_EVENT,
  HAMBURGER_MENU_MOUNTED_CHANGE_EVENT,
  HAMBURGER_MENU_OPEN_CHANGE_EVENT,
} from '@features/home/events'
import { trackRybbitEvent } from '@lib/analytics/track'
import { getHashTarget, isUnmodifiedPrimaryClick, scrollToHashTargetFromHrefWithoutHash } from '@lib/navigation/hashAnchor'
import { jumpToCommissionSearch } from '@lib/navigation/jumpToCommissionSearch'
import { SIDEBAR_SEARCH_STATE_EVENT } from '@lib/navigation/sidebarSearchState'
import { syncHiddenSectionLinkAvailability } from '@lib/navigation/syncHiddenSectionLinkAvailability'
import { handleHomeNavCharacterLinkClick, handleViewModeToggleClick, trackHomeNavUsed } from '../homeNavClick'
import { applyViewModeToggleClasses, HAMBURGER_VIEW_MODE_TOGGLE_CLASSES } from '../viewModeToggleClasses'
import { MENU_TRANSITION_MS } from './constants'

const ROOT_SELECTOR = '[data-mobile-hamburger="true"]'
const CAPSULE_SELECTOR = '[data-mobile-floating-capsule="true"]'
const KEYWORD_TRIGGER_SELECTOR = '[data-mobile-keyword-trigger="true"]'
const TOGGLE_SELECTOR = '[data-mobile-hamburger-toggle="true"]'
const CLOSE_BUTTON_SELECTOR = '[data-mobile-hamburger-close="true"]'
const INLINE_TOGGLE_SELECTOR = '[data-mobile-hamburger-inline-toggle="true"]'
const TOGGLE_LABEL_SELECTOR = '[data-mobile-hamburger-toggle-label]'
const BACKDROP_SELECTOR = '[data-mobile-hamburger-backdrop="true"]'
const PANEL_SELECTOR = '[data-mobile-hamburger-panel="true"]'
const SEARCH_ACTION_SELECTOR = '[data-mobile-hamburger-search-action="true"]'
const VIEW_MODE_TOGGLE_SELECTOR = HAMBURGER_VIEW_MODE_TOGGLE_CLASSES.toggleSelector
const NAV_PANEL_SELECTOR = '[data-mobile-hamburger-nav-panel]'
const NAV_ROOT_SELECTOR = '[data-mobile-nav-root="true"]'
const NAV_LINK_SELECTOR = '[data-mobile-nav-link="true"]'
const CHARACTER_SECTION_SELECTOR = '[data-mobile-character-section]'
const CHARACTER_SECTION_TOGGLE_SELECTOR = '[data-mobile-character-section-toggle="true"]'
const AGE_GATE_ROOT_SELECTOR = '[data-age-gate-root]'
const AGE_GATE_STATE_EVENT = 'age-gate-state-change'
const PANEL_FOCUSABLE_SELECTOR = 'a[href]:not([aria-disabled="true"]), button:not([disabled])'
// apple.com's menu curve. Only transform/opacity animate: WebKit cannot hand a height or grid-row transition to Core
// Animation, so on iPhone it laid out and repainted the full-screen panel on the main thread every frame.
const SECTION_SLIDE_MS = 320
const SECTION_FADE_MS = 240
const SECTION_EASING = 'cubic-bezier(0.4, 0, 0.6, 1)'

interface MobileHamburgerMenuDeps {
  trackEvent: typeof trackRybbitEvent
  jumpToSearch: typeof jumpToCommissionSearch
  syncLinkAvailability: typeof syncHiddenSectionLinkAvailability
  scrollToHashWithoutWrite: typeof scrollToHashTargetFromHrefWithoutHash
  requestArchivedVisibility: (win: Window, visibility: ArchivedCharactersVisibility) => void
}

interface MountMobileHamburgerMenuOptions {
  win?: Window
  doc?: Document
  deps?: Partial<MobileHamburgerMenuDeps>
}

type CharacterSectionKey = 'active' | 'archived'
interface CharacterSectionNode {
  key: CharacterSectionKey
  root: HTMLElement
  trigger: HTMLButtonElement | null
  panel: HTMLElement | null
  chevron: HTMLElement | null
}

const defaultDeps: MobileHamburgerMenuDeps = {
  trackEvent: trackRybbitEvent,
  jumpToSearch: jumpToCommissionSearch,
  syncLinkAvailability: syncHiddenSectionLinkAvailability,
  scrollToHashWithoutWrite: scrollToHashTargetFromHrefWithoutHash,
  requestArchivedVisibility: requestArchivedCharactersVisibility,
}

function resolveCharacterSectionKey(value: string | null | undefined): CharacterSectionKey | null {
  if (value === 'active' || value === 'archived')
    return value
  return null
}

function readAgeGateOpen(doc: Document) {
  if (doc.documentElement.dataset.ageGateOpen === 'true')
    return true
  return doc.querySelector<HTMLElement>(AGE_GATE_ROOT_SELECTOR)?.dataset.state === 'open'
}

function setHtmlScrollLocked(doc: Document, locked: boolean) {
  const html = doc.documentElement
  html.classList.toggle('overflow-hidden', locked)
  html.classList.toggle('touch-none', locked)
}

function syncViewModeIndicatorState(button: HTMLButtonElement, active: boolean) {
  button.setAttribute('aria-pressed', String(active))
  applyViewModeToggleClasses(button, HAMBURGER_VIEW_MODE_TOGGLE_CLASSES, active)
}

export function mountMobileHamburgerMenu({
  win = window,
  doc = document,
  deps: depsOverrides,
}: MountMobileHamburgerMenuOptions = {}) {
  const deps = {
    ...defaultDeps,
    ...depsOverrides,
  }
  const root = doc.querySelector<HTMLElement>(ROOT_SELECTOR)
  const capsule = root?.querySelector<HTMLElement>(CAPSULE_SELECTOR) ?? null
  const keywordTrigger = root?.querySelector<HTMLButtonElement>(KEYWORD_TRIGGER_SELECTOR) ?? null
  const toggle = root?.querySelector<HTMLButtonElement>(TOGGLE_SELECTOR) ?? null
  const closeButton = root?.querySelector<HTMLButtonElement>(CLOSE_BUTTON_SELECTOR) ?? null
  const inlineToggle = doc.querySelector<HTMLButtonElement>(INLINE_TOGGLE_SELECTOR)
  const toggleLabel = root?.querySelector<HTMLElement>(TOGGLE_LABEL_SELECTOR) ?? null
  const backdrop = root?.querySelector<HTMLButtonElement>(BACKDROP_SELECTOR) ?? null
  const panel = root?.querySelector<HTMLElement>(PANEL_SELECTOR) ?? null
  const navRoot = root?.querySelector<HTMLElement>(NAV_ROOT_SELECTOR) ?? null
  const searchAction = root?.querySelector<HTMLButtonElement>(SEARCH_ACTION_SELECTOR) ?? null
  if (!root || !toggle || !toggleLabel || !backdrop || !panel || !navRoot || !searchAction)
    return () => {}

  const viewModeToggles = [
    ...root.querySelectorAll<HTMLButtonElement>(VIEW_MODE_TOGGLE_SELECTOR),
  ]
  const navPanels = [
    ...root.querySelectorAll<HTMLElement>(NAV_PANEL_SELECTOR),
  ]
  const characterSections: CharacterSectionNode[] = Array.from(root.querySelectorAll<HTMLElement>(CHARACTER_SECTION_SELECTOR), (section) => {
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
  })
    .filter((section): section is CharacterSectionNode => Boolean(section))
  // What sits below the first section slides while a list opens or shuts. The language row is a staggered
  // [data-mobile-hamburger-row] with its own CSS transform transition, which cancelling a WAAPI transform could
  // restart, so its children move instead.
  const sectionFollowers: HTMLElement[] = characterSections.slice(1).map(section => section.root)
  for (let sibling = navRoot.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
    sectionFollowers.push(...sibling.querySelectorAll<HTMLElement>(':scope > *'))
  }

  const openNavigationLabel = root.dataset.mobileHamburgerOpenLabel ?? 'Open navigation menu'
  const closeNavigationLabel = root.dataset.mobileHamburgerCloseLabel ?? 'Close navigation menu'

  let open = false
  let mounted = false
  let disposed = false
  let closeTimerId: number | null = null
  let openRafIds: number[] = []
  let hasTrackedSearchUsage = false
  let expandedCharacterSection: CharacterSectionKey | null = 'active'
  let settleCharacterSectionSlide: (() => void) | null = null
  let ageGateOpen = readAgeGateOpen(doc)
  let lastOpener: HTMLButtonElement = toggle

  const clearCloseTimer = () => {
    if (closeTimerId === null)
      return
    win.clearTimeout(closeTimerId)
    closeTimerId = null
  }

  const clearOpenRaf = () => {
    if (openRafIds.length === 0)
      return
    for (const id of openRafIds)
      win.cancelAnimationFrame(id)
    openRafIds = []
  }

  const dispatchMountedChange = (nextMounted: boolean) => {
    win.dispatchEvent(
      new CustomEvent(HAMBURGER_MENU_MOUNTED_CHANGE_EVENT, {
        detail: { mounted: nextMounted },
      }),
    )
  }

  const dispatchOpenChange = (nextOpen: boolean) => {
    win.dispatchEvent(
      new CustomEvent(HAMBURGER_MENU_OPEN_CHANGE_EVENT, {
        detail: { open: nextOpen },
      }),
    )
  }

  const syncOpenState = () => {
    root.classList.toggle('invisible', ageGateOpen)
    root.classList.toggle('opacity-0', ageGateOpen)
    root.classList.toggle('opacity-100', !ageGateOpen)
    toggle.disabled = ageGateOpen
    toggle.setAttribute('aria-hidden', String(ageGateOpen))
    if (keywordTrigger) {
      keywordTrigger.disabled = ageGateOpen
      keywordTrigger.setAttribute('aria-hidden', String(ageGateOpen))
    }
    if (closeButton) {
      closeButton.disabled = ageGateOpen
      closeButton.setAttribute('aria-hidden', String(ageGateOpen))
    }
    capsule?.toggleAttribute('inert', open || ageGateOpen)
    closeButton?.toggleAttribute('inert', !open || ageGateOpen)
    if (inlineToggle) {
      inlineToggle.disabled = ageGateOpen
      inlineToggle.setAttribute('aria-hidden', String(ageGateOpen))
      inlineToggle.setAttribute('aria-expanded', String(open))
      inlineToggle.setAttribute('aria-label', open ? closeNavigationLabel : openNavigationLabel)
    }

    root.dataset.mobileHamburgerMounted = mounted ? 'true' : 'false'
    root.dataset.mobileHamburgerOpen = open ? 'true' : 'false'
    const toggleActionLabel = closeButton
      ? openNavigationLabel
      : (open ? closeNavigationLabel : openNavigationLabel)
    toggle.setAttribute('aria-expanded', String(open))
    toggle.setAttribute('aria-label', toggleActionLabel)
    toggleLabel.textContent = toggleActionLabel
    panel.setAttribute('aria-hidden', String(!open))
    // Closed and closing alike: links must leave the tab order the moment the panel stops being the menu.
    panel.toggleAttribute('inert', !open)

    backdrop.classList.toggle('hidden', !mounted)
    panel.classList.toggle('hidden', !mounted)

    backdrop.classList.toggle('pointer-events-auto', open)
    backdrop.classList.toggle('opacity-100', open)
    backdrop.classList.toggle('pointer-events-none', !open)
    backdrop.classList.toggle('opacity-0', !open)

    panel.classList.toggle('pointer-events-auto', open)
    panel.classList.toggle('opacity-100', open)
    panel.classList.toggle('pointer-events-none', !open)
    panel.classList.toggle('opacity-0', !open)

    setHtmlScrollLocked(doc, open)
  }

  const setMounted = (nextMounted: boolean) => {
    if (mounted === nextMounted)
      return
    mounted = nextMounted
    syncOpenState()
    dispatchMountedChange(nextMounted)
  }

  const focusFirstPanelControl = () => {
    const target = [
      ...panel.querySelectorAll<HTMLElement>(PANEL_FOCUSABLE_SELECTOR),
    ]
      .find(node => !node.closest('[data-collapsed], .hidden'))
    if (target) {
      target.focus({ preventScroll: true })
      return
    }
    if (!panel.hasAttribute('tabindex'))
      panel.setAttribute('tabindex', '-1')
    panel.focus({ preventScroll: true })
  }

  const closeMenu = ({ restoreFocus = true, focusTarget = null }: { restoreFocus?: boolean, focusTarget?: HTMLElement | null } = {}) => {
    clearOpenRaf()
    settleCharacterSectionSlide?.()
    const focusWasInMenu = panel.contains(doc.activeElement)
      || Boolean(closeButton?.contains(doc.activeElement))
    const wasOpen = open
    open = false
    syncOpenState()
    if (wasOpen)
      dispatchOpenChange(false)
    // inert just blurred whatever had focus inside the menu or its close button; hand it back to the opener on
    // dismiss, or to the landed section on nav jumps so the next Tab continues from there instead of jumping to top.
    if (focusWasInMenu) {
      if (restoreFocus) {
        const returnTarget = lastOpener.isConnected && !lastOpener.disabled
          ? lastOpener
          : toggle
        returnTarget.focus({ preventScroll: true })
      }
      else if (focusTarget) {
        if (!focusTarget.hasAttribute('tabindex'))
          focusTarget.setAttribute('tabindex', '-1')
        focusTarget.focus({ preventScroll: true })
      }
    }
    clearCloseTimer()
    closeTimerId = win.setTimeout(() => {
      closeTimerId = null
      setMounted(false)
    }, MENU_TRANSITION_MS)
  }

  const openMenu = () => {
    if (ageGateOpen)
      return

    clearCloseTimer()
    clearOpenRaf()
    setMounted(true)
    // Two frames guarantee `display: block; opacity: 0` is committed before flipping open so CSS stagger/fade runs.
    const firstId = win.requestAnimationFrame(() => {
      const secondId = win.requestAnimationFrame(() => {
        openRafIds = []
        open = true
        syncOpenState()
        dispatchOpenChange(true)
        focusFirstPanelControl()
      })
      openRafIds = [secondId]
    })
    openRafIds = [firstId]
  }

  const toggleMenu = (opener: HTMLButtonElement = toggle) => {
    if (ageGateOpen)
      return

    if (open || mounted) {
      closeMenu()
      return
    }
    lastOpener = opener
    openMenu()
  }

  const syncCharacterSectionState = () => {
    characterSections.forEach((section) => {
      const expanded = section.key === expandedCharacterSection
      section.trigger?.setAttribute('aria-expanded', String(expanded))
      section.panel?.toggleAttribute('data-collapsed', !expanded)
      section.chevron?.classList.toggle('rotate-180', expanded)
    })
  }

  // FLIP: measure, snap the layout, then slide everything back from where it was. A shutting list stays laid out
  // until its slide ends, so its data-collapsed lands at the end of the close.
  const slideCharacterSectionChange = (previous: CharacterSectionKey | null) => {
    settleCharacterSectionSlide?.()
    if (typeof panel.animate !== 'function' || win.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      syncCharacterSectionState()
      return
    }

    // Tops are in scroll-content coordinates: the snapped layout can be too short for the current scroll position.
    const readTops = () => sectionFollowers.map(node => node.getBoundingClientRect().top + panel.scrollTop)
    const scrollTop = panel.scrollTop
    const firstTops = readTops()
    syncCharacterSectionState()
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
      const opening = section.key === expandedCharacterSection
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

    const settle = () => {
      if (settleCharacterSectionSlide !== settle)
        return
      settleCharacterSectionSlide = null
      closing.forEach(section => section.panel?.setAttribute('data-collapsed', ''))
      animations.forEach(animation => animation.cancel())
    }
    settleCharacterSectionSlide = settle
    // The finished promises resolve before the frame renders, so the collapse and the cancel paint together.
    void Promise.all(animations.map(animation => animation.finished)).then(settle, settle)
  }

  const syncViewModeState = () => {
    const mode = readCommissionViewMode(win)
    viewModeToggles.forEach((button) => {
      const buttonMode = resolveCommissionViewModeFromElement(button)
      syncViewModeIndicatorState(button, buttonMode === mode)
    })

    navPanels.forEach((currentPanel) => {
      currentPanel.classList.toggle('hidden', currentPanel.dataset.mobileHamburgerNavPanel !== mode)
    })
  }

  const resolveLinkAvailabilityRoot = (): ParentNode => {
    const mode = readCommissionViewMode(win)
    const currentPanel = navPanels.find(node => node.dataset.mobileHamburgerNavPanel === mode)
    if (!currentPanel)
      return navRoot

    return currentPanel.querySelector(NAV_LINK_SELECTOR)
      ? currentPanel
      : navRoot
  }

  const syncLinkAvailability = () => {
    deps.syncLinkAvailability({
      root: resolveLinkAvailabilityRoot(),
      linkSelector: NAV_LINK_SELECTOR,
      getSectionId: link => link.dataset.mobileNavSectionId ?? null,
    })
  }

  const syncUiState = () => {
    settleCharacterSectionSlide?.()
    syncViewModeState()
    syncCharacterSectionState()
    syncLinkAvailability()
  }

  const runSearchAction = () => {
    if (!hasTrackedSearchUsage) {
      hasTrackedSearchUsage = true
      trackHomeNavUsed(win, deps.trackEvent, 'search_link', 'mobile')
    }

    setHtmlScrollLocked(doc, false)
    deps.jumpToSearch({ topGap: 40, focusMode: 'immediate' })
    closeMenu({ restoreFocus: false })
  }

  // The action runs on click, so a touch that turns into a scroll never fires it; pointerdown only keeps the press
  // from moving focus onto the button.
  const onRootPointerDown = (event: PointerEvent) => {
    const target = event.target
    if (target instanceof Element && target.closest(SEARCH_ACTION_SELECTOR))
      event.preventDefault()
  }

  const onRootClick = (event: MouseEvent) => {
    const target = event.target
    if (!(target instanceof Element))
      return

    const clickedClose = target.closest<HTMLButtonElement>(CLOSE_BUTTON_SELECTOR)
    if (clickedClose) {
      closeMenu()
      return
    }

    const clickedToggle = target.closest<HTMLButtonElement>(TOGGLE_SELECTOR)
    if (clickedToggle) {
      toggleMenu(toggle)
      return
    }

    const viewModeToggle = target.closest<HTMLButtonElement>(VIEW_MODE_TOGGLE_SELECTOR)
    if (viewModeToggle) {
      handleViewModeToggleClick(win, viewModeToggle, syncUiState)
      return
    }

    const characterSectionToggle = target.closest<HTMLButtonElement>(
      CHARACTER_SECTION_TOGGLE_SELECTOR,
    )
    if (characterSectionToggle) {
      const sectionKey = resolveCharacterSectionKey(characterSectionToggle.getAttribute('data-mobile-character-section-key'))
      if (!sectionKey)
        return
      const previousSection = expandedCharacterSection
      expandedCharacterSection = expandedCharacterSection === sectionKey
        ? null
        : sectionKey
      slideCharacterSectionChange(previousSection)
      if (expandedCharacterSection === 'archived' && !isArchivedCharactersVisible(doc)) {
        deps.requestArchivedVisibility(win, 'visible')
      }
      return
    }

    const searchButton = target.closest<HTMLButtonElement>(SEARCH_ACTION_SELECTOR)
    if (searchButton) {
      runSearchAction()
      return
    }

    const navLink = target.closest<HTMLAnchorElement>(NAV_LINK_SELECTOR)
    if (!navLink || !isUnmodifiedPrimaryClick(event))
      return

    const outcome = handleHomeNavCharacterLinkClick({
      event,
      link: navLink,
      isArchivedLink: navLink.dataset.mobileNavCharacterStatus === 'archived',
      layout: 'mobile',
      win,
      doc,
      deps,
      onArchivedVisible: syncLinkAvailability,
    })
    if (outcome !== 'disabled') {
      const targetHash = navLink.hash
      const targetElement = targetHash
        ? getHashTarget(targetHash)
        : null
      closeMenu({ restoreFocus: false, focusTarget: targetElement })
    }
  }

  const onDocumentKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || (!open && !mounted))
      return
    closeMenu()
  }

  const onAgeGateStateChanged = (event: Event) => {
    const nextOpen
      = event instanceof CustomEvent && event.detail && typeof event.detail === 'object'
        ? Boolean((event.detail as { open?: unknown }).open)
        : readAgeGateOpen(doc)
    if (ageGateOpen === nextOpen)
      return

    ageGateOpen = nextOpen
    if (ageGateOpen) {
      clearCloseTimer()
      clearOpenRaf()
      const wasOpen = open
      open = false
      setMounted(false)
      setHtmlScrollLocked(doc, false)
      syncOpenState()
      if (wasOpen)
        dispatchOpenChange(false)
    }
    else {
      syncOpenState()
    }
  }

  const onBackdropClick = () => {
    closeMenu()
  }

  const desktopMedia = typeof win.matchMedia === 'function'
    ? win.matchMedia('(min-width: 64rem)')
    : null
  // Crossing into lg hides both the menu panel and its close buttons; release the scroll lock immediately.
  const onDesktopMediaChange = (event: MediaQueryListEvent) => {
    if (!event.matches || (!open && !mounted))
      return
    clearCloseTimer()
    clearOpenRaf()
    settleCharacterSectionSlide?.()
    const wasOpen = open
    open = false
    setMounted(false)
    setHtmlScrollLocked(doc, false)
    syncOpenState()
    if (wasOpen)
      dispatchOpenChange(false)
  }

  const onInlineToggleClick = () => {
    if (!inlineToggle)
      return
    toggleMenu(inlineToggle)
  }

  if (inlineToggle)
    inlineToggle.dataset.mobileHamburgerReady = 'true'

  root.addEventListener('pointerdown', onRootPointerDown)
  root.addEventListener('click', onRootClick)
  inlineToggle?.addEventListener('click', onInlineToggleClick)
  backdrop.addEventListener('click', onBackdropClick)
  doc.addEventListener('keydown', onDocumentKeyDown)
  desktopMedia?.addEventListener?.('change', onDesktopMediaChange)
  win.addEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, syncUiState)
  win.addEventListener(SIDEBAR_SEARCH_STATE_EVENT, syncLinkAvailability)
  win.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, syncLinkAvailability)
  win.addEventListener('popstate', syncUiState)
  win.addEventListener(AGE_GATE_STATE_EVENT, onAgeGateStateChanged)

  syncUiState()
  syncOpenState()

  if (inlineToggle?.dataset.pendingOpen === 'true') {
    delete inlineToggle.dataset.pendingOpen
    toggleMenu(inlineToggle)
  }

  return () => {
    if (disposed)
      return
    disposed = true

    clearCloseTimer()
    clearOpenRaf()
    settleCharacterSectionSlide?.()
    setHtmlScrollLocked(doc, false)
    if (inlineToggle)
      delete inlineToggle.dataset.mobileHamburgerReady
    if (open) {
      open = false
      dispatchOpenChange(false)
    }
    if (mounted) {
      mounted = false
      dispatchMountedChange(false)
    }

    root.removeEventListener('pointerdown', onRootPointerDown)
    root.removeEventListener('click', onRootClick)
    inlineToggle?.removeEventListener('click', onInlineToggleClick)
    backdrop.removeEventListener('click', onBackdropClick)
    doc.removeEventListener('keydown', onDocumentKeyDown)
    desktopMedia?.removeEventListener?.('change', onDesktopMediaChange)
    win.removeEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, syncUiState)
    win.removeEventListener(SIDEBAR_SEARCH_STATE_EVENT, syncLinkAvailability)
    win.removeEventListener(
      ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
      syncLinkAvailability,
    )
    win.removeEventListener('popstate', syncUiState)
    win.removeEventListener(AGE_GATE_STATE_EVENT, onAgeGateStateChanged)
  }
}
