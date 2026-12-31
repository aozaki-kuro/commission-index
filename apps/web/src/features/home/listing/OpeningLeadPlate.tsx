import type { WebLocale } from '@config/locales'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { OpeningPlateFlipController } from '@features/home/motion/afterlightSearchMotion'
import type { HomeUiState, HomeUiStore } from '@features/home/store/homeUiStoreCore'
import type { UnpublishedInterestStore } from './interestStore'
import type { CommissionDisplayModel, HomeDisplayCatalog, ListingViewMode } from './listingContracts'
import { getHomeLocaleMessages } from '@features/home/i18n/homeLocale'
import {
  consumeOpeningPlateFlipSuppression,
  createOpeningPlateFlipController,
} from '@features/home/motion/afterlightSearchMotion'
import { homeUiStore, useHomeUiSelector, useIsHydrated } from '@features/home/store/homeUiStore'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CommissionCard } from './CommissionCard'
import { createUnpublishedInterestStore, UnpublishedInterestContext } from './interestStore'
import { OPENING_PLATE_ROOT_ID, OPENING_PLATE_SLOT_CLASS } from './listingConstants'
import {
  indexCommissionsByPublicId,
  readHomeUiListingSlice,
  toStoreViewMode,
} from './listingContracts'
import { clampOpeningPlateSlot, readDocumentLeadSlot } from './openingPlateSlot'

const useIsomorphicLayoutEffect = typeof window !== 'undefined'
  ? useLayoutEffect
  : useEffect

export interface OpeningLeadPlateProps {
  readonly catalog: HomeDisplayCatalog
  readonly initialLocale: WebLocale
  readonly initialViewMode: ListingViewMode
  readonly initialAgeConfirmed?: boolean
  readonly initialLeadSlot?: number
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
  initialLeadSlot,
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

  const storeSlice = useHomeUiSelector(
    state => ({
      locale: state.locale,
      localeMessages: state.localeMessages,
      viewMode: state.viewMode,
      ageGateOpen: state.ageGateOpen,
      hasActiveSearch: state.hasActiveSearch,
    }),
    store,
    serverSnapshot,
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

  const liveSlice = readHomeUiListingSlice(storeSlice as HomeUiState)
  const effectiveLocale = hasHydrated
    ? liveSlice.locale
    : initialLocale
  const effectiveViewMode = hasHydrated
    ? liveSlice.viewMode
    : initialViewMode
  const effectiveAgeConfirmed = hasHydrated
    ? !storeSlice.ageGateOpen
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

  const candidates = useMemo(() => {
    const rawCandidateIds = catalog.projection.openingPlateCandidates.length > 0
      ? catalog.projection.openingPlateCandidates
      : (catalog.projection.imagePriority[effectiveViewMode].priorityPublicId
          ? [catalog.projection.imagePriority[effectiveViewMode].priorityPublicId!]
          : [])

    const resolved: CommissionDisplayModel[] = []
    for (const publicId of rawCandidateIds) {
      const entry = commissionsById.get(publicId)
      if (entry) {
        resolved.push(entry)
      }
    }
    return resolved
  }, [
    catalog.projection.openingPlateCandidates,
    catalog.projection.imagePriority,
    effectiveViewMode,
    commissionsById,
  ])

  // Keep SSR & locked initial hydration strictly on slot 0 (`priority={index === 0}`), while
  // pre-confirmed hydration mirrors the already-promoted live DOM slot with zero mismatch.
  // Once `hasHydrated` flips true via `useIsHydrated()`, read `html[data-lead-slot]` directly
  // so no extra `useState`/`setState` effect cycle is needed.
  const effectiveActiveSlot = useMemo(() => {
    if (candidates.length <= 1)
      return 0
    if (hasHydrated)
      return readDocumentLeadSlot(resolvedWindow?.document, candidates.length)
    if (!initialAgeConfirmed)
      return 0
    if (initialLeadSlot !== undefined)
      return clampOpeningPlateSlot(initialLeadSlot, candidates.length)
    return readDocumentLeadSlot(resolvedWindow?.document, candidates.length)
  }, [
    candidates.length,
    hasHydrated,
    initialAgeConfirmed,
    initialLeadSlot,
    resolvedWindow,
  ])

  useIsomorphicLayoutEffect(() => {
    if (!hasHydrated || !resolvedWindow || candidates.length === 0)
      return
    const activeEntry = candidates[effectiveActiveSlot]
    const plate = resolvedWindow.document.getElementById(OPENING_PLATE_ROOT_ID)
    if (plate && activeEntry && plate.dataset.openingLeadPublicId !== activeEntry.publicId) {
      plate.dataset.openingLeadPublicId = activeEntry.publicId
    }
  }, [
    hasHydrated,
    resolvedWindow,
    candidates,
    effectiveActiveSlot,
  ])

  if (candidates.length === 0) {
    return null
  }

  if (candidates.length === 1) {
    const leadEntry = candidates[0]!
    return (
      <UnpublishedInterestContext value={interestStore}>
        <CommissionCard
          key={leadEntry.publicId}
          entry={leadEntry}
          sectionId={leadEntry.characterSectionId}
          locale={effectiveLocale}
          viewMode={effectiveViewMode}
          dateMode="year"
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

  return (
    <UnpublishedInterestContext value={interestStore}>
      {candidates.map((entry, index) => {
        const isActiveSlot = index === effectiveActiveSlot
        return (
          <div
            key={entry.publicId}
            className={OPENING_PLATE_SLOT_CLASS}
            data-lead-slot={String(index)}
          >
            <CommissionCard
              entry={entry}
              sectionId={entry.characterSectionId}
              locale={effectiveLocale}
              viewMode={effectiveViewMode}
              dateMode="year"
              listingMessages={localeMessages.listing}
              lockedPreviewAlt={localeMessages.warning.lockedPreviewAlt}
              ageConfirmed={effectiveAgeConfirmed && isActiveSlot}
              side="left"
              showCharacterLink={true}
              isOpeningLead={true}
              priority={isActiveSlot}
              eager={false}
              initialLoaded={isActiveSlot && isImageInitiallyLoaded(entry.publicId)}
              onImageLoaded={markImageLoaded}
            />
          </div>
        )
      })}
    </UnpublishedInterestContext>
  )
}
