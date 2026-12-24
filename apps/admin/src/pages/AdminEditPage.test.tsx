// @vitest-environment jsdom
import type { AdminBootstrapData } from '@commission-index/domain'
import { act, createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FloatingNoticeProvider } from '../components/FloatingNotice'
import { resetReloadRestoreClaim } from '../lib/reloadRestoreClaim'
import { createDomHarness } from '../test/domHarness'
import { AdminEditPage } from './AdminEditPage'

const api = vi.hoisted(() => ({
  fetchAdminJsonWithRetry: vi.fn(),
  readCachedAdminJson: vi.fn(),
  dataUpdate: null as null | ((scope?: { characterIds: number[] }) => void),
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
  CommissionManager: ({
    ensureFreshBootstrap,
    isCharacterDataStale,
    isRefreshing,
    onRefresh,
  }: {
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

const cachedPayload: AdminBootstrapData = {
  characters: [],
  commissionSearchRows: [],
  creatorAliases: [],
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

  it('keeps cached content visible after refresh failure and retries successfully', async () => {
    vi.stubGlobal('PerformanceNavigationTiming', class PerformanceNavigationTiming {})
    api.readCachedAdminJson.mockReturnValue(cachedPayload)
    api.fetchAdminJsonWithRetry.mockRejectedValueOnce(new Error('Network unavailable')).mockResolvedValueOnce(cachedPayload)

    await dom.render(<FloatingNoticeProvider><AdminEditPage /></FloatingNoticeProvider>)
    await vi.waitFor(() => expect(dom.container.textContent).toContain('Refresh failed'))
    expect(dom.container.textContent).toContain('Cached dashboard')

    await act(async () => [
      ...dom.container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Try again')!.click())
    await vi.waitFor(() => expect(dom.container.textContent).not.toContain('Refresh failed'))
    expect(api.fetchAdminJsonWithRetry).toHaveBeenCalledTimes(2)
    expect(api.ensureFreshBootstrap?.()).toBeNull()
  })

  it('tracks unified bootstrap staleness across failed cross-tab refreshes, retries until fresh, and validates signals', async () => {
    let finishFirst!: (value: AdminBootstrapData) => void
    let finishSecond!: (value: AdminBootstrapData) => void
    let failCrossTab!: (error: Error) => void
    let failRetry!: (error: Error) => void
    let finishRetry!: (value: AdminBootstrapData) => void

    api.readCachedAdminJson.mockReturnValue(cachedPayload)
    api.fetchAdminJsonWithRetry
      .mockResolvedValueOnce(cachedPayload)
      .mockImplementationOnce(() => new Promise<AdminBootstrapData>((resolve) => {
        finishFirst = resolve
      }))
      .mockImplementationOnce(() => new Promise<AdminBootstrapData>((resolve) => {
        finishSecond = resolve
      }))
      .mockImplementationOnce(() => new Promise<AdminBootstrapData>((_, reject) => {
        failCrossTab = reject
      }))
      .mockImplementationOnce(() => new Promise<AdminBootstrapData>((_, reject) => {
        failRetry = reject
      }))
      .mockImplementationOnce(() => new Promise<AdminBootstrapData>((resolve) => {
        finishRetry = resolve
      }))

    await dom.render(<FloatingNoticeProvider><AdminEditPage /></FloatingNoticeProvider>)
    await vi.waitFor(() => expect(api.fetchAdminJsonWithRetry).toHaveBeenCalledTimes(1))
    expect(api.isRefreshing).toBe(false)
    expect(api.ensureFreshBootstrap?.()).toBeNull()

    // Trigger refresh #1, then supersede with refresh #2; waiters receive the latest payload.
    await act(async () => {
      api.dataUpdate!({
        characterIds: [1],
      })
    })
    expect(api.isRefreshing).toBe(true)
    expect(api.isCharacterDataStale).toBe(true)
    const waitPromise = api.ensureFreshBootstrap?.()
    expect(waitPromise).not.toBeNull()

    await act(async () => {
      api.onRefresh?.()
    })
    const freshPayload: AdminBootstrapData = {
      characters: [
        {
          id: 1,
          name: 'Fresh',
          status: 'active',
          sortOrder: 0,
          commissionCount: 0,
        },
      ],
      commissionSearchRows: [],
      creatorAliases: [],
    }
    await act(async () => {
      finishFirst(cachedPayload)
      finishSecond(freshPayload)
    })
    await expect(waitPromise).resolves.toEqual(freshPayload)
    expect(api.isRefreshing).toBe(false)
    expect(api.isCharacterDataStale).toBe(false)
    expect(api.ensureFreshBootstrap?.()).toBeNull()

    // Cross-tab refresh fails -> bootstrap and character data stay stale -> ensureFreshBootstrap triggers retry.
    await act(async () => {
      api.dataUpdate!()
    })
    expect(api.isCharacterDataStale).toBe(true)
    await act(async () => {
      failCrossTab(new Error('Cross-tab refresh offline'))
    })
    expect(api.isRefreshing).toBe(false)
    expect(api.isCharacterDataStale).toBe(true)

    // First retry also fails -> resolves to null and stays stale.
    let retryPromise: Promise<AdminBootstrapData | null> | null = null
    await act(async () => {
      retryPromise = api.ensureFreshBootstrap?.() ?? null
    })
    expect(retryPromise).not.toBeNull()
    expect(api.fetchAdminJsonWithRetry).toHaveBeenCalledTimes(5)
    await act(async () => {
      failRetry(new Error('Still offline'))
    })
    await expect(retryPromise).resolves.toBeNull()
    expect(api.isCharacterDataStale).toBe(true)

    // Second retry succeeds -> resolves fresh payload and clears staleness.
    const recoveredPayload: AdminBootstrapData = {
      characters: [
        {
          id: 2,
          name: 'Recovered',
          status: 'active',
          sortOrder: 0,
          commissionCount: 0,
        },
      ],
      commissionSearchRows: [],
      creatorAliases: [],
    }
    let recoveryPromise: Promise<AdminBootstrapData | null> | null = null
    await act(async () => {
      recoveryPromise = api.ensureFreshBootstrap?.() ?? null
    })
    expect(recoveryPromise).not.toBeNull()
    expect(api.fetchAdminJsonWithRetry).toHaveBeenCalledTimes(6)
    await act(async () => {
      finishRetry(recoveredPayload)
    })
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
      characterIds: [2, 7],
    })
    otherTab.postMessage({
      at: Date.now(),
      sessionId: 'other-tab',
      type: 'updated',
      characterIds: ['x', -1],
    })
    otherTab.close()
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(2))
    expect(listener).toHaveBeenNthCalledWith(1, {
      characterIds: [2, 7],
    })
    expect(listener).toHaveBeenNthCalledWith(2, undefined)

    realSignal.notifyDataUpdate({
      characterIds: [9],
    })
    await Promise.resolve()
    expect(listener).toHaveBeenCalledTimes(2)

    window.dispatchEvent(new StorageEvent('storage', { key: 'commission-updated-at' }))
    expect(listener).toHaveBeenCalledTimes(3)
    expect(listener).toHaveBeenLastCalledWith()
    unsubscribe()
  })

  it('ignores pre-commit resolve and reject from a superseded fetch so ensureFreshBootstrap awaits the newer reload', async () => {
    let finishStaleResolve!: (value: AdminBootstrapData) => void
    let finishFreshOne!: (value: AdminBootstrapData) => void
    let rejectStaleFetch!: (error: Error) => void
    let finishFreshTwo!: (value: AdminBootstrapData) => void

    api.readCachedAdminJson.mockReturnValue(cachedPayload)
    api.fetchAdminJsonWithRetry
      .mockResolvedValueOnce(cachedPayload)
      .mockImplementationOnce(() => new Promise<AdminBootstrapData>((resolve) => {
        finishStaleResolve = resolve
      }))
      .mockImplementationOnce(() => new Promise<AdminBootstrapData>((resolve) => {
        finishFreshOne = resolve
      }))
      .mockImplementationOnce(() => new Promise<AdminBootstrapData>((_, reject) => {
        rejectStaleFetch = reject
      }))
      .mockImplementationOnce(() => new Promise<AdminBootstrapData>((resolve) => {
        finishFreshTwo = resolve
      }))

    await dom.render(<FloatingNoticeProvider><AdminEditPage /></FloatingNoticeProvider>)
    await vi.waitFor(() => expect(api.fetchAdminJsonWithRetry).toHaveBeenCalledTimes(1))

    // Case 1: fetch #1 resolves stale BEFORE React commits fetch #2.
    await act(async () => {
      api.dataUpdate!()
    })
    let firstResolved: AdminBootstrapData | null | undefined
    const waiterOne = api.ensureFreshBootstrap?.()
    expect(waiterOne).not.toBeNull()
    void waiterOne!.then((value) => {
      firstResolved = value
    })

    const stalePayload: AdminBootstrapData = {
      characters: [
        {
          id: 99,
          name: 'Stale',
          status: 'active',
          sortOrder: 0,
          commissionCount: 0,
        },
      ],
      commissionSearchRows: [],
      creatorAliases: [],
    }
    const freshPayloadOne: AdminBootstrapData = {
      characters: [
        {
          id: 100,
          name: 'Fresh One',
          status: 'active',
          sortOrder: 0,
          commissionCount: 0,
        },
      ],
      commissionSearchRows: [],
      creatorAliases: [],
    }

    await act(async () => {
      api.onRefresh?.()
      finishStaleResolve(stalePayload)
      await Promise.resolve()
    })
    expect(firstResolved).toBeUndefined()

    await act(async () => {
      finishFreshOne(freshPayloadOne)
    })
    await expect(waiterOne).resolves.toEqual(freshPayloadOne)
    expect(api.ensureFreshBootstrap?.()).toBeNull()

    // Case 2: fetch #1 rejects BEFORE React commits fetch #2 (must not prematurely resolve waiter to null).
    await act(async () => {
      api.dataUpdate!()
    })
    let secondResolved: AdminBootstrapData | null | undefined
    const waiterTwo = api.ensureFreshBootstrap?.()
    expect(waiterTwo).not.toBeNull()
    void waiterTwo!.then((value) => {
      secondResolved = value
    })

    const freshPayloadTwo: AdminBootstrapData = {
      characters: [
        {
          id: 101,
          name: 'Fresh Two',
          status: 'active',
          sortOrder: 0,
          commissionCount: 0,
        },
      ],
      commissionSearchRows: [],
      creatorAliases: [],
    }

    await act(async () => {
      api.onRefresh?.()
      rejectStaleFetch(new Error('Stale abortable failure'))
      await Promise.resolve()
    })
    expect(secondResolved).toBeUndefined()
    expect(dom.container.textContent).not.toContain('Refresh failed')

    await act(async () => {
      finishFreshTwo(freshPayloadTwo)
    })
    await expect(waiterTwo).resolves.toEqual(freshPayloadTwo)
    expect(api.ensureFreshBootstrap?.()).toBeNull()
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
    let finish!: (value: AdminBootstrapData) => void
    api.fetchAdminJsonWithRetry.mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve
    }))

    await dom.render(createElement(AdminEditPage, { onReady }))
    expect(onReady).not.toHaveBeenCalled()
    if (cancel) {
      await act(async () => window.dispatchEvent(new Event('wheel')))
    }
    await act(async () => finish(cachedPayload))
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
    api.readCachedAdminJson.mockReturnValue(cachedPayload)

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
