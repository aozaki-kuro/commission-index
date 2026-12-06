import type { ArchivedCharactersState, ArchivedCharactersVisibility } from '@features/home/commission/archivedCharactersState'
import type { CommissionViewMode } from '@features/home/commission/CommissionViewModeSearch'
import {
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
  isArchivedCharactersVisible,
  requestArchivedCharactersVisibility,
} from '@features/home/commission/archivedCharactersState'
import {
  readCommissionViewMode,
  resolveCommissionViewModeFromElement,
} from '@features/home/commission/viewModeState'
import { COMMISSION_VIEW_MODE_CHANGE_EVENT, COMMISSION_VIEW_PANEL_SHOWN_EVENT } from '@features/home/events'
import { trackRybbitEvent } from '@lib/analytics/track'
import {
  getActiveSectionId,
  getScrollThreshold,
  resolveElementsByIds,
} from '@lib/characters/scrollSpy'
import {
  clearHashIfTargetOffscreen,
  clearLocationHash,
  isUnmodifiedPrimaryClick,
  scrollToHashTargetFromHrefWithoutHash,
} from '@lib/navigation/hashAnchor'
import { jumpToCommissionSearch } from '@lib/navigation/jumpToCommissionSearch'
import { SIDEBAR_SEARCH_STATE_EVENT } from '@lib/navigation/sidebarSearchState'
import { syncHiddenSectionLinkAvailability } from '@lib/navigation/syncHiddenSectionLinkAvailability'
import { handleHomeNavCharacterLinkClick, handleViewModeToggleClick, trackHomeNavUsed } from './homeNavClick'
import { mountSidebarDisclosureSlide } from './sidebarDisclosureSlide'
import { applyViewModeToggleClasses, SIDEBAR_VIEW_MODE_TOGGLE_CLASSES } from './viewModeToggleClasses'

const SIDEBAR_ROOT_ID = 'character-list'
const SIDEBAR_CONTROLS_ROOT_ID = 'home-controls'
const SEARCH_LINK_SELECTOR = '[data-sidebar-search-link="true"]'
const CHARACTER_LINK_SELECTOR = '[data-sidebar-character-link="true"]'
const NAV_PANEL_SELECTOR = '[data-sidebar-nav-panel]'
const VIEW_MODE_TOGGLE_SELECTOR = SIDEBAR_VIEW_MODE_TOGGLE_CLASSES.toggleSelector
const ARCHIVED_DETAILS_SELECTOR = '[data-sidebar-archived-details="true"]'
const LOCALE_MENU_SELECTOR = '[data-sidebar-locale-menu]'
const ARCHIVED_LOAD_TRIGGER_SELECTOR = '[data-load-archived-characters="true"]'
const BACK_TO_TOP_BUTTON_SELECTOR = '[data-sidebar-back-to-top-button="true"]'

const ACTIVE_DOT_CLASSES = ['scale-100', 'opacity-100'] as const
const HIDDEN_DOT_CLASSES = ['scale-95', 'opacity-0'] as const
const SIDEBAR_DOT_SELECTOR = '[data-sidebar-dot-for]'
const BACK_TO_TOP_VISIBILITY_SCROLL_THRESHOLD = 360

interface SidebarNavEnhancerDeps {
  trackEvent: typeof trackRybbitEvent
  jumpToSearch: typeof jumpToCommissionSearch
  clearHash: typeof clearHashIfTargetOffscreen
  clearHashNow: typeof clearLocationHash
  scrollToHashWithoutWrite: typeof scrollToHashTargetFromHrefWithoutHash
  requestArchivedVisibility: (win: Window, visibility: ArchivedCharactersVisibility) => void
}

interface MountSidebarNavEnhancerOptions {
  win?: Window
  doc?: Document
  deps?: Partial<SidebarNavEnhancerDeps>
}

interface SidebarActivePanelSnapshot {
  mode: CommissionViewMode
  panel: HTMLElement | null
  titleIds: string[]
  titleElements: HTMLElement[]
}

const defaultDeps: SidebarNavEnhancerDeps = {
  trackEvent: trackRybbitEvent,
  jumpToSearch: jumpToCommissionSearch,
  clearHash: clearHashIfTargetOffscreen,
  clearHashNow: clearLocationHash,
  scrollToHashWithoutWrite: scrollToHashTargetFromHrefWithoutHash,
  requestArchivedVisibility: requestArchivedCharactersVisibility,
}

