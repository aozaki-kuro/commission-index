import type { WebLocale } from '@config/locales'
import type { HomeUiStore } from '@features/home/store/homeUiStoreCore'
import type { Root } from 'react-dom/client'
import type { UnpublishedInterestTrackProperties } from './interestStore'
import type { CommissionDisplayModel, HomeDisplayCatalog, ListingViewMode } from './listingContracts'
import { getHomeLocaleMessages, normalizeHomeLocale } from '@features/home/i18n/homeLocale'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { createElement, startTransition } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { CommissionListView } from './CommissionListView'
import { createUnpublishedInterestStore } from './interestStore'
import {
  COMMISSION_LIST_COMMITTED_EVENT,
  COMMISSION_LIST_HYDRATED_ATTR,
  COMMISSION_LIST_RETRY_EVENT,
  COMMISSION_LIST_ROOT_SELECTOR,
  getHomeDisplayCatalogPath,
  HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
  HOME_PENDING_INTEREST_MEMORY_KEY,
  isValidHomeDisplayCatalog,
  OPENING_PLATE_ROOT_SELECTOR,
  syncStoreListHydrationStatus,
  toStoreViewMode,
} from './listingContracts'
import { OpeningLeadPlate } from './OpeningLeadPlate'
import { clampOpeningPlateSlot } from './openingPlateSlot'

export {
  COMMISSION_LIST_COMMITTED_EVENT,
  COMMISSION_LIST_HYDRATED_ATTR,
  COMMISSION_LIST_RETRY_EVENT,
  COMMISSION_LIST_ROOT_SELECTOR,
  HOME_PENDING_INTEREST_MEMORY_KEY,
  OPENING_PLATE_ROOT_SELECTOR,
}

export interface PreHydrationDomSnapshot {
  readonly initialLocale: WebLocale
  readonly initialViewMode: ListingViewMode
  readonly initialArchivedVisible: boolean
  readonly pendingArchivedExpand: boolean
  readonly pendingArchivedCollapse: boolean
  readonly initialAgeConfirmed: boolean
  readonly initialLeadSlot: number
  readonly initialLoadedPublicIds: ReadonlySet<string>
  readonly initialOpeningLoadedPublicIds: ReadonlySet<string>
  readonly initialDomRecordedInterestKeys: ReadonlySet<string>
  readonly initialPendingInterestKeys: ReadonlySet<string>
  readonly initialMemoryPendingInterestKeys: ReadonlySet<string>
  readonly initialTrackedInterestKeys: ReadonlySet<string>
}

export interface MountCommissionListHydrationOptions {
  readonly container?: HTMLElement | null
  readonly openingPlateContainer?: HTMLElement | null
  readonly win?: Window
  readonly doc?: Document
  readonly store?: HomeUiStore
  /** Vanilla `mountImageFadeIn()` disposer, invoked synchronously on React post-commit takeover. */
  readonly disposeImageFadeIn?: (() => void) | null
  /** Optional pre-fetched catalog (bypasses network fetch; still checked against exact version lock). */
  readonly catalog?: HomeDisplayCatalog | null
  readonly fetchImpl?: typeof fetch
  /** Optional external AbortSignal so teardown cancels in-flight fetch/hydration cleanly. */
  readonly signal?: AbortSignal
  readonly trackInterestEvent?: (properties: UnpublishedInterestTrackProperties) => void
  readonly onClearSearchFilter?: () => void
  readonly onArchivedVisibilityChange?: (visible: boolean) => void
  readonly onRecoverableError?: (error: unknown, errorInfo: { componentStack?: string }) => void
}

export type CommissionListHydrationReason
  = | 'hydrated'
    | 'missing-container'
    | 'missing-version'
    | 'catalog-fetch-failed'
    | 'catalog-version-mismatch'
    | 'hydration-failed'
    | 'aborted'

export interface CommissionListHydrationHandle {
  readonly hydrated: boolean
  readonly reason: CommissionListHydrationReason
  readonly catalogVersion: string | null
  readonly dispose: () => void
}

