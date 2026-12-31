// @vitest-environment jsdom
import type { AdminBootstrapData } from '@commission-index/domain'
import { act, createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FloatingNoticeProvider } from '../components/FloatingNotice'
import { resetReloadRestoreClaim } from '../lib/reloadRestoreClaim'
import { clickButton, createDeferred, createDomHarness } from '../test/domHarness'
import { makeBootstrapPayload, makeCharacter } from '../test/fixtures'
import { AdminEditPage } from './AdminEditPage'

const api = vi.hoisted(() => ({
  fetchAdminJsonWithRetry: vi.fn(),
  readCachedAdminJson: vi.fn(),
  dataUpdate: null as null | (() => void),
  ensureFreshBootstrap: null as null | ((force?: boolean) => Promise<AdminBootstrapData | null> | null),
  isCharacterDataStale: false,
  isRefreshing: false,
  onRefresh: null as null | (() => void),
}))

vi.mock('../lib/adminApi', () => api)
vi.mock('../lib/dataUpdateSignal', () => ({
  subscribeToDataUpdates: (listener: typeof api.dataUpdate) => {
    api.dataUpdate = listener
    return () => {}
  },
}))
vi.mock('../components/edit/CommissionManager', () => ({
  CommissionManager: ({ ensureFreshBootstrap, isCharacterDataStale, isRefreshing, onRefresh }: {
    ensureFreshBootstrap?: (force?: boolean) => Promise<AdminBootstrapData | null> | null
    isCharacterDataStale?: boolean
    isRefreshing?: boolean
    onRefresh?: () => void
  }) => {
    api.ensureFreshBootstrap = ensureFreshBootstrap ?? null
    api.isCharacterDataStale = Boolean(isCharacterDataStale)
    api.isRefreshing = Boolean(isRefreshing)
    api.onRefresh = onRefresh ?? null
    return createElement('h2', null, 'Cached dashboard')
  },
}))

const cachedPayload = makeBootstrapPayload()
function payloadWithChar(id: number, name: string) {
  return makeBootstrapPayload({
    characters: [
      makeCharacter(id, { name, sortOrder: 0, commissionCount: 0 }),
    ],
  })
}

function setupReloadNavigation(entryUrl = window.location.href) {
  resetReloadRestoreClaim()
  class ReloadNavigation {
    type = 'reload'
    name = entryUrl
  }
  vi.stubGlobal('PerformanceNavigationTiming', ReloadNavigation)
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
    new ReloadNavigation() as unknown as PerformanceEntry,
  ])
  window.sessionStorage.setItem('admin-dashboard-scroll', JSON.stringify({
    top: 420,
    timestamp: Date.now(),
  }))
}

