// @vitest-environment jsdom
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { getHomeNavigationTransaction, resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountHomePageClient } from './homePageClient'

function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function createMockMounts() {
  const order: string[] = []
  const cleanups: string[] = []
  const make = (name: string) => vi.fn(() => {
    order.push(name)
    return () => cleanups.push(name)
  })
  const deferredMounts = {
    mountFloatingButtonsAutoHide: make('floatingHide'),
  }
  const loadCommissionListHydration = vi.fn(async ({ disposeImageFadeIn }: { disposeImageFadeIn: () => void }) => {
    order.push('listHydration')
    disposeImageFadeIn()
    return {
      dispose: () => cleanups.push('listHydration'),
    }
  })
  return {
    order,
    cleanups,
    deps: {
      mountHomeHashTarget: make('hashTarget'),
      mountHomeScrollRestore: make('scrollRestore'),
      mountImageFadeIn: make('imageFadeIn'),
      loadCommissionListHydration,
      ...deferredMounts,
      deferredMounts,
    },
  }
}

describe('mountHomePageClient', () => {
  beforeEach(() => {
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    window.history.replaceState(null, '', '/')
  })

  afterEach(() => {
    document.body.innerHTML = ''
    document.head.innerHTML = ''
    homeUiStore.reset()
    resetHomeNavigationTransaction()
  })

  it('mounts critical modules in order and loads deferred + list hydration once when scheduled', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-catalog-version="v1"></div>'
    const { order, cleanups, deps } = createMockMounts()
    let runDeferred: (() => void) | null = null
    const cancelDeferred = vi.fn()
    const loadDeferredMounts = vi.fn(async () => deps.deferredMounts)

    const cleanup = mountHomePageClient({
      deps: {
        ...deps,
        loadDeferredMounts,
        scheduleDeferredMount: (task) => {
          runDeferred = task
          return cancelDeferred
        },
      },
    })

    expect(order).toEqual([
      'hashTarget',
      'scrollRestore',
      'imageFadeIn',
    ])
    expect(loadDeferredMounts).not.toHaveBeenCalled()
    expect(deps.loadCommissionListHydration).not.toHaveBeenCalled()

    runDeferred!()
    await vi.waitFor(() => {
      expect(order).toContain('floatingHide')
      expect(order).toContain('listHydration')
    })
    expect(loadDeferredMounts).toHaveBeenCalledOnce()
    expect(deps.loadCommissionListHydration).toHaveBeenCalledOnce()
    // Vanilla imageFadeIn listener was disposed right on React takeover.
    expect(cleanups).toContain('imageFadeIn')

    cleanup()
    expect(cleanups).toContain('floatingHide')
    expect(cleanups).toContain('listHydration')
    expect(cleanups).toContain('hashTarget')
  })

  it('triggers deferred loading and list hydration immediately on early interaction inside home triggers', async () => {
    document.body.innerHTML = `
      <div id="home-controls"><button id="btn">Click</button></div>
      <div id="--------Commissions--------" data-catalog-version="v1"></div>
    `
    const { order, deps } = createMockMounts()
    const cancelDeferred = vi.fn()
    const loadDeferredMounts = vi.fn(async () => deps.deferredMounts)

    const cleanup = mountHomePageClient({
      deps: {
        ...deps,
        loadDeferredMounts,
        scheduleDeferredMount: () => cancelDeferred,
      },
    })

    document.getElementById('btn')!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(cancelDeferred).toHaveBeenCalledOnce()
    await vi.waitFor(() => {
      expect(order).toContain('floatingHide')
      expect(order).toContain('listHydration')
    })
    cleanup()
  })

  it('updates canonical, og:url, and document title when view switches via navigation transaction', () => {
    document.head.innerHTML = `
      <title>Commission Index</title>
      <link rel="canonical" href="https://crystallize.cc/">
      <meta property="og:title" content="Commission Index">
      <meta property="og:url" content="https://crystallize.cc/">
      <meta name="twitter:title" content="Commission Index">
    `
    document.body.innerHTML = `
      <div
        id="--------Commissions--------"
        data-title-character="Commission Index"
        data-title-timeline="Timeline | Commission Index"
      ></div>
    `
    const { deps } = createMockMounts()
    const cleanup = mountHomePageClient({
      deps: {
        ...deps,
        loadDeferredMounts: vi.fn(async () => deps.deferredMounts),
        scheduleDeferredMount: () => () => {},
      },
    })

    getHomeNavigationTransaction().commitViewSwitch('timeline')
    expect(document.title).toBe('Timeline | Commission Index')
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(
      'https://crystallize.cc/timeline/',
    )
    expect(document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content).toBe(
      'https://crystallize.cc/timeline/',
    )
    cleanup()
  })

  it('restores target view scrollY on in-place view switch and leaves scroll untouched on locale switch', () => {
    const restoreScrollSpy = vi.fn()
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
    vi.stubGlobal('scrollY', 4000)

    const { deps } = createMockMounts()
    const cleanup = mountHomePageClient({
      deps: {
        ...deps,
        restoreScrollPosition: restoreScrollSpy,
        loadDeferredMounts: vi.fn(async () => deps.deferredMounts),
        scheduleDeferredMount: () => () => {},
      },
    })

    // Switching from Character (y=4000) to Timeline (no saved scrollY) restores y=0.
    getHomeNavigationTransaction().commitViewSwitch('timeline')
    expect(restoreScrollSpy).toHaveBeenCalledWith(window, { x: 0, y: 0 })

    // Switching locale must NOT touch scroll position.
    restoreScrollSpy.mockClear()
    getHomeNavigationTransaction().commitLocaleSwitch('ja')
    expect(restoreScrollSpy).not.toHaveBeenCalled()

    // Switching back to Character restores saved y=4000.
    vi.stubGlobal('scrollY', 250)
    getHomeNavigationTransaction().commitViewSwitch('character')
    expect(restoreScrollSpy).toHaveBeenCalledWith(window, { x: 0, y: 4000 })

    cleanup()
    vi.restoreAllMocks()
  })

  it('queues early inline hamburger clicks and skips idle delay when pre-mount pendingOpen is already set', async () => {
    document.body.innerHTML = '<button id="inline-menu" data-mobile-hamburger-inline-toggle="true" type="button">Menu</button>'
    const first = createMockMounts()
    const cancelDeferred = vi.fn()
    const cleanupFirst = mountHomePageClient({
      deps: {
        ...first.deps,
        loadDeferredMounts: vi.fn(async () => first.deps.deferredMounts),
        scheduleDeferredMount: () => cancelDeferred,
      },
    })

    const inlineMenu = document.getElementById('inline-menu')!
    inlineMenu.click()
    expect(inlineMenu.dataset.pendingOpen).toBe('true')
    expect(cancelDeferred).toHaveBeenCalledOnce()
    await vi.waitFor(() => {
      expect(first.order).toContain('floatingHide')
    })
    cleanupFirst()

    // Pre-mount inline script already set data-pending-open before mountHomePageClient runs.
    inlineMenu.dataset.pendingOpen = 'true'
    const second = createMockMounts()
    const scheduleDeferredMount = vi.fn(() => () => {})
    const cleanupSecond = mountHomePageClient({
      deps: {
        ...second.deps,
        loadDeferredMounts: vi.fn(async () => second.deps.deferredMounts),
        scheduleDeferredMount,
      },
    })
    expect(scheduleDeferredMount).not.toHaveBeenCalled()
    await vi.waitFor(() => {
      expect(second.order).toContain('floatingHide')
    })
    cleanupSecond()
  })

  it('ignores late deferred chunk resolution after cleanup', async () => {
    const { order, deps } = createMockMounts()
    const deferredLoad = createDeferred<typeof deps.deferredMounts>()
    let runDeferred: (() => void) | null = null

    const cleanup = mountHomePageClient({
      deps: {
        ...deps,
        loadDeferredMounts: () => deferredLoad.promise,
        scheduleDeferredMount: (task) => {
          runDeferred = task
          return () => {}
        },
      },
    })

    runDeferred!()
    cleanup()
    deferredLoad.resolve(deps.deferredMounts)
    await Promise.resolve()

    expect(order).toEqual([
      'hashTarget',
      'scrollRestore',
      'imageFadeIn',
    ])
  })
})
