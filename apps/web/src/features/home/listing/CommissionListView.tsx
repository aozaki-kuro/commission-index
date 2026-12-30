import type { WebLocale } from '@config/locales'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { HomeUiState, HomeUiStore } from '@features/home/store/homeUiStoreCore'
import type { UnpublishedInterestStore, UnpublishedInterestTrackProperties } from './interestStore'
import type {
  CommissionListCommittedDetail,
  HomeDisplayCatalog,
  ListingViewMode,
} from './listingContracts'
import {
  ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT,
  ARCHIVED_CHARACTERS_COLLAPSED_EVENT,
  ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT,
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { getHomeLocaleMessages } from '@features/home/i18n/homeLocale'
import {
  animateSearchPanelTransition,
  suppressNextOpeningPlateFlip,
} from '@features/home/motion/afterlightMotion'
import { homeUiStore, useIsHydrated } from '@features/home/store/homeUiStore'
import { bypassHomeContentVisibility } from '@lib/navigation/hashAnchor'
import { getHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ArchivedDisclosure } from './ArchivedDisclosure'
import { CommissionSection } from './CommissionSection'
import { createUnpublishedInterestStore, UnpublishedInterestContext } from './interestStore'
import {
  COMMISSION_LIST_COMMITTED_EVENT,
  COMMISSION_LIST_ROOT_ID,
  deriveListingResult,
  getHiddenHashNoticeCopy,
  indexCommissionsByPublicId,
  readHomeUiListingSlice,
  resolveListingAnchor,
  toStoreViewMode,
} from './listingContracts'

const useIsomorphicLayoutEffect = typeof window !== 'undefined'
  ? useLayoutEffect
  : useEffect

function getEmptyHashServerSnapshot(): string {
  return ''
}

export interface CommissionListViewProps {
  readonly catalog: HomeDisplayCatalog
  readonly initialLocale: WebLocale
  readonly initialViewMode: ListingViewMode
  readonly initialArchivedVisible?: boolean
  /** True when the live DOM already promoted images (confirmed returning visitor or pre-hydration confirm). */
  readonly initialAgeConfirmed?: boolean
  /** True when `#opening-plate` renders the active view's lead work above the directory band. */
  readonly hasExternalOpeningPlate?: boolean
  readonly initialLocaleMessages?: HomeLocaleMessages
  readonly initialLoadedPublicIds?: ReadonlySet<string>
  readonly sharedLoadedPublicIds?: Set<string>
  readonly sharedInterestStore?: UnpublishedInterestStore
  readonly initialDomRecordedInterestKeys?: ReadonlySet<string>
  readonly initialPendingInterestKeys?: ReadonlySet<string>
  readonly initialMemoryPendingInterestKeys?: ReadonlySet<string>
  readonly initialTrackedInterestKeys?: ReadonlySet<string>
  readonly store?: HomeUiStore
  readonly win?: Window | null
  readonly trackInterestEvent?: (properties: UnpublishedInterestTrackProperties) => void
  readonly onClearSearchFilter?: () => void
  readonly onArchivedVisibilityChange?: (visible: boolean) => void
  /** Invoked inside post-commit `useLayoutEffect` right after React attaches its event listeners. */
  readonly onHydrationCommitted?: () => void
}

function buildRouteServerSnapshot(
  store: HomeUiStore,
  initialLocale: WebLocale,
  initialViewMode: ListingViewMode,
  initialArchivedVisible: boolean,
  initialAgeConfirmed: boolean,
  initialLocaleMessages: HomeLocaleMessages,
): HomeUiState {
  return Object.freeze({
    ...store.getServerSnapshot(),
    locale: initialLocale,
    localeMessages: initialLocaleMessages,
    viewMode: toStoreViewMode(initialViewMode),
    archivedVisible: initialArchivedVisible,
    ageGateOpen: !initialAgeConfirmed,
  })
}

export function CommissionListView({
  catalog,
  initialLocale,
  initialViewMode,
  initialArchivedVisible = false,
  initialAgeConfirmed = false,
  hasExternalOpeningPlate = false,
  initialLocaleMessages,
  initialLoadedPublicIds,
  sharedLoadedPublicIds,
  sharedInterestStore,
  initialDomRecordedInterestKeys,
  initialPendingInterestKeys,
  initialMemoryPendingInterestKeys,
  initialTrackedInterestKeys,
  store = homeUiStore,
  win,
  trackInterestEvent,
  onClearSearchFilter,
  onArchivedVisibilityChange,
  onHydrationCommitted,
}: CommissionListViewProps) {
  const resolvedInitialMessages = useMemo(
    () => initialLocaleMessages ?? getHomeLocaleMessages(initialLocale),
    [initialLocale, initialLocaleMessages],
  )

  const serverSnapshot = useMemo(
    () => buildRouteServerSnapshot(
      store,
      initialLocale,
      initialViewMode,
      initialArchivedVisible,
      initialAgeConfirmed,
      resolvedInitialMessages,
    ),
    [
      store,
      initialLocale,
      initialViewMode,
      initialArchivedVisible,
      initialAgeConfirmed,
      resolvedInitialMessages,
    ],
  )

  const storeState = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    () => serverSnapshot,
  )

  // Match the exact SSR/pre-hydration DOM snapshot during SSR & initial hydrateRoot pass via
  // useSyncExternalStore's server snapshot, then immediately flip to live store/URL state right
  // after hydration commits. Zero hydration mismatch even if another island updated homeUiStore
  // before hydrateRoot ran.
  const hasHydrated = useIsHydrated()

  const resolvedWindow = win !== undefined
    ? win
    : (typeof window !== 'undefined'
        ? window
        : null)

  const subscribeHash = useCallback((listener: () => void) => {
    if (!resolvedWindow)
      return () => {}
    resolvedWindow.addEventListener('hashchange', listener)
    resolvedWindow.addEventListener('popstate', listener)
    const unsubNav = typeof window !== 'undefined' && resolvedWindow === window
      ? getHomeNavigationTransaction().subscribe(listener)
      : null
    return () => {
      resolvedWindow.removeEventListener('hashchange', listener)
      resolvedWindow.removeEventListener('popstate', listener)
      unsubNav?.()
    }
  }, [resolvedWindow])

  const activeHash = useSyncExternalStore(
    subscribeHash,
    () => resolvedWindow?.location.hash ?? '',
    getEmptyHashServerSnapshot,
  )

  const loadedPublicIdsRef = useRef<Set<string> | null>(null)
  if (loadedPublicIdsRef.current === null) {
    loadedPublicIdsRef.current = sharedLoadedPublicIds ?? new Set(initialLoadedPublicIds ?? [])
  }

  const isImageInitiallyLoaded = useCallback(
    (publicId: string) => loadedPublicIdsRef.current?.has(publicId) ?? false,
    [],
  )

  const markImageLoaded = useCallback((publicId: string) => {
    loadedPublicIdsRef.current?.add(publicId)
  }, [])

  const [fallbackInterestStore] = useState(() =>
    sharedInterestStore ?? createUnpublishedInterestStore({
      initialDomRecordedKeys: initialDomRecordedInterestKeys,
      initialPendingClickKeys: initialPendingInterestKeys,
      initialMemoryPendingKeys: initialMemoryPendingInterestKeys,
      initialTrackedKeys: initialTrackedInterestKeys,
      win,
      trackEvent: trackInterestEvent,
    }),
  )
  const interestStore = sharedInterestStore ?? fallbackInterestStore

  const commissionsById = useMemo(
    () => indexCommissionsByPublicId(catalog.commissions),
    [catalog.commissions],
  )

  const unpublishedPublicIds = useMemo(
    () => catalog.commissions
      .filter(entry => !entry.links.hasPublishedLinks)
      .map(entry => entry.publicId),
    [catalog.commissions],
  )

  // Hydrate persisted votes from storage and adopt any early pre-hydration clicks post-hydration.
  useEffect(() => {
    interestStore.hydrateFromStorageAndAdoptPending(unpublishedPublicIds)
  }, [interestStore, unpublishedPublicIds])

  const liveSlice = readHomeUiListingSlice(storeState)
  const [archivedEverExpanded, setArchivedEverExpanded] = useState(initialArchivedVisible)

  const effectiveLocale = hasHydrated ? liveSlice.locale : initialLocale
  const effectiveViewMode = hasHydrated ? liveSlice.viewMode : initialViewMode
  const effectiveArchivedVisible = hasHydrated ? liveSlice.archivedVisible : initialArchivedVisible
  if (effectiveArchivedVisible && !archivedEverExpanded) {
    setArchivedEverExpanded(true)
  }
  const shouldMountArchivedSections = hasHydrated
    ? (effectiveArchivedVisible || archivedEverExpanded)
    : initialArchivedVisible
  const effectiveAgeConfirmed = hasHydrated
    ? !storeState.ageGateOpen
    : initialAgeConfirmed
  const effectiveHasActiveSearch = hasHydrated ? liveSlice.hasActiveSearch : false
  const effectiveMatchedPublicIds = hasHydrated ? liveSlice.matchedPublicIds : null

  const localeMessages = useMemo(() => {
    if (!hasHydrated)
      return resolvedInitialMessages
    if (liveSlice.localeMessages)
      return liveSlice.localeMessages
    return getHomeLocaleMessages(effectiveLocale)
  }, [
    hasHydrated,
    resolvedInitialMessages,
    liveSlice.localeMessages,
    effectiveLocale,
  ])

  const listingResult = useMemo(
    () => deriveListingResult({
      projection: catalog.projection,
      viewMode: effectiveViewMode,
      archivedVisible: effectiveArchivedVisible,
      hasActiveSearch: effectiveHasActiveSearch,
      matchedPublicIds: effectiveMatchedPublicIds,
    }),
    [
      catalog.projection,
      effectiveViewMode,
      effectiveArchivedVisible,
      effectiveHasActiveSearch,
      effectiveMatchedPublicIds,
    ],
  )

  // Keep `#--------Commissions--------[data-search-active]` synchronized and softly dissolve the
  // active gallery panel when toggling between exhibition mode and search results (never on each keystroke).
  const prevSearchActiveRef = useRef<boolean | null>(null)
  useIsomorphicLayoutEffect(() => {
    if (!resolvedWindow)
      return
    const rootEl = resolvedWindow.document.getElementById(COMMISSION_LIST_ROOT_ID)
    if (!rootEl)
      return
    if (effectiveHasActiveSearch) {
      if (rootEl.dataset.searchActive !== 'true') {
        rootEl.dataset.searchActive = 'true'
      }
    }
    else if ('searchActive' in rootEl.dataset) {
      delete rootEl.dataset.searchActive
    }

    if (!hasHydrated)
      return
    const prevSearchActive = prevSearchActiveRef.current
    prevSearchActiveRef.current = effectiveHasActiveSearch
    if (prevSearchActive !== null && prevSearchActive !== effectiveHasActiveSearch) {
      animateSearchPanelTransition(effectiveViewMode, resolvedWindow, resolvedWindow.document)
    }
  }, [
    hasHydrated,
    resolvedWindow,
    effectiveHasActiveSearch,
    effectiveViewMode,
  ])

  const didCommitHydrationRef = useRef(false)
  const lastAutoExpandedHashRef = useRef<string | null>(null)
  const onHydrationCommittedRef = useRef(onHydrationCommitted)
  onHydrationCommittedRef.current = onHydrationCommitted

  // Install archived request listeners BEFORE signaling hydration takeover (`onHydrationCommitted`)
  // so there is zero gap where pre-hydration listeners bail out before React listeners are active.
  useIsomorphicLayoutEffect(() => {
    if (!hasHydrated || !resolvedWindow)
      return

    const handleShowRequest = () => store.setArchivedVisible(true)
    const handleCollapseRequest = () => {
      if (activeHash) {
        lastAutoExpandedHashRef.current = activeHash
      }
      store.setArchivedVisible(false)
    }

    resolvedWindow.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, handleShowRequest)
    resolvedWindow.addEventListener(ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT, handleCollapseRequest)

    if (!didCommitHydrationRef.current) {
      didCommitHydrationRef.current = true
      const rootEl = resolvedWindow.document.getElementById(COMMISSION_LIST_ROOT_ID)
      const htmlDataset = resolvedWindow.document.documentElement.dataset
      const hasPendingArchivedCollapse = rootEl?.dataset.archivedPendingCollapse === 'true'
        || htmlDataset.archivedPendingIntent === 'closed'
        || htmlDataset.archivedPendingState === 'closed'
      const hasPendingArchivedExpand = !hasPendingArchivedCollapse
        && (
          rootEl?.dataset.archivedPendingExpand === 'true'
          || htmlDataset.archivedPendingIntent === 'open'
          || htmlDataset.archivedPendingState === 'open'
        )
      if (rootEl && 'archivedPendingExpand' in rootEl.dataset) {
        delete rootEl.dataset.archivedPendingExpand
      }
      if (rootEl && 'archivedPendingCollapse' in rootEl.dataset) {
        delete rootEl.dataset.archivedPendingCollapse
      }
      delete htmlDataset.archivedPendingIntent
      delete htmlDataset.archivedPendingState
      if (hasPendingArchivedCollapse) {
        if (activeHash) {
          lastAutoExpandedHashRef.current = activeHash
        }
        if (store.getSnapshot().archivedVisible) {
          store.setArchivedVisible(false)
        }
      }
      else if (!initialArchivedVisible) {
        const characterPanel = resolvedWindow.document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')
        if (
          (hasPendingArchivedExpand || characterPanel?.dataset.archivedVisibility === 'visible')
          && !store.getSnapshot().archivedVisible
        ) {
          store.setArchivedVisible(true)
        }
      }
      onHydrationCommittedRef.current?.()
    }

    return () => {
      resolvedWindow.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, handleShowRequest)
      resolvedWindow.removeEventListener(ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT, handleCollapseRequest)
    }
  }, [
    hasHydrated,
    initialArchivedVisible,
    resolvedWindow,
    store,
    activeHash,
  ])

  const prevArchivedVisibleRef = useRef<boolean>(initialArchivedVisible)

  // Fire archived visibility change events AFTER React commits the DOM update so listeners
  // (e.g., `revealArchivedHomeNavTarget` calling `scrollIntoView()`) see the unhidden container
  // in the same frame, and direct `store.setArchivedVisible(...)` calls stay in sync too.
  useIsomorphicLayoutEffect(() => {
    if (!hasHydrated)
      return
    const previous = prevArchivedVisibleRef.current
    if (effectiveArchivedVisible === previous)
      return
    prevArchivedVisibleRef.current = effectiveArchivedVisible

    onArchivedVisibilityChange?.(effectiveArchivedVisible)

    if (resolvedWindow) {
      resolvedWindow.dispatchEvent(
        new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
          detail: {
            visibility: effectiveArchivedVisible
              ? 'visible'
              : 'hidden',
          },
        }),
      )
      if (!effectiveArchivedVisible && previous) {
        resolvedWindow.dispatchEvent(new Event(ARCHIVED_CHARACTERS_COLLAPSED_EVENT))
      }
    }
  }, [
    hasHydrated,
    effectiveArchivedVisible,
    resolvedWindow,
    onArchivedVisibilityChange,
  ])

  // Auto-expand lazy archived sections when an explicit `#hash` targets an archived section or
  // commission (and is not currently hidden by an active search filter). Guarded per-hash so
  // manually collapsing archived afterward does not bounce back open.
  useIsomorphicLayoutEffect(() => {
    if (!hasHydrated)
      return
    if (!activeHash) {
      lastAutoExpandedHashRef.current = null
      return
    }
    if (effectiveViewMode !== 'character' || effectiveArchivedVisible)
      return
    if (lastAutoExpandedHashRef.current === activeHash)
      return

    const resolved = resolveListingAnchor(
      catalog.projection,
      commissionsById,
      'character',
      activeHash,
    )
    if (!resolved)
      return

    const isArchivedTarget = resolved.kind === 'commission'
      ? resolved.characterStatus === 'archived'
      : resolved.status === 'archived'
    if (!isArchivedTarget)
      return

    const isFilteredOut = effectiveHasActiveSearch && (
      resolved.kind === 'commission'
        ? (effectiveMatchedPublicIds !== null && !effectiveMatchedPublicIds.has(resolved.publicId))
        : !listingResult.matchedSectionIds.has(resolved.sectionId)
    )
    if (isFilteredOut)
      return

    lastAutoExpandedHashRef.current = activeHash
    store.setArchivedVisible(true)
  }, [
    hasHydrated,
    activeHash,
    effectiveViewMode,
    effectiveArchivedVisible,
    effectiveHasActiveSearch,
    effectiveMatchedPublicIds,
    catalog.projection,
    commissionsById,
    listingResult.matchedSectionIds,
    store,
  ])

  // Notify hash/scroll-restore controllers AFTER React commits viewMode, archivedVisible, or search
  // filter changes to the DOM so target lookups and `scrollIntoView()` never race pre-commit DOM.
  useIsomorphicLayoutEffect(() => {
    if (!hasHydrated || !resolvedWindow)
      return
    // If an earlier layout effect in this commit just requested archived expansion (e.g. for an
    // archived `#hash` or pre-hydration pending click), defer the committed event until the
    // follow-up commit actually mounts the archived sections into the DOM.
    if (
      effectiveViewMode === 'character'
      && !effectiveArchivedVisible
      && store.getSnapshot().archivedVisible
    ) {
      return
    }

    resolvedWindow.dispatchEvent(
      new CustomEvent<CommissionListCommittedDetail>(COMMISSION_LIST_COMMITTED_EVENT, {
        detail: {
          viewMode: effectiveViewMode,
          archivedVisible: effectiveArchivedVisible,
          hasActiveSearch: effectiveHasActiveSearch,
          locale: effectiveLocale,
        },
      }),
    )
  }, [
    hasHydrated,
    effectiveViewMode,
    effectiveArchivedVisible,
    effectiveHasActiveSearch,
    effectiveMatchedPublicIds,
    effectiveLocale,
    resolvedWindow,
    store,
  ])

  const handleToggleArchived = useCallback((nextVisible: boolean) => {
    if (!nextVisible && activeHash) {
      lastAutoExpandedHashRef.current = activeHash
    }
    store.setArchivedVisible(nextVisible)
  }, [activeHash, store])

  const hiddenHashTarget = useMemo(() => {
    if (!hasHydrated || !effectiveHasActiveSearch || !activeHash)
      return null

    const resolved = resolveListingAnchor(
      catalog.projection,
      commissionsById,
      effectiveViewMode,
      activeHash,
    )
    if (!resolved)
      return null

    const isHidden = resolved.kind === 'commission'
      ? (effectiveMatchedPublicIds !== null && !effectiveMatchedPublicIds.has(resolved.publicId))
      : !listingResult.matchedSectionIds.has(resolved.sectionId)

    return isHidden ? resolved : null
  }, [
    hasHydrated,
    effectiveHasActiveSearch,
    activeHash,
    catalog.projection,
    commissionsById,
    effectiveViewMode,
    effectiveMatchedPublicIds,
    listingResult.matchedSectionIds,
  ])

  const handleClearFilterForHash = useCallback(() => {
    const target = hiddenHashTarget
    // Restore `#opening-plate` synchronously (no FLIP transform on the listing shell) so
    // `targetEl.scrollIntoView()` below measures the true final layout offset.
    if (resolvedWindow) {
      suppressNextOpeningPlateFlip(resolvedWindow.document)
    }
    if (onClearSearchFilter) {
      onClearSearchFilter()
    }
    else {
      store.patch({
        searchQuery: '',
        matchedPublicIds: null,
        visibleSectionIds: null,
        hasActiveSearch: false,
        hiddenArchivedMatchedCount: 0,
      } as Partial<HomeUiState>)

      if (resolvedWindow) {
        const url = new URL(resolvedWindow.location.href)
        if (url.searchParams.has('q')) {
          url.searchParams.delete('q')
          const nextSearch = url.searchParams.toString()
          const nextUrl = `${url.pathname}${nextSearch
            ? `?${nextSearch}`
            : ''}${url.hash}`
          resolvedWindow.history.replaceState(resolvedWindow.history.state, '', nextUrl)
        }
      }
    }

    const targetIsArchived = target
      ? (target.kind === 'commission'
          ? target.characterStatus === 'archived'
          : target.status === 'archived')
      : false

    if (targetIsArchived && !store.getSnapshot().archivedVisible) {
      store.setArchivedVisible(true)
    }

    if (target && resolvedWindow) {
      resolvedWindow.requestAnimationFrame(() => {
        const targetEl = resolvedWindow.document.getElementById(target.elementId)
        if (!targetEl)
          return
        bypassHomeContentVisibility(resolvedWindow.document)
        targetEl.scrollIntoView()
      })
    }
  }, [
    hiddenHashTarget,
    onClearSearchFilter,
    store,
    resolvedWindow,
  ])

  const hiddenHashCopy = getHiddenHashNoticeCopy(effectiveLocale)
  const hiddenHashNotice = hiddenHashTarget
    ? (
        <div
          role="status"
          data-hidden-hash-target-notice="true"
          data-hidden-hash-target-id={hiddenHashTarget.elementId}
          className="filter-band"
          data-active="true"
        >
          <span>{hiddenHashCopy.message}</span>
          <button
            type="button"
            data-clear-filter-for-hash="true"
            onClick={handleClearFilterForHash}
            className="bare-trigger"
            style={{ color: 'var(--water)', flexShrink: 0 }}
          >
            {hiddenHashCopy.clearActionLabel}
          </button>
        </div>
      )
    : null

  const imagePriority = catalog.projection.imagePriority[effectiveViewMode]
  const galleryPriorityPublicId = hasExternalOpeningPlate
    ? null
    : imagePriority.priorityPublicId
  const isEmptySearch = effectiveHasActiveSearch
    && listingResult.visibleMatchedCount === 0
    && listingResult.hiddenArchivedMatchedCount === 0

  if (effectiveViewMode === 'timeline') {
    return (
      <UnpublishedInterestContext value={interestStore}>
        <div
          data-commission-view-panel="timeline"
          data-commission-view-active="true"
        >
          {hiddenHashNotice}
          {catalog.projection.timelineSections.map(section => (
            <CommissionSection
              key={section.sectionId}
              section={section}
              locale={effectiveLocale}
              commissionsById={commissionsById}
              listingMessages={localeMessages.listing}
              lockedPreviewAlt={localeMessages.warning.lockedPreviewAlt}
              ageConfirmed={effectiveAgeConfirmed}
              hidden={effectiveHasActiveSearch && !listingResult.visibleSectionIds.has(section.sectionId)}
              hasActiveSearch={effectiveHasActiveSearch}
              matchedPublicIds={effectiveMatchedPublicIds}
              priorityPublicId={galleryPriorityPublicId}
              eagerPublicId={imagePriority.eagerPublicId}
              startSide="left"
              isImageInitiallyLoaded={isImageInitiallyLoaded}
              onImageLoaded={markImageLoaded}
            />
          ))}
          {isEmptySearch
            ? (
                <p
                  data-empty-search="true"
                  style={{ padding: '3rem 1.25rem', color: 'var(--mist)' }}
                >
                  {localeMessages.listing.emptySearch}
                </p>
              )
            : null}
        </div>
      </UnpublishedInterestContext>
    )
  }

  const hasArchivedSearchMatches = listingResult.visibleArchivedSectionCount > 0
    || listingResult.hiddenArchivedMatchedCount > 0
  const showArchivedDisclosure = !effectiveHasActiveSearch || hasArchivedSearchMatches
  let matchedArchivedCharacterCount = catalog.projection.archivedCharacterCount
  if (effectiveHasActiveSearch) {
    matchedArchivedCharacterCount = 0
    for (const section of catalog.projection.archivedCharacterSections) {
      if (listingResult.matchedSectionIds.has(section.sectionId)) {
        matchedArchivedCharacterCount += 1
      }
    }
  }
  let matchedArchivedCommissionCount = catalog.projection.archivedCommissionCount
  if (effectiveHasActiveSearch) {
    if (effectiveArchivedVisible) {
      let activeMatchedCount = 0
      if (listingResult.visibleActiveSectionCount > 0 && effectiveMatchedPublicIds) {
        for (const section of catalog.projection.activeCharacterSections) {
          for (const id of section.commissionPublicIds) {
            if (effectiveMatchedPublicIds.has(id)) {
              activeMatchedCount += 1
            }
          }
        }
      }
      matchedArchivedCommissionCount = Math.max(0, listingResult.totalMatchedCount - activeMatchedCount)
    }
    else {
      matchedArchivedCommissionCount = listingResult.hiddenArchivedMatchedCount
    }
  }
  // During active search:
  // - Hide the `<summary>` header once archived search results are expanded (no misleading `Archived (8) 50 ^`).
  // - Suppress the top divider when 0 active sections are visible above (no double rule beneath `.filter-band`).
  const hideArchivedSummary = effectiveHasActiveSearch && effectiveArchivedVisible
  const showArchivedTopDivider = !effectiveHasActiveSearch || listingResult.visibleActiveSectionCount > 0

  return (
    <UnpublishedInterestContext value={interestStore}>
      <div
        data-commission-view-panel="character"
        data-commission-view-active="true"
        data-archived-visibility={effectiveArchivedVisible ? 'visible' : 'hidden'}
      >
        {hiddenHashNotice}
        {catalog.projection.activeCharacterSections.map(section => (
          <CommissionSection
            key={section.sectionId}
            section={section}
            locale={effectiveLocale}
            commissionsById={commissionsById}
            listingMessages={localeMessages.listing}
            lockedPreviewAlt={localeMessages.warning.lockedPreviewAlt}
            ageConfirmed={effectiveAgeConfirmed}
            hidden={effectiveHasActiveSearch && !listingResult.visibleSectionIds.has(section.sectionId)}
            hasActiveSearch={effectiveHasActiveSearch}
            matchedPublicIds={effectiveMatchedPublicIds}
            priorityPublicId={galleryPriorityPublicId}
            eagerPublicId={imagePriority.eagerPublicId}
            startSide="left"
            isImageInitiallyLoaded={isImageInitiallyLoaded}
            onImageLoaded={markImageLoaded}
          />
        ))}
        {catalog.projection.archivedCharacterSections.length > 0
          ? (
              <ArchivedDisclosure
                archivedVisible={effectiveArchivedVisible}
                showDisclosure={showArchivedDisclosure}
                hideSummary={hideArchivedSummary}
                showTopDivider={showArchivedTopDivider}
                archivedCharacterCount={matchedArchivedCharacterCount}
                archivedCommissionCount={matchedArchivedCommissionCount}
                controls={localeMessages.controls}
                onToggleArchived={handleToggleArchived}
              >
                {shouldMountArchivedSections
                  ? catalog.projection.archivedCharacterSections.map(section => (
                      <CommissionSection
                        key={section.sectionId}
                        section={section}
                        locale={effectiveLocale}
                        commissionsById={commissionsById}
                        listingMessages={localeMessages.listing}
                        lockedPreviewAlt={localeMessages.warning.lockedPreviewAlt}
                        ageConfirmed={effectiveAgeConfirmed}
                        hidden={effectiveHasActiveSearch && !listingResult.matchedSectionIds.has(section.sectionId)}
                        hasActiveSearch={effectiveHasActiveSearch}
                        matchedPublicIds={effectiveMatchedPublicIds}
                        priorityPublicId={null}
                        eagerPublicId={null}
                        startSide="left"
                        isImageInitiallyLoaded={isImageInitiallyLoaded}
                        onImageLoaded={markImageLoaded}
                      />
                    ))
                  : null}
              </ArchivedDisclosure>
            )
          : null}
        {isEmptySearch
          ? (
              <p
                data-empty-search="true"
                style={{ padding: '3rem 1.25rem', color: 'var(--mist)' }}
              >
                {localeMessages.listing.emptySearch}
              </p>
            )
          : null}
      </div>
    </UnpublishedInterestContext>
  )
}
