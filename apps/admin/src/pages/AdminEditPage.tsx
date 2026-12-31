import type {
  AdminBootstrapData,
  AdminCommissionSearchRow,
  CharacterRow,
  CreatorAliasRow,
} from '@commission-index/domain'
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { normalizeAdminPath } from '../app/sections'
import { AdminBootstrapStatus } from '../components/AdminBootstrapStatus'
import { CommissionManager } from '../components/edit/CommissionManager'
import { FloatingNotice } from '../components/FloatingNotice'
import { useBootstrapFreshness } from '../hooks/useBootstrapFreshness'
import { fetchAdminJsonWithRetry, readCachedAdminJson } from '../lib/adminApi'
import { subscribeToDataUpdates } from '../lib/dataUpdateSignal'
import { getWindowScrollTop } from '../lib/navigation'
import { extractOpeningPlateCommissionIds } from '../lib/openingPlate'
import { claimReloadRestore, isReloadRestoreAvailable } from '../lib/reloadRestoreClaim'
import { safeStorageSet } from '../lib/storageHelper'

const scrollStorageKey = 'admin-dashboard-scroll'
const scrollExpiryMs = 10 * 60 * 1000
const scrollPersistThrottleMs = 200
const bootstrapCacheKey = '/api/admin/bootstrap'
const emptyCharacters: CharacterRow[] = []
const emptySearchRows: AdminCommissionSearchRow[] = []
const emptyCreatorAliases: CreatorAliasRow[] = []

interface EditState {
  errorMessage: string | null
  isLoading: boolean
  payload: AdminBootstrapData | null
}

interface StoredScrollState {
  timestamp: number
  top: number
  anchor?: { id: number, offset: number, type: 'character' | 'commission' }
}

type EditAction
  = | { type: 'loading' }
    | { payload: AdminBootstrapData, type: 'loaded' }
    | { message: string, type: 'failed' }

function createInitialEditState(): EditState {
  const payload = readCachedAdminJson<AdminBootstrapData>(bootstrapCacheKey)

  return {
    errorMessage: null,
    isLoading: payload === null,
    payload,
  }
}

function isReloadOfCurrentRoute() {
  if (typeof performance === 'undefined') {
    return false
  }

  const navigationEntry = performance.getEntriesByType('navigation')[0]
  if (!(navigationEntry instanceof PerformanceNavigationTiming) || navigationEntry.type !== 'reload') {
    return false
  }
  // A reload on another route followed by an SPA visit here must not restore Edit's stored anchor.
  try {
    return normalizeAdminPath(new URL(navigationEntry.name).pathname) === normalizeAdminPath(window.location.pathname)
  }
  catch {
    return false
  }
}

function readStoredScrollState(): StoredScrollState | null {
  if (!isReloadRestoreAvailable() || !isReloadOfCurrentRoute()) {
    return null
  }

  try {
    const raw = window.sessionStorage.getItem(scrollStorageKey)
    if (!raw) {
      return null
    }

    const parsed = JSON.parse(raw) as Partial<StoredScrollState>
    const timestamp = Number(parsed.timestamp)
    const top = Number(parsed.top)
    if (!Number.isFinite(timestamp) || !Number.isFinite(top)) {
      return null
    }

    if (Date.now() - timestamp > scrollExpiryMs) {
      return null
    }

    const anchor = parsed.anchor
    return {
      anchor: anchor && Number.isInteger(anchor.id) && anchor.id > 0 && Number.isFinite(anchor.offset)
        && (anchor.type === 'character' || anchor.type === 'commission')
        ? anchor as StoredScrollState['anchor']
        : undefined,
      timestamp,
      top: Math.max(0, top),
    }
  }
  catch {
    return null
  }
}

function findFirstVisibleElement(root: ParentNode, selector: string) {
  const viewportHeight = window.innerHeight
  for (const element of root.querySelectorAll<HTMLElement>(selector)) {
    const rect = element.getBoundingClientRect()
    if (rect.height > 0 && rect.bottom > 0 && rect.top < viewportHeight) {
      return { element, rect }
    }
  }
  return null
}

