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
  COMMISSION_LIST_HYDRATED_ATTR,
  COMMISSION_LIST_ROOT_SELECTOR,
  getHomeDisplayCatalogPath,
  HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
  isValidHomeDisplayCatalog,
  toStoreViewMode,
} from './listingContracts'

export { COMMISSION_LIST_HYDRATED_ATTR, COMMISSION_LIST_ROOT_SELECTOR }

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
  /** Vanilla `mountImageFadeIn()` disposer, invoked synchronously on React takeover. */
  readonly disposeImageFadeIn?: (() => void) | null
  /** Optional pre-fetched catalog (bypasses network fetch; still checked against exact version lock). */
  readonly catalog?: HomeDisplayCatalog | null
  readonly fetchImpl?: typeof fetch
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
    | 'aborted'

export interface CommissionListHydrationHandle {
  readonly hydrated: boolean
  readonly reason: CommissionListHydrationReason
  readonly catalogVersion: string | null
  readonly dispose: () => void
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

export async function mountCommissionListHydration({
  container: explicitContainer,
  win = window,
  doc = document,
  store = homeUiStore,
  disposeImageFadeIn,
  catalog: providedCatalog,
  fetchImpl = win.fetch?.bind(win) ?? globalThis.fetch,
  trackInterestEvent,
  onClearSearchFilter,
  onArchivedVisibilityChange,
  onRecoverableError,
}: MountCommissionListHydrationOptions = {}): Promise<CommissionListHydrationHandle> {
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
  const rawSchemaVersion = container.dataset.catalogSchemaVersion?.trim() ?? ''
  const parsedSchemaVersion = Number(rawSchemaVersion)

  if (!catalogVersion || parsedSchemaVersion !== HOME_DISPLAY_CATALOG_SCHEMA_VERSION) {
    container.setAttribute(COMMISSION_LIST_HYDRATED_ATTR, 'failed')
    return {
      hydrated: false,
      reason: 'missing-version',
      catalogVersion: catalogVersion || null,
      dispose: () => {},
    }
  }

  const abortController = new AbortController()
  let disposed = false
  let root: Root | null = null

  const dispose = () => {
    if (disposed)
      return
    disposed = true
    abortController.abort()
    if (root) {
      root.unmount()
      root = null
    }
    if (container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR) === 'true') {
      container.removeAttribute(COMMISSION_LIST_HYDRATED_ATTR)
    }
  }

  let rawCatalog: unknown
  try {
    rawCatalog = providedCatalog ?? await fetchExactCatalog(catalogVersion, fetchImpl, abortController.signal)
  }
  catch {
    if (disposed) {
      return {
        hydrated: false,
        reason: 'aborted',
        catalogVersion,
        dispose,
      }
    }
    // Leave SSR HTML untouched and keep vanilla imageFadeIn active; static <a href> navigation still works.
    container.setAttribute(COMMISSION_LIST_HYDRATED_ATTR, 'failed')
    return {
      hydrated: false,
      reason: 'catalog-fetch-failed',
      catalogVersion,
      dispose,
    }
  }

  if (disposed || !container.isConnected) {
    return {
      hydrated: false,
      reason: 'aborted',
      catalogVersion,
      dispose,
    }
  }

  // Strict version lock: NEVER hydrate v1 HTML with a v2 catalog or incompatible schema.
  if (!isValidHomeDisplayCatalog(rawCatalog, catalogVersion)) {
    container.setAttribute(COMMISSION_LIST_HYDRATED_ATTR, 'failed')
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

  // Hand off image reveal ownership from vanilla capture listeners to React right on takeover.
  disposeImageFadeIn?.()

  const handleRecoverableError = (error: unknown, errorInfo: { componentStack?: string }) => {
    console.error('[listing] React recoverable hydration error', error, errorInfo)
    onRecoverableError?.(error, errorInfo)
  }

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
    }),
    {
      onRecoverableError: handleRecoverableError,
    },
  )

  container.setAttribute(COMMISSION_LIST_HYDRATED_ATTR, 'true')

  return {
    hydrated: true,
    reason: 'hydrated',
    catalogVersion,
    dispose,
  }
}
