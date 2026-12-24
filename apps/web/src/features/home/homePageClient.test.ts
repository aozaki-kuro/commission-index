// @vitest-environment jsdom
import { bindSoftNavMount } from '@lib/astro/softNavMount'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
    mountMobileViewModeTabs: make('viewTabs'),
    mountUnpublishedInterestButtons: make('interest'),
    mountFloatingButtonsAutoHide: make('floatingHide'),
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
  afterEach(() => {
    document.body.innerHTML = ''
  })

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
      expect(order).toContain('floatingHide')
    })
    expect(loadDeferredMounts).toHaveBeenCalledOnce()

    cleanup()
    expect(cleanups).toContain('floatingHide')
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
      expect(first.order).toContain('hamburger')
    })
    cleanupFirst()

    // Pre-astro:page-load inline script already set data-pending-open before mountHomePageClient runs.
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
      expect(second.order).toContain('hamburger')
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
      'viewMode',
      'archivedToggle',
      'hashTarget',
      'scrollRestore',
      'imageFadeIn',
    ])
  })

  it('bindSoftNavMount mounts on astro:page-load, tears down before swap or duplicate load, and detaches on dispose', () => {
    const teardownA = vi.fn()
    const teardownB = vi.fn()
    const mount = vi.fn<() => () => void>()
      .mockReturnValueOnce(teardownA)
      .mockReturnValueOnce(teardownB)

    const unbind = bindSoftNavMount(mount)

    document.dispatchEvent(new Event('astro:page-load'))
    document.dispatchEvent(new Event('astro:page-load'))
    expect(mount).toHaveBeenCalledTimes(2)
    expect(teardownA).toHaveBeenCalledOnce()
    expect(teardownB).not.toHaveBeenCalled()

    document.dispatchEvent(new Event('astro:before-swap'))
    expect(teardownB).toHaveBeenCalledOnce()

    unbind()
    document.dispatchEvent(new Event('astro:page-load'))
    expect(mount).toHaveBeenCalledTimes(2)
  })
})
