import type { WebLocale } from '@config/locales'
import type { HomeUiStore } from '@features/home/store/homeUiStoreCore'
import type { Root } from 'react-dom/client'
import type { UnpublishedInterestTrackProperties } from './interestStore'
import type { CommissionDisplayModel, HomeDisplayCatalog, ListingViewMode } from './listingContracts'
import { getHomeLocaleMessages, normalizeHomeLocale } from '@features/home/i18n/homeLocale'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { createElement } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { CommissionListView } from './CommissionListView'
import {
  COMMISSION_LIST_COMMITTED_EVENT,
  COMMISSION_LIST_HYDRATED_ATTR,
  COMMISSION_LIST_RETRY_EVENT,
  COMMISSION_LIST_ROOT_SELECTOR,
  getHomeDisplayCatalogPath,
  HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
  HOME_PENDING_INTEREST_MEMORY_KEY,
  isValidHomeDisplayCatalog,
  syncStoreListHydrationStatus,
  toStoreViewMode,
} from './listingContracts'

export {
  COMMISSION_LIST_COMMITTED_EVENT,
  COMMISSION_LIST_HYDRATED_ATTR,
  COMMISSION_LIST_RETRY_EVENT,
  COMMISSION_LIST_ROOT_SELECTOR,
  HOME_PENDING_INTEREST_MEMORY_KEY,
}

export interface PreHydrationDomSnapshot {
  readonly initialLocale: WebLocale
  readonly initialViewMode: ListingViewMode
  readonly initialArchivedVisible: boolean
  readonly initialLoadedPublicIds: ReadonlySet<string>
  readonly initialDomRecordedInterestKeys: ReadonlySet<string>
  readonly initialPendingInterestKeys: ReadonlySet<string>
  readonly initialMemoryPendingInterestKeys: ReadonlySet<string>
  readonly initialTrackedInterestKeys: ReadonlySet<string>
}

