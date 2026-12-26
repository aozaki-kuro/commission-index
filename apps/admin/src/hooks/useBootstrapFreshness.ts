import type { AdminBootstrapData } from '@commission-index/domain'
import { useCallback, useEffect, useRef } from 'react'

interface DeferredBootstrap {
  promise: Promise<AdminBootstrapData | null>
  resolve: (value: AdminBootstrapData | null) => void
}

function createDeferredBootstrap(): DeferredBootstrap {
  let resolve!: (value: AdminBootstrapData | null) => void
  const promise = new Promise<AdminBootstrapData | null>((nextResolve) => {
    resolve = nextResolve
  })
  return { promise, resolve }
}

/**
 * Tracks whether the latest `/api/admin/bootstrap` payload is fresh or in flight,
 * coalescing `ensureFreshBootstrap` callers onto the latest scheduled reload so
 * pre-commit resolves/rejects from superseded fetches cannot leak stale snapshots.
 */
export function useBootstrapFreshness(triggerReload: () => void) {
  const inFlightRef = useRef<DeferredBootstrap | null>(null)
  const isStaleRef = useRef(true)
  const requestVersionRef = useRef(0)
  const settledFreshVersionRef = useRef(-1)
  const latestFreshBootstrapRef = useRef<AdminBootstrapData | null>(null)

  const ensureInFlight = useCallback(() => {
    if (!inFlightRef.current) {
      inFlightRef.current = createDeferredBootstrap()
    }
    return inFlightRef.current
  }, [])

  const settleInFlight = useCallback((value: AdminBootstrapData | null) => {
    const pending = inFlightRef.current
    if (!pending) {
      return
    }
    inFlightRef.current = null
    pending.resolve(value)
  }, [])

  useEffect(() => {
    return () => {
      settleInFlight(null)
    }
  }, [settleInFlight])

  const beginEffectRequest = useCallback(() => {
    const version = requestVersionRef.current
    ensureInFlight()
    return version
  }, [ensureInFlight])

  const isCurrentVersion = useCallback((version: number) => {
    return requestVersionRef.current === version
  }, [])

  const markFresh = useCallback((version: number, bootstrap: AdminBootstrapData) => {
    if (requestVersionRef.current !== version) {
      return false
    }
    isStaleRef.current = false
    settledFreshVersionRef.current = version
    latestFreshBootstrapRef.current = bootstrap
    settleInFlight(bootstrap)
    return true
  }, [settleInFlight])

  const markFailed = useCallback((version: number) => {
    if (requestVersionRef.current !== version) {
      return false
    }
    // Keep bootstrap fresh if it already arrived via onPartial for this version (e.g. another overview feed failed).
    if (settledFreshVersionRef.current === version) {
      return false
    }
    isStaleRef.current = true
    settleInFlight(null)
    return true
  }, [settleInFlight])

  const scheduleReload = useCallback(() => {
    requestVersionRef.current += 1
    isStaleRef.current = true
    const pending = ensureInFlight()
    triggerReload()
    return pending.promise
  }, [ensureInFlight, triggerReload])

  const ensureFreshBootstrap = useCallback((force = false): Promise<AdminBootstrapData | null> | null => {
    if (inFlightRef.current) {
      return inFlightRef.current.promise
    }
    if (force || isStaleRef.current) {
      return scheduleReload()
    }
    return null
  }, [scheduleReload])

  const getLatestFreshBootstrap = useCallback((): AdminBootstrapData | null => {
    if (isStaleRef.current || inFlightRef.current) {
      return null
    }
    return latestFreshBootstrapRef.current
  }, [])

  return {
    beginEffectRequest,
    ensureFreshBootstrap,
    getLatestFreshBootstrap,
    isCurrentVersion,
    markFailed,
    markFresh,
    scheduleReload,
  }
}