interface ContainerHydrationAttempt {
  readonly token: symbol
  readonly abortController: AbortController
  dispose: () => void
  handle: CommissionListHydrationHandle | null
  publicIds: ReadonlySet<string> | null
  committed: boolean
}

const lastMountOptionsByContainer = new WeakMap<HTMLElement, Omit<MountCommissionListHydrationOptions, 'signal'>>()
const activeAttemptByContainer = new WeakMap<HTMLElement, ContainerHydrationAttempt>()

function resolvePublicIdFromSearchKey(entry: HTMLElement): string | null {
  const searchKey = entry.dataset.commissionSearchKey?.trim()
  if (!searchKey)
    return null

  const separatorIndex = searchKey.indexOf('::')
  if (separatorIndex < 0)
    return null

  const extracted = searchKey.slice(separatorIndex + 2).trim()
  return extracted || null
}

function resolvePublicIdFromEntry(entry: HTMLElement): string | null {
  return entry.dataset.commissionPublicId?.trim() || resolvePublicIdFromSearchKey(entry)
}

function doesDomEntryMatchCommission(domEntry: HTMLElement, commission: CommissionDisplayModel): boolean {
  const searchKeyPublicId = resolvePublicIdFromSearchKey(domEntry)
  const entryPublicId = resolvePublicIdFromEntry(domEntry)
  return (
    domEntry.id === commission.elementId
    && entryPublicId === commission.publicId
    && (searchKeyPublicId === null || searchKeyPublicId === commission.publicId)
  )
}

/**
 * Verifies the validated catalog matches the live SSR DOM 1:1 (sections and entry `elementId` +
 * `publicId` in exact DOM order, including `#opening-plate` when present) for the active
 * `initialViewMode` BEFORE calling `hydrateRoot`.
 */
function doesCatalogMatchSsrDom(
  catalog: HomeDisplayCatalog,
  initialViewMode: ListingViewMode,
  container: HTMLElement,
  openingPlateContainer: HTMLElement | null,
): boolean {
  const archivedContainer = container.querySelector<HTMLElement>('[data-archived-sections-container="true"]')
  const hasSsrArchivedSections = Boolean(
    archivedContainer?.querySelector('[data-character-section="true"]'),
  )
  if (
    initialViewMode === 'character'
    && catalog.projection.archivedCharacterSections.length > 0
    && !archivedContainer
  ) {
    return false
  }

  const commissionsById = new Map<string, CommissionDisplayModel>()
  for (const commission of catalog.commissions) {
    commissionsById.set(commission.publicId, commission)
  }

  const openingPlates = openingPlateContainer
    ? openingPlateContainer.querySelectorAll<HTMLElement>('[data-opening-lead-plate="true"]')
    : null
  if (openingPlates && openingPlates.length > 0) {
    const expectedCandidateIds = catalog.projection.openingPlateCandidates.length > 0
      ? catalog.projection.openingPlateCandidates
      : (catalog.projection.imagePriority[initialViewMode].priorityPublicId
          ? [catalog.projection.imagePriority[initialViewMode].priorityPublicId!]
          : [])
    if (openingPlates.length !== expectedCandidateIds.length)
      return false
    for (let i = 0; i < expectedCandidateIds.length; i += 1) {
      const expectedLead = commissionsById.get(expectedCandidateIds[i]!)
      const openingPlate = openingPlates[i]!
      const openingPublicId = openingPlate.dataset.openingLeadPublicId?.trim() || null
      if (!expectedLead || openingPublicId !== expectedLead.publicId || openingPlate.hasAttribute('id')) {
        return false
      }
    }
    if (expectedCandidateIds.length >= 2) {
      const openingSlots = openingPlateContainer!.querySelectorAll<HTMLElement>('.opening-plate-slot[data-lead-slot]')
      if (openingSlots.length !== expectedCandidateIds.length)
        return false
      for (let i = 0; i < openingSlots.length; i += 1) {
        if (openingSlots[i]!.dataset.leadSlot !== String(i))
          return false
      }
    }
  }

  const sections = initialViewMode === 'timeline'
    ? catalog.projection.timelineSections
    : hasSsrArchivedSections
      ? [
          ...catalog.projection.activeCharacterSections,
          ...catalog.projection.archivedCharacterSections,
        ]
      : catalog.projection.activeCharacterSections

  const domSections = container.querySelectorAll<HTMLElement>('[data-character-section="true"]')
  if (domSections.length !== sections.length)
    return false

  let totalExpectedEntries = 0
  for (let i = 0; i < sections.length; i += 1) {
    const section = sections[i]
    const domSection = domSections[i]
    if (domSection.id !== section.sectionId)
      return false

    const expectedSectionIds = section.commissionPublicIds

    const sectionDomEntries = domSection.querySelectorAll<HTMLElement>('[data-commission-entry="true"]')
    if (sectionDomEntries.length !== expectedSectionIds.length)
      return false

    for (let j = 0; j < expectedSectionIds.length; j += 1) {
      const publicId = expectedSectionIds[j]
      const commission = commissionsById.get(publicId)
      if (!commission)
        return false

      if (!doesDomEntryMatchCommission(sectionDomEntries[j], commission)) {
        return false
      }
    }

    totalExpectedEntries += expectedSectionIds.length
  }

  // Ensure no orphan `[data-commission-entry="true"]` nodes exist outside the matched sections.
  return container.querySelectorAll<HTMLElement>('[data-commission-entry="true"]').length === totalExpectedEntries
}