describe('admin edit page lifecycle and cross-tab signals', () => {
  const dom = createDomHarness()

  beforeEach(() => {
    api.ensureFreshBootstrap = null
    api.isCharacterDataStale = false
    api.isRefreshing = false
    api.onRefresh = null
    api.readCachedAdminJson.mockReset().mockReturnValue(cachedPayload)
    api.fetchAdminJsonWithRetry.mockReset().mockImplementation(async () => ({ ...cachedPayload }))
  })

  afterEach(async () => {
    await dom.unmount()
    vi.clearAllMocks()
    window.sessionStorage.clear()
  })

  const queueFetch = () => {
    const deferred = createDeferred<AdminBootstrapData>()
    api.fetchAdminJsonWithRetry.mockImplementationOnce(() => deferred.promise)
    return deferred
  }

  it('keeps cached content visible after refresh failure and retries successfully', async () => {
    vi.stubGlobal('PerformanceNavigationTiming', class PerformanceNavigationTiming {})
    api.fetchAdminJsonWithRetry.mockRejectedValueOnce(new Error('Network unavailable')).mockResolvedValueOnce(cachedPayload)

    await dom.render(<FloatingNoticeProvider><AdminEditPage /></FloatingNoticeProvider>)
    await vi.waitFor(() => expect(dom.container.textContent).toContain('Refresh failed'))
    expect(dom.container.textContent).toContain('Cached dashboard')

    await clickButton(dom.container, 'Try again')
    await vi.waitFor(() => expect(dom.container.textContent).not.toContain('Refresh failed'))
    expect(api.fetchAdminJsonWithRetry).toHaveBeenCalledTimes(2)
    expect(api.ensureFreshBootstrap?.()).toBeNull()
  })

  it('tracks unified bootstrap staleness across failed cross-tab refreshes, retries until fresh, and validates signals', async () => {
    api.fetchAdminJsonWithRetry.mockResolvedValueOnce(cachedPayload)
    const first = queueFetch()
    const second = queueFetch()
    const crossTabFail = queueFetch()
    const retryFail = queueFetch()
    const retryOk = queueFetch()

    await dom.render(<FloatingNoticeProvider><AdminEditPage /></FloatingNoticeProvider>)
    await vi.waitFor(() => expect(api.fetchAdminJsonWithRetry).toHaveBeenCalledTimes(1))
    expect(api.isRefreshing).toBe(false)
    expect(api.ensureFreshBootstrap?.()).toBeNull()

    // Trigger refresh #1, then supersede with refresh #2; waiters receive the latest payload.
    await act(async () => api.dataUpdate!())
    expect(api.isRefreshing).toBe(true)
    expect(api.isCharacterDataStale).toBe(true)
    const waitPromise = api.ensureFreshBootstrap?.()
    await act(async () => api.onRefresh?.())

    const freshPayload = payloadWithChar(1, 'Fresh')
    await act(async () => {
      first.resolve(cachedPayload)
      second.resolve(freshPayload)
    })
    await expect(waitPromise).resolves.toEqual(freshPayload)
    expect(api.isCharacterDataStale).toBe(false)

    // Cross-tab failure keeps stale -> first retry fails -> second retry recovers.
    await act(async () => api.dataUpdate!())
    await act(async () => crossTabFail.reject(new Error('Cross-tab refresh offline')))
    expect(api.isCharacterDataStale).toBe(true)

    let retryPromise: Promise<AdminBootstrapData | null> | null = null
    await act(async () => {
      retryPromise = api.ensureFreshBootstrap?.() ?? null
    })
    await act(async () => retryFail.reject(new Error('Still offline')))
    await expect(retryPromise).resolves.toBeNull()
    expect(api.isCharacterDataStale).toBe(true)

    const recoveredPayload = payloadWithChar(2, 'Recovered')
    let recoveryPromise: Promise<AdminBootstrapData | null> | null = null
    await act(async () => {
      recoveryPromise = api.ensureFreshBootstrap?.() ?? null
    })
    await act(async () => retryOk.resolve(recoveredPayload))
    await expect(recoveryPromise).resolves.toEqual(recoveredPayload)
    expect(api.isCharacterDataStale).toBe(false)
    expect(api.ensureFreshBootstrap?.()).toBeNull()

    // Real dataUpdateSignal BroadcastChannel + storage-ping validation.
    const realSignal = await vi.importActual<typeof import('../lib/dataUpdateSignal')>('../lib/dataUpdateSignal')
    const listener = vi.fn()
    const unsubscribe = realSignal.subscribeToDataUpdates(listener)
    const otherTab = new BroadcastChannel('commission-updates')
    otherTab.postMessage({
      at: Date.now(),
      sessionId: 'other-tab',
      type: 'updated',
    })
    otherTab.close()
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1))
    realSignal.notifyDataUpdate()
    await Promise.resolve()
    expect(listener).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new StorageEvent('storage', { key: 'commission-updated-at' }))
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
  })

  it('ignores pre-commit resolve and reject from a superseded fetch so ensureFreshBootstrap awaits the newer reload', async () => {
    api.fetchAdminJsonWithRetry.mockResolvedValueOnce(cachedPayload)
    const staleResolve = queueFetch()
    const freshOne = queueFetch()
    const staleReject = queueFetch()
    const freshTwo = queueFetch()

    await dom.render(<FloatingNoticeProvider><AdminEditPage /></FloatingNoticeProvider>)
    await vi.waitFor(() => expect(api.fetchAdminJsonWithRetry).toHaveBeenCalledTimes(1))

    // Case 1: fetch #1 resolves stale BEFORE React commits fetch #2.
    await act(async () => api.dataUpdate!())
    let firstResolved: AdminBootstrapData | null | undefined
    const waiterOne = api.ensureFreshBootstrap?.()
    void waiterOne!.then((value) => {
      firstResolved = value
    })
    await act(async () => {
      api.onRefresh?.()
      staleResolve.resolve(payloadWithChar(99, 'Stale'))
      await Promise.resolve()
    })
    expect(firstResolved).toBeUndefined()
    const freshPayloadOne = payloadWithChar(100, 'Fresh One')
    await act(async () => freshOne.resolve(freshPayloadOne))
    await expect(waiterOne).resolves.toEqual(freshPayloadOne)

    // Case 2: fetch #1 rejects BEFORE React commits fetch #2.
    await act(async () => api.dataUpdate!())
    let secondResolved: AdminBootstrapData | null | undefined
    const waiterTwo = api.ensureFreshBootstrap?.()
    void waiterTwo!.then((value) => {
      secondResolved = value
    })
    await act(async () => {
      api.onRefresh?.()
      staleReject.reject(new Error('Stale abortable failure'))
      await Promise.resolve()
    })
    expect(secondResolved).toBeUndefined()
    expect(dom.container.textContent).not.toContain('Refresh failed')
    const freshPayloadTwo = payloadWithChar(101, 'Fresh Two')
    await act(async () => freshTwo.resolve(freshPayloadTwo))
    await expect(waiterTwo).resolves.toEqual(freshPayloadTwo)
  })

  it.each([false, true])('restores reload scroll once payload is ready and notifies onReady; cancelled=%s', async (cancel) => {
    setupReloadNavigation()
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const onReady = vi.fn()
    let frame: FrameRequestCallback | undefined
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frame = cb
      return 1
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {
      frame = undefined
    })
    api.readCachedAdminJson.mockReturnValue(null)
    const fetch = queueFetch()

    await dom.render(createElement(AdminEditPage, { onReady }))
    expect(onReady).not.toHaveBeenCalled()
    if (cancel) {
      await act(async () => window.dispatchEvent(new Event('wheel')))
    }
    await act(async () => fetch.resolve(cachedPayload))
    expect(onReady).toHaveBeenCalledOnce()
    await act(async () => frame?.(0))
    expect(scroll).toHaveBeenCalledTimes(cancel ? 0 : 1)
    if (!cancel) {
      expect(scroll).toHaveBeenCalledWith({ behavior: 'auto', top: 420 })
    }
  })

  it('ignores reload scroll restore on subsequent SPA mounts or other routes', async () => {
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })

    setupReloadNavigation(window.location.href)
    await dom.render(createElement(AdminEditPage))
    await vi.waitFor(() => expect(scroll).toHaveBeenCalledTimes(1))
    scroll.mockClear()
    await dom.unmount()
    await dom.render(createElement(AdminEditPage))
    expect(scroll).not.toHaveBeenCalled()

    await dom.unmount()
    setupReloadNavigation(new URL('/aliases', window.location.href).href)
    await dom.render(createElement(AdminEditPage))
    expect(scroll).not.toHaveBeenCalled()
  })
})