export interface MountCommissionListHydrationOptions {
  readonly container?: HTMLElement | null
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidImageDescriptorStrict(value: unknown): boolean {
  if (!isRecord(value))
    return false
  return (
    typeof value.src === 'string'
    && value.src.length > 0
    && typeof value.srcSet === 'string'
    && typeof value.sizes === 'string'
    && typeof value.width === 'number'
    && Number.isFinite(value.width)
    && value.width > 0
    && typeof value.height === 'number'
    && Number.isFinite(value.height)
    && value.height > 0
  )
}

function isValidLinksStrict(value: unknown): boolean {
  if (!isRecord(value))
    return false
  if (
    !Array.isArray(value.mainLinks)
    || (value.designLink !== null && typeof value.designLink !== 'string')
    || typeof value.hasPublishedLinks !== 'boolean'
  ) {
    return false
  }
  return value.mainLinks.every(
    link => isRecord(link) && typeof link.type === 'string' && typeof link.url === 'string',
  )
}

/**
 * Defense-in-depth structural, referential, and complete projection coverage validation before
 * `hydrateRoot` touches SSR DOM. Rejects empty/partial projections, duplicates, status/section/year
 * mismatches, and count mismatches so React can never wipe valid SSR content.
 */
function isHydrationSafeHomeDisplayCatalog(
  value: unknown,
  expectedVersion: string,
): value is HomeDisplayCatalog {
  if (!isValidHomeDisplayCatalog(value, expectedVersion))
    return false

  const commissionsById = new Map<string, CommissionDisplayModel>()
  let archivedCommissionCount = 0
  let datedCommissionCount = 0

  for (const commission of value.commissions) {
    if (!isRecord(commission))
      return false
    if (
      typeof commission.publicId !== 'string'
      || commission.publicId.length === 0
      || commissionsById.has(commission.publicId)
      || typeof commission.characterName !== 'string'
      || (commission.characterStatus !== 'active' && commission.characterStatus !== 'archived')
      || typeof commission.characterSectionId !== 'string'
      || typeof commission.elementId !== 'string'
      || typeof commission.searchKey !== 'string'
      || (commission.legacyDateAnchorId !== null && typeof commission.legacyDateAnchorId !== 'string')
      || (commission.commissionDate !== null && typeof commission.commissionDate !== 'string')
      || (commission.yearKey !== null && typeof commission.yearKey !== 'string')
      || typeof commission.creatorName !== 'string'
      || (commission.partNumber !== null && typeof commission.partNumber !== 'number')
      || typeof commission.description !== 'string'
      || !isValidLinksStrict(commission.links)
      || (commission.image !== null && !isValidImageDescriptorStrict(commission.image))
    ) {
      return false
    }

    commissionsById.set(commission.publicId, commission)
    if (commission.characterStatus === 'archived') {
      archivedCommissionCount += 1
    }
    if (commission.commissionDate !== null) {
      datedCommissionCount += 1
    }
  }

  const { projection } = value

  // 1. Character projection must cover EVERY commission in `commissions` exactly once with matching
  //    characterStatus and characterSectionId.
  const seenCharacterPublicIds = new Set<string>()
  const characterSectionGroups = [
    { expectedStatus: 'active' as const, sections: projection.activeCharacterSections },
    { expectedStatus: 'archived' as const, sections: projection.archivedCharacterSections },
  ]
  for (const { expectedStatus, sections } of characterSectionGroups) {
    for (const section of sections) {
      if (
        section.kind !== 'character'
        || section.status !== expectedStatus
        || section.totalCommissions !== section.commissionPublicIds.length
      ) {
        return false
      }
      for (const publicId of section.commissionPublicIds) {
        if (seenCharacterPublicIds.has(publicId))
          return false
        const commission = commissionsById.get(publicId)
        if (
          !commission
          || commission.characterStatus !== expectedStatus
          || commission.characterSectionId !== section.sectionId
        ) {
          return false
        }
        seenCharacterPublicIds.add(publicId)
      }
    }
  }
  if (seenCharacterPublicIds.size !== commissionsById.size)
    return false

  // 2. Timeline projection must cover EVERY dated commission (`commissionDate !== null`) exactly
  //    once with matching yearKey, and exclude all undated commissions.
  const seenTimelinePublicIds = new Set<string>()
  for (const section of projection.timelineSections) {
    if (
      section.kind !== 'timeline'
      || typeof section.yearKey !== 'string'
      || section.yearKey.length === 0
      || section.totalCommissions !== section.commissionPublicIds.length
    ) {
      return false
    }
    for (const publicId of section.commissionPublicIds) {
      if (seenTimelinePublicIds.has(publicId))
        return false
      const commission = commissionsById.get(publicId)
      if (
        !commission
        || commission.commissionDate === null
        || commission.yearKey !== section.yearKey
      ) {
        return false
      }
      seenTimelinePublicIds.add(publicId)
    }
  }
  if (seenTimelinePublicIds.size !== datedCommissionCount)
    return false

  // 3. Projection summary counts must match the commissions list exactly.
  if (
    projection.archivedCharacterCount !== projection.archivedCharacterSections.length
    || projection.archivedCommissionCount !== archivedCommissionCount
    || projection.totalPublicCommissions !== commissionsById.size
    || projection.totalDatedCommissions !== datedCommissionCount
  ) {
    return false
  }

  // 4. Image priority publicIds must exist in `commissions`.
  for (const mode of ['character', 'timeline'] as const) {
    const priority = projection.imagePriority[mode]
    if (priority.priorityPublicId !== null && !commissionsById.has(priority.priorityPublicId))
      return false
    if (priority.eagerPublicId !== null && !commissionsById.has(priority.eagerPublicId))
      return false
  }

  return true
}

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

/**
 * Verifies the validated catalog matches the live SSR DOM 1:1 (sections and entry `elementId` +
 * `publicId` in exact DOM order) for the active `initialViewMode` BEFORE calling `hydrateRoot`.
 * Prevents a self-consistent mismatched/empty catalog from triggering React #418 and wiping SSR DOM.
 */
function doesCatalogMatchSsrDom(
  catalog: HomeDisplayCatalog,
  initialViewMode: ListingViewMode,
  container: HTMLElement,
): boolean {
  const sections = initialViewMode === 'timeline'
    ? catalog.projection.timelineSections
    : [
        ...catalog.projection.activeCharacterSections,
        ...catalog.projection.archivedCharacterSections,
      ]

  const domSections = container.querySelectorAll<HTMLElement>('[data-character-section="true"]')
  if (domSections.length !== sections.length)
    return false

  const commissionsById = new Map<string, CommissionDisplayModel>()
  for (const commission of catalog.commissions) {
    commissionsById.set(commission.publicId, commission)
  }

  let totalExpectedEntries = 0
  for (let i = 0; i < sections.length; i += 1) {
    const section = sections[i]
    const domSection = domSections[i]
    if (domSection.id !== section.sectionId)
      return false

    const sectionDomEntries = domSection.querySelectorAll<HTMLElement>('[data-commission-entry="true"]')
    if (sectionDomEntries.length !== section.commissionPublicIds.length)
      return false

    for (let j = 0; j < section.commissionPublicIds.length; j += 1) {
      const publicId = section.commissionPublicIds[j]
      const commission = commissionsById.get(publicId)
      if (!commission)
        return false

      const domEntry = sectionDomEntries[j]
      const searchKeyPublicId = resolvePublicIdFromSearchKey(domEntry)
      const entryPublicId = resolvePublicIdFromEntry(domEntry)
      if (
        domEntry.id !== commission.elementId
        || entryPublicId !== commission.publicId
        || (searchKeyPublicId !== null && searchKeyPublicId !== commission.publicId)
      ) {
        return false
      }
    }

    totalExpectedEntries += section.commissionPublicIds.length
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
): PreHydrationDomSnapshot {
  const rawLocale = container.dataset.initialLocale ?? doc.documentElement.lang
  const initialLocale = normalizeHomeLocale(rawLocale)
  const initialViewMode = resolveInitialViewModeFromContainer(container)

  const characterPanel = container.querySelector<HTMLElement>('[data-commission-view-panel="character"]')
  const initialArchivedVisible = characterPanel?.dataset.archivedVisibility === 'visible'

  const initialLoadedPublicIds = new Set<string>()
  for (const wrapper of container.querySelectorAll<HTMLElement>('[data-commission-image][data-loaded]')) {
    const entry = wrapper.closest<HTMLElement>('[data-commission-entry="true"]')
    const publicId = entry
      ? resolvePublicIdFromEntry(entry)
      : null
    if (publicId) {
      initialLoadedPublicIds.add(publicId)
    }
  }

  const initialDomRecordedInterestKeys = new Set<string>()
  const initialPendingInterestKeys = new Set<string>()
  const initialTrackedInterestKeys = new Set<string>()
  const initialMemoryPendingInterestKeys = consumeWindowPendingInterestMemory(win)

  for (const button of container.querySelectorAll<HTMLButtonElement>('[data-commission-interest-key]')) {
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

  return {
    initialLocale,
    initialViewMode,
    initialArchivedVisible,
    initialLoadedPublicIds,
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

  const catalogVersion = container.dataset.catalogVersion?.trim() ?? ''

  // Save retryable mount options (excluding one-shot external AbortSignal).
  const { signal: _ignoredSignal, ...retryableOptions } = options
  lastMountOptionsByContainer.set(container, {
    ...retryableOptions,
    container,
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
  let root: Root | null = null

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
    if (root) {
      root.unmount()
      root = null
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
  if (!isHydrationSafeHomeDisplayCatalog(rawCatalog, catalogVersion)) {
    detachExternalAbort()
    if (isCurrentAttempt()) {
      activeAttemptByContainer.delete(container)
    }
    container.setAttribute(COMMISSION_LIST_HYDRATED_ATTR, 'failed')
    syncStoreListHydrationStatus(store, 'failed')
    return {
      hydrated: false,
      reason: 'catalog-version-mismatch',
      catalogVersion,
      dispose,
    }
  }

  // Verify the fetched catalog matches the live SSR DOM 1:1 (exact ordered sections + entry IDs/publicIds)
  // BEFORE consuming pre-hydration DOM/memory markers or calling hydrateRoot, so a self-consistent empty
  // or drifted catalog can never wipe SSR content or consume pending interest clicks.
  const initialViewMode = resolveInitialViewModeFromContainer(container)
  if (!doesCatalogMatchSsrDom(rawCatalog, initialViewMode, container)) {
    detachExternalAbort()
    if (isCurrentAttempt()) {
      activeAttemptByContainer.delete(container)
    }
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
  const snapshot = snapshotPreHydrationDomState(container, doc, win)

  // Synchronize store defaults for the route without overwriting post-load interactions that already landed.
  const currentStore = store.getSnapshot()
  const initialLocaleMessages = getHomeLocaleMessages(snapshot.initialLocale)
  const storePatch: Partial<ReturnType<HomeUiStore['getSnapshot']>> = {
    ...(currentStore.localeMessages === null
      ? {
          locale: snapshot.initialLocale,
          localeMessages: initialLocaleMessages,
          viewMode: toStoreViewMode(snapshot.initialViewMode),
        }
      : {}),
    ...(snapshot.initialArchivedVisible && !currentStore.archivedVisible
      ? { archivedVisible: true }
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
    root = hydrateRoot(
      container,
      createElement(CommissionListView, {
        catalog: rawCatalog,
        initialLocale: snapshot.initialLocale,
        initialViewMode: snapshot.initialViewMode,
        initialArchivedVisible: snapshot.initialArchivedVisible,
        initialLocaleMessages,
        initialLoadedPublicIds: snapshot.initialLoadedPublicIds,
        initialDomRecordedInterestKeys: snapshot.initialDomRecordedInterestKeys,
        initialPendingInterestKeys: snapshot.initialPendingInterestKeys,
        initialMemoryPendingInterestKeys: snapshot.initialMemoryPendingInterestKeys,
        initialTrackedInterestKeys: snapshot.initialTrackedInterestKeys,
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
    detachExternalAbort()
    if (isCurrentAttempt()) {
      activeAttemptByContainer.delete(container)
    }
    console.error('[listing] React hydration failed', error)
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
