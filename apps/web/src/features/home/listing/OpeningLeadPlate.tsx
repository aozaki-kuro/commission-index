import type { WebLocale } from '@config/locales'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { OpeningPlateFlipController } from '@features/home/motion/afterlightMotion'
import type { HomeUiState, HomeUiStore } from '@features/home/store/homeUiStoreCore'
import type { UnpublishedInterestStore } from './interestStore'
import type { HomeDisplayCatalog, ListingViewMode } from './listingContracts'
import { getHomeLocaleMessages } from '@features/home/i18n/homeLocale'
import {
  consumeOpeningPlateFlipSuppression,
  createOpeningPlateFlipController,
} from '@features/home/motion/afterlightMotion'
import { homeUiStore, useIsHydrated } from '@features/home/store/homeUiStore'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { CommissionCard } from './CommissionCard'
import { createUnpublishedInterestStore, UnpublishedInterestContext } from './interestStore'
import { OPENING_PLATE_ROOT_ID } from './listingConstants'
import {
  indexCommissionsByPublicId,
  readHomeUiListingSlice,
  toStoreViewMode,
} from './listingContracts'

const useIsomorphicLayoutEffect = typeof window !== 'undefined'
  ? useLayoutEffect
  : useEffect

export interface OpeningLeadPlateProps {
  readonly catalog: HomeDisplayCatalog
  readonly initialLocale: WebLocale
  readonly initialViewMode: ListingViewMode
  readonly initialAgeConfirmed?: boolean
  readonly initialLocaleMessages?: HomeLocaleMessages
  readonly initialLoadedPublicIds?: ReadonlySet<string>
  readonly sharedLoadedPublicIds?: Set<string>
  readonly sharedInterestStore?: UnpublishedInterestStore
  readonly store?: HomeUiStore
  readonly win?: Window | null
}

function buildLeadServerSnapshot(
  store: HomeUiStore,
  initialLocale: WebLocale,
  initialViewMode: ListingViewMode,
  initialAgeConfirmed: boolean,
  initialLocaleMessages: HomeLocaleMessages,
): HomeUiState {
  return Object.freeze({
    ...store.getServerSnapshot(),
    locale: initialLocale,
    localeMessages: initialLocaleMessages,
    viewMode: toStoreViewMode(initialViewMode),
    ageGateOpen: !initialAgeConfirmed,
  })
}

export function OpeningLeadPlate({
  catalog,
  initialLocale,
  initialViewMode,
  initialAgeConfirmed = false,
  initialLocaleMessages,
  initialLoadedPublicIds,
  sharedLoadedPublicIds,
  sharedInterestStore,
  store = homeUiStore,
  win,
}: OpeningLeadPlateProps) {
  const resolvedInitialMessages = useMemo(
    () => initialLocaleMessages ?? getHomeLocaleMessages(initialLocale),
    [initialLocale, initialLocaleMessages],
  )

  const serverSnapshot = useMemo(
    () => buildLeadServerSnapshot(
      store,
      initialLocale,
      initialViewMode,
      initialAgeConfirmed,
      resolvedInitialMessages,
    ),
    [
      store,
      initialLocale,
      initialViewMode,
      initialAgeConfirmed,
      resolvedInitialMessages,
    ],
  )

  const storeState = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    () => serverSnapshot,
  )
  const hasHydrated = useIsHydrated()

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
    sharedInterestStore ?? createUnpublishedInterestStore({ win }),
  )
  const interestStore = sharedInterestStore ?? fallbackInterestStore

  const commissionsById = useMemo(
    () => indexCommissionsByPublicId(catalog.commissions),
    [catalog.commissions],
  )

  const liveSlice = readHomeUiListingSlice(storeState)
  const effectiveLocale = hasHydrated
    ? liveSlice.locale
    : initialLocale
  const effectiveViewMode = hasHydrated
    ? liveSlice.viewMode
    : initialViewMode
  const effectiveAgeConfirmed = hasHydrated
    ? !storeState.ageGateOpen
    : initialAgeConfirmed
  const effectiveHasActiveSearch = hasHydrated
    ? liveSlice.hasActiveSearch
    : false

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

  const resolvedWindow = win !== undefined
    ? win
    : (typeof window !== 'undefined'
        ? window
        : null)

  const flipControllerRef = useRef<OpeningPlateFlipController | null>(null)
  const didSyncInitialVisibilityRef = useRef(false)
  const prevHiddenRef = useRef(false)

  useEffect(() => {
    return () => {
      flipControllerRef.current?.cancel()
      flipControllerRef.current = null
      const plate = resolvedWindow?.document.getElementById(OPENING_PLATE_ROOT_ID)
      if (plate) {
        plate.hidden = false
      }
    }
  }, [resolvedWindow])

  // Keep `#opening-plate` (and its decoded LCP `<img>`) mounted across search enter/clear,
  // hiding or revealing the host container via pure GPU compositor FLIP instead of unmounting.
  useIsomorphicLayoutEffect(() => {
    if (!hasHydrated || !resolvedWindow)
      return
    if (!flipControllerRef.current) {
      flipControllerRef.current = createOpeningPlateFlipController({
        win: resolvedWindow,
        doc: resolvedWindow.document,
        plateId: OPENING_PLATE_ROOT_ID,
      })
    }
    const isInitialSync = !didSyncInitialVisibilityRef.current
    didSyncInitialVisibilityRef.current = true
    const suppressFlip = consumeOpeningPlateFlipSuppression(resolvedWindow.document)
    if (!isInitialSync && prevHiddenRef.current === effectiveHasActiveSearch)
      return
    prevHiddenRef.current = effectiveHasActiveSearch
    flipControllerRef.current.setHidden(effectiveHasActiveSearch, {
      immediate: isInitialSync || suppressFlip,
    })
  }, [hasHydrated, effectiveHasActiveSearch, resolvedWindow])

  const leadPublicId = catalog.projection.imagePriority[effectiveViewMode].priorityPublicId
  const leadEntry = leadPublicId
    ? commissionsById.get(leadPublicId)
    : null
  if (!leadEntry) {
    return null
  }

  return (
    <UnpublishedInterestContext value={interestStore}>
      <CommissionCard
        key={leadEntry.publicId}
        entry={leadEntry}
        sectionId={leadEntry.characterSectionId}
        locale={effectiveLocale}
        viewMode={effectiveViewMode}
        listingMessages={localeMessages.listing}
        lockedPreviewAlt={localeMessages.warning.lockedPreviewAlt}
        ageConfirmed={effectiveAgeConfirmed}
        side="left"
        showCharacterLink={true}
        isOpeningLead={true}
        priority={true}
        eager={false}
        initialLoaded={isImageInitiallyLoaded(leadEntry.publicId)}
        onImageLoaded={markImageLoaded}
      />
    </UnpublishedInterestContext>
  )
}