function consumeWindowPendingInterestMemory(win: Window | null | undefined): Set<string> {
  const adopted = new Set<string>()
  if (!win)
    return adopted

  const winRecord = win as unknown as Record<string, unknown>
  const candidate = winRecord[HOME_PENDING_INTEREST_MEMORY_KEY]
  if (candidate instanceof Set) {
    for (const entry of candidate) {
      if (typeof entry === 'string' && entry.trim().length > 0) {
        adopted.add(entry.trim())
      }
    }
    candidate.clear()
  }

  return adopted
}

function resolveInitialViewModeFromContainer(container: HTMLElement): ListingViewMode {
  const rawViewMode = container.dataset.initialViewMode
  if (rawViewMode === 'timeline' || rawViewMode === 'character') {
    return rawViewMode
  }
  return container.querySelector('[data-commission-view-panel="timeline"]')
    ? 'timeline'
    : 'character'
}

function readPreBootArchivedIntent(
  doc: Document,
  win: Window | null,
): 'open' | 'closed' | null {
  const winRecord = win as unknown as Record<string, unknown> | null
  const afterlightQueue = winRecord?.__afterlightPreBoot as { archivedIntent?: unknown } | undefined
  if (afterlightQueue?.archivedIntent === 'open' || afterlightQueue?.archivedIntent === 'closed') {
    return afterlightQueue.archivedIntent
  }
  const homeQueue = winRecord?.__homePreBootQueue as { archivedState?: unknown } | undefined
  if (homeQueue?.archivedState === 'open' || homeQueue?.archivedState === 'closed') {
    return homeQueue.archivedState
  }
  const ds = doc.documentElement.dataset
  if (ds.archivedPendingIntent === 'open' || ds.archivedPendingIntent === 'closed') {
    return ds.archivedPendingIntent
  }
  if (ds.archivedPendingState === 'open' || ds.archivedPendingState === 'closed') {
    return ds.archivedPendingState
  }
  return null
}

function clearPreBootArchivedIntent(doc: Document, win: Window | null): void {
  const winRecord = win as unknown as Record<string, unknown> | null
  const afterlightQueue = winRecord?.__afterlightPreBoot as { archivedIntent?: unknown } | undefined
  if (afterlightQueue && 'archivedIntent' in afterlightQueue) {
    afterlightQueue.archivedIntent = null
  }
  const homeQueue = winRecord?.__homePreBootQueue as { archivedState?: unknown } | undefined
  if (homeQueue && 'archivedState' in homeQueue) {
    homeQueue.archivedState = null
  }
  delete doc.documentElement.dataset.archivedPendingIntent
  delete doc.documentElement.dataset.archivedPendingState
}

/**
 * Snapshots live DOM mutations applied by pre-paint scripts and vanilla listeners right before
 * `hydrateRoot` so the initial React hydration pass matches the live DOM with zero mismatches.
 */
