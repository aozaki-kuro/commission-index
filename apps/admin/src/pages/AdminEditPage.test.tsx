// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FloatingNoticeProvider } from '../components/FloatingNotice'
import { resetReloadRestoreClaim } from '../lib/reloadRestoreClaim'
import { AdminEditPage } from './AdminEditPage'

const api = vi.hoisted(() => ({
  fetchAdminJsonWithRetry: vi.fn(),
  readCachedAdminJson: vi.fn(),
  groupsLoaded: null as null | (() => void),
  dataUpdate: null as null | ((scope?: { characterIds: number[] }) => void),
  onRefresh: null as null | ((scope?: { characterIds: number[] }) => void),
  scopes: [] as (number[] | null)[],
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
    onOpenGroupsLoaded,
    onRefresh,
    refreshScope,
  }: {
    onOpenGroupsLoaded: () => void
    onRefresh?: (scope?: { characterIds: number[] }) => void
    refreshScope: ReadonlySet<number> | null
  }) => {
    api.groupsLoaded = onOpenGroupsLoaded
    api.onRefresh = onRefresh ?? null
    api.scopes.push(refreshScope && [...refreshScope].toSorted())
    return createElement('h2', null, 'Cached dashboard')
  },
}))

const cachedPayload = { characters: [], commissionSearchRows: [], creatorAliases: [] }

function setupReloadNavigation(entryUrl = window.location.href) {
  resetReloadRestoreClaim()
  class ReloadNavigation {
    type = 'reload'
    name = entryUrl
  }
  Object.assign(globalThis, { PerformanceNavigationTiming: ReloadNavigation })
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
    new ReloadNavigation() as unknown as PerformanceEntry,
  ])
  window.sessionStorage.setItem('admin-dashboard-scroll', JSON.stringify({
    top: 420,
    timestamp: Date.now(),
  }))
}

describe('admin edit page lifecycle and cross-tab signals', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  afterEach(async () => {
    await act(async () => root?.unmount())
    container?.remove()
    vi.clearAllMocks()
    window.sessionStorage.clear()
  })

  it('keeps cached content visible after refresh failure and retries successfully', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, PerformanceNavigationTiming: class PerformanceNavigationTiming {} })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    api.readCachedAdminJson.mockReturnValue(cachedPayload)
    api.fetchAdminJsonWithRetry.mockRejectedValueOnce(new Error('Network unavailable')).mockResolvedValueOnce(cachedPayload)

    await act(async () => root.render(<FloatingNoticeProvider><AdminEditPage /></FloatingNoticeProvider>))
    await vi.waitFor(() => expect(container.textContent).toContain('Refresh failed'))
    expect(container.textContent).toContain('Cached dashboard')

    await act(async () => [
      ...container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Try again')!.click())
    await vi.waitFor(() => expect(container.textContent).not.toContain('Refresh failed'))
    expect(api.fetchAdminJsonWithRetry).toHaveBeenCalledTimes(2)
  })

  it('merges scoped data updates, widens on unscoped requests, and validates BroadcastChannel/storage scopes', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    api.scopes.length = 0
    api.readCachedAdminJson.mockReturnValue(cachedPayload)
    api.fetchAdminJsonWithRetry.mockImplementation(async () => ({ ...cachedPayload }))
    await act(async () => root.render(<FloatingNoticeProvider><AdminEditPage /></FloatingNoticeProvider>))
    await vi.waitFor(() => expect(api.fetchAdminJsonWithRetry).toHaveBeenCalledTimes(1))
    expect(api.scopes.every(s => s === null)).toBe(true)

    await act(async () => {
      api.dataUpdate!({
        characterIds: [3, 1],
      })
      api.dataUpdate!({
        characterIds: [2],
      })
    })
    await vi.waitFor(() => expect(api.scopes.at(-1)).toEqual([1, 2, 3]))

    await act(async () => {
      api.dataUpdate!({
        characterIds: [5],
      })
      api.dataUpdate!()
    })
    await vi.waitFor(() => expect(api.scopes.at(-1)).toBeNull())

    await act(async () => api.onRefresh?.({
      characterIds: [1],
    }))
    await vi.waitFor(() => expect(api.scopes.at(-1)).toEqual([1]))
    await act(async () => api.onRefresh?.())
    await vi.waitFor(() => expect(api.scopes.at(-1)).toBeNull())

    // Real dataUpdateSignal BroadcastChannel + storage-ping scope validation.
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

  it.each([false, true])('waits for groups before restoring reload scroll once; cancelled=%s', async (cancel) => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    setupReloadNavigation()
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    let frame: FrameRequestCallback | undefined
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frame = cb
      return 1
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {
      frame = undefined
    })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    api.readCachedAdminJson.mockReturnValue(null)
    let finish!: (value: typeof cachedPayload) => void
    api.fetchAdminJsonWithRetry.mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve
    }))

    await act(async () => root.render(createElement(AdminEditPage)))
    if (cancel)
      await act(async () => window.dispatchEvent(new Event('wheel')))
    await act(async () => finish(cachedPayload))
    expect(scroll).not.toHaveBeenCalled()
    await act(async () => api.groupsLoaded!())
    await act(async () => frame?.(0))
    expect(scroll).toHaveBeenCalledTimes(cancel ? 0 : 1)
    if (!cancel)
      expect(scroll).toHaveBeenCalledWith({ behavior: 'auto', top: 420 })
  })

  it('ignores reload scroll restore on subsequent SPA mounts or other routes', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
    api.readCachedAdminJson.mockReturnValue(cachedPayload)
    container = document.createElement('div')
    document.body.append(container)

    setupReloadNavigation(window.location.href)
    root = createRoot(container)
    await act(async () => root.render(createElement(AdminEditPage)))
    await act(async () => api.groupsLoaded!())
    scroll.mockClear()
    await act(async () => root.unmount())
    root = createRoot(container)
    await act(async () => root.render(createElement(AdminEditPage)))
    await act(async () => api.groupsLoaded!())
    expect(scroll).not.toHaveBeenCalled()

    await act(async () => root.unmount())
    setupReloadNavigation(new URL('/aliases', window.location.href).href)
    root = createRoot(container)
    await act(async () => root.render(createElement(AdminEditPage)))
    await act(async () => api.groupsLoaded!())
    expect(scroll).not.toHaveBeenCalled()
  })
})
