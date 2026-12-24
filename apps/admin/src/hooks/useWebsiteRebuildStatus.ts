import { useSyncExternalStore } from 'react'
import { isPendingRebuild, subscribeToPendingRebuild } from '../lib/pendingRebuildSignal'
import {
  getServerWebsiteRebuildState,
  getWebsiteRebuildState,
  subscribeToWebsiteRebuild,
} from '../lib/websiteRebuild'

export function useWebsiteRebuildStatus() {
  const hasPending = useSyncExternalStore(subscribeToPendingRebuild, isPendingRebuild, () => false)
  const rebuild = useSyncExternalStore(
    subscribeToWebsiteRebuild,
    getWebsiteRebuildState,
    getServerWebsiteRebuildState,
  )
  // A save during or after confirmation leaves newer changes unpublished; the older success no longer applies.
  const isSupersededSuccess = rebuild.status === 'success' && hasPending
  const status = isSupersededSuccess
    ? 'idle'
    : rebuild.status
  const message = isSupersededSuccess
    ? null
    : rebuild.message

  return {
    hasPending,
    isDispatching: status === 'pending',
    message,
    status,
  }
}
