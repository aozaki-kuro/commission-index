import type { ArchivedCharactersVisibility } from '@features/home/commission/archivedCharactersState'
import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import type { HomeLocaleMessages, HomeLocaleOption } from '@features/home/i18n/homeLocale'
import type { CharacterNavItem } from '@lib/characters/nav'
import type { CSSProperties, MouseEvent as ReactMouseEvent } from 'react'
import type { CharacterSectionFlipController, CharacterSectionKey } from './mobileMenuSectionFlip'
import { Button } from '@commission-index/ui/button'
import { cn } from '@commission-index/ui/cn'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@commission-index/ui/collapsible'
import { Dialog, DialogContent } from '@commission-index/ui/dialog'
import { normalizeWebLocale } from '@config/locales'
import {
  isArchivedCharactersVisible,
  requestArchivedCharactersVisibility,
} from '@features/home/commission/archivedCharactersState'
import { readCommissionViewMode } from '@features/home/commission/viewModeState'
import {
  COMMISSION_VIEW_MODE_CHANGE_EVENT,
  HAMBURGER_MENU_MOUNTED_CHANGE_EVENT,
  HAMBURGER_MENU_OPEN_CHANGE_EVENT,
} from '@features/home/events'
import { preloadHomeLocaleSwitch, switchHomeLocale } from '@features/home/i18n/localeSwitchTrigger'
import { MENU_TRANSITION_MS, STYLES } from '@features/home/nav/hamburger/constants'
import { mountFloatingButtonsAutoHide } from '@features/home/nav/hamburger/floatingButtonsAutoHide'
import {
  buildNavLocaleSwitchHref,
  buildNavViewSwitchHref,
  DISABLED_SECTION_LINK_CLASS,
  handleHomeNavCharacterLinkClick,
  handleViewModeLinkClick,
  trackHomeNavUsed,
} from '@features/home/nav/homeNavClick'
import {
  setAgeGateOpen,
  setArchivedVisible,
  setHomeViewMode,
  setMobileMenuOpen,
  setSearchOpen,
  toCommissionViewMode,
  toStoreViewMode,
  useHomeUiState,
  useIsHydrated,
} from '@features/home/store/homeUiStore'
import { AGE_GATE_STATE_EVENT, isAgeGateOpen } from '@features/home/warning/ageGate'
import { trackRybbitEvent } from '@lib/analytics/track'
import { injectLazyStyleOnce } from '@lib/dom/injectLazyStyle'
import { getHashTarget, isUnmodifiedPrimaryClick, scrollToHashTargetFromHrefWithoutHash } from '@lib/navigation/hashAnchor'
import { getHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { jumpToCommissionSearch, openCommissionSearchPanel } from '@lib/navigation/jumpToCommissionSearch'
import {
  IconArrowBadgeLeftFilled,
  IconChevronDown,
  IconMenu2,
  IconSearch,
  IconX,
} from '@tabler/icons-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  collectCharacterSections,
  collectSectionFollowers,
  createCharacterSectionFlipController,
} from './mobileMenuSectionFlip'
import mobileNavCapsuleAndMenuCss from './mobileNavCapsuleAndMenu.css?inline'

// Inject mobile capsule/menu CSS synchronously when this mobile-only island loads on the client
// so Desktop never downloads it and Frame 0 <head> stays lean with zero extra RTT or FOUC.
if (typeof window !== 'undefined') {
  injectLazyStyleOnce('mobile-nav-capsule', mobileNavCapsuleAndMenuCss)
}

const INLINE_TOGGLE_SELECTOR = '[data-mobile-hamburger-inline-toggle="true"]'
const PANEL_FOCUSABLE_SELECTOR = 'a[href]:not([aria-disabled="true"]), button:not([disabled])'
const DESKTOP_MEDIA_QUERY = '(min-width: 64rem)'

const FOCUS_OUTLINE_CLASS
  = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400 rounded-sm'
const UTILITY_ACTION_BUTTON_CLASS
  = `inline-flex items-center gap-3 py-(--menu-pad) text-gray-800 dark:text-gray-100 ${FOCUS_OUTLINE_CLASS}`
const UTILITY_ACTION_TEXT_CLASS = 'text-(length:--menu-font) leading-[1.15] font-semibold no-underline'
const SECTION_TOGGLE_CLASS
  = `mt-(--menu-gap) mb-1 flex items-center gap-1.5 text-left text-sm font-normal text-gray-500 dark:text-gray-400 ${FOCUS_OUTLINE_CLASS}`

export interface MobileNavCapsuleDeps {
  trackEvent: typeof trackRybbitEvent
  jumpToSearch: typeof jumpToCommissionSearch
  openSearchPanel: typeof openCommissionSearchPanel
  scrollToHashWithoutWrite: typeof scrollToHashTargetFromHrefWithoutHash
  requestArchivedVisibility: (win: Window, visibility: ArchivedCharactersVisibility) => void
}

export type MobileMenuControlsLabels = Pick<
  HomeLocaleMessages['controls'],
  | 'search'
  | 'browseKeywordsButton'
  | 'byCharacter'
  | 'byDate'
  | 'closeNavigationMenu'
  | 'openNavigationMenu'
  | 'activeCharacters'
  | 'archivedCharacters'
  | 'noActiveCharacters'
  | 'noArchivedCharacters'
>

export interface MobileNavCapsuleAndMenuProps {
  activeNavItems: CharacterNavItem[]
  archivedNavItems: CharacterNavItem[]
  monthNavItems: CharacterNavItem[]
  controls: MobileMenuControlsLabels
  locale: string
  viewMode?: CommissionViewMode
  localeOptions: HomeLocaleOption[]
  localeSwitcherLabel: string
  emptySectionIds?: string[]
  deps?: Partial<MobileNavCapsuleDeps>
}

const defaultDeps: MobileNavCapsuleDeps = {
  trackEvent: trackRybbitEvent,
  jumpToSearch: jumpToCommissionSearch,
  openSearchPanel: openCommissionSearchPanel,
  scrollToHashWithoutWrite: scrollToHashTargetFromHrefWithoutHash,
  requestArchivedVisibility: requestArchivedCharactersVisibility,
}

function rowStyle(index: number): CSSProperties {
  return { '--i': index } as CSSProperties
}

