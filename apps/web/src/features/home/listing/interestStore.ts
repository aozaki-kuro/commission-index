import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import { trackRybbitEvent } from '@lib/analytics/track'
import { createContext, use, useSyncExternalStore } from 'react'

export const UNPUBLISHED_INTEREST_STORAGE_PREFIX = 'commission-index:unpublished-interest:'

export interface UnpublishedInterestTrackProperties {
  readonly commission: string
}

export interface CreateUnpublishedInterestStoreOptions {
  /** Keys already rendered as recorded in the live DOM before hydration (for zero-mismatch hydration). */
  initialDomRecordedKeys?: ReadonlySet<string>
  /** Keys clicked before hydration (via `data-pending-interest="true"`) to adopt post-hydration. */
  initialPendingClickKeys?: ReadonlySet<string>
  /**
   * Keys verified as genuinely NEW pre-hydration votes by `HomePage.astro` (via
   * `window.__homePendingInterestMemory`), which should be tracked once even if `HomePage.astro`
   * already wrote `'1'` to `localStorage` on click.
   */
  initialMemoryPendingKeys?: ReadonlySet<string>
  /** Keys whose analytics event was already sent before hydration (prevents double-tracking). */
  initialTrackedKeys?: ReadonlySet<string>
  win?: Window | null
  trackEvent?: (properties: UnpublishedInterestTrackProperties) => void
}