function writeStoredScrollTop(onQuotaExceeded?: () => void) {
  let firstVisibleCharacter: { element: HTMLElement, rect: DOMRect } | null = null
  let anchor: { element: HTMLElement, rect: DOMRect } | null = null
  const sections = document.querySelectorAll<HTMLElement>('[data-character-id]')

  if (sections.length > 0) {
    const viewportHeight = window.innerHeight
    for (const section of sections) {
      const rect = section.getBoundingClientRect()
      if (rect.height <= 0 || rect.bottom <= 0) {
        continue
      }
      if (rect.top >= viewportHeight) {
        break
      }
      if (!firstVisibleCharacter) {
        firstVisibleCharacter = { element: section, rect }
      }
      const visibleCommission = findFirstVisibleElement(section, '[data-commission-id]')
      if (visibleCommission) {
        anchor = visibleCommission
        break
      }
    }
  }

  if (!anchor) {
    anchor = (sections.length === 0
      ? findFirstVisibleElement(document, '[data-commission-id]')
      : null)
    ?? firstVisibleCharacter
  }

  const state: StoredScrollState = {
    anchor: anchor
      ? {
          id: Number(anchor.element.dataset.characterId ?? anchor.element.dataset.commissionId),
          offset: anchor.rect.top,
          type: anchor.element.dataset.characterId ? 'character' : 'commission',
        }
      : undefined,
    timestamp: Date.now(),
    top: getWindowScrollTop(),
  }
  safeStorageSet(window.sessionStorage, scrollStorageKey, JSON.stringify(state), onQuotaExceeded)
}

function editReducer(state: EditState, action: EditAction): EditState {
  switch (action.type) {
    case 'loading':
      return {
        ...state,
        errorMessage: null,
        isLoading: true,
      }
    case 'loaded':
      return {
        errorMessage: null,
        isLoading: false,
        payload: action.payload,
      }
    case 'failed':
      return {
        ...state,
        errorMessage: action.message,
        isLoading: false,
      }
  }
}

