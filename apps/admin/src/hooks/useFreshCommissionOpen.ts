import type { AdminBootstrapData, AdminCommissionSearchRow } from '@commission-index/domain'
import { useCallback, useEffect, useRef, useState } from 'react'

interface OpenFreshCommissionOptions<TTarget> {
  target: TTarget
  commissionId: number
  forceRefresh?: boolean
  isRefreshing?: boolean
  ensureFreshBootstrap?: (force?: boolean) => Promise<AdminBootstrapData | null> | null
  getLatestFreshBootstrap?: () => AdminBootstrapData | null
  waitForChunk?: {
    isLoaded: () => boolean
    load: () => Promise<unknown>
    onError: (target: TTarget, error: unknown) => void
  }
  onBeforeAsyncWait?: () => void
  onStartBootstrapWait?: () => void
  onReady: (target: TTarget, freshRow: AdminCommissionSearchRow | null) => void
  onMissing: (target: TTarget) => void
  onRefreshFailed: (target: TTarget) => void
}

/**
 * Shared monotonic-sequence coordinator for opening a commission editor against fresh bootstrap data.
 * Prevents stale snapshots, rapid A -> B -> A races, and post-unmount state updates across Overview and Edit.
 */
export function useFreshCommissionOpen() {
  const [pendingCommissionId, setPendingCommissionId] = useState<number | null>(null)
  const pendingCommissionIdRef = useRef<number | null>(null)
  const openRequestSeqRef = useRef(0)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      openRequestSeqRef.current += 1
      pendingCommissionIdRef.current = null
    }
  }, [])

  const clearPendingState = useCallback(() => {
    pendingCommissionIdRef.current = null
    setPendingCommissionId(null)
  }, [])

  const cancelPendingOpen = useCallback(() => {
    openRequestSeqRef.current += 1
    clearPendingState()
  }, [clearPendingState])

  const openFreshCommission = useCallback(<TTarget>(options: OpenFreshCommissionOptions<TTarget>) => {
    const run = (target: TTarget, commissionId: number, force: boolean) => {
      const refreshPromise = options.ensureFreshBootstrap?.(force) ?? null

      if (!refreshPromise && !options.isRefreshing && !force) {
        const latestBootstrap = options.getLatestFreshBootstrap?.() ?? null
        const freshRow = latestBootstrap
          ? latestBootstrap.commissionSearchRows.find(row => row.id === commissionId) ?? null
          : null

        if (latestBootstrap && !freshRow) {
          cancelPendingOpen()
          options.onMissing(target)
          return
        }

        if (options.waitForChunk && !options.waitForChunk.isLoaded()) {
          options.onBeforeAsyncWait?.()
          const seq = openRequestSeqRef.current + 1
          openRequestSeqRef.current = seq
          pendingCommissionIdRef.current = commissionId
          setPendingCommissionId(commissionId)

          void options.waitForChunk.load().then(
            () => {
              if (!mountedRef.current || openRequestSeqRef.current !== seq) {
                return
              }
              // Re-check bootstrap freshness in case a data update arrived while the chunk was downloading.
              run(target, commissionId, false)
            },
            (error: unknown) => {
              if (!mountedRef.current || openRequestSeqRef.current !== seq) {
                return
              }
              clearPendingState()
              options.waitForChunk?.onError(target, error)
            },
          )
          return
        }

        cancelPendingOpen()
        options.onReady(target, freshRow)
        return
      }

      if (!refreshPromise) {
        cancelPendingOpen()
        options.onRefreshFailed(target)
        return
      }

      options.onBeforeAsyncWait?.()
      const seq = openRequestSeqRef.current + 1
      openRequestSeqRef.current = seq
      pendingCommissionIdRef.current = commissionId
      setPendingCommissionId(commissionId)
      options.onStartBootstrapWait?.()

      void refreshPromise.then((freshBootstrap) => {
        if (!mountedRef.current || openRequestSeqRef.current !== seq) {
          return
        }

        if (!freshBootstrap) {
          clearPendingState()
          options.onRefreshFailed(target)
          return
        }

        const freshRow = freshBootstrap.commissionSearchRows.find(row => row.id === commissionId) ?? null
        if (!freshRow) {
          clearPendingState()
          options.onMissing(target)
          return
        }

        if (options.waitForChunk && !options.waitForChunk.isLoaded()) {
          run(target, commissionId, false)
          return
        }

        clearPendingState()
        options.onReady(target, freshRow)
      })
    }

    run(options.target, options.commissionId, options.forceRefresh ?? false)
  }, [cancelPendingOpen, clearPendingState])

  return {
    cancelPendingOpen,
    openFreshCommission,
    pendingCommissionId,
    pendingCommissionIdRef,
  }
}
