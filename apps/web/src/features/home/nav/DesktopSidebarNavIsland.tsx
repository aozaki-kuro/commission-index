import type { ArchivedCharactersState, ArchivedCharactersVisibility } from '@features/home/commission/archivedCharactersState'
import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import type { HomeLocaleMessages, HomeLocaleOption } from '@features/home/i18n/homeLocale'
import type { CharacterNavItem } from '@lib/characters/nav'
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react'
import { cn } from '@commission-index/ui/cn'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@commission-index/ui/collapsible'
import { normalizeWebLocale } from '@config/locales'
import {
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
  isArchivedCharactersVisible,
  requestArchivedCharactersVisibility,
} from '@features/home/commission/archivedCharactersState'
import { readCommissionViewMode } from '@features/home/commission/viewModeState'
import { COMMISSION_VIEW_MODE_CHANGE_EVENT, COMMISSION_VIEW_PANEL_SHOWN_EVENT } from '@features/home/events'
import { preloadHomeLocaleSwitch, switchHomeLocale } from '@features/home/i18n/localeSwitchTrigger'
import { STYLES } from '@features/home/nav/hamburger/constants'
import {
  setArchivedVisible,
  setHomeViewMode,
  toCommissionViewMode,
  toStoreViewMode,
  useHomeUiState,
} from '@features/home/store/homeUiStore'
import { trackRybbitEvent } from '@lib/analytics/track'
import {
  getActiveSectionId,
  getScrollThreshold,
  resolveElementsByIds,
} from '@lib/characters/scrollSpy'
import {
  clearLocationHash,
  isUnmodifiedPrimaryClick,
  scrollToHashTargetFromHrefWithoutHash,
} from '@lib/navigation/hashAnchor'
import { getHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { jumpToCommissionSearch } from '@lib/navigation/jumpToCommissionSearch'
import { prefersReducedMotion } from '@lib/utils/prefersReducedMotion'
import {
  IconArrowBadgeRightFilled,
  IconChevronRight,
  IconChevronUp,
  IconFlare,
  IconSearch,
  IconTimeline,
} from '@tabler/icons-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  buildNavLocaleSwitchHref,
  buildNavViewSwitchHref,
  DISABLED_SECTION_LINK_CLASS,
  handleHomeNavCharacterLinkClick,
  handleViewModeLinkClick,
  trackHomeNavUsed,
} from './homeNavClick'
import { runCollapsibleDisclosureSlide } from './sidebarDisclosureSlide'

type DesktopSidebarControlsLabels = Pick<
  HomeLocaleMessages['controls'],
  | 'search'
  | 'byCharacter'
  | 'byDate'
  | 'activeCharacters'
  | 'archivedCharacters'
  | 'timelineTitle'
  | 'backToTop'
>

interface DesktopSidebarNavProps {
  activeNavItems: CharacterNavItem[]
  archivedNavItems: CharacterNavItem[]
  monthNavItems: CharacterNavItem[]
  locale: string
  viewMode?: CommissionViewMode
  localeOptions: HomeLocaleOption[]
  localeSwitcherLabel: string
  controls: DesktopSidebarControlsLabels
  emptySectionIds?: string[]
}

const DESKTOP_SIDEBAR_QUERY = '(min-width: 64rem)'
const CHARACTER_LINK_SELECTOR = '[data-sidebar-character-link="true"]'
const BACK_TO_TOP_VISIBILITY_SCROLL_THRESHOLD = 360

const SIDEBAR_LEAD_SLOT_CLASS = 'flex h-5 w-4 shrink-0 items-center justify-center'
const SIDEBAR_ICON_CLASS = 'h-3.5 w-3.5'
const SIDEBAR_LABEL_CLASS = 'text-sm leading-5 font-bold no-underline'
const SIDEBAR_NAV_LINK_CLASS
  = 'flex items-center gap-2 text-sm no-underline mb-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400 rounded-sm'

const useIsomorphicLayoutEffect = typeof window !== 'undefined'
  ? useLayoutEffect
  : useEffect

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
  ).filter((id): id is string => Boolean(id))
}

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

interface ClosingFlagStore {
  get: () => boolean
  set: (value: boolean) => void
  subscribe: (listener: () => void) => () => void
}