export interface UnpublishedInterestStore {
  isRecorded: (publicId: string) => boolean
  getServerRecorded: (publicId: string) => boolean
  recordInterest: (publicId: string) => boolean
  hydrateFromStorageAndAdoptPending: (unpublishedPublicIds: readonly string[]) => void
  subscribe: (listener: () => void) => () => void
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function getStorageKey(publicId: string): string {
  return `${UNPUBLISHED_INTEREST_STORAGE_PREFIX}${publicId}`
}

function resolveStorage(win: Window | null | undefined): StorageLike {
  if (win) {
    try {
      const storage = win.localStorage
      if (storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function') {
        return storage
      }
    }
    catch {
      // Fall back to per-store memory storage when localStorage is blocked by browser privacy settings.
    }
  }

  const memory = new Map<string, string>()
  return {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => {
      memory.set(key, value)
    },
  }
}

function safeReadRecorded(publicId: string, storage: StorageLike): boolean {
  try {
    return storage.getItem(getStorageKey(publicId)) === '1'
  }
  catch {
    return false
  }
}

function safeWriteRecorded(publicId: string, storage: StorageLike): void {
  try {
    storage.setItem(getStorageKey(publicId), '1')
  }
  catch {
    // Best-effort persistence: in-memory state keeps the button recorded for this page view.
  }
}

function defaultTrackInterestEvent(properties: UnpublishedInterestTrackProperties): void {
  trackRybbitEvent(ANALYTICS_EVENTS.iWantToSeeIt, {
    commission: properties.commission,
  })
}

export function createUnpublishedInterestStore({
  initialDomRecordedKeys,
  initialPendingClickKeys,
  initialMemoryPendingKeys,
  initialTrackedKeys,
  win,
  trackEvent = defaultTrackInterestEvent,
}: CreateUnpublishedInterestStoreOptions = {}): UnpublishedInterestStore {
  const initialRecorded = new Set<string>(initialDomRecordedKeys ?? [])
  const recordedKeys = new Set<string>(initialRecorded)
  const pendingClickKeys = new Set<string>(initialPendingClickKeys ?? [])
  const memoryPendingKeys = new Set<string>(initialMemoryPendingKeys ?? [])
  const trackedKeys = new Set<string>(initialTrackedKeys ?? [])
  const listeners = new Set<() => void>()

  let storage: StorageLike | null = null
  let hydrated = false

  const getStorage = (): StorageLike => {
    if (!storage) {
      const resolvedWindow = win !== undefined
        ? win
        : (typeof window !== 'undefined'
            ? window
            : null)
      storage = resolveStorage(resolvedWindow)
    }
    return storage
  }

  const notify = () => {
    for (const listener of [...listeners]) {
      listener()
    }
  }

  const trackOnce = (publicId: string) => {
    if (trackedKeys.has(publicId))
      return
    trackedKeys.add(publicId)
    trackEvent({ commission: publicId })
  }

  const recordInterest = (publicId: string): boolean => {
    if (!publicId || recordedKeys.has(publicId))
      return false

    const resolvedStorage = getStorage()
    const alreadyPersisted = safeReadRecorded(publicId, resolvedStorage)
    recordedKeys.add(publicId)
    safeWriteRecorded(publicId, resolvedStorage)
    notify()

    if (!alreadyPersisted) {
      trackOnce(publicId)
    }
    return true
  }

  const hydrateFromStorageAndAdoptPending = (unpublishedPublicIds: readonly string[]) => {
    if (hydrated)
      return
    hydrated = true

    const resolvedStorage = getStorage()
    let changed = false

    // 1. Read persisted votes from storage without firing analytics (voted in an earlier session).
    const previouslyPersistedKeys = new Set<string>()
    for (const publicId of unpublishedPublicIds) {
      if (safeReadRecorded(publicId, resolvedStorage)) {
        previouslyPersistedKeys.add(publicId)
        if (!recordedKeys.has(publicId)) {
          recordedKeys.add(publicId)
          changed = true
        }
      }
    }

    // 2. Ensure keys that were already marked recorded on the DOM before hydration are persisted
    //    and tracked once if not already persisted (and not handled via pending sets below).
    for (const publicId of initialRecorded) {
      if (pendingClickKeys.has(publicId) || memoryPendingKeys.has(publicId))
        continue
      if (!previouslyPersistedKeys.has(publicId)) {
        safeWriteRecorded(publicId, resolvedStorage)
        trackOnce(publicId)
      }
    }

    // 3. Adopt genuinely NEW pre-hydration clicks verified via `window.__homePendingInterestMemory`.
    //    HomePage.astro only adds keys here when they were NOT already in `localStorage` or the
    //    memory set prior to the click, so these MUST be tracked once even though HomePage.astro
    //    already persisted `'1'` to `localStorage` immediately on click.
    for (const publicId of memoryPendingKeys) {
      if (!recordedKeys.has(publicId)) {
        recordedKeys.add(publicId)
        changed = true
      }
      safeWriteRecorded(publicId, resolvedStorage)
      trackOnce(publicId)
    }
    memoryPendingKeys.clear()

    // 4. Adopt any remaining `data-pending-interest="true"` clicks (not in memory set).
    //    Skip analytics if `localStorage` already held `'1'` from a prior visit to prevent
    //    duplicate analytics on pre-hydration clicks of already-voted commissions.
    for (const publicId of pendingClickKeys) {
      const wasPersisted = previouslyPersistedKeys.has(publicId)
      if (!recordedKeys.has(publicId)) {
        recordedKeys.add(publicId)
        changed = true
      }
      safeWriteRecorded(publicId, resolvedStorage)
      if (!wasPersisted) {
        trackOnce(publicId)
      }
    }
    pendingClickKeys.clear()

    if (changed) {
      notify()
    }
  }

  return {
    isRecorded: publicId => recordedKeys.has(publicId),
    getServerRecorded: publicId => initialRecorded.has(publicId),
    recordInterest,
    hydrateFromStorageAndAdoptPending,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

const FALLBACK_STORE = createUnpublishedInterestStore({ win: null })

export const UnpublishedInterestContext = createContext<UnpublishedInterestStore>(FALLBACK_STORE)

export function useUnpublishedInterest(publicId: string): {
  recorded: boolean
  record: () => void
} {
  const store = use(UnpublishedInterestContext)
  const recorded = useSyncExternalStore(
    store.subscribe,
    () => store.isRecorded(publicId),
    () => store.getServerRecorded(publicId),
  )

  return {
    recorded,
    record: () => {
      store.recordInterest(publicId)
    },
  }
}