export function snapshotPreHydrationDomState(
  container: HTMLElement,
  doc: Document = container.ownerDocument ?? document,
  win: Window | null = doc.defaultView ?? (typeof window !== 'undefined'
    ? window
    : null),
  openingPlateContainer: HTMLElement | null = doc.querySelector<HTMLElement>(OPENING_PLATE_ROOT_SELECTOR),
): PreHydrationDomSnapshot {
  const rawLocale = container.dataset.initialLocale ?? doc.documentElement.lang
  const initialLocale = normalizeHomeLocale(rawLocale)
  const initialViewMode = resolveInitialViewModeFromContainer(container)

  const characterPanel = container.querySelector<HTMLElement>('[data-commission-view-panel="character"]')
  const archivedDetails = characterPanel?.querySelector<HTMLDetailsElement>('[data-archived-details="true"]')
  const archivedContainer = characterPanel?.querySelector<HTMLElement>('[data-archived-sections-container="true"]')
  const hasSsrArchivedSections = Boolean(
    archivedContainer?.querySelector('[data-character-section="true"]'),
  )
  const detailsOpenedPreHydration = Boolean(archivedDetails?.open)
  const panelShowsArchived = characterPanel?.dataset.archivedVisibility === 'visible'
  const initialArchivedVisible = hasSsrArchivedSections && panelShowsArchived
  const preBootArchivedIntent = readPreBootArchivedIntent(doc, win)
  const pendingArchivedCollapse = preBootArchivedIntent === 'closed'
  const pendingArchivedExpand = pendingArchivedCollapse
    ? false
    : (
        preBootArchivedIntent === 'open'
        || container.dataset.archivedPendingExpand === 'true'
        || panelShowsArchived
        || (detailsOpenedPreHydration && !hasSsrArchivedSections)
      )

  if (pendingArchivedCollapse) {
    delete container.dataset.archivedPendingExpand
    container.dataset.archivedPendingCollapse = 'true'
  }
  clearPreBootArchivedIntent(doc, win)

  // If native `<details>` toggled open before lazy archived sections mounted, reset `open` right
  // before `hydrateRoot` so SSR matches initial React render and `useLayoutEffect` expands cleanly.
  // Mark `data-resetting-pre-hydration="true"` across the queued native `toggle` task so neither
  // `HomePage.astro`'s capture listener nor React's `onToggle` mistakes this reset for a user collapse.
  if (detailsOpenedPreHydration && !initialArchivedVisible && archivedDetails) {
    archivedDetails.dataset.resettingPreHydration = 'true'
    const clearResetFlag = () => {
      delete archivedDetails.dataset.resettingPreHydration
    }
    archivedDetails.addEventListener('toggle', () => {
      queueMicrotask(clearResetFlag)
    }, { once: true })
    ;(win ?? globalThis).setTimeout(clearResetFlag, 50)
    archivedDetails.open = false
  }

  const initialAgeConfirmed = doc.documentElement.dataset.ageConfirmed === 'true'
  const openingSlotCount = openingPlateContainer
    ? openingPlateContainer.querySelectorAll('.opening-plate-slot[data-lead-slot]').length
    : 0
  const initialLeadSlot = openingSlotCount >= 2
    ? clampOpeningPlateSlot(doc.documentElement.dataset.leadSlot, openingSlotCount)
    : 0

  const roots: HTMLElement[] = [container]
  if (openingPlateContainer && openingPlateContainer !== container) {
    roots.push(openingPlateContainer)
  }

  const initialLoadedPublicIds = new Set<string>()
  const initialOpeningLoadedPublicIds = new Set<string>()
  const initialDomRecordedInterestKeys = new Set<string>()
  const initialPendingInterestKeys = new Set<string>()
  const initialTrackedInterestKeys = new Set<string>()
  const initialMemoryPendingInterestKeys = consumeWindowPendingInterestMemory(win)

  for (const wrapper of container.querySelectorAll<HTMLElement>('[data-commission-image][data-loaded]')) {
    const entry = wrapper.closest<HTMLElement>('[data-commission-entry="true"]')
    const publicId = entry
      ? resolvePublicIdFromEntry(entry)
      : null
    if (publicId) {
      initialLoadedPublicIds.add(publicId)
    }
  }

  if (openingPlateContainer && openingPlateContainer !== container) {
    for (const wrapper of openingPlateContainer.querySelectorAll<HTMLElement>('[data-commission-image][data-loaded]')) {
      const plate = wrapper.closest<HTMLElement>('[data-opening-lead-plate="true"]')
      const publicId = plate?.dataset.openingLeadPublicId?.trim() || null
      if (publicId) {
        initialOpeningLoadedPublicIds.add(publicId)
      }
    }
  }

  for (const root of roots) {
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-commission-interest-key]')) {
      const key = button.dataset.commissionInterestKey?.trim()
      if (!key)
        continue

      if (button.disabled || button.getAttribute('aria-pressed') === 'true') {
        initialDomRecordedInterestKeys.add(key)
      }

      if (button.dataset.pendingInterest === 'true') {
        initialPendingInterestKeys.add(key)
        delete button.dataset.pendingInterest
      }

      if (button.dataset.commissionInterestTracked === 'true') {
        initialTrackedInterestKeys.add(key)
        delete button.dataset.commissionInterestTracked
      }
    }
  }

  return {
    initialLocale,
    initialViewMode,
    initialArchivedVisible,
    pendingArchivedExpand,
    pendingArchivedCollapse,
    initialAgeConfirmed,
    initialLeadSlot,
    initialLoadedPublicIds,
    initialOpeningLoadedPublicIds,
    initialDomRecordedInterestKeys,
    initialPendingInterestKeys,
    initialMemoryPendingInterestKeys,
    initialTrackedInterestKeys,
  }
}