function createClosingFlagStore(): ClosingFlagStore {
  let closing = false
  const listeners = new Set<() => void>()
  return {
    get: () => closing,
    set: (value) => {
      if (closing === value)
        return
      closing = value
      for (const listener of [...listeners]) {
        listener()
      }
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

const getServerClosingSnapshot = () => false
const subscribeNoop = () => () => {}

function useIsHydrated(): boolean {
  return useSyncExternalStore(subscribeNoop, () => true, () => false)
}

interface SidebarDisclosureProps {
  kind: 'locale' | 'archived'
  open: boolean
  onOpenChange: (open: boolean) => void
  label: string
  ariaLabel?: string
  children: ReactNode
}

function SidebarDisclosure({
  kind,
  open,
  onOpenChange,
  label,
  ariaLabel,
  children,
}: SidebarDisclosureProps) {
  const [closingStore] = useState(createClosingFlagStore)
  const isClosing = useSyncExternalStore(
    closingStore.subscribe,
    closingStore.get,
    getServerClosingSnapshot,
  )
  const rootRef = useRef<HTMLDivElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const clipRef = useRef<HTMLDivElement | null>(null)
  const didMountRef = useRef(false)
  const prevOpenRef = useRef(open)
  const settleRef = useRef<(() => void) | null>(null)
  const pendingCancelAfterCollapseRef = useRef<(() => void) | null>(null)
  const collapseObserverRef = useRef<MutationObserver | null>(null)

  const handleCollapsibleOpenChange = useCallback(() => {
    const nextOpen = !open
    if (!nextOpen) {
      closingStore.set(true)
    }
    else {
      closingStore.set(false)
    }
    onOpenChange(nextOpen)
  }, [closingStore, onOpenChange, open])

  useIsomorphicLayoutEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true
      prevOpenRef.current = open
      return
    }
    if (prevOpenRef.current === open)
      return
    prevOpenRef.current = open

    collapseObserverRef.current?.disconnect()
    collapseObserverRef.current = null
    settleRef.current?.()
    settleRef.current = null
    pendingCancelAfterCollapseRef.current = null

    const root = rootRef.current
    const panel = panelRef.current
    const clip = clipRef.current
    if (!root || !clip) {
      closingStore.set(false)
      return
    }

    if (!open) {
      // Keep Base UI Collapsible open throughout the 120ms close WAAPI so `[hidden]` never collapses
      // layout early and double-shifts following siblings.
      closingStore.set(true)
    }
    else {
      closingStore.set(false)
    }

    const settle = runCollapsibleDisclosureSlide({
      root,
      clip,
      open,
      win: window,
      onFinish: open
        ? undefined
        : (cancel) => {
            // Keep `fill: 'forwards'` active until Base UI commits `hidden=""` on CollapsiblePanel,
            // then cancel in the MutationObserver microtask immediately before paint (zero `flushSync`,
            // zero 1-frame snap-back or double-shift).
            pendingCancelAfterCollapseRef.current = cancel
            if (panel && typeof MutationObserver === 'function') {
              collapseObserverRef.current?.disconnect()
              const observer = new MutationObserver(() => {
                if (!panel.hasAttribute('hidden'))
                  return
                observer.disconnect()
                if (collapseObserverRef.current === observer)
                  collapseObserverRef.current = null
                const deferredCancel = pendingCancelAfterCollapseRef.current
                if (!deferredCancel)
                  return
                pendingCancelAfterCollapseRef.current = null
                settleRef.current = null
                deferredCancel()
              })
              observer.observe(panel, {
                attributes: true,
                attributeFilter: ['hidden'],
              })
              collapseObserverRef.current = observer
            }
            closingStore.set(false)
          },
      onSettled: open
        ? undefined
        : () => {
            collapseObserverRef.current?.disconnect()
            collapseObserverRef.current = null
            pendingCancelAfterCollapseRef.current = null
            closingStore.set(false)
          },
    })
    settleRef.current = settle
  }, [closingStore, open])

  // Fallback cleanup if `hidden` was already committed without triggering an attribute mutation.
  useEffect(() => {
    if (open || isClosing)
      return
    const cancel = pendingCancelAfterCollapseRef.current
    if (!cancel)
      return
    if (panelRef.current && !panelRef.current.hasAttribute('hidden'))
      return
    collapseObserverRef.current?.disconnect()
    collapseObserverRef.current = null
    pendingCancelAfterCollapseRef.current = null
    settleRef.current = null
    cancel()
  }, [isClosing, open])

  useEffect(() => {
    return () => {
      collapseObserverRef.current?.disconnect()
      collapseObserverRef.current = null
      pendingCancelAfterCollapseRef.current = null
      settleRef.current?.()
      settleRef.current = null
    }
  }, [closingStore])

  return (
    <Collapsible
      ref={rootRef}
      open={open || isClosing}
      onOpenChange={handleCollapsibleOpenChange}
      className="group/disclosure"
      data-sidebar-locale-menu={
        kind === 'locale'
          ? ''
          : undefined
      }
      data-sidebar-archived-details={
        kind === 'archived'
          ? 'true'
          : undefined
      }
    >
      <CollapsibleTrigger
        data-link-style="true"
        data-load-archived-characters={
          kind === 'archived'
            ? 'true'
            : undefined
        }
        aria-expanded={open}
        aria-label={ariaLabel}
        className="flex min-h-5 w-full appearance-none items-center gap-2 rounded-sm border-0 bg-transparent p-0 text-left text-gray-700 no-underline transition-opacity hover:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:text-gray-200 dark:focus-visible:outline-gray-400"
      >
        <span className={SIDEBAR_LEAD_SLOT_CLASS} aria-hidden="true">
          <IconChevronRight
            stroke={1.8}
            className={cn(
              SIDEBAR_ICON_CLASS,
              'text-gray-400 transition-transform duration-200',
              open && 'rotate-90',
            )}
            aria-hidden="true"
          />
        </span>
        <span className={SIDEBAR_LABEL_CLASS}>{label}</span>
      </CollapsibleTrigger>

      <CollapsiblePanel
        ref={panelRef}
        keepMounted
        data-closing={
          isClosing
            ? ''
            : undefined
        }
      >
        <div
          ref={clipRef}
          data-sidebar-disclosure-clip=""
          className="overflow-hidden"
        >
          {children}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  )
}