function setHtmlScrollLocked(doc: Document, locked: boolean) {
  const html = doc.documentElement
  html.classList.toggle('overflow-hidden', locked)
  html.classList.toggle('touch-none', locked)
}

function dispatchWindowEvent(name: string, detail: Record<string, unknown>) {
  if (typeof window === 'undefined')
    return
  window.dispatchEvent(new CustomEvent(name, { detail }))
}

export function MobileNavCapsuleAndMenu({
  activeNavItems,
  archivedNavItems,
  monthNavItems,
  controls,
  locale,
  viewMode: initialViewMode = 'character',
  localeOptions,
  localeSwitcherLabel,
  emptySectionIds,
  deps: depsOverrides,
}: MobileNavCapsuleAndMenuProps) {
  const isClient = useIsHydrated()
  const storeViewMode = useHomeUiState(state => state.viewMode)
  const ageGateOpen = useHomeUiState(state => state.ageGateOpen)
  const searchOpen = useHomeUiState(state => state.searchOpen)
  const storeMobileMenuOpen = useHomeUiState(state => state.mobileMenuOpen)
  const storeLocale = useHomeUiState(state => state.locale)
  const storeMessages = useHomeUiState(state => state.localeMessages)
  const storeSearchQuery = useHomeUiState(state => state.searchQuery)
  const visibleSectionIds = useHomeUiState(state => state.visibleSectionIds)
  const hasActiveSearch = useHomeUiState(state => state.hasActiveSearch)
  const listHydrationStatus = useHomeUiState(state => state.listHydrationStatus)

  const commissionViewMode: CommissionViewMode = isClient
    ? toCommissionViewMode(storeViewMode)
    : initialViewMode
  const activeLocale = storeMessages
    ? storeLocale
    : locale
  const activeControls = storeMessages?.controls ?? controls
  const activeLocaleSwitcherLabel = storeMessages?.localeSwitcherLabel ?? localeSwitcherLabel
  const activeQueryForHref = isClient
    ? storeSearchQuery
    : ''

  const [locationTick, setLocationTick] = useState(0)
  const [mounted, setMounted] = useState(false)
  const [open, setOpen] = useState(false)
  const [floatingSearchVisible, setFloatingSearchVisible] = useState(true)
  const [panelNode, setPanelNode] = useState<HTMLDivElement | null>(null)
  const [expandedSection, setExpandedSection] = useState<CharacterSectionKey | null>('active')
  const [closingSection, setClosingSection] = useState<CharacterSectionKey | null>(null)

  const rootRef = useRef<HTMLDivElement | null>(null)
  const toggleRef = useRef<HTMLButtonElement | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const navRootRef = useRef<HTMLDivElement | null>(null)
  const characterPanelRef = useRef<HTMLDivElement | null>(null)
  const timelinePanelRef = useRef<HTMLDivElement | null>(null)

  const openRef = useRef(false)
  const mountedRef = useRef(false)
  const ageGateOpenRef = useRef(false)
  const expandedSectionRef = useRef<CharacterSectionKey | null>('active')
  const closeTimerRef = useRef<number | null>(null)
  const openRafIdsRef = useRef<number[]>([])
  const lastOpenerRef = useRef<HTMLButtonElement | null>(null)
  const pendingCloseFocusRef = useRef<HTMLElement | null>(null)
  const hasTrackedSearchUsageRef = useRef(false)
  const abortControllerRef = useRef<AbortController | null>(null)
  const flipControllerRef = useRef<CharacterSectionFlipController | null>(null)

  const handlePanelRef = useCallback((node: HTMLDivElement | null) => {
    panelRef.current = node
    setPanelNode(node)
  }, [])

  const resolvedDeps = useMemo<MobileNavCapsuleDeps>(() => ({
    ...defaultDeps,
    ...depsOverrides,
  }), [depsOverrides])

  const emptySectionIdSet = useMemo(
    () => new Set(emptySectionIds ?? []),
    [emptySectionIds],
  )
  const knownSectionIdSet = useMemo(
    () => new Set([
      ...activeNavItems,
      ...archivedNavItems,
      ...monthNavItems,
    ].map(item => item.sectionId)),
    [activeNavItems, archivedNavItems, monthNavItems],
  )

  const isSectionDisabled = useCallback((sectionId: string): boolean => {
    if (emptySectionIdSet.has(sectionId))
      return true
    if (listHydrationStatus === 'failed')
      return false
    if (hasActiveSearch && visibleSectionIds !== null)
      return !visibleSectionIds.has(sectionId)
    return false
  }, [
    emptySectionIdSet,
    hasActiveSearch,
    listHydrationStatus,
    visibleSectionIds,
  ])

  const resolvedLocale = normalizeWebLocale(activeLocale)
  const win = typeof window !== 'undefined'
    ? window
    : null
  void locationTick
  const characterViewHref = buildNavViewSwitchHref({
    isHydrated: isClient,
    locale: resolvedLocale,
    targetViewMode: 'character',
    searchQuery: activeQueryForHref,
    knownSectionIds: knownSectionIdSet,
    win,
  })
  const timelineViewHref = buildNavViewSwitchHref({
    isHydrated: isClient,
    locale: resolvedLocale,
    targetViewMode: 'timeline',
    searchQuery: activeQueryForHref,
    knownSectionIds: knownSectionIdSet,
    win,
  })
  const archivedToggleRow = 4 + activeNavItems.length
  const languageRow = archivedToggleRow + 1

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const clearOpenRaf = useCallback(() => {
    if (openRafIdsRef.current.length === 0 || typeof window === 'undefined')
      return
    for (const id of openRafIdsRef.current)
      window.cancelAnimationFrame(id)
    openRafIdsRef.current = []
  }, [])

  const syncInlineToggleDom = useCallback((nextOpen: boolean, nextAgeGateOpen: boolean) => {
    if (typeof document === 'undefined')
      return
    const inlineToggle = document.querySelector<HTMLButtonElement>(INLINE_TOGGLE_SELECTOR)
    if (!inlineToggle)
      return
    inlineToggle.disabled = nextAgeGateOpen
    inlineToggle.setAttribute('aria-hidden', String(nextAgeGateOpen))
    inlineToggle.setAttribute('aria-expanded', String(nextOpen))
    inlineToggle.setAttribute(
      'aria-label',
      nextOpen
        ? activeControls.closeNavigationMenu
        : activeControls.openNavigationMenu,
    )
  }, [activeControls.closeNavigationMenu, activeControls.openNavigationMenu])

  const commitMounted = useCallback((nextMounted: boolean) => {
    if (mountedRef.current === nextMounted)
      return
    mountedRef.current = nextMounted
    if (rootRef.current) {
      rootRef.current.dataset.mobileHamburgerMounted = nextMounted
        ? 'true'
        : 'false'
    }
    setMounted(nextMounted)
    dispatchWindowEvent(HAMBURGER_MENU_MOUNTED_CHANGE_EVENT, { mounted: nextMounted })
  }, [])

  const commitOpen = useCallback((nextOpen: boolean) => {
    const changed = openRef.current !== nextOpen
    openRef.current = nextOpen
    if (rootRef.current) {
      rootRef.current.dataset.mobileHamburgerOpen = nextOpen
        ? 'true'
        : 'false'
    }
    if (panelRef.current) {
      panelRef.current.toggleAttribute('inert', !nextOpen)
    }
    setOpen(nextOpen)
    setMobileMenuOpen(nextOpen)
    if (typeof document !== 'undefined')
      setHtmlScrollLocked(document, nextOpen)
    syncInlineToggleDom(nextOpen, ageGateOpenRef.current)
    if (changed)
      dispatchWindowEvent(HAMBURGER_MENU_OPEN_CHANGE_EVENT, { open: nextOpen })
  }, [syncInlineToggleDom])

  const ensureFlipController = useCallback((): CharacterSectionFlipController | null => {
    if (flipControllerRef.current)
      return flipControllerRef.current
    const panel = panelRef.current
    const navRoot = navRootRef.current
    if (!panel || !navRoot || typeof window === 'undefined')
      return null
    const characterSections = collectCharacterSections(panel)
    const sectionFollowers = collectSectionFollowers(characterSections, navRoot)
    const controller = createCharacterSectionFlipController({
      panel,
      characterSections,
      sectionFollowers,
      win: window,
      initialExpanded: expandedSectionRef.current,
      onSettled: () => setClosingSection(null),
    })
    flipControllerRef.current = controller
    return controller
  }, [])

  const focusFirstPanelControl = useCallback(() => {
    const panel = panelRef.current
    if (!panel)
      return
    const target = [
      ...panel.querySelectorAll<HTMLElement>(PANEL_FOCUSABLE_SELECTOR),
    ].find(node => !node.closest('[data-collapsed], .hidden'))
    if (target) {
      target.focus({ preventScroll: true })
      return
    }
    if (!panel.hasAttribute('tabindex'))
      panel.setAttribute('tabindex', '-1')
    panel.focus({ preventScroll: true })
  }, [])

  const closeMenu = useCallback(({
    restoreFocus = true,
    focusTarget = null,
  }: {
    restoreFocus?: boolean
    focusTarget?: HTMLElement | null
  } = {}) => {
    // Idempotent during an already-running close fade so pointerdown (outside-press) + click on X never restarts the timer.
    if (!openRef.current && closeTimerRef.current !== null)
      return
    clearOpenRaf()
    flipControllerRef.current?.settle()
    const panel = panelRef.current
    const closeButton = closeButtonRef.current
    const toggle = toggleRef.current
    const activeEl = typeof document !== 'undefined'
      ? document.activeElement
      : null
    const focusWasInMenu = Boolean(panel?.contains(activeEl))
      || Boolean(closeButton?.contains(activeEl))

    commitOpen(false)

    // inert/close just released focus inside the menu or its close disc; hand focus back to the opener on
    // dismiss, or to the landed section on nav jumps so the next Tab continues from there instead of jumping to top.
    pendingCloseFocusRef.current = null
    if (focusWasInMenu) {
      if (restoreFocus) {
        const candidate = lastOpenerRef.current
        const returnTarget = candidate && candidate.isConnected && !candidate.disabled
          ? candidate
          : toggle
        pendingCloseFocusRef.current = returnTarget ?? null
        returnTarget?.focus({ preventScroll: true })
      }
      else if (focusTarget) {
        if (!focusTarget.hasAttribute('tabindex'))
          focusTarget.setAttribute('tabindex', '-1')
        pendingCloseFocusRef.current = focusTarget
        focusTarget.focus({ preventScroll: true })
      }
    }

    clearCloseTimer()
    if (mountedRef.current && typeof window !== 'undefined') {
      const timerId = window.setTimeout(() => {
        closeTimerRef.current = null
        commitMounted(false)
      }, MENU_TRANSITION_MS)
      closeTimerRef.current = timerId
    }
  }, [
    clearCloseTimer,
    clearOpenRaf,
    commitMounted,
    commitOpen,
  ])

  const openMenu = useCallback((opener?: HTMLButtonElement | null) => {
    if (ageGateOpenRef.current || typeof window === 'undefined')
      return
    if (opener)
      lastOpenerRef.current = opener
    else if (!lastOpenerRef.current)
      lastOpenerRef.current = toggleRef.current

    clearCloseTimer()
    clearOpenRaf()
    pendingCloseFocusRef.current = null
    preloadHomeLocaleSwitch()
    commitMounted(true)

    // Two frames guarantee `display: block; opacity: 0` is committed before flipping open so CSS stagger/fade runs.
    const firstId = window.requestAnimationFrame(() => {
      const secondId = window.requestAnimationFrame(() => {
        openRafIdsRef.current = []
        commitOpen(true)
      })
      openRafIdsRef.current = [secondId]
    })
    openRafIdsRef.current = [firstId]
  }, [
    clearCloseTimer,
    clearOpenRaf,
    commitMounted,
    commitOpen,
  ])

  const toggleMenu = useCallback((opener?: HTMLButtonElement | null) => {
    if (ageGateOpenRef.current)
      return
    if (openRef.current || mountedRef.current) {
      closeMenu()
      return
    }
    openMenu(opener ?? toggleRef.current)
  }, [closeMenu, openMenu])

  const forceCloseImmediate = useCallback(() => {
    clearCloseTimer()
    clearOpenRaf()
    pendingCloseFocusRef.current = null
    flipControllerRef.current?.settle()
    commitOpen(false)
    commitMounted(false)
    if (typeof document !== 'undefined')
      setHtmlScrollLocked(document, false)
  }, [
    clearCloseTimer,
    clearOpenRaf,
    commitMounted,
    commitOpen,
  ])

  const toggleMenuRef = useRef(toggleMenu)
  const openMenuRef = useRef(openMenu)
  const closeMenuRef = useRef(closeMenu)
  const forceCloseImmediateRef = useRef(forceCloseImmediate)
  const syncInlineToggleDomRef = useRef(syncInlineToggleDom)

  useEffect(() => {
    toggleMenuRef.current = toggleMenu
    openMenuRef.current = openMenu
    closeMenuRef.current = closeMenu
    forceCloseImmediateRef.current = forceCloseImmediate
    syncInlineToggleDomRef.current = syncInlineToggleDom
  })

  // Sync age-gate flag ref and force-close immediately when age gate opens.
  useEffect(() => {
    ageGateOpenRef.current = ageGateOpen
    syncInlineToggleDomRef.current(openRef.current, ageGateOpen)
    if (ageGateOpen && (openRef.current || mountedRef.current))
      forceCloseImmediateRef.current()
  }, [ageGateOpen])

  // Close immediately (cancelling pending open rAFs too) when Search Spotlight opens via shortcut
  // (Cmd/Ctrl+K, /) or an external caller explicitly closes mobileMenuOpen in homeUiStore.
  useEffect(() => {
    if (searchOpen && (openRef.current || mountedRef.current)) {
      forceCloseImmediateRef.current()
      return
    }
    if (!storeMobileMenuOpen && openRef.current)
      forceCloseImmediateRef.current()
  }, [searchOpen, storeMobileMenuOpen])

  // Move focus into the panel after React commits `open === true` and `panelNode` mounts (waiting for Base UI
  // to clear `[hidden]` if `mounted` and `open` flipped in the same render batch), and restore opener/section
  // focus after `!open` commits and `modal={false}` releases Base UI's outside inert markers.
  useEffect(() => {
    if (!open) {
      const pendingTarget = pendingCloseFocusRef.current
      pendingCloseFocusRef.current = null
      if (pendingTarget && pendingTarget.isConnected)
        pendingTarget.focus({ preventScroll: true })
      return
    }
    const panel = panelNode
    if (!panel)
      return

    const hiddenAncestors: HTMLElement[] = []
    for (let node: HTMLElement | null = panel; node; node = node.parentElement) {
      if (node.hasAttribute('hidden'))
        hiddenAncestors.push(node)
    }
    if (hiddenAncestors.length === 0) {
      focusFirstPanelControl()
      return
    }

    let settled = false
    let observer: MutationObserver | null = null
    const tryFocus = () => {
      if (settled || !openRef.current || !panelRef.current)
        return
      if (panelRef.current.closest('[hidden]'))
        return
      settled = true
      observer?.disconnect()
      focusFirstPanelControl()
    }

    if (typeof MutationObserver === 'function') {
      observer = new MutationObserver(tryFocus)
      for (const ancestor of hiddenAncestors) {
        observer.observe(ancestor, {
          attributes: true,
          attributeFilter: ['hidden'],
        })
      }
    }
    queueMicrotask(tryFocus)

    return () => {
      settled = true
      observer?.disconnect()
    }
  }, [open, panelNode, focusFirstPanelControl])

  // Settle any in-flight section FLIP slide when view mode or menu open state changes,
  // without cancelling the slide when tapping Archived flips `archivedVisible` to true.
  useEffect(() => {
    if (!isClient)
      return
    flipControllerRef.current?.settle()
  }, [
    isClient,
    storeViewMode,
    open,
  ])

  // Main client lifecycle: floating auto-hide, inline masthead trigger + pre-hydration replay,
  // lg breakpoint auto-close, and age-gate DOM event bridge.
  useEffect(() => {
    if (!isClient || typeof window === 'undefined' || typeof document === 'undefined')
      return

    const abortController = new AbortController()
    abortControllerRef.current = abortController

    const initialAgeGateOpen = isAgeGateOpen(document)
    if (initialAgeGateOpen) {
      ageGateOpenRef.current = true
      setAgeGateOpen(true)
    }

    setHomeViewMode(toStoreViewMode(readCommissionViewMode(window)))

    const root = rootRef.current
    if (root)
      root.dataset.mobileHamburgerIslandReady = 'true'

    const inlineToggle = document.querySelector<HTMLButtonElement>(INLINE_TOGGLE_SELECTOR)
    if (inlineToggle) {
      inlineToggle.dataset.mobileHamburgerReady = 'true'
      syncInlineToggleDomRef.current(openRef.current, ageGateOpenRef.current)
    }

    const onInlineToggleClick = () => {
      if (!inlineToggle)
        return
      delete inlineToggle.dataset.pendingOpen
      toggleMenuRef.current(inlineToggle)
    }

    const onAgeGateStateChanged = (event: Event) => {
      const nextOpen
        = event instanceof CustomEvent && event.detail && typeof event.detail === 'object'
          ? Boolean((event.detail as { open?: unknown }).open)
          : isAgeGateOpen(document)
      ageGateOpenRef.current = nextOpen
      setAgeGateOpen(nextOpen)
      syncInlineToggleDomRef.current(openRef.current, nextOpen)
      if (nextOpen)
        forceCloseImmediateRef.current()
    }

    const onViewModeSync = () => {
      setHomeViewMode(toStoreViewMode(readCommissionViewMode(window)))
      flipControllerRef.current?.settle()
    }

    const desktopMedia = typeof window.matchMedia === 'function'
      ? window.matchMedia(DESKTOP_MEDIA_QUERY)
      : null
    // Crossing into lg hides both the menu panel and its close buttons; release the scroll lock immediately.
    const onDesktopMediaChange = (event: MediaQueryListEvent) => {
      if (!event.matches || (!openRef.current && !mountedRef.current))
        return
      forceCloseImmediateRef.current()
    }

    const onDocumentKeyDown = (event: KeyboardEvent) => {
      // Base UI Dialog handles Escape once open; catch Escape during the 2-frame mount window before open commits.
      if (event.key === 'Escape' && mountedRef.current && !openRef.current)
        closeMenuRef.current({ restoreFocus: true })
    }

    const bumpLocation = () => setLocationTick(tick => tick + 1)
    const unsubNav = getHomeNavigationTransaction().subscribe(bumpLocation)

    inlineToggle?.addEventListener('click', onInlineToggleClick)
    document.addEventListener('keydown', onDocumentKeyDown)
    desktopMedia?.addEventListener?.('change', onDesktopMediaChange)
    window.addEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, onViewModeSync)
    window.addEventListener('popstate', onViewModeSync)
    window.addEventListener('popstate', bumpLocation)
    window.addEventListener('hashchange', bumpLocation)
    window.addEventListener(AGE_GATE_STATE_EVENT, onAgeGateStateChanged)

    const cleanupAutoHide = mountFloatingButtonsAutoHide({
      win: window,
      doc: document,
      onSearchVisibleChange: setFloatingSearchVisible,
    })

    // Replay pre-hydration taps recorded before client:idle hydrated this island.
    if (inlineToggle?.dataset.pendingOpen === 'true') {
      delete inlineToggle.dataset.pendingOpen
      openMenuRef.current(inlineToggle)
    }
    else if (root?.dataset.pendingOpenSource === 'capsule') {
      delete root.dataset.pendingOpenSource
      openMenuRef.current(toggleRef.current)
    }

    return () => {
      abortController.abort()
      abortControllerRef.current = null
      unsubNav()
      cleanupAutoHide()
      forceCloseImmediateRef.current()
      flipControllerRef.current = null
      if (root)
        delete root.dataset.mobileHamburgerIslandReady
      if (inlineToggle) {
        delete inlineToggle.dataset.mobileHamburgerReady
        inlineToggle.removeEventListener('click', onInlineToggleClick)
      }
      document.removeEventListener('keydown', onDocumentKeyDown)
      desktopMedia?.removeEventListener?.('change', onDesktopMediaChange)
      window.removeEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, onViewModeSync)
      window.removeEventListener('popstate', onViewModeSync)
      window.removeEventListener('popstate', bumpLocation)
      window.removeEventListener('hashchange', bumpLocation)
      window.removeEventListener(AGE_GATE_STATE_EVENT, onAgeGateStateChanged)
    }
  }, [isClient])

  const handleDialogOpenChange = useCallback((nextOpen: boolean) => {
    if (nextOpen) {
      openMenu(lastOpenerRef.current)
      return
    }
    if (openRef.current)
      closeMenu({ restoreFocus: true })
    else if (mountedRef.current && closeTimerRef.current === null)
      closeMenu({ restoreFocus: true })
  }, [closeMenu, openMenu])

  const handleKeywordTriggerClick = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    // Prevent default so SearchSpotlightIsland's document-level fallback listener does not open twice.
    event.preventDefault()
    if (ageGateOpenRef.current)
      return
    const handled = resolvedDeps.openSearchPanel()
    if (!handled)
      setSearchOpen(true)
  }, [resolvedDeps])

  const handleSearchActionClick = useCallback(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined')
      return
    if (!hasTrackedSearchUsageRef.current) {
      hasTrackedSearchUsageRef.current = true
      trackHomeNavUsed(window, resolvedDeps.trackEvent, 'search_link', 'mobile')
    }
    setHtmlScrollLocked(document, false)
    resolvedDeps.jumpToSearch({ topGap: 40, focusMode: 'immediate' })
    closeMenu({ restoreFocus: false })
  }, [closeMenu, resolvedDeps])

  const handleViewModeClick = useCallback((
    event: ReactMouseEvent<HTMLAnchorElement>,
    nextMode: CommissionViewMode,
  ) => {
    if (typeof window === 'undefined')
      return
    const outcome = handleViewModeLinkClick({
      event: event.nativeEvent,
      nextMode,
      source: 'mobile-menu',
      knownSectionIds: knownSectionIdSet,
      win: window,
      doc: document,
      beforeSwitch: () => {
        flipControllerRef.current?.settle()
        closeMenu({ restoreFocus: true })
      },
      onSameMode: () => {
        flipControllerRef.current?.settle()
        closeMenu({ restoreFocus: true })
      },
    })
    if (outcome !== 'native') {
      event.preventDefault()
    }
  }, [closeMenu, knownSectionIdSet])

  const handleSectionToggle = useCallback((sectionKey: CharacterSectionKey) => {
    if (typeof window === 'undefined' || typeof document === 'undefined')
      return
    const controller = ensureFlipController()
    const previousExpanded = controller
      ? controller.getExpanded()
      : expandedSectionRef.current
    const nextExpanded: CharacterSectionKey | null = previousExpanded === sectionKey
      ? null
      : sectionKey
    expandedSectionRef.current = nextExpanded
    const didAnimate = controller
      ? controller.slideTo(nextExpanded)
      : false
    setExpandedSection(nextExpanded)
    setClosingSection(didAnimate && previousExpanded !== null
      ? previousExpanded
      : null)
    if (nextExpanded === 'archived' && !isArchivedCharactersVisible(document)) {
      setArchivedVisible(true)
      resolvedDeps.requestArchivedVisibility(window, 'visible')
    }
  }, [ensureFlipController, resolvedDeps])

  const handleNavLinkClick = useCallback((event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (typeof window === 'undefined' || typeof document === 'undefined')
      return
    const navLink = event.currentTarget
    if (!isUnmodifiedPrimaryClick(event.nativeEvent))
      return

    const targetHash = navLink.hash
    const focusLandedSection = () => {
      const targetElement = targetHash
        ? getHashTarget(targetHash)
        : null
      if (!targetElement)
        return
      if (!targetElement.hasAttribute('tabindex'))
        targetElement.setAttribute('tabindex', '-1')
      targetElement.focus({ preventScroll: true })
    }

    const outcome = handleHomeNavCharacterLinkClick({
      event: event.nativeEvent,
      link: navLink,
      isArchivedLink: navLink.dataset.mobileNavCharacterStatus === 'archived',
      layout: 'mobile',
      win: window,
      doc: document,
      deps: resolvedDeps,
      onArchivedVisible: focusLandedSection,
      signal: abortControllerRef.current?.signal,
    })
    if (event.nativeEvent.defaultPrevented)
      event.preventDefault()

    if (outcome === 'revealed') {
      // Archived target is still hidden until React commits; onArchivedVisible focuses it once unhidden.
      closeMenu({ restoreFocus: false, focusTarget: null })
    }
    else if (outcome !== 'disabled') {
      const targetElement = targetHash
        ? getHashTarget(targetHash)
        : null
      closeMenu({ restoreFocus: false, focusTarget: targetElement })
    }
  }, [closeMenu, resolvedDeps])

  const handleLocaleLinkClick = useCallback((event: ReactMouseEvent<HTMLAnchorElement>, targetLocale: string) => {
    if (!isUnmodifiedPrimaryClick(event.nativeEvent))
      return
    event.preventDefault()
    void switchHomeLocale(targetLocale)
    closeMenu({ restoreFocus: true })
  }, [closeMenu])

  const rootOpacityClass = ageGateOpen
    ? 'invisible opacity-0'
    : 'opacity-100'

  return (
    <div
      ref={rootRef}
      data-mobile-hamburger="true"
      data-mobile-hamburger-island="true"
      data-mobile-hamburger-mounted={mounted
        ? 'true'
        : 'false'}
      data-mobile-hamburger-open={open
        ? 'true'
        : 'false'}
      data-mobile-hamburger-open-label={activeControls.openNavigationMenu}
      data-mobile-hamburger-close-label={activeControls.closeNavigationMenu}
      data-search-open={searchOpen
        ? 'true'
        : undefined}
      data-floating-search-visible={floatingSearchVisible
        ? ''
        : undefined}
      className={cn(
        'group pointer-events-none fixed inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-80 flex justify-center lg:hidden',
        rootOpacityClass,
      )}
    >
      {/* The full-screen panel covers this; it stays as the dismiss target behind it. */}
      <Button
        type="button"
        variant="unstyled"
        size="none"
        data-mobile-hamburger-backdrop="true"
        aria-label={activeControls.closeNavigationMenu}
        aria-hidden={!open}
        tabIndex={-1}
        onClick={() => closeMenu({ restoreFocus: true })}
        className={cn(
          'fixed inset-0 z-60',
          !mounted && 'hidden',
          open
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0',
        )}
      />

      {/* Keep auto-hide transforms off the hamburger root so fixed panel/backdrop descendants never inherit a transformed containing block. */}
      <div
        data-mobile-hamburger-toggle-wrap="true"
        className={cn(
          'pointer-events-auto relative z-70 flex items-center justify-center',
          'transition-[opacity,translate] duration-200',
          'group-data-[floating-hidden]:pointer-events-none',
          'group-data-[floating-hidden]:translate-y-[calc(100%+2rem)]',
          'group-data-[floating-hidden]:opacity-0',
          'motion-reduce:group-data-[floating-hidden]:translate-y-0',
          'group-data-[floating-search-visible]:pointer-events-none',
          'group-data-[floating-search-visible]:translate-y-[calc(100%+2rem)]',
          'group-data-[floating-search-visible]:opacity-0',
          'motion-reduce:group-data-[floating-search-visible]:translate-y-0',
        )}
      >
        {/* Single continuous frosted glass shell: contracts 6rem -> 2.5rem (96px -> 40px) like Apple's pill morph,
            so there is never a double ring, stacked shadow, or overlapping glass artifact mid-transition. */}
        <div
          data-mobile-floating-shell="true"
          className={STYLES.floatingCapsule}
        >
          {/* Dual-slot capsule: left opens Tags (matching first-screen left All tag), right opens Menu (matching masthead right icon). */}
          <div
            data-mobile-floating-capsule="true"
            inert={open || ageGateOpen}
            className="absolute inset-y-0 left-1/2 flex w-24 -translate-x-1/2 items-center p-0.5"
          >
            <Button
              type="button"
              variant="unstyled"
              size="none"
              data-mobile-keyword-trigger="true"
              disabled={ageGateOpen}
              aria-hidden={ageGateOpen
                ? 'true'
                : undefined}
              aria-label={activeControls.browseKeywordsButton}
              onClick={handleKeywordTriggerClick}
              className={STYLES.floatingCapsuleSlot}
            >
              <IconSearch className="size-5" stroke={1.8} aria-hidden="true" />
            </Button>
            <span
              data-mobile-capsule-divider="true"
              aria-hidden="true"
              className="h-4 w-px shrink-0 bg-black/10 dark:bg-white/15"
            />
            <Button
              ref={toggleRef}
              type="button"
              variant="unstyled"
              size="none"
              data-mobile-hamburger-toggle="true"
              disabled={ageGateOpen}
              aria-hidden={ageGateOpen
                ? 'true'
                : undefined}
              aria-expanded={open}
              aria-controls="mobile-character-menu"
              aria-label={activeControls.openNavigationMenu}
              onClick={() => toggleMenu(toggleRef.current)}
              className={STYLES.floatingCapsuleSlot}
            >
              <span className="sr-only" data-mobile-hamburger-toggle-label="">
                {activeControls.openNavigationMenu}
              </span>
              <IconMenu2 className="size-5" stroke={1.8} aria-hidden="true" />
            </Button>
          </div>

          {/* Centered close control sharing the exact same glass shell. */}
          <Button
            ref={closeButtonRef}
            type="button"
            variant="unstyled"
            size="none"
            data-mobile-hamburger-close="true"
            disabled={ageGateOpen}
            aria-hidden={ageGateOpen
              ? 'true'
              : undefined}
            aria-controls="mobile-character-menu"
            aria-label={activeControls.closeNavigationMenu}
            inert={!open || ageGateOpen}
            onClick={() => closeMenu({ restoreFocus: true })}
            className={cn(
              'absolute inset-0 inline-flex items-center justify-center rounded-full',
              'text-gray-800 hover:bg-black/6 hover:text-gray-950',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500',
              'dark:text-white dark:hover:bg-white/10 dark:hover:text-white dark:focus-visible:outline-gray-400',
            )}
          >
            <IconX
              data-mobile-hamburger-close-icon="true"
              className="size-5"
              stroke={1.8}
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>

      {/* Full-screen frosted panel powered by Base UI Dialog (`variant="fullscreen-menu"`):
          sits at z-65 beneath the z-70 close disc inside this root stacking context.
          Pass `open={mounted}` so Base UI un-hides the popup on Frame 0 (opacity 0, rows at -8px)
          before Frame 2 flips `data-mobile-hamburger-open="true"` to trigger the 400ms fade + row stagger,
          and keeps it mounted through the 220ms close fade. */}
      {isClient && (
        <Dialog
          open={mounted}
          modal={open
            ? 'trap-focus'
            : false}
          onOpenChange={handleDialogOpenChange}
        >
          <DialogContent
            ref={handlePanelRef}
            variant="fullscreen-menu"
            id="mobile-character-menu"
            container={rootRef}
            keepMounted
            hideBackdrop
            data-mobile-hamburger-panel="true"
            data-mobile-hamburger-open={open
              ? 'true'
              : 'false'}
            aria-hidden={!open}
            aria-label={activeControls.openNavigationMenu}
            inert={!open}
            initialFocus={false}
            finalFocus={false}
            viewportClassName={cn(
              'fixed inset-0 z-65',
              !mounted && 'hidden',
              open
                ? 'pointer-events-auto'
                : 'pointer-events-none',
            )}
            style={{ '--menu-rows': 3 + activeNavItems.length } as CSSProperties}
            className={cn(
              'fixed inset-0 z-65 overflow-y-auto overscroll-contain',
              'bg-white/90 px-12 pt-16 pb-28 backdrop-blur-xl',
              'transition-opacity duration-220 ease-out',
              'dark:bg-gray-900/80',
              !mounted && 'hidden',
              open
                ? 'pointer-events-auto opacity-100'
                : 'pointer-events-none opacity-0',
            )}
          >
            <ul>
              <li data-mobile-hamburger-row="" style={rowStyle(0)}>
                <Button
                  type="button"
                  variant="unstyled"
                  size="none"
                  data-mobile-hamburger-search-action="true"
                  data-link-style="true"
                  onPointerDown={(event) => {
                    // Runs on click so a touch that turns into a scroll never fires it; pointerdown only prevents focus move.
                    event.preventDefault()
                  }}
                  onClick={handleSearchActionClick}
                  className={cn(
                    UTILITY_ACTION_BUTTON_CLASS,
                    'appearance-none border-0 bg-transparent px-0 text-left no-underline',
                  )}
                >
                  <span className={UTILITY_ACTION_TEXT_CLASS}>{activeControls.search}</span>
                </Button>
              </li>

              {(
                [
                  {
                    mode: 'character' as const,
                    href: characterViewHref,
                    label: activeControls.byCharacter,
                    row: 1,
                  },
                  {
                    mode: 'timeline' as const,
                    href: timelineViewHref,
                    label: activeControls.byDate,
                    row: 2,
                  },
                ]
              ).map(({ mode, href, label, row }) => {
                const isSelected = commissionViewMode === mode
                return (
                  <li
                    key={mode}
                    data-mobile-hamburger-row=""
                    style={rowStyle(row)}
                    className={
                      isSelected
                        ? 'text-gray-900 dark:text-white'
                        : 'text-gray-800 dark:text-gray-100'
                    }
                  >
                    <a
                      href={href}
                      data-mobile-hamburger-view-mode-toggle="true"
                      data-link-style="true"
                      data-view-mode={mode}
                      aria-current={isSelected ? 'page' : undefined}
                      onClick={event => handleViewModeClick(event, mode)}
                      className={cn(
                        UTILITY_ACTION_BUTTON_CLASS,
                        'px-0 text-left no-underline',
                      )}
                    >
                      <span className={UTILITY_ACTION_TEXT_CLASS}>{label}</span>
                      <IconArrowBadgeLeftFilled
                        data-mobile-hamburger-view-mode-indicator="true"
                        className={cn(
                          'size-5 text-gray-500 transition-[opacity,scale] duration-300 dark:text-gray-400',
                          isSelected ? 'scale-100 opacity-100' : 'scale-95 opacity-0',
                        )}
                        aria-hidden="true"
                      />
                    </a>
                  </li>
                )
              })}
            </ul>

            <div ref={navRootRef} data-mobile-nav-root="true">
              <div className="relative" data-mobile-character-menu-list="true">
                <div
                  ref={characterPanelRef}
                  data-mobile-hamburger-nav-panel="character"
                  className={commissionViewMode === 'character'
                    ? undefined
                    : 'hidden'}
                >
                  <Collapsible
                    render={<section />}
                    open={expandedSection === 'active' || closingSection === 'active'}
                    onOpenChange={() => handleSectionToggle('active')}
                    data-mobile-character-section="active"
                  >
                    <CollapsibleTrigger
                      data-mobile-character-section-toggle="true"
                      data-mobile-character-section-key="active"
                      data-mobile-hamburger-row=""
                      style={rowStyle(3)}
                      aria-expanded={expandedSection === 'active'}
                      aria-controls="mobile-active-characters"
                      className={SECTION_TOGGLE_CLASS}
                    >
                      <span>{activeControls.activeCharacters}</span>
                      <IconChevronDown
                        data-mobile-character-section-chevron="true"
                        className={cn(
                          'size-4 transition-transform duration-200',
                          expandedSection === 'active' && 'rotate-180',
                        )}
                        stroke={1.8}
                        aria-hidden="true"
                      />
                    </CollapsibleTrigger>
                    <CollapsiblePanel
                      keepMounted
                      hidden={false}
                      inert={expandedSection !== 'active'}
                      id="mobile-active-characters"
                      data-mobile-character-section-panel="active"
                      data-collapsed={
                        expandedSection !== 'active' && closingSection !== 'active'
                          ? ''
                          : undefined
                      }
                    >
                      <div className="min-h-0 overflow-hidden">
                        {activeNavItems.length > 0
                          ? (
                              <ul>
                                {activeNavItems.map((item, index) => {
                                  const disabled = isSectionDisabled(item.sectionId)
                                  return (
                                    <li
                                      key={item.sectionId}
                                      className="relative"
                                      data-mobile-hamburger-row=""
                                      style={rowStyle(4 + index)}
                                    >
                                      <a
                                        href={item.sectionHash}
                                        data-mobile-nav-link="true"
                                        data-mobile-nav-character-status="active"
                                        data-mobile-nav-section-id={item.sectionId}
                                        aria-disabled={disabled
                                          ? 'true'
                                          : undefined}
                                        tabIndex={disabled
                                          ? -1
                                          : undefined}
                                        onClick={handleNavLinkClick}
                                        className={cn(
                                          STYLES.listItem,
                                          disabled && DISABLED_SECTION_LINK_CLASS,
                                        )}
                                      >
                                        {item.displayName}
                                      </a>
                                    </li>
                                  )
                                })}
                              </ul>
                            )
                          : (
                              <p className="py-2 text-sm text-gray-500 dark:text-gray-400">
                                {activeControls.noActiveCharacters}
                              </p>
                            )}
                      </div>
                    </CollapsiblePanel>
                  </Collapsible>

                  <Collapsible
                    render={<section />}
                    open={expandedSection === 'archived' || closingSection === 'archived'}
                    onOpenChange={() => handleSectionToggle('archived')}
                    data-mobile-character-section="archived"
                  >
                    <CollapsibleTrigger
                      data-mobile-character-section-toggle="true"
                      data-mobile-character-section-key="archived"
                      data-mobile-hamburger-row=""
                      style={rowStyle(archivedToggleRow)}
                      aria-expanded={expandedSection === 'archived'}
                      aria-controls="mobile-archived-characters"
                      className={SECTION_TOGGLE_CLASS}
                    >
                      <span>{activeControls.archivedCharacters}</span>
                      <IconChevronDown
                        data-mobile-character-section-chevron="true"
                        className={cn(
                          'size-4 transition-transform duration-200',
                          expandedSection === 'archived' && 'rotate-180',
                        )}
                        stroke={1.8}
                        aria-hidden="true"
                      />
                    </CollapsibleTrigger>
                    <CollapsiblePanel
                      keepMounted
                      hidden={false}
                      inert={expandedSection !== 'archived'}
                      id="mobile-archived-characters"
                      data-mobile-character-section-panel="archived"
                      data-collapsed={
                        expandedSection !== 'archived' && closingSection !== 'archived'
                          ? ''
                          : undefined
                      }
                    >
                      <div className="min-h-0 overflow-hidden">
                        {archivedNavItems.length > 0
                          ? (
                              <ul>
                                {archivedNavItems.map((item) => {
                                  const disabled = isSectionDisabled(item.sectionId)
                                  return (
                                    <li key={item.sectionId} className="relative">
                                      <a
                                        href={item.sectionHash}
                                        data-mobile-nav-link="true"
                                        data-mobile-nav-character-status="archived"
                                        data-mobile-nav-section-id={item.sectionId}
                                        aria-disabled={disabled
                                          ? 'true'
                                          : undefined}
                                        tabIndex={disabled
                                          ? -1
                                          : undefined}
                                        onClick={handleNavLinkClick}
                                        className={cn(
                                          STYLES.listItem,
                                          disabled && DISABLED_SECTION_LINK_CLASS,
                                        )}
                                      >
                                        {item.displayName}
                                      </a>
                                    </li>
                                  )
                                })}
                              </ul>
                            )
                          : (
                              <p className="py-2 text-sm text-gray-500 dark:text-gray-400">
                                {activeControls.noArchivedCharacters}
                              </p>
                            )}
                      </div>
                    </CollapsiblePanel>
                  </Collapsible>
                </div>

                <div
                  ref={timelinePanelRef}
                  data-mobile-hamburger-nav-panel="timeline"
                  className={cn(
                    'mt-(--menu-gap)',
                    commissionViewMode === 'timeline'
                      ? undefined
                      : 'hidden',
                  )}
                >
                  <ul>
                    {monthNavItems.map((item, index) => {
                      const disabled = isSectionDisabled(item.sectionId)
                      return (
                        <li
                          key={item.sectionId}
                          className="relative"
                          data-mobile-hamburger-row=""
                          style={rowStyle(3 + index)}
                        >
                          <a
                            href={item.sectionHash}
                            data-mobile-nav-link="true"
                            data-mobile-nav-section-id={item.sectionId}
                            aria-disabled={disabled
                              ? 'true'
                              : undefined}
                            tabIndex={disabled
                              ? -1
                              : undefined}
                            onClick={handleNavLinkClick}
                            className={cn(
                              STYLES.listItem,
                              disabled && DISABLED_SECTION_LINK_CLASS,
                            )}
                          >
                            {item.displayName}
                          </a>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              </div>
            </div>

            {/* Language is used in ~1% of mobile sessions, so it closes the menu in the quiet group-label style. */}
            <div className="mt-(--menu-gap)" data-mobile-hamburger-row="" style={rowStyle(languageRow)}>
              <p className="mb-1 text-sm text-gray-500 dark:text-gray-400">{activeLocaleSwitcherLabel}</p>
              {/* The current language is marked by ink and weight alone: a trailing mark would shift the row when it moves. */}
              <ul className="flex flex-wrap gap-x-5">
                {localeOptions.map((option) => {
                  const isActive = option.locale === activeLocale
                  const optionHref = buildNavLocaleSwitchHref({
                    isHydrated: isClient,
                    targetLocale: option.locale,
                    fallbackHref: option.href,
                    viewMode: commissionViewMode,
                    searchQuery: activeQueryForHref,
                    knownSectionIds: knownSectionIdSet,
                    win,
                  })
                  return (
                    <li key={option.locale}>
                      <a
                        href={optionHref}
                        aria-current={isActive
                          ? 'page'
                          : undefined}
                        data-link-style="true"
                        onClick={event => handleLocaleLinkClick(event, option.locale)}
                        className={cn(
                          'inline-flex min-h-11 items-center text-base no-underline',
                          FOCUS_OUTLINE_CLASS,
                          isActive
                            ? 'font-semibold text-gray-800 dark:text-gray-100'
                            : 'font-normal text-gray-500 dark:text-gray-400',
                        )}
                      >
                        {option.label}
                      </a>
                    </li>
                  )
                })}
              </ul>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
