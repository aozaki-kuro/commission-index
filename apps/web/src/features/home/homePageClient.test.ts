// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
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
    mountSidebarNavEnhancer: make('sidebar'),
    mountMobileHamburgerMenu: make('hamburger'),
    mountMobileKeywordButton: make('keywordBtn'),
    mountMobileViewModeTabs: make('viewTabs'),
    mountUnpublishedInterestButtons: make('interest'),
    mountScrollReveal: make('scrollReveal'),
    mountFloatingButtonsAutoHide: make('floatingHide'),
    mountScrollDepthTracker: make('scrollDepth'),
  }
  return {
    order,
    cleanups,
    deps: {
      mountCommissionViewModeDomSync: make('viewMode'),
      mountArchivedCharactersToggle: make('archivedToggle'),
      mountHomeHashTarget: make('hashTarget'),
      mountHomeScrollRestore: make('scrollRestore'),
      mountImageFadeIn: make('imageFadeIn'),
      ...deferredMounts,
      deferredMounts,
    },
  }
}

describe('mountHomePageClient', () => {
  it('mounts critical modules in order and loads deferred mounts once when scheduled', async () => {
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
      'viewMode',
      'archivedToggle',
      'hashTarget',
      'scrollRestore',
      'imageFadeIn',
    ])
    expect(loadDeferredMounts).not.toHaveBeenCalled()

    runDeferred!()
    await vi.waitFor(() => {
      expect(order).toContain('scrollDepth')
    })
    expect(loadDeferredMounts).toHaveBeenCalledOnce()

    cleanup()
    expect(cleanups).toContain('scrollDepth')
    expect(cleanups).toContain('viewMode')
  })

  it('triggers deferred loading immediately on early interaction inside home triggers', async () => {
    document.body.innerHTML = '<div id="home-controls"><button id="btn">Click</button></div>'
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
      expect(order).toContain('sidebar')
    })
    cleanup()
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
      'viewMode',
      'archivedToggle',
      'hashTarget',
      'scrollRestore',
      'imageFadeIn',
    ])
  })
})