export function DesktopSidebarNav({
  activeNavItems,
  archivedNavItems,
  monthNavItems,
  locale,
  viewMode: initialViewMode = 'character',
  localeOptions,
  localeSwitcherLabel,
  controls,
  emptySectionIds,
}: DesktopSidebarNavProps) {
  const storeViewMode = useHomeUiState(state => state.viewMode)
  const archivedVisible = useHomeUiState(state => state.archivedVisible)
  const storeLocale = useHomeUiState(state => state.locale)
  const storeMessages = useHomeUiState(state => state.localeMessages)
  const storeSearchQuery = useHomeUiState(state => state.searchQuery)
  const visibleSectionIds = useHomeUiState(state => state.visibleSectionIds)
  const hasActiveSearch = useHomeUiState(state => state.hasActiveSearch)
  const listHydrationStatus = useHomeUiState(state => state.listHydrationStatus)

  const isHydrated = useIsHydrated()
  const [locationTick, setLocationTick] = useState(0)
  const [localeMenuOpen, setLocaleMenuOpen] = useState(false)
  const [activeTitleId, setActiveTitleId] = useState(() =>
    initialViewMode === 'timeline'
      ? (monthNavItems[0]?.titleId ?? '')
      : (activeNavItems[0]?.titleId ?? ''),
  )
  const [backToTopVisible, setBackToTopVisible] = useState(false)

  const activeLocale = storeMessages
    ? storeLocale
    : locale
  const normalizedLocale = normalizeWebLocale(activeLocale)
  const activeLocaleSwitcherLabel = storeMessages?.localeSwitcherLabel ?? localeSwitcherLabel
  const activeControls = storeMessages?.controls ?? controls
  const commissionViewMode: CommissionViewMode = isHydrated
    ? toCommissionViewMode(storeViewMode)
    : initialViewMode
  const activeQueryForHref = isHydrated
    ? storeSearchQuery
    : ''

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

  const win = typeof window !== 'undefined'
    ? window
    : null
  void locationTick
  const characterViewHref = buildNavViewSwitchHref({
    isHydrated,
    locale: normalizedLocale,
    targetViewMode: 'character',
    searchQuery: activeQueryForHref,
    knownSectionIds: knownSectionIdSet,
    win,
  })
  const timelineViewHref = buildNavViewSwitchHref({
    isHydrated,
    locale: normalizedLocale,
    targetViewMode: 'timeline',
    searchQuery: activeQueryForHref,
    knownSectionIds: knownSectionIdSet,
    win,
  })

  const navRootRef = useRef<HTMLElement | null>(null)
  const characterPanelRef = useRef<HTMLUListElement | null>(null)
  const timelinePanelRef = useRef<HTMLUListElement | null>(null)
  const hasTrackedSearchRef = useRef(false)
  const abortControllerRef = useRef<AbortController | null>(null)
  const invalidateAndSyncDotsRef = useRef<(() => void) | null>(null)
  const scheduleClearHashRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    const navRoot = navRootRef.current
    if (!navRoot)
      return

    // Sync initial URL/DOM state on client mount (snaps without triggering mount-time slide).
    setHomeViewMode(toStoreViewMode(readCommissionViewMode(window)))
    setArchivedVisible(isArchivedCharactersVisible(document))

    const abortController = new AbortController()
    abortControllerRef.current = abortController

    const desktopMedia = typeof window.matchMedia === 'function'
      ? window.matchMedia(DESKTOP_SIDEBAR_QUERY)
      : null
    const isDesktopVisible = () => desktopMedia
      ? desktopMedia.matches
      : true

    let cachedSnapshot: {
      mode: CommissionViewMode
      panel: HTMLElement | null
      titleElements: HTMLElement[]
    } | null = null

    const getVisiblePanel = (mode: CommissionViewMode): HTMLElement | null =>
      mode === 'timeline'
        ? timelinePanelRef.current
        : characterPanelRef.current

    const getActiveSnapshot = () => {
      const mode = readCommissionViewMode(window)
      const panel = getVisiblePanel(mode)
      if (cachedSnapshot && cachedSnapshot.mode === mode && cachedSnapshot.panel === panel) {
        return cachedSnapshot
      }
      const titleIds = getVisibleTitleIds(panel)
      const next = {
        mode,
        panel,
        titleElements: resolveElementsByIds(titleIds),
      }
      cachedSnapshot = next
      return next
    }

    const syncActiveDot = () => {
      if (!isDesktopVisible())
        return
      const snapshot = getActiveSnapshot()
      const nextActiveId = snapshot.titleElements.length === 0
        ? ''
        : getActiveSectionId(snapshot.titleElements, getScrollThreshold())
      setActiveTitleId(prev => prev === nextActiveId
        ? prev
        : nextActiveId)
    }

    const syncBackToTop = () => {
      if (!isDesktopVisible())
        return
      const nextVisible = window.scrollY > BACK_TO_TOP_VISIBILITY_SCROLL_THRESHOLD
      setBackToTopVisible(prev => prev === nextVisible
        ? prev
        : nextVisible)
    }

    // Check desktop breakpoint FIRST so mobile scrolling never triggers desktop sidebar work
    // (offscreen hash cleanup is handled by homeHashTarget.ts with 4-state lifecycle guards).
    const scrollTask = frameTask(window, () => {
      if (!isDesktopVisible())
        return
      syncActiveDot()
      syncBackToTop()
    })
    const clearHashNowTask = frameTask(window, () => clearLocationHash())
    const dotsTask = frameTask(window, syncActiveDot)

    const invalidateAndSyncDots = () => {
      cachedSnapshot = null
      dotsTask.schedule()
    }
    invalidateAndSyncDotsRef.current = invalidateAndSyncDots
    scheduleClearHashRef.current = clearHashNowTask.schedule

    const syncAll = () => {
      cachedSnapshot = null
      setHomeViewMode(toStoreViewMode(readCommissionViewMode(window)))
      scrollTask.schedule()
    }

    const onArchivedStateChanged = (event: Event) => {
      cachedSnapshot = null
      const visibility = (event as CustomEvent<ArchivedCharactersState>).detail?.visibility
      if (visibility === 'visible' || visibility === 'hidden') {
        setArchivedVisible(visibility === 'visible')
      }
      dotsTask.schedule()
    }

    const onDesktopMediaChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        scrollTask.schedule()
      }
    }

    const cancelAllTasks = () => {
      scrollTask.cancel()
      clearHashNowTask.cancel()
      dotsTask.cancel()
    }

    const bumpLocation = () => setLocationTick(tick => tick + 1)
    const unsubNav = getHomeNavigationTransaction().subscribe(bumpLocation)

    window.addEventListener('scroll', scrollTask.schedule, { passive: true })
    window.addEventListener('resize', dotsTask.schedule)
    window.addEventListener('hashchange', bumpLocation)
    desktopMedia?.addEventListener?.('change', onDesktopMediaChange)
    window.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onArchivedStateChanged)
    window.addEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, syncAll)
    window.addEventListener(COMMISSION_VIEW_PANEL_SHOWN_EVENT, syncAll)
    window.addEventListener('popstate', syncAll)
    window.addEventListener('popstate', bumpLocation)

    syncAll()

    return () => {
      abortController.abort()
      abortControllerRef.current = null
      invalidateAndSyncDotsRef.current = null
      scheduleClearHashRef.current = null
      unsubNav()
      window.removeEventListener('scroll', scrollTask.schedule)
      window.removeEventListener('resize', dotsTask.schedule)
      window.removeEventListener('hashchange', bumpLocation)
      desktopMedia?.removeEventListener?.('change', onDesktopMediaChange)
      window.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onArchivedStateChanged)
      window.removeEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, syncAll)
      window.removeEventListener(COMMISSION_VIEW_PANEL_SHOWN_EVENT, syncAll)
      window.removeEventListener('popstate', syncAll)
      window.removeEventListener('popstate', bumpLocation)
      cancelAllTasks()
    }
  }, [])

  // Refresh scrollSpy heading targets whenever view, archived visibility, or search projection commits.
  useEffect(() => {
    if (!isHydrated)
      return
    invalidateAndSyncDotsRef.current?.()
  }, [
    isHydrated,
    commissionViewMode,
    archivedVisible,
    hasActiveSearch,
    listHydrationStatus,
    visibleSectionIds,
  ])

  const handleViewModeClick = useCallback((
    event: ReactMouseEvent<HTMLAnchorElement>,
    nextMode: CommissionViewMode,
  ) => {
    const outcome = handleViewModeLinkClick({
      event: event.nativeEvent,
      nextMode,
      knownSectionIds: knownSectionIdSet,
      win: window,
      doc: document,
      onSameMode: () => {
        setHomeViewMode(toStoreViewMode(nextMode))
        invalidateAndSyncDotsRef.current?.()
      },
      onSwitched: () => {
        invalidateAndSyncDotsRef.current?.()
      },
    })
    if (outcome !== 'native') {
      event.preventDefault()
    }
  }, [knownSectionIdSet])

  const handleSearchLinkClick = useCallback((event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (!isUnmodifiedPrimaryClick(event.nativeEvent))
      return
    event.preventDefault()

    if (!hasTrackedSearchRef.current) {
      hasTrackedSearchRef.current = true
      trackHomeNavUsed(window, trackRybbitEvent, 'search_link', 'desktop')
    }
    jumpToCommissionSearch()
  }, [])

  const handleArchivedOpenChange = useCallback((nextOpen: boolean) => {
    const nextVisibility: ArchivedCharactersVisibility = nextOpen
      ? 'visible'
      : 'hidden'
    setArchivedVisible(nextOpen)
    requestArchivedCharactersVisibility(window, nextVisibility)
  }, [])

  const handleCharacterLinkClick = useCallback(
    (event: ReactMouseEvent<HTMLAnchorElement>, isArchivedLink: boolean) => {
      if (!isUnmodifiedPrimaryClick(event.nativeEvent))
        return

      const outcome = handleHomeNavCharacterLinkClick({
        event: event.nativeEvent,
        link: event.currentTarget,
        isArchivedLink,
        layout: 'desktop',
        win: window,
        doc: document,
        deps: {
          trackEvent: trackRybbitEvent,
          scrollToHashWithoutWrite: scrollToHashTargetFromHrefWithoutHash,
          requestArchivedVisibility: requestArchivedCharactersVisibility,
        },
        onArchivedVisible: () => {
          invalidateAndSyncDotsRef.current?.()
        },
        signal: abortControllerRef.current?.signal,
      })

      if (event.nativeEvent.defaultPrevented) {
        event.preventDefault()
      }

      if (outcome === 'navigated') {
        scheduleClearHashRef.current?.()
      }
    },
    [],
  )

  const handleLocaleMenuOpenChange = useCallback((nextOpen: boolean) => {
    if (nextOpen)
      preloadHomeLocaleSwitch()
    setLocaleMenuOpen(nextOpen)
  }, [])

  const handleLocaleLinkClick = useCallback((event: ReactMouseEvent<HTMLAnchorElement>, targetLocale: string) => {
    if (!isUnmodifiedPrimaryClick(event.nativeEvent))
      return
    event.preventDefault()
    void switchHomeLocale(targetLocale)
  }, [])

  const handleBackToTopClick = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion(window)
        ? 'auto'
        : 'smooth',
    })
  }, [])

  return (
    <>
      <aside
        id="home-controls"
        data-sidebar-react-island="true"
        className="hidden lg:fixed lg:top-52 lg:right-[calc(50%+22rem)] lg:bottom-0 lg:z-20 lg:block lg:w-[min(calc(50vw-22.5rem),11.125rem)]"
      >
        <div className="sticky top-4 space-y-2">
          <div className="space-y-4 pb-2">
            <div className="flex min-h-5 items-center gap-2 text-gray-700 dark:text-gray-200">
              <span className={SIDEBAR_LEAD_SLOT_CLASS} aria-hidden="true">
                <IconSearch stroke={1.8} className={`${SIDEBAR_ICON_CLASS} text-gray-400`} aria-hidden="true" />
              </span>
              <a
                href="#commission-search"
                data-sidebar-search-link="true"
                onClick={handleSearchLinkClick}
                className={`${SIDEBAR_LABEL_CLASS} rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400`}
              >
                {activeControls.search}
              </a>
            </div>

            <SidebarDisclosure
              kind="locale"
              open={localeMenuOpen}
              onOpenChange={handleLocaleMenuOpenChange}
              label={activeLocaleSwitcherLabel}
              ariaLabel={activeLocaleSwitcherLabel}
            >
              <ul className="space-y-2 *:first:mt-3">
                {localeOptions.map((option) => {
                  const isActive = option.locale === activeLocale
                  const optionHref = buildNavLocaleSwitchHref({
                    isHydrated,
                    targetLocale: option.locale,
                    fallbackHref: option.href,
                    viewMode: commissionViewMode,
                    searchQuery: activeQueryForHref,
                    knownSectionIds: knownSectionIdSet,
                    win,
                  })
                  return (
                    <li key={option.locale} className="text-gray-700 dark:text-gray-200">
                      <a
                        href={optionHref}
                        aria-current={isActive ? 'page' : undefined}
                        onPointerEnter={preloadHomeLocaleSwitch}
                        onFocus={preloadHomeLocaleSwitch}
                        onClick={event => handleLocaleLinkClick(event, option.locale)}
                        className={SIDEBAR_NAV_LINK_CLASS}
                      >
                        <span className={SIDEBAR_LEAD_SLOT_CLASS} aria-hidden="true">
                          <span
                            className={cn(
                              'size-1.5 rounded-full bg-gray-500/80 transition-[opacity,scale] duration-300 dark:bg-gray-300/80',
                              isActive
                                ? 'scale-100 opacity-100'
                                : 'scale-95 opacity-0',
                            )}
                          />
                        </span>
                        {option.label}
                      </a>
                    </li>
                  )
                })}
              </ul>
            </SidebarDisclosure>

            <div className="space-y-2">
              <div
                className={
                  commissionViewMode === 'character'
                    ? 'text-gray-900 dark:text-white'
                    : 'text-gray-700 dark:text-gray-200'
                }
              >
                <a
                  href={characterViewHref}
                  data-sidebar-view-mode-toggle="true"
                  data-view-mode="character"
                  aria-current={commissionViewMode === 'character'
                    ? 'page'
                    : undefined}
                  data-link-style="true"
                  onClick={event => handleViewModeClick(event, 'character')}
                  className="flex min-h-5 w-full items-center gap-2 rounded-sm p-0 text-left no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400"
                >
                  <span className={SIDEBAR_LEAD_SLOT_CLASS} aria-hidden="true">
                    <IconArrowBadgeRightFilled
                      data-sidebar-view-mode-indicator=""
                      className={cn(
                        'size-4 text-gray-500 transition-[opacity,scale] duration-300 dark:text-gray-400',
                        commissionViewMode === 'character'
                          ? 'scale-100 opacity-100'
                          : 'scale-95 opacity-0',
                      )}
                      aria-hidden="true"
                    />
                  </span>
                  <span className={SIDEBAR_LABEL_CLASS}>
                    {activeControls.byCharacter}
                  </span>
                </a>
              </div>

              <div
                className={
                  commissionViewMode === 'timeline'
                    ? 'text-gray-900 dark:text-white'
                    : 'text-gray-700 dark:text-gray-200'
                }
              >
                <a
                  href={timelineViewHref}
                  data-sidebar-view-mode-toggle="true"
                  data-view-mode="timeline"
                  aria-current={commissionViewMode === 'timeline'
                    ? 'page'
                    : undefined}
                  data-link-style="true"
                  onClick={event => handleViewModeClick(event, 'timeline')}
                  className="flex min-h-5 w-full items-center gap-2 rounded-sm p-0 text-left no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400"
                >
                  <span className={SIDEBAR_LEAD_SLOT_CLASS} aria-hidden="true">
                    <IconArrowBadgeRightFilled
                      data-sidebar-view-mode-indicator=""
                      className={cn(
                        'size-4 text-gray-500 transition-[opacity,scale] duration-300 dark:text-gray-400',
                        commissionViewMode === 'timeline'
                          ? 'scale-100 opacity-100'
                          : 'scale-95 opacity-0',
                      )}
                      aria-hidden="true"
                    />
                  </span>
                  <span className={SIDEBAR_LABEL_CLASS}>
                    {activeControls.byDate}
                  </span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Both sidebars are left-aligned, so the right sidebar uses clamp padding to restore the 4rem optical gap from <main> at >=1088px while shrinking smoothly to 1rem (32px gap, matching the left side) at 1024px. */}
      <aside
        id="character-list"
        ref={navRootRef}
        data-sidebar-react-island="true"
        className="hidden lg:fixed lg:top-52 lg:left-[calc(50%+22rem)] lg:bottom-0 lg:z-20 lg:block lg:w-[min(calc(50vw-22.5rem),13.625rem)]"
      >
        <div className="sticky top-4 space-y-2 pl-[clamp(1rem,calc(50vw-31rem),3rem)]">
          <nav>
            <ul
              ref={characterPanelRef}
              data-sidebar-nav-panel="character"
              className={cn(
                'space-y-2',
                commissionViewMode !== 'character' && 'hidden',
              )}
            >
              {activeNavItems.length > 0 && (
                <li>
                  <div className="flex min-h-5 items-center gap-2 pb-1 text-gray-700 dark:text-gray-200">
                    <span className={SIDEBAR_LEAD_SLOT_CLASS} aria-hidden="true">
                      <IconFlare stroke={1.8} className={`${SIDEBAR_ICON_CLASS} text-gray-400`} aria-hidden="true" />
                    </span>
                    <span className="text-sm/5 font-bold">{activeControls.activeCharacters}</span>
                  </div>
                </li>
              )}

              {activeNavItems.map(({ displayName, sectionHash, titleId, sectionId }) => {
                const isActive = activeTitleId === titleId
                const disabled = isSectionDisabled(sectionId)
                return (
                  <li key={sectionId} className="text-gray-700 dark:text-gray-200">
                    <a
                      href={sectionHash}
                      data-sidebar-character-link="true"
                      data-sidebar-character-status="active"
                      data-sidebar-title-id={titleId}
                      data-sidebar-section-id={sectionId}
                      aria-disabled={disabled
                        ? 'true'
                        : undefined}
                      tabIndex={disabled
                        ? -1
                        : undefined}
                      onClick={event => handleCharacterLinkClick(event, false)}
                      className={cn(
                        SIDEBAR_NAV_LINK_CLASS,
                        disabled && DISABLED_SECTION_LINK_CLASS,
                      )}
                    >
                      <span className={SIDEBAR_LEAD_SLOT_CLASS} aria-hidden="true">
                        <span
                          data-sidebar-dot-for={titleId}
                          className={cn(
                            'size-1.5 rounded-full bg-gray-500 transition-[opacity,scale] duration-300 dark:bg-gray-400',
                            isActive
                              ? 'scale-100 opacity-100'
                              : 'scale-95 opacity-0',
                          )}
                        />
                      </span>
                      {displayName}
                    </a>
                  </li>
                )
              })}

              {archivedNavItems.length > 0 && (
                <li className="pt-2">
                  <SidebarDisclosure
                    kind="archived"
                    open={archivedVisible}
                    onOpenChange={handleArchivedOpenChange}
                    label={activeControls.archivedCharacters}
                  >
                    <ul className="space-y-2 *:first:mt-4">
                      {archivedNavItems.map(({ displayName, sectionHash, titleId, sectionId }) => {
                        const isActive = activeTitleId === titleId
                        const disabled = isSectionDisabled(sectionId)
                        return (
                          <li key={sectionId} className="text-gray-700 dark:text-gray-200">
                            <a
                              href={sectionHash}
                              data-sidebar-character-link="true"
                              data-sidebar-character-status="archived"
                              data-sidebar-title-id={titleId}
                              data-sidebar-section-id={sectionId}
                              aria-disabled={disabled
                                ? 'true'
                                : undefined}
                              tabIndex={disabled
                                ? -1
                                : undefined}
                              onClick={event => handleCharacterLinkClick(event, true)}
                              className={cn(
                                SIDEBAR_NAV_LINK_CLASS,
                                disabled && DISABLED_SECTION_LINK_CLASS,
                              )}
                            >
                              <span className={SIDEBAR_LEAD_SLOT_CLASS} aria-hidden="true">
                                <span
                                  data-sidebar-dot-for={titleId}
                                  className={cn(
                                    'size-1.5 rounded-full bg-gray-500 transition-[opacity,scale] duration-300 dark:bg-gray-400',
                                    isActive
                                      ? 'scale-100 opacity-100'
                                      : 'scale-95 opacity-0',
                                  )}
                                />
                              </span>
                              {displayName}
                            </a>
                          </li>
                        )
                      })}
                    </ul>
                  </SidebarDisclosure>
                </li>
              )}
            </ul>

            <ul
              ref={timelinePanelRef}
              data-sidebar-nav-panel="timeline"
              className={cn(
                'space-y-2',
                commissionViewMode !== 'timeline' && 'hidden',
              )}
            >
              <li>
                <div className="flex min-h-5 items-center gap-2 pb-1 text-gray-700 dark:text-gray-200">
                  <span className={SIDEBAR_LEAD_SLOT_CLASS} aria-hidden="true">
                    <IconTimeline stroke={1.8} className="size-4 text-gray-400" aria-hidden="true" />
                  </span>
                  <span className="text-sm/5 font-bold">{activeControls.timelineTitle}</span>
                </div>
              </li>
              {monthNavItems.map(({ displayName, sectionHash, titleId, sectionId }) => {
                const isActive = activeTitleId === titleId
                const disabled = isSectionDisabled(sectionId)
                return (
                  <li key={sectionId} className="text-gray-700 dark:text-gray-200">
                    <a
                      href={sectionHash}
                      data-sidebar-character-link="true"
                      data-sidebar-character-status="active"
                      data-sidebar-title-id={titleId}
                      data-sidebar-section-id={sectionId}
                      aria-disabled={disabled
                        ? 'true'
                        : undefined}
                      tabIndex={disabled
                        ? -1
                        : undefined}
                      onClick={event => handleCharacterLinkClick(event, false)}
                      className={cn(
                        SIDEBAR_NAV_LINK_CLASS,
                        disabled && DISABLED_SECTION_LINK_CLASS,
                      )}
                    >
                      <span className={SIDEBAR_LEAD_SLOT_CLASS} aria-hidden="true">
                        <span
                          data-sidebar-dot-for={titleId}
                          className={cn(
                            'size-1.5 rounded-full bg-gray-500 transition-[opacity,scale] duration-300 dark:bg-gray-400',
                            isActive
                              ? 'scale-100 opacity-100'
                              : 'scale-95 opacity-0',
                          )}
                        />
                      </span>
                      {displayName}
                    </a>
                  </li>
                )
              })}
            </ul>
          </nav>
        </div>

        <div className="pointer-events-none fixed bottom-8 left-[calc(50%+22rem)] z-20 hidden w-[min(calc(50vw-22.5rem),13.625rem)] lg:block">
          <div className="pl-[clamp(1rem,calc(50vw-31rem),3rem)]">
            <button
              type="button"
              data-sidebar-back-to-top-button="true"
              aria-label={activeControls.backToTop}
              title={activeControls.backToTop}
              disabled={!backToTopVisible}
              tabIndex={
                backToTopVisible
                  ? 0
                  : -1
              }
              onClick={handleBackToTopClick}
              className={cn(
                STYLES.floatingButton,
                backToTopVisible
                  ? 'pointer-events-auto translate-y-0 opacity-100'
                  : 'pointer-events-none translate-y-1 opacity-0',
              )}
            >
              <IconChevronUp stroke={1.8} className="size-5" aria-hidden="true" />
              <span className="sr-only">{activeControls.backToTop}</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}
