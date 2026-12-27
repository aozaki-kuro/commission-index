import type { BuildInfo } from '@commission-index/domain'
import { triggerRebuildDeploy } from './adminApi'
import { fetchLiveBuildInfo, getLiveBuildInfo, isBuildConfirmed } from './liveBuildInfo'
import { clearPendingRebuild, getPendingRebuildRevision } from './pendingRebuildSignal'

interface RebuildState {
  status: 'idle' | 'pending' | 'success' | 'error' | 'unconfirmed'
  message: string | null
}

const idleState: RebuildState = { status: 'idle', message: null }
// The rebuild workflow runs checkout + setup + validate (lint/typecheck/test) + the one-time
// snapshot export + astro check + wrangler build + deploy, then Cloudflare propagates the new
// deployment; a cold run is several minutes. Allow ~10 min before reporting the workflow as
// unconfirmed. Backoff ramps to a 10 s cap so a slow build is not polled too aggressively.
export const websiteRebuildPollTimeoutMs = 600000
const firstPollDelayMs = 5000
const maxPollDelayMs = 10000
const baselineRequestTimeoutMs = 3000
const listeners = new Set<() => void>()
let state = idleState
let inFlight: Promise<void> | null = null
let successTimer: ReturnType<typeof setTimeout> | null = null

// Without a per-request bound, one hung poll keeps `inFlight` set forever and locks every rebuild button.
// Uses setTimeout rather than AbortSignal.timeout so it follows fake timers in tests, and always clears on settle.
const pollRequestTimeoutMs = 10000
async function fetchLiveBuildInfoWithTimeout() {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('Build info request timed out')), pollRequestTimeoutMs)
  try {
    return await fetchLiveBuildInfo(controller.signal)
  }
  finally {
    clearTimeout(timer)
  }
}

function publishState(next: RebuildState) {
  if (successTimer !== null) {
    clearTimeout(successTimer)
    successTimer = null
  }
  state = next
  for (const listener of listeners)
    listener()
  if (next.status === 'success')
    successTimer = setTimeout(publishState, 4000, idleState)
}

export function getWebsiteRebuildState() {
  return state
}

export function getServerWebsiteRebuildState() {
  return idleState
}

export function subscribeToWebsiteRebuild(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function dismissWebsiteRebuildNotice() {
  if (state.status !== 'pending')
    publishState(idleState)
}

export function queueWebsiteRebuild(): Promise<void> {
  if (inFlight)
    return inFlight

  // 首页与浮动入口共享在途请求；新保存的修改不属于本次请求快照。
  const revision = getPendingRebuildRevision()
  // Snapshot the live build in parallel with dispatch so a recent pre-dispatch export within the
  // 30 s clock-skew window cannot false-confirm, without delaying or failing the dispatch.
  const cachedBaseline = getLiveBuildInfo()
  let baseline: BuildInfo | null = cachedBaseline
  let baselineFrozen = false
  const baselineController = new AbortController()
  const baselineTimer = setTimeout(() => {
    baselineFrozen = true
    baselineController.abort(new Error('Baseline build info request timed out'))
  }, baselineRequestTimeoutMs)
  const stopBaselineRead = () => {
    baselineFrozen = true
    clearTimeout(baselineTimer)
    baselineController.abort()
  }
  void fetchLiveBuildInfo(baselineController.signal)
    .then((info) => {
      if (!baselineFrozen)
        baseline = info
    })
    .catch(() => {})
    .finally(() => {
      clearTimeout(baselineTimer)
    })

  const request = triggerRebuildDeploy()
    .then(async (dispatch) => {
      const deadline = Date.now() + websiteRebuildPollTimeoutMs
      let lastPollError: unknown
      // Wait before the first poll: GitHub Actions cannot finish in 0 ms, so skipping t=0 avoids
      // a wasted fetch immediately after dispatch.
      let delay = firstPollDelayMs
      while (true) {
        const remaining = deadline - Date.now()
        if (remaining <= 0)
          break
        await new Promise(resolve => setTimeout(resolve, Math.min(delay, remaining)))
        if (Date.now() >= deadline)
          break
        if (!baselineFrozen)
          stopBaselineRead()
        try {
          const info = await fetchLiveBuildInfoWithTimeout()
          const confirmed = isBuildConfirmed(info, dispatch.dispatchedAt, baseline)
            && (!cachedBaseline || cachedBaseline === baseline || isBuildConfirmed(info, dispatch.dispatchedAt, cachedBaseline))
          if (confirmed) {
            clearPendingRebuild(revision)
            publishState({ status: 'success', message: 'Website updated and confirmed live.' })
            return
          }
        }
        catch (error) {
          lastPollError = error
        }
        delay = Math.min(delay * 2, maxPollDelayMs)
      }
      const detail = lastPollError instanceof Error
        ? ` Last check failed: ${lastPollError.message}`
        : ''
      publishState({ status: 'unconfirmed', message: `Website update not confirmed. Check the workflow.${detail}` })
    })
    .catch((error) => {
      publishState({
        status: 'error',
        message: error instanceof Error
          ? error.message
          : 'Could not queue the rebuild. Try again.',
      })
    })
    .finally(() => {
      stopBaselineRead()
      inFlight = null
    })
  inFlight = request
  publishState({ status: 'pending', message: null })
  return request
}