/** Coalesces repeated schedules into one animation frame; `cancel` drops a pending frame on dispose. */
function frameTask(win: Window, run: () => void) {
  let rafId: number | null = null
  return {
    schedule: () => {
      if (rafId !== null)
        return

      let ranSynchronously = false
      const frameId = win.requestAnimationFrame(() => {
        ranSynchronously = true
        rafId = null
        run()
      })
      // A synchronous rAF (the tests' mock) already ran; keeping its id would block every later schedule.
      if (!ranSynchronously)
        rafId = frameId
    },
    cancel: () => {
      if (rafId === null)
        return
      win.cancelAnimationFrame(rafId)
      rafId = null
    },
  }
}

function getVisibleNavPanel(root: HTMLElement, mode: CommissionViewMode) {
  return root.querySelector<HTMLElement>(`${NAV_PANEL_SELECTOR}[data-sidebar-nav-panel="${mode}"]`)
}

function getVisibleTitleIds(panel: HTMLElement | null) {
  if (!panel)
    return []

  return Array.from(
    panel.querySelectorAll<HTMLAnchorElement>(CHARACTER_LINK_SELECTOR),
    (link) => {
      if (link.getAttribute('aria-disabled') === 'true')
        return null

      return link.dataset.sidebarTitleId ?? null
    },
  )
    .filter((id): id is string => Boolean(id))
}

function toggleDotState(dot: HTMLElement, active: boolean) {
  dot.classList.toggle(ACTIVE_DOT_CLASSES[0], active)
  dot.classList.toggle(ACTIVE_DOT_CLASSES[1], active)
  dot.classList.toggle(HIDDEN_DOT_CLASSES[0], !active)
  dot.classList.toggle(HIDDEN_DOT_CLASSES[1], !active)
}

function toggleViewModeButtonState(button: HTMLButtonElement, active: boolean) {
  applyViewModeToggleClasses(button, SIDEBAR_VIEW_MODE_TOGGLE_CLASSES, active)
}

function createActivePanelSnapshot({
  mode,
  panel,
}: {
  mode: CommissionViewMode
  panel: HTMLElement | null
}): SidebarActivePanelSnapshot {
  const titleIds = getVisibleTitleIds(panel)
  const titleElements = resolveElementsByIds(titleIds)

  return {
    mode,
    panel,
    titleIds,
    titleElements,
  }
}

function resolveActiveTitleId(titleElements: HTMLElement[]) {
  if (titleElements.length === 0)
    return ''

  return getActiveSectionId(titleElements, getScrollThreshold())
}

function resolveSectionIdFromHref(rawHref: string | null) {
  if (!rawHref)
    return null

  const value = rawHref.startsWith('#')
    ? rawHref.slice(1)
    : rawHref
  if (!value)
    return null

  try {
    return decodeURIComponent(value) || null
  }
  catch {
    return null
  }
}

