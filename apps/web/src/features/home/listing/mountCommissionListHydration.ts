import type { WebLocale } from '@config/locales'
import type { HomeUiStore } from '@features/home/store/homeUiStoreCore'
import type { Root } from 'react-dom/client'
import type { UnpublishedInterestTrackProperties } from './interestStore'
import type { HomeDisplayCatalog, ListingViewMode } from './listingContracts'
import { getHomeLocaleMessages, normalizeHomeLocale } from '@features/home/i18n/homeLocale'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { createElement } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { CommissionListView } from './CommissionListView'
import {
  COMMISSION_LIST_COMMITTED_EVENT,
  COMMISSION_LIST_HYDRATED_ATTR,
  COMMISSION_LIST_ROOT_SELECTOR,
  getHomeDisplayCatalogPath,
  HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
  isValidHomeDisplayCatalog,
  syncStoreListHydrationStatus,
  toStoreViewMode,
} from './listingContracts'

export {
  COMMISSION_LIST_COMMITTED_EVENT,
  COMMISSION_LIST_HYDRATED_ATTR,
  COMMISSION_LIST_ROOT_SELECTOR,
}

export interface PreHydrationDomSnapshot {
  readonly initialLocale: WebLocale
  readonly initialViewMode: ListingViewMode
  readonly initialArchivedVisible: boolean
  readonly initialLoadedPublicIds: ReadonlySet<string>
  readonly initialDomRecordedInterestKeys: ReadonlySet<string>
  readonly initialPendingInterestKeys: ReadonlySet<string>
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

interface ActiveContainerHydration {
  readonly handle: CommissionListHydrationHandle
  readonly publicIds: ReadonlySet<string>
}

const lastMountOptionsByContainer = new WeakMap<HTMLElement, Omit<MountCommissionListHydrationOptions, 'signal'>>()
const activeHydrationByContainer = new WeakMap<HTMLElement, ActiveContainerHydration>()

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
 * Defense-in-depth structural and referential integrity check before `hydrateRoot` touches SSR DOM.
 */
function isHydrationSafeHomeDisplayCatalog(
  value: unknown,
  expectedVersion: string,
): value is HomeDisplayCatalog {
  if (!isValidHomeDisplayCatalog(value, expectedVersion))
    return false

  const seenPublicIds = new Set<string>()
  for (const commission of value.commissions) {
    if (!isRecord(commission))
      return false
    if (
      typeof commission.publicId !== 'string'
      || commission.publicId.length === 0
      || seenPublicIds.has(commission.publicId)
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
    seenPublicIds.add(commission.publicId)
  }

  const allSections = [
    ...value.projection.activeCharacterSections,
    ...value.projection.archivedCharacterSections,
    ...value.projection.timelineSections,
  ]
  for (const section of allSections) {
    for (const publicId of section.commissionPublicIds) {
      if (!seenPublicIds.has(publicId))
        return false
    }
  }

  for (const mode of ['character', 'timeline'] as const) {
    const priority = value.projection.imagePriority[mode]
    if (priority.priorityPublicId !== null && !seenPublicIds.has(priority.priorityPublicId))
      return false
    if (priority.eagerPublicId !== null && !seenPublicIds.has(priority.eagerPublicId))
      return false
  }

  return true
}

function resolvePublicIdFromEntry(entry: HTMLElement): string | null {
  const direct = entry.dataset.commissionPublicId?.trim()
  if (direct)
    return direct

  const searchKey = entry.dataset.commissionSearchKey?.trim()
  if (!searchKey)
    return null

  const separatorIndex = searchKey.indexOf('::')
  if (separatorIndex < 0)
    return null

  const extracted = searchKey.slice(separatorIndex + 2).trim()
  return extracted || null
}

/**
 * Snapshots live DOM mutations applied by pre-paint scripts and vanilla listeners right before
 * `hydrateRoot` so the initial React hydration pass matches the live DOM with zero mismatches.
 */
export function snapshotPreHydrationDomState(
  container: HTMLElement,
  doc: Document = container.ownerDocument ?? document,
): PreHydrationDomSnapshot {
  const rawLocale = container.dataset.initialLocale ?? doc.documentElement.lang
  const initialLocale = normalizeHomeLocale(rawLocale)

  const rawViewMode = container.dataset.initialViewMode
  let initialViewMode: ListingViewMode
  if (rawViewMode === 'timeline' || rawViewMode === 'character') {
    initialViewMode = rawViewMode
  }
  else {
    initialViewMode = container.querySelector('[data-commission-view-panel="timeline"]')
      ? 'timeline'
      : 'character'
  }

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
  return activeHydrationByContainer.get(resolved)?.publicIds ?? null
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

  const abortController = new AbortController()
  let disposed = false
  let imageFadeInDisposed = false
  let root: Root | null = null

  const isAborted = () => disposed || Boolean(externalSignal?.aborted)

  const onExternalAbort = () => {
    abortController.abort()
  }
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true })

  const detachExternalAbort = () => {
    externalSignal?.removeEventListener('abort', onExternalAbort)
  }

  const dispose = () => {
    if (disposed)
      return
    disposed = true
    detachExternalAbort()
    abortController.abort()
    activeHydrationByContainer.delete(container)
    if (root) {
      root.unmount()
      root = null
      if (container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR) === 'true') {
        container.removeAttribute(COMMISSION_LIST_HYDRATED_ATTR)
      }
    }
  }

  syncStoreListHydrationStatus(store, 'loading')

  let rawCatalog: unknown
  try {
    if (isAborted()) {
      detachExternalAbort()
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
    if (isAborted()) {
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
    return {
      hydrated: false,
      reason: 'aborted',
      catalogVersion,
      dispose,
    }
  }

  // Strict version lock & referential integrity: NEVER hydrate v1 HTML with a v2 or corrupted catalog.
  if (!isHydrationSafeHomeDisplayCatalog(rawCatalog, catalogVersion)) {
    detachExternalAbort()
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
  const snapshot = snapshotPreHydrationDomState(container, doc)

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

  // Defer ready state and vanilla listener handoff until React's post-commit useLayoutEffect has
  // attached its own archived-request listeners, eliminating any pre/post-hydration event gap.
  const handleHydrationCommitted = () => {
    if (isAborted() || !container.isConnected)
      return

    if (!imageFadeInDisposed) {
      imageFadeInDisposed = true
      disposeImageFadeIn?.()
    }
    container.setAttribute(COMMISSION_LIST_HYDRATED_ATTR, 'true')
    syncStoreListHydrationStatus(store, 'ready')
    activeHydrationByContainer.set(container, { handle, publicIds })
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

  const active = activeHydrationByContainer.get(container)
  if (active?.handle.hydrated && container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR) === 'true') {
    return active.handle
  }

  const previous = lastMountOptionsByContainer.get(container)
  return mountCommissionListHydration({
    ...previous,
    ...options,
    container,
  })
}