async function fetchExactCatalog(
  catalogVersion: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<unknown> {
  const url = getHomeDisplayCatalogPath(catalogVersion)
  const response = await fetchImpl(url, {
    credentials: 'same-origin',
    signal,
  })
  if (!response.ok) {
    throw new Error(`Display catalog fetch failed with HTTP ${response.status} for ${url}`)
  }
  return response.json()
}

export function getActiveCatalogPublicIds(
  container?: HTMLElement | null,
  doc: Document | null = typeof document !== 'undefined'
    ? document
    : null,
): ReadonlySet<string> | null {
  const resolved = container ?? doc?.querySelector<HTMLElement>(COMMISSION_LIST_ROOT_SELECTOR) ?? null
  if (!resolved)
    return null
  const attempt = activeAttemptByContainer.get(resolved)
  return attempt?.committed ? attempt.publicIds : null
}

export async function mountCommissionListHydration(
  options: MountCommissionListHydrationOptions = {},
): Promise<CommissionListHydrationHandle> {
  const {
    container: explicitContainer,
    openingPlateContainer: explicitOpeningContainer,
    win = window,
    doc = document,
    store = homeUiStore,
    disposeImageFadeIn,
    catalog: providedCatalog,
    fetchImpl = win.fetch?.bind(win) ?? globalThis.fetch,
    signal: externalSignal,
    trackInterestEvent,
    onClearSearchFilter,
    onArchivedVisibilityChange,
    onRecoverableError,
  } = options

  const container = explicitContainer ?? doc.querySelector<HTMLElement>(COMMISSION_LIST_ROOT_SELECTOR)
  if (!container) {
    return {
      hydrated: false,
      reason: 'missing-container',
      catalogVersion: null,
      dispose: () => {},
    }
  }

  const openingPlateContainer = explicitOpeningContainer !== undefined
    ? explicitOpeningContainer
    : doc.querySelector<HTMLElement>(OPENING_PLATE_ROOT_SELECTOR)

  const catalogVersion = container.dataset.catalogVersion?.trim() ?? ''

  // Save retryable mount options (excluding one-shot external AbortSignal).
  const { signal: _ignoredSignal, ...retryableOptions } = options
  lastMountOptionsByContainer.set(container, {
    ...retryableOptions,
    container,
    openingPlateContainer,
    win,
    doc,
    store,
    fetchImpl,
  })

  if (externalSignal?.aborted) {
    return {
      hydrated: false,
      reason: 'aborted',
      catalogVersion: catalogVersion || null,
      dispose: () => {},
    }
  }

  const rawSchemaVersion = container.dataset.catalogSchemaVersion?.trim() ?? ''
  const parsedSchemaVersion = Number(rawSchemaVersion)

  if (!catalogVersion || parsedSchemaVersion !== HOME_DISPLAY_CATALOG_SCHEMA_VERSION) {
    container.setAttribute(COMMISSION_LIST_HYDRATED_ATTR, 'failed')
    syncStoreListHydrationStatus(store, 'failed')
    return {
      hydrated: false,
      reason: 'missing-version',
      catalogVersion: catalogVersion || null,
      dispose: () => {},
    }
  }

  // Supersede any earlier uncommitted attempt on the same container before registering this one.
  const previousAttempt = activeAttemptByContainer.get(container)
  if (previousAttempt && !previousAttempt.committed) {
    previousAttempt.dispose()
  }

  const abortController = new AbortController()
  let disposed = false
  let imageFadeInDisposed = false
  const mountedRoots: { root: Root | null, openingRoot: Root | null } = {
    root: null,
    openingRoot: null,
  }

  const onExternalAbort = () => {
    abortController.abort()
  }
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true })

  const detachExternalAbort = () => {
    externalSignal?.removeEventListener('abort', onExternalAbort)
  }

  const attempt: ContainerHydrationAttempt = {
    token: Symbol('commission-list-hydration-attempt'),
    abortController,
    dispose: () => {},
    handle: null,
    publicIds: null,
    committed: false,
  }

  const isCurrentAttempt = () => activeAttemptByContainer.get(container) === attempt
  const isAborted = () => disposed || Boolean(externalSignal?.aborted) || !isCurrentAttempt()

  const dispose = () => {
    if (disposed)
      return
    disposed = true
    detachExternalAbort()
    abortController.abort()
    // Only clear the container registration if this attempt still owns it (never clobber a newer retry).
    if (isCurrentAttempt()) {
      activeAttemptByContainer.delete(container)
    }
    if (mountedRoots.openingRoot) {
      mountedRoots.openingRoot.unmount()
      mountedRoots.openingRoot = null
    }
    if (mountedRoots.root) {
      mountedRoots.root.unmount()
      mountedRoots.root = null
      if (container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR) === 'true') {
        container.removeAttribute(COMMISSION_LIST_HYDRATED_ATTR)
      }
    }
  }
  attempt.dispose = dispose
  activeAttemptByContainer.set(container, attempt)

  syncStoreListHydrationStatus(store, 'loading')

  let rawCatalog: unknown
  try {
    if (isAborted()) {
      detachExternalAbort()
      if (isCurrentAttempt()) {
        activeAttemptByContainer.delete(container)
      }
      return {
        hydrated: false,
        reason: 'aborted',
        catalogVersion,
        dispose,
      }
    }
    rawCatalog = providedCatalog ?? await fetchExactCatalog(catalogVersion, fetchImpl, abortController.signal)
  }
  catch {
    detachExternalAbort()
    const aborted = isAborted()
    if (isCurrentAttempt()) {
      activeAttemptByContainer.delete(container)
    }
    if (aborted) {
      return {
        hydrated: false,
        reason: 'aborted',
        catalogVersion,
        dispose,
      }
    }
    // Leave SSR HTML untouched and keep vanilla imageFadeIn active; static <a href> navigation still works.
    delete container.dataset.archivedPendingExpand
    container.setAttribute(COMMISSION_LIST_HYDRATED_ATTR, 'failed')
    syncStoreListHydrationStatus(store, 'failed')
    return {
      hydrated: false,
      reason: 'catalog-fetch-failed',
      catalogVersion,
      dispose,
    }
  }

  if (isAborted() || !container.isConnected) {
    detachExternalAbort()
    if (isCurrentAttempt()) {
      activeAttemptByContainer.delete(container)
    }
    return {
      hydrated: false,
      reason: 'aborted',
      catalogVersion,
      dispose,
    }
  }

  // Strict version lock & complete projection integrity: NEVER hydrate v1 HTML with a v2 or corrupted catalog.
  if (!isValidHomeDisplayCatalog(rawCatalog, catalogVersion)) {
    detachExternalAbort()
    if (isCurrentAttempt()) {
      activeAttemptByContainer.delete(container)
    }
    delete container.dataset.archivedPendingExpand
    container.setAttribute(COMMISSION_LIST_HYDRATED_ATTR, 'failed')
    syncStoreListHydrationStatus(store, 'failed')
    return {
      hydrated: false,
      reason: 'catalog-version-mismatch',
      catalogVersion,
      dispose,
    }
  }

  // Verify the fetched catalog matches the live SSR DOM 1:1 (exact ordered sections + entry IDs/publicIds,
  // including `#opening-plate` when present) BEFORE consuming pre-hydration markers or calling hydrateRoot.
  const initialViewMode = resolveInitialViewModeFromContainer(container)
  const hasExternalOpeningPlate = Boolean(
    openingPlateContainer?.isConnected
    && openingPlateContainer.querySelector('[data-opening-lead-plate="true"]'),
  )
  if (!doesCatalogMatchSsrDom(
    rawCatalog,
    initialViewMode,
    container,
    hasExternalOpeningPlate ? openingPlateContainer : null,
  )) {
    detachExternalAbort()
    if (isCurrentAttempt()) {
      activeAttemptByContainer.delete(container)
    }
    delete container.dataset.archivedPendingExpand
    container.setAttribute(COMMISSION_LIST_HYDRATED_ATTR, 'failed')
    syncStoreListHydrationStatus(store, 'failed')
    return {
      hydrated: false,
      reason: 'catalog-version-mismatch',
      catalogVersion,
      dispose,
    }
  }

  // Snapshot live DOM state synchronously right before hydrateRoot so any images marked `data-loaded`
  // or archived visibility expanded while the catalog was in flight match React's initial render.
  const snapshot = snapshotPreHydrationDomState(
    container,
    doc,
    win,
    hasExternalOpeningPlate ? openingPlateContainer : null,
  )

  // Synchronize store defaults for the route without overwriting post-load interactions that already landed.
  const currentStore = store.getSnapshot()
  const initialLocaleMessages = getHomeLocaleMessages(snapshot.initialLocale)
  let archivedPatch: { archivedVisible: boolean } | null = null
  if (snapshot.pendingArchivedCollapse) {
    archivedPatch = { archivedVisible: false }
  }
  else if (snapshot.pendingArchivedExpand && !currentStore.archivedVisible) {
    archivedPatch = { archivedVisible: true }
  }

  const storePatch: Partial<ReturnType<HomeUiStore['getSnapshot']>> = {
    ...(currentStore.localeMessages === null
      ? {
          locale: snapshot.initialLocale,
          localeMessages: initialLocaleMessages,
          viewMode: toStoreViewMode(snapshot.initialViewMode),
        }
      : {}),
    ...(archivedPatch ?? {}),
    ...(currentStore.ageGateOpen !== !snapshot.initialAgeConfirmed
      ? { ageGateOpen: !snapshot.initialAgeConfirmed }
      : {}),
  }
  if (Object.keys(storePatch).length > 0) {
    store.patch(storePatch)
  }

  const handleRecoverableError = (error: unknown, errorInfo: { componentStack?: string }) => {
    console.error('[listing] React recoverable hydration error', error, errorInfo)
    onRecoverableError?.(error, errorInfo)
  }

  const publicIds = new Set(rawCatalog.commissions.map(commission => commission.publicId))
  const galleryLoadedPublicIds = new Set(snapshot.initialLoadedPublicIds)
  const openingLoadedPublicIds = new Set(snapshot.initialOpeningLoadedPublicIds)
  const sharedInterestStore = createUnpublishedInterestStore({
    initialDomRecordedKeys: snapshot.initialDomRecordedInterestKeys,
    initialPendingClickKeys: snapshot.initialPendingInterestKeys,
    initialMemoryPendingKeys: snapshot.initialMemoryPendingInterestKeys,
    initialTrackedKeys: snapshot.initialTrackedInterestKeys,
    win,
    trackEvent: trackInterestEvent,
  })

  const handle: CommissionListHydrationHandle = {
    hydrated: true,
    reason: 'hydrated',
    catalogVersion,
    dispose,
  }
  attempt.handle = handle
  attempt.publicIds = publicIds

  // Defer ready state and vanilla listener handoff until React's post-commit useLayoutEffect has
  // attached its own archived-request listeners, eliminating any pre/post-hydration event gap.
  const handleHydrationCommitted = () => {
    if (isAborted() || !container.isConnected)
      return

    if (!imageFadeInDisposed) {
      imageFadeInDisposed = true
      disposeImageFadeIn?.()
    }
    attempt.committed = true
    container.setAttribute(COMMISSION_LIST_HYDRATED_ATTR, 'true')
    syncStoreListHydrationStatus(store, 'ready')
  }

  try {
    let syncHydrateError: unknown = null
    let hasSyncHydrateError = false
    startTransition(() => {
      try {
        if (hasExternalOpeningPlate && openingPlateContainer) {
          mountedRoots.openingRoot = hydrateRoot(
            openingPlateContainer,
            createElement(OpeningLeadPlate, {
              catalog: rawCatalog,
              initialLocale: snapshot.initialLocale,
              initialViewMode: snapshot.initialViewMode,
              initialAgeConfirmed: snapshot.initialAgeConfirmed,
              initialLeadSlot: snapshot.initialLeadSlot,
              initialLocaleMessages,
              sharedLoadedPublicIds: openingLoadedPublicIds,
              sharedInterestStore,
              store,
              win,
            }),
            {
              onRecoverableError: handleRecoverableError,
            },
          )
        }
        mountedRoots.root = hydrateRoot(
          container,
          createElement(CommissionListView, {
            catalog: rawCatalog,
            initialLocale: snapshot.initialLocale,
            initialViewMode: snapshot.initialViewMode,
            initialArchivedVisible: snapshot.initialArchivedVisible,
            initialAgeConfirmed: snapshot.initialAgeConfirmed,
            hasExternalOpeningPlate,
            initialLocaleMessages,
            sharedLoadedPublicIds: galleryLoadedPublicIds,
            sharedInterestStore,
            store,
            win,
            trackInterestEvent,
            onClearSearchFilter,
            onArchivedVisibilityChange,
            onHydrationCommitted: handleHydrationCommitted,
          }),
          {
            onRecoverableError: handleRecoverableError,
          },
        )
      }
      catch (error) {
        hasSyncHydrateError = true
        syncHydrateError = error
      }
    })
    if (hasSyncHydrateError) {
      throw syncHydrateError
    }
    if (!mountedRoots.root) {
      throw new Error('hydrateRoot did not return a React root')
    }
  }
  catch (error) {
    detachExternalAbort()
    if (mountedRoots.openingRoot) {
      mountedRoots.openingRoot.unmount()
      mountedRoots.openingRoot = null
    }
    if (isCurrentAttempt()) {
      activeAttemptByContainer.delete(container)
    }
    console.error('[listing] React hydration failed', error)
    delete container.dataset.archivedPendingExpand
    container.setAttribute(COMMISSION_LIST_HYDRATED_ATTR, 'failed')
    syncStoreListHydrationStatus(store, 'failed')
    return {
      hydrated: false,
      reason: 'hydration-failed',
      catalogVersion,
      dispose,
    }
  }

  detachExternalAbort()
  return handle
}

export async function retryCommissionListHydration(
  options: MountCommissionListHydrationOptions = {},
): Promise<CommissionListHydrationHandle> {
  const doc = options.doc ?? document
  const container = options.container ?? doc.querySelector<HTMLElement>(COMMISSION_LIST_ROOT_SELECTOR)
  if (!container) {
    return mountCommissionListHydration(options)
  }

  const active = activeAttemptByContainer.get(container)
  if (
    active?.committed
    && active.handle?.hydrated
    && container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR) === 'true'
  ) {
    return active.handle
  }

  const previous = lastMountOptionsByContainer.get(container)
  return mountCommissionListHydration({
    ...previous,
    ...options,
    container,
  })
}