export function AdminEditPage({ onReady }: { onReady?: () => void }) {
  const [state, dispatch] = useReducer(editReducer, undefined, createInitialEditState)
  const [reloadToken, setReloadToken] = useState(0)
  const [pendingScrollState] = useState<StoredScrollState | null>(() => readStoredScrollState())
  useEffect(() => {
    claimReloadRestore()
  }, [])
  const [hasRestoredScroll, setHasRestoredScroll] = useState(false)
  const cancelledScrollRestoreRef = useRef(false)
  const [isCharacterDataStale, setIsCharacterDataStale] = useState(false)

  const triggerReload = useCallback(() => {
    setReloadToken(token => token + 1)
  }, [])

  const {
    beginEffectRequest,
    ensureFreshBootstrap,
    isCurrentVersion,
    markFailed,
    markFresh,
    scheduleReload: scheduleBootstrapReload,
  } = useBootstrapFreshness(triggerReload)

  const refreshData = useCallback(() => {
    void scheduleBootstrapReload()
  }, [scheduleBootstrapReload])

  const handleExternalDataUpdate = useCallback(() => {
    setIsCharacterDataStale(true)
    void scheduleBootstrapReload()
  }, [scheduleBootstrapReload])

  const [storageQuotaNotice, setStorageQuotaNotice] = useState(false)
  const handleStorageQuotaExceeded = useCallback(() => setStorageQuotaNotice(true), [])

  useEffect(() => {
    if (state.payload) {
      onReady?.()
    }
  }, [onReady, state.payload])

  useEffect(() => {
    if (!pendingScrollState || hasRestoredScroll) {
      return
    }
    const cancel = () => {
      cancelledScrollRestoreRef.current = true
      setHasRestoredScroll(true)
    }
    window.addEventListener('wheel', cancel, { passive: true })
    window.addEventListener('touchstart', cancel, { passive: true })
    window.addEventListener('pointerdown', cancel, { passive: true })
    window.addEventListener('keydown', cancel)
    return () => {
      window.removeEventListener('wheel', cancel)
      window.removeEventListener('touchstart', cancel)
      window.removeEventListener('pointerdown', cancel)
      window.removeEventListener('keydown', cancel)
    }
  }, [hasRestoredScroll, pendingScrollState])

  useEffect(() => subscribeToDataUpdates(handleExternalDataUpdate), [handleExternalDataUpdate])

  useEffect(() => {
    const controller = new AbortController()
    let isDisposed = false
    const version = beginEffectRequest()

    dispatch({ type: 'loading' })

    void fetchAdminJsonWithRetry<AdminBootstrapData>(bootstrapCacheKey, {
      signal: controller.signal,
      preferPreloaded: reloadToken === 0,
    })
      .then((payload) => {
        if (isDisposed || !isCurrentVersion(version)) {
          return
        }

        dispatch({
          payload,
          type: 'loaded',
        })
        setIsCharacterDataStale(false)
        markFresh(version, payload)
      })
      .catch((error) => {
        if (isDisposed || !isCurrentVersion(version)) {
          return
        }

        if (error instanceof DOMException && error.name === 'AbortError') {
          return
        }

        dispatch({
          message: error instanceof Error
            ? error.message
            : 'Failed to load admin data.',
          type: 'failed',
        })
        setIsCharacterDataStale(true)
        markFailed(version)
      })

    return () => {
      isDisposed = true
      controller.abort()
    }
  }, [
    beginEffectRequest,
    isCurrentVersion,
    markFailed,
    markFresh,
    reloadToken,
  ])

  useEffect(() => {
    if (pendingScrollState && !hasRestoredScroll) {
      return
    }

    let timeoutId: number | null = null
    let savedBeforeUnload = false

    const persistNow = () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId)
        timeoutId = null
      }
      writeStoredScrollTop(handleStorageQuotaExceeded)
    }

    const schedulePersist = () => {
      if (timeoutId !== null) {
        return
      }

      timeoutId = window.setTimeout(() => {
        timeoutId = null
        writeStoredScrollTop(handleStorageQuotaExceeded)
      }, scrollPersistThrottleMs)
    }

    const persistBeforeUnload = () => {
      persistNow()
      savedBeforeUnload = true
    }
    const persistOnPageHide = () => {
      // pagehide 阶段字体可能已卸载，不能用临时几何覆盖 beforeunload 的稳定快照。
      if (!savedBeforeUnload)
        persistNow()
    }
    const resetNavigationSave = () => {
      savedBeforeUnload = false
    }

    window.addEventListener('scroll', schedulePersist, { passive: true })
    window.addEventListener('pagehide', persistOnPageHide)
    window.addEventListener('beforeunload', persistBeforeUnload)
    window.addEventListener('pageshow', resetNavigationSave)

    return () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId)
      }

      window.removeEventListener('scroll', schedulePersist)
      window.removeEventListener('pagehide', persistOnPageHide)
      window.removeEventListener('beforeunload', persistBeforeUnload)
      window.removeEventListener('pageshow', resetNavigationSave)
    }
  }, [handleStorageQuotaExceeded, hasRestoredScroll, pendingScrollState])

  useEffect(() => {
    if (!pendingScrollState || hasRestoredScroll || !state.payload) {
      return
    }

    const restore = () => {
      if (cancelledScrollRestoreRef.current) {
        return
      }
      const { anchor } = pendingScrollState
      const target = anchor
        ? document.querySelector<HTMLElement>(anchor.type === 'character'
            ? `[data-character-id="${anchor.id}"]`
            : `[data-commission-id="${anchor.id}"]`)
        : null
      if (target && anchor) {
        window.scrollTo({
          behavior: 'auto',
          top: getWindowScrollTop() + target.getBoundingClientRect().top - anchor.offset,
        })
      }
      else {
        window.scrollTo({ behavior: 'auto', top: pendingScrollState.top })
      }
      setHasRestoredScroll(true)
    }

    let disposed = false
    let frameId = 0
    // 等待有限的入场动画结束，避免把动画位移保存为内容坐标。
    const animations = document.getAnimations?.().filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity) ?? []
    void Promise.all(animations.map(animation => animation.finished.catch(() => {}))).then(() => {
      if (!disposed && !cancelledScrollRestoreRef.current) {
        frameId = window.requestAnimationFrame(restore)
      }
    })
    return () => {
      disposed = true
      window.cancelAnimationFrame(frameId)
    }
  }, [
    hasRestoredScroll,
    pendingScrollState,
    state.payload,
  ])

  const openingPlateCommissionIds = useMemo(
    () => extractOpeningPlateCommissionIds(state.payload?.homeOpeningPlate),
    [state.payload?.homeOpeningPlate],
  )

  return (
    <>
      <AdminBootstrapStatus
        errorMessage={state.errorMessage}
        isLoading={state.isLoading}
        hasPayload={state.payload !== null}
        onRetry={refreshData}
      />
      {storageQuotaNotice && (
        <FloatingNotice tone="warning" onDismiss={() => setStorageQuotaNotice(false)}>
          Browser storage is full. Scroll position will not persist across reloads.
        </FloatingNotice>
      )}
      <CommissionManager
        bootstrapState={state.payload !== null
          ? 'ready'
          : state.isLoading ? 'loading' : 'unavailable'}
        characters={state.payload?.characters ?? emptyCharacters}
        commissionSearchRows={state.payload?.commissionSearchRows ?? emptySearchRows}
        creatorAliases={state.payload?.creatorAliases ?? emptyCreatorAliases}
        ensureFreshBootstrap={ensureFreshBootstrap}
        isCharacterDataStale={isCharacterDataStale}
        isRefreshing={state.isLoading && state.payload !== null}
        onRefresh={refreshData}
        openingPlateCommissionIds={openingPlateCommissionIds}
      />
    </>
  )
}
