import type { WebLocale } from '@config/locales'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { HomeUiState, HomeUiStore } from '@features/home/store/homeUiStoreCore'
import type { UnpublishedInterestStore } from './interestStore'
import type { HomeDisplayCatalog, ListingViewMode } from './listingContracts'
import { getHomeLocaleMessages } from '@features/home/i18n/homeLocale'
import { homeUiStore, useIsHydrated } from '@features/home/store/homeUiStore'
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { CommissionCard } from './CommissionCard'
import { createUnpublishedInterestStore, UnpublishedInterestContext } from './interestStore'
import {
  indexCommissionsByPublicId,
  readHomeUiListingSlice,
  toStoreViewMode,
} from './listingContracts'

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

  if (effectiveHasActiveSearch) {
    return null
  }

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
