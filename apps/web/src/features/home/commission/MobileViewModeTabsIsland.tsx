import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import type { HomeViewMode } from '@features/home/store/homeUiStore'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { Tabs, TabsList, TabsTrigger } from '@commission-index/ui/tabs'
import { normalizeWebLocale } from '@config/locales'
import { readCommissionViewMode } from '@features/home/commission/viewModeState'
import {
  buildNavViewSwitchHref,
  canSwitchViewInPlace,
  commitInPlaceViewSwitch,
  handleViewModeLinkClick,
} from '@features/home/nav/homeNavClick'
import {
  setHomeViewMode,
  toCommissionViewMode,
  toStoreViewMode,
  useHomeUiState,
} from '@features/home/store/homeUiStore'
import { getHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

const subscribeNoop = () => () => {}

function useIsHydrated(): boolean {
  return useSyncExternalStore(subscribeNoop, () => true, () => false)
}

interface MobileViewModeTabsProps {
  locale?: string
  viewMode?: CommissionViewMode
  byCharacterLabel: string
  byDateLabel: string
  knownSectionIds?: string[]
}

const MOBILE_TAB_TRIGGER_CLASS
  = 'h-auto px-2 pt-1 pb-2 text-sm/5 font-normal text-gray-500 no-underline transition-[color,opacity] hover:text-gray-500 hover:opacity-70 data-[active]:text-gray-700 data-[active]:hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-400 dark:data-[active]:text-gray-300 dark:data-[active]:hover:text-gray-300'

export function MobileViewModeTabs({
  locale = 'en',
  viewMode: initialViewMode = 'character',
  byCharacterLabel,
  byDateLabel,
  knownSectionIds,
}: MobileViewModeTabsProps) {
  const storeViewMode = useHomeUiState(state => state.viewMode)
  const storeLocale = useHomeUiState(state => state.locale)
  const storeMessages = useHomeUiState(state => state.localeMessages)
  const storeSearchQuery = useHomeUiState(state => state.searchQuery)

  const isHydrated = useIsHydrated()
  const [locationTick, setLocationTick] = useState(0)
  const activeLocale = storeMessages
    ? storeLocale
    : locale
  const normalizedLocale = normalizeWebLocale(activeLocale)
  const activeByCharacterLabel = storeMessages?.controls.byCharacter ?? byCharacterLabel
  const activeByDateLabel = storeMessages?.controls.byDate ?? byDateLabel
  const activeViewMode: HomeViewMode = isHydrated
    ? storeViewMode
    : toStoreViewMode(initialViewMode)
  const activeQueryForHref = isHydrated
    ? storeSearchQuery
    : ''

  const knownSectionIdSet = useMemo(
    () => (knownSectionIds && knownSectionIds.length > 0
      ? new Set(knownSectionIds)
      : undefined),
    [knownSectionIds],
  )

  const win = typeof window !== 'undefined'
    ? window
    : null
  // Re-evaluate hrefs when hash/query/history updates occur on client (locationTick).
  void locationTick
  const characterHref = buildNavViewSwitchHref({
    isHydrated,
    locale: normalizedLocale,
    targetViewMode: 'character',
    searchQuery: activeQueryForHref,
    knownSectionIds: knownSectionIdSet,
    win,
  })
  const timelineHref = buildNavViewSwitchHref({
    isHydrated,
    locale: normalizedLocale,
    targetViewMode: 'timeline',
    searchQuery: activeQueryForHref,
    knownSectionIds: knownSectionIdSet,
    win,
  })

  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const outerRoot = containerRef.current?.closest<HTMLElement>('[data-mobile-view-tabs="true"]')
    if (outerRoot) {
      outerRoot.dataset.mobileViewTabsReady = 'true'
      const pending = outerRoot.dataset.pendingViewMode
      if (pending === 'character' || pending === 'timeline') {
        delete outerRoot.dataset.pendingViewMode
        if (pending !== readCommissionViewMode(window)) {
          commitInPlaceViewSwitch(window, pending, { knownSectionIds: knownSectionIdSet })
        }
        else {
          setHomeViewMode(toStoreViewMode(pending))
        }
      }
      else {
        setHomeViewMode(toStoreViewMode(readCommissionViewMode(window)))
      }
    }
    else {
      setHomeViewMode(toStoreViewMode(readCommissionViewMode(window)))
    }

    const bumpLocation = () => setLocationTick(tick => tick + 1)
    const unsubNav = getHomeNavigationTransaction().subscribe(bumpLocation)
    window.addEventListener('hashchange', bumpLocation)
    window.addEventListener('popstate', bumpLocation)

    return () => {
      unsubNav()
      window.removeEventListener('hashchange', bumpLocation)
      window.removeEventListener('popstate', bumpLocation)
      if (outerRoot) {
        delete outerRoot.dataset.mobileViewTabsReady
      }
    }
  }, [knownSectionIdSet])

  const handleTabLinkClick = useCallback((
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
      },
    })
    if (outcome !== 'native') {
      event.preventDefault()
    }
  }, [knownSectionIdSet])

  const handleValueChange = useCallback((
    nextValue: unknown,
    eventDetails?: { event?: Event },
  ) => {
    if (nextValue !== 'character' && nextValue !== 'date')
      return
    // Pointer clicks on `<a href>` are handled in `handleTabLinkClick` so Ctrl/Cmd/middle clicks
    // open in a new tab without switching the active tab in the current window.
    if (eventDetails?.event instanceof MouseEvent)
      return

    const nextMode: HomeViewMode = nextValue
    const nextCommissionMode = toCommissionViewMode(nextMode)
    if (nextCommissionMode === readCommissionViewMode(window)) {
      setHomeViewMode(nextMode)
      return
    }
    if (canSwitchViewInPlace(document)) {
      commitInPlaceViewSwitch(window, nextCommissionMode, { knownSectionIds: knownSectionIdSet })
    }
    else {
      window.location.assign(nextCommissionMode === 'timeline'
        ? timelineHref
        : characterHref)
    }
  }, [characterHref, knownSectionIdSet, timelineHref])

  return (
    <div ref={containerRef}>
      <Tabs value={activeViewMode} onValueChange={handleValueChange}>
        <TabsList variant="line" size="sm">
          <TabsTrigger
            value="character"
            nativeButton={false}
            render={(
              <a
                href={characterHref}
                onClick={event => handleTabLinkClick(event, 'character')}
              />
            )}
            data-mobile-view-mode-toggle="true"
            data-view-mode="character"
            className={MOBILE_TAB_TRIGGER_CLASS}
          >
            {activeByCharacterLabel}
          </TabsTrigger>
          <TabsTrigger
            value="date"
            nativeButton={false}
            render={(
              <a
                href={timelineHref}
                onClick={event => handleTabLinkClick(event, 'timeline')}
              />
            )}
            data-mobile-view-mode-toggle="true"
            data-view-mode="timeline"
            className={MOBILE_TAB_TRIGGER_CLASS}
          >
            {activeByDateLabel}
          </TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  )
}