export function mountSidebarNavEnhancer({
  win = window,
  doc = document,
  deps: depsOverrides,
}: MountSidebarNavEnhancerOptions = {}) {
  const deps = {
    ...defaultDeps,
    ...depsOverrides,
  }
  const navRoot = doc.getElementById(SIDEBAR_ROOT_ID)
  if (!navRoot)
    return () => {}
  const controlsRoot = doc.getElementById(SIDEBAR_CONTROLS_ROOT_ID) ?? navRoot
  const viewModeToggles = [
    ...controlsRoot.querySelectorAll<HTMLButtonElement>(VIEW_MODE_TOGGLE_SELECTOR),
  ]
  const navPanels = [
    ...navRoot.querySelectorAll<HTMLElement>(NAV_PANEL_SELECTOR),
  ]
  const archivedDetails = navRoot.querySelector<HTMLDetailsElement>(ARCHIVED_DETAILS_SELECTOR)
  const backToTopButton = navRoot.querySelector<HTMLButtonElement>(BACK_TO_TOP_BUTTON_SELECTOR)
  const localeMenu = controlsRoot.querySelector<HTMLDetailsElement>(LOCALE_MENU_SELECTOR)
  const localeMenuSlide = localeMenu
    ? mountSidebarDisclosureSlide(localeMenu, { win })
    : null
  const archivedSlide = archivedDetails
    ? mountSidebarDisclosureSlide(archivedDetails, { win })
    : null
  if (archivedDetails && archivedSlide) {
    archivedDetails.dataset.sidebarSlideBound = 'true'
  }

  let activePanelSnapshot: SidebarActivePanelSnapshot | null = null
  let activeDots: HTMLElement[] = []
  const panelDotIndexCache = new WeakMap<HTMLElement, Map<string, HTMLElement[]>>()
  let hasTrackedSidebarSearchUsage = false
  let isBackToTopVisible = false
  let disposed = false

  const clearActivePanelSnapshot = () => {
    activePanelSnapshot = null
  }

  const getPanelDotIndex = (panel: HTMLElement) => {
    const cachedIndex = panelDotIndexCache.get(panel)
    if (cachedIndex)
      return cachedIndex

    const nextIndex = new Map<string, HTMLElement[]>()
    panel.querySelectorAll<HTMLElement>(SIDEBAR_DOT_SELECTOR).forEach((dot) => {
      const titleId = dot.dataset.sidebarDotFor
      if (!titleId)
        return

      const dots = nextIndex.get(titleId)
      if (dots) {
        dots.push(dot)
        return
      }

      nextIndex.set(titleId, [dot])
    })

    panelDotIndexCache.set(panel, nextIndex)
    return nextIndex
  }

  const resolveActiveDots = ({
    panel,
    titleId,
  }: {
    panel: HTMLElement | null
    titleId: string
  }) => {
    if (!panel || !titleId)
      return []

    return getPanelDotIndex(panel).get(titleId) ?? []
  }

  const syncActiveDotSet = (nextDots: HTMLElement[]) => {
    const prevDotSet = new Set(activeDots)
    const nextDotSet = new Set(nextDots)

    for (const dot of activeDots) {
      if (nextDotSet.has(dot))
        continue
      toggleDotState(dot, false)
    }

    for (const dot of nextDots) {
      if (prevDotSet.has(dot))
        continue
      toggleDotState(dot, true)
    }

    activeDots = nextDots
  }

  const getActivePanelSnapshot = () => {
    const mode = readCommissionViewMode(win)
    const panel = getVisibleNavPanel(navRoot, mode)
    if (
      activePanelSnapshot
      && activePanelSnapshot.mode === mode
      && activePanelSnapshot.panel === panel
    ) {
      return activePanelSnapshot
    }

    const nextSnapshot = createActivePanelSnapshot({ mode, panel })
    activePanelSnapshot = nextSnapshot
    return nextSnapshot
  }

  const syncViewModeControls = () => {
    const mode = readCommissionViewMode(win)

    viewModeToggles.forEach((toggle) => {
      const toggleMode = resolveCommissionViewModeFromElement(toggle)
      const active = toggleMode === mode
      toggle.setAttribute('aria-pressed', String(active))
      toggleViewModeButtonState(toggle, active)
    })

    navPanels.forEach((panel) => {
      panel.classList.toggle('hidden', panel.dataset.sidebarNavPanel !== mode)
    })
  }

  const syncCharacterLinkAvailability = () => {
    const panel = getVisibleNavPanel(navRoot, readCommissionViewMode(win))
    if (!panel)
      return

    syncHiddenSectionLinkAvailability({
      root: panel,
      linkSelector: CHARACTER_LINK_SELECTOR,
      getSectionId: (link) => {
        return resolveSectionIdFromHref(link.getAttribute('href'))
      },
    })
  }

  const syncActiveDots = () => {
    const activeSnapshot = getActivePanelSnapshot()
    const activeTitleId = resolveActiveTitleId(activeSnapshot.titleElements)
    syncActiveDotSet(
      resolveActiveDots({
        panel: activeSnapshot.panel,
        titleId: activeTitleId,
      }),
    )
  }

  const clearHashTask = frameTask(win, () => deps.clearHash())
  const clearHashNowTask = frameTask(win, () => deps.clearHashNow())
  const linksTask = frameTask(win, syncCharacterLinkAvailability)
  const dotsTask = frameTask(win, syncActiveDots)
  const scheduleClearHashIfTargetMissing = clearHashTask.schedule
  const scheduleSyncActiveDots = dotsTask.schedule

  const scheduleSyncCharacterLinkAvailability = ({
    invalidateSnapshot = false,
  }: {
    invalidateSnapshot?: boolean
  } = {}) => {
    if (invalidateSnapshot) {
      clearActivePanelSnapshot()
    }

    linksTask.schedule()
  }

  const setBackToTopButtonVisibility = (visible: boolean) => {
    if (!backToTopButton)
      return

    backToTopButton.disabled = !visible
    backToTopButton.tabIndex = visible
      ? 0
      : -1
    backToTopButton.classList.toggle('pointer-events-auto', visible)
    backToTopButton.classList.toggle('opacity-100', visible)
    backToTopButton.classList.toggle('translate-y-0', visible)
    backToTopButton.classList.toggle('pointer-events-none', !visible)
    backToTopButton.classList.toggle('opacity-0', !visible)
    backToTopButton.classList.toggle('translate-y-1', !visible)
  }

  const syncBackToTopVisibility = () => {
    if (!backToTopButton)
      return

    const nextVisible = win.scrollY > BACK_TO_TOP_VISIBILITY_SCROLL_THRESHOLD
    if (nextVisible === isBackToTopVisible)
      return

    isBackToTopVisible = nextVisible
    setBackToTopButtonVisibility(nextVisible)
  }

  const backToTopTask = frameTask(win, syncBackToTopVisibility)
  const scheduleSyncBackToTopVisibility = backToTopTask.schedule

  const syncAll = () => {
    clearActivePanelSnapshot()
    syncViewModeControls()
    scheduleSyncCharacterLinkAvailability()
    scheduleSyncActiveDots()
    scheduleClearHashIfTargetMissing()
  }

  const setArchivedDetailsOpen = (open: boolean) => {
    if (archivedDetails && archivedDetails.open !== open)
      archivedSlide?.setOpen(open)
  }

  const onArchivedDetailsToggle = (event: Event) => {
    const archivedDetails = event.currentTarget
    if (!(archivedDetails instanceof HTMLDetailsElement))
      return

    const nextVisibility: ArchivedCharactersVisibility = archivedDetails.open ? 'visible' : 'hidden'
    const currentVisibility: ArchivedCharactersVisibility = isArchivedCharactersVisible(doc)
      ? 'visible'
      : 'hidden'
    if (nextVisibility === currentVisibility) {
      return
    }

    deps.requestArchivedVisibility(win, nextVisibility)
  }

  // Its only dispatcher (dispatchArchivedCharactersStateChange) always sets detail.
  const onArchivedStateChanged = (event: Event) => {
    clearActivePanelSnapshot()
    setArchivedDetailsOpen((event as CustomEvent<ArchivedCharactersState>).detail.visibility === 'visible')
    scheduleSyncCharacterLinkAvailability()
    scheduleSyncActiveDots()
  }

  const onSidebarClick = (event: MouseEvent) => {
    const target = event.target
    if (!(target instanceof Element))
      return

    const modeToggleButton = target.closest<HTMLButtonElement>(VIEW_MODE_TOGGLE_SELECTOR)
    if (modeToggleButton) {
      handleViewModeToggleClick(win, modeToggleButton, syncAll)
      return
    }

    const searchLink = target.closest<HTMLAnchorElement>(SEARCH_LINK_SELECTOR)
    if (searchLink) {
      if (!isUnmodifiedPrimaryClick(event))
        return
      event.preventDefault()

      if (!hasTrackedSidebarSearchUsage) {
        hasTrackedSidebarSearchUsage = true
        trackHomeNavUsed(win, deps.trackEvent, 'search_link', 'desktop')
      }

      deps.jumpToSearch()
      return
    }

    const archivedLoadTrigger = target.closest<HTMLElement>(ARCHIVED_LOAD_TRIGGER_SELECTOR)
    if (
      archivedLoadTrigger
      && archivedLoadTrigger.closest(ARCHIVED_DETAILS_SELECTOR)
      && !isArchivedCharactersVisible(doc)
      && (!(archivedLoadTrigger instanceof HTMLAnchorElement) || isUnmodifiedPrimaryClick(event))
    ) {
      event.preventDefault()
      setArchivedDetailsOpen(true)
      return
    }

    const characterLink = target.closest<HTMLAnchorElement>(CHARACTER_LINK_SELECTOR)
    if (!characterLink || !isUnmodifiedPrimaryClick(event))
      return

    const outcome = handleHomeNavCharacterLinkClick({
      event,
      link: characterLink,
      isArchivedLink: characterLink.dataset.sidebarCharacterStatus === 'archived',
      layout: 'desktop',
      win,
      doc,
      deps,
      onArchivedVisible: () => {
        scheduleSyncCharacterLinkAvailability({ invalidateSnapshot: true })
        scheduleSyncActiveDots()
      },
    })
    if (outcome === 'navigated') {
      // 浏览器默认行为会把 hash 写入地址栏，等原生滚动完成后清除
      clearHashNowTask.schedule()
    }
  }

  const onSidebarSearchState = () => {
    scheduleSyncCharacterLinkAvailability({ invalidateSnapshot: true })
    scheduleSyncActiveDots()
    scheduleClearHashIfTargetMissing()
  }

  const onBackToTopClick = (event: MouseEvent) => {
    event.preventDefault()
    const prefersReducedMotion = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    win.scrollTo({
      top: 0,
      behavior: prefersReducedMotion
        ? 'auto'
        : 'smooth',
    })
  }

  controlsRoot.addEventListener('click', onSidebarClick)
  if (controlsRoot !== navRoot) {
    navRoot.addEventListener('click', onSidebarClick)
  }
  archivedDetails?.addEventListener('toggle', onArchivedDetailsToggle)
  win.addEventListener('scroll', scheduleSyncActiveDots, { passive: true })
  win.addEventListener('resize', scheduleSyncActiveDots)
  win.addEventListener('scroll', scheduleClearHashIfTargetMissing, { passive: true })
  if (backToTopButton) {
    backToTopButton.addEventListener('click', onBackToTopClick)
    win.addEventListener('scroll', scheduleSyncBackToTopVisibility, { passive: true })
    setBackToTopButtonVisibility(false)
    syncBackToTopVisibility()
  }
  win.addEventListener(SIDEBAR_SEARCH_STATE_EVENT, onSidebarSearchState)
  win.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onArchivedStateChanged)
  win.addEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, syncAll)
  win.addEventListener(COMMISSION_VIEW_PANEL_SHOWN_EVENT, syncAll)
  win.addEventListener('popstate', syncAll)

  syncAll()
  // Snap, not slide: the aside has its own entrance, and a slide would force layout before the first paint.
  if (archivedDetails)
    archivedDetails.open = isArchivedCharactersVisible(doc)

  return () => {
    if (disposed)
      return
    disposed = true

    if (archivedDetails)
      delete archivedDetails.dataset.sidebarSlideBound
    controlsRoot.removeEventListener('click', onSidebarClick)
    if (controlsRoot !== navRoot) {
      navRoot.removeEventListener('click', onSidebarClick)
    }
    archivedDetails?.removeEventListener('toggle', onArchivedDetailsToggle)
    localeMenuSlide?.dispose()
    archivedSlide?.dispose()
    win.removeEventListener('scroll', scheduleSyncActiveDots)
    win.removeEventListener('resize', scheduleSyncActiveDots)
    win.removeEventListener('scroll', scheduleClearHashIfTargetMissing)
    if (backToTopButton) {
      backToTopButton.removeEventListener('click', onBackToTopClick)
      win.removeEventListener('scroll', scheduleSyncBackToTopVisibility)
    }
    win.removeEventListener(SIDEBAR_SEARCH_STATE_EVENT, onSidebarSearchState)
    win.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onArchivedStateChanged)
    win.removeEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, syncAll)
    win.removeEventListener(COMMISSION_VIEW_PANEL_SHOWN_EVENT, syncAll)
    win.removeEventListener('popstate', syncAll)

    clearHashTask.cancel()
    clearHashNowTask.cancel()
    linksTask.cancel()
    dotsTask.cancel()
    backToTopTask.cancel()
  }
}
