// @vitest-environment jsdom
import { ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT } from '@features/home/commission/archivedCharactersState'
import { HOME_LOCALE_SWITCHED_EVENT } from '@features/home/events'
import { COMMISSION_LIST_RETRY_EVENT } from '@features/home/listing/listingContracts'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { getHomeNavigationTransaction, resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { OPEN_COMMISSION_SEARCH_PANEL_EVENT } from '@lib/navigation/jumpToCommissionSearch'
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
  const restoreHistoryScrollSnapshot = vi.fn(() => vi.fn())
  const loadCommissionListHydration = vi.fn(async ({ disposeImageFadeIn }: { disposeImageFadeIn: () => void, signal: AbortSignal }) => {
    order.push('listHydration')
    disposeImageFadeIn()
    return {
      dispose: () => cleanups.push('listHydration'),
    }
  })
  const retryCommissionListHydration = vi.fn(async ({ disposeImageFadeIn }: { disposeImageFadeIn: () => void, signal: AbortSignal }) => {
    order.push('listHydrationRetry')
    disposeImageFadeIn()
    return {
      dispose: () => cleanups.push('listHydrationRetry'),
    }
  })
  return {
    order,
    cleanups,
    deps: {
      mountAfterlightChrome: make('afterlightChrome'),
      mountHomeHashTarget: make('hashTarget'),
      mountHomeScrollRestore: make('scrollRestore'),
      mountImageFadeIn: make('imageFadeIn'),
      restoreHistoryScrollSnapshot,
      loadCommissionListHydration,
      retryCommissionListHydration,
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

  it('mounts critical modules in order and loads list hydration once when scheduled', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-catalog-version="v1"></div>'
    const { order, cleanups, deps } = createMockMounts()
    let runDeferred: (() => void) | null = null
    const cancelDeferred = vi.fn()

    const cleanup = mountHomePageClient({
      deps: {
        ...deps,
        scheduleDeferredMount: (task) => {
          runDeferred = task
          return cancelDeferred
        },
      },
    })

    expect(order).toEqual([
      'afterlightChrome',
      'hashTarget',
      'scrollRestore',
      'imageFadeIn',
    ])
    expect(deps.loadCommissionListHydration).not.toHaveBeenCalled()

    runDeferred!()
    await vi.waitFor(() => {
      expect(order).toContain('listHydration')
    })
    expect(deps.loadCommissionListHydration).toHaveBeenCalledOnce()
    // Vanilla imageFadeIn listener was disposed right on React takeover.
    expect(cleanups).toContain('imageFadeIn')

    cleanup()
    expect(cleanups).toContain('listHydration')
    expect(cleanups).toContain('hashTarget')
  })

  it('triggers list hydration immediately on early interaction inside home triggers', async () => {
    document.body.innerHTML = `
      <div id="home-controls"><button id="btn">Click</button></div>
      <div id="--------Commissions--------" data-catalog-version="v1"></div>
    `
    const { order, deps } = createMockMounts()
    const cancelDeferred = vi.fn()

    const cleanup = mountHomePageClient({
      deps: {
        ...deps,
        scheduleDeferredMount: () => cancelDeferred,
      },
    })

    document.getElementById('btn')!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(cancelDeferred).toHaveBeenCalledOnce()
    await vi.waitFor(() => {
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

  it('preserves shallow/inline-tabs scroll, lands deep view switches at list entry after matching commit, and leaves scroll untouched on locale switch', () => {
    document.body.innerHTML = `
      <div id="commission-search"></div>
      <div id="--------Commissions--------" data-commission-list-hydrated="true">
        <div data-commission-view-panel="character" data-commission-view-active="true"></div>
      </div>
    `
    const searchEl = document.getElementById('commission-search')!
    const listRoot = document.getElementById('--------Commissions--------')!
    const panel = document.querySelector<HTMLElement>('[data-commission-view-panel]')!
    const restoreScrollSpy = vi.fn()
    const queuedFrames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      queuedFrames.push(cb)
      return queuedFrames.length
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

    const { deps } = createMockMounts()
    const cleanup = mountHomePageClient({
      deps: {
        ...deps,
        restoreScrollPosition: restoreScrollSpy,
        scheduleDeferredMount: () => () => {},
      },
    })

    // 1. Deep scroll in Character (search docY=524, list top < 0) -> Timeline waits for matching viewMode commit.
    vi.stubGlobal('scrollY', 4000)
    vi.spyOn(searchEl, 'getBoundingClientRect').mockReturnValue({
      top: -3476,
      bottom: -3416,
      height: 60,
    } as DOMRect)
    vi.spyOn(listRoot, 'getBoundingClientRect').mockReturnValue({
      top: -3350,
      bottom: 500,
      height: 3850,
    } as DOMRect)

    getHomeNavigationTransaction().commitViewSwitch('timeline', { source: 'sidebar' })
    expect(restoreScrollSpy).not.toHaveBeenCalled()

    // Unrelated character commit (e.g. search/archived recompute) must NOT consume the pending timeline scroll.
    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'character', archivedVisible: false, hasActiveSearch: false },
    }))
    expect(restoreScrollSpy).not.toHaveBeenCalled()

    // Matching timeline commit applies list-entry scroll (524 - 24 = 500) synchronously before paint.
    panel.dataset.commissionViewPanel = 'timeline'
    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'timeline', archivedVisible: false, hasActiveSearch: false },
    }))
    expect(restoreScrollSpy).toHaveBeenCalledWith(window, { x: 0, y: 500 })

    // 2. Switching locale must NOT touch scroll position.
    restoreScrollSpy.mockClear()
    getHomeNavigationTransaction().commitLocaleSwitch('ja')
    expect(restoreScrollSpy).not.toHaveBeenCalled()

    // 3. Shallow scroll (list root visible at top >= 0) switching back to Character preserves scroll (zero jump).
    vi.stubGlobal('scrollY', 480)
    vi.spyOn(listRoot, 'getBoundingClientRect').mockReturnValue({
      top: 44,
      bottom: 2400,
      height: 2356,
    } as DOMRect)
    getHomeNavigationTransaction().commitViewSwitch('character', { source: 'sidebar' })
    panel.dataset.commissionViewPanel = 'character'
    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'character', archivedVisible: false, hasActiveSearch: false },
    }))
    expect(restoreScrollSpy).not.toHaveBeenCalled()

    // 4. Inline tabs switch ALWAYS preserves scroll even if list top is negative.
    vi.spyOn(listRoot, 'getBoundingClientRect').mockReturnValue({
      top: -40,
      bottom: 2400,
      height: 2440,
    } as DOMRect)
    getHomeNavigationTransaction().commitViewSwitch('timeline', { source: 'inline-tabs' })
    panel.dataset.commissionViewPanel = 'timeline'
    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'timeline', archivedVisible: false, hasActiveSearch: false },
    }))
    expect(restoreScrollSpy).not.toHaveBeenCalled()

    // Return to /ja/ (character) so step 5 tests same-state popstate.
    getHomeNavigationTransaction().commitViewSwitch('character', { source: 'inline-tabs' })
    panel.dataset.commissionViewPanel = 'character'
    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'character', archivedVisible: false, hasActiveSearch: false },
    }))
    expect(restoreScrollSpy).not.toHaveBeenCalled()

    // 5. Same-state popstate with historyScrollSnapshot passes awaitListCommit: false so it does not stall waiting for React.
    const unmountNav = getHomeNavigationTransaction().mount()
    const snapshot = {
      pathname: '/ja/',
      search: '',
      view: 'character' as const,
      locale: 'ja' as const,
      query: '',
      archivedVisible: false,
      anchorPublicId: null,
      anchorOffset: null,
      x: 0,
      y: 1200,
    }
    const historyState = { __homeNavScroll: snapshot }
    window.history.replaceState(historyState, '', '/ja/')
    window.dispatchEvent(new PopStateEvent('popstate', { state: historyState }))
    expect(deps.restoreHistoryScrollSnapshot).toHaveBeenCalledWith(
      snapshot,
      expect.objectContaining({
        awaitListCommit: false,
        expectedNavSeq: getHomeNavigationTransaction().getSequence(),
        expectedState: expect.objectContaining({
          viewMode: 'character',
          hasActiveSearch: false,
          query: '',
        }),
      }),
    )

    // Popstate to a searched archived character snapshot forwards expectedNavSeq and expectedState.
    deps.restoreHistoryScrollSnapshot.mockClear()
    const archivedSnapshot = {
      pathname: '/',
      search: '?q=Rain',
      view: 'character' as const,
      locale: 'en' as const,
      query: 'Rain',
      archivedVisible: true,
      anchorPublicId: 'p-rain',
      anchorOffset: 48,
      x: 0,
      y: 2400,
    }
    const archivedState = { __homeNavScroll: archivedSnapshot }
    window.history.replaceState(archivedState, '', '/?q=Rain')
    window.dispatchEvent(new PopStateEvent('popstate', { state: archivedState }))
    expect(deps.restoreHistoryScrollSnapshot).toHaveBeenCalledWith(
      archivedSnapshot,
      expect.objectContaining({
        awaitListCommit: true,
        expectedNavSeq: getHomeNavigationTransaction().getSequence(),
        expectedState: {
          viewMode: 'character',
          archivedVisible: true,
          hasActiveSearch: true,
          query: 'Rain',
        },
      }),
    )
    unmountNav()

    cleanup()
    vi.restoreAllMocks()
  })

  it('owns retry hydration lifecycle on COMMISSION_LIST_RETRY_EVENT, aborting stale attempts and disposing on cleanup (R2 P2-1)', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-catalog-version="v1"></div>'
    const { deps } = createMockMounts()
    const firstAttempt = createDeferred<{ dispose: () => void } | null>()
    const retryAttempt = createDeferred<{ dispose: () => void } | null>()
    const signals: AbortSignal[] = []
    const firstDispose = vi.fn()
    const retryDispose = vi.fn()
    let runDeferred: (() => void) | null = null

    const cleanup = mountHomePageClient({
      deps: {
        ...deps,
        loadCommissionListHydration: vi.fn(({ signal }) => {
          signals.push(signal)
          return firstAttempt.promise
        }),
        retryCommissionListHydration: vi.fn(({ signal }) => {
          signals.push(signal)
          return retryAttempt.promise
        }),
        scheduleDeferredMount: (task) => {
          runDeferred = task
          return () => {}
        },
      },
    })

    // Initial hydration starts in flight.
    runDeferred!()
    expect(signals).toHaveLength(1)
    expect(signals[0]!.aborted).toBe(false)

    // Retry event aborts the in-flight first attempt and starts a managed retry attempt.
    window.dispatchEvent(new Event(COMMISSION_LIST_RETRY_EVENT))
    expect(signals).toHaveLength(2)
    expect(signals[0]!.aborted).toBe(true)
    expect(signals[1]!.aborted).toBe(false)

    // Late resolution of the aborted first attempt disposes immediately without becoming active.
    firstAttempt.resolve({ dispose: firstDispose })
    await Promise.resolve()
    expect(firstDispose).toHaveBeenCalledOnce()

    // Active retry resolves and is disposed cleanly when mountHomePageClient tears down.
    retryAttempt.resolve({ dispose: retryDispose })
    await Promise.resolve()
    expect(retryDispose).not.toHaveBeenCalled()

    cleanup()
    expect(signals[1]!.aborted).toBe(true)
    expect(retryDispose).toHaveBeenCalledOnce()
  })

  it('ignores COMMISSION_LIST_RETRY_EVENT when list is already hydrated and never disposes the live handle (R3 P2-1)', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-catalog-version="v1"></div>'
    const container = document.getElementById('--------Commissions--------')!
    const { deps } = createMockMounts()
    const liveDispose = vi.fn()
    const liveHandle = { dispose: liveDispose }
    const loadCommissionListHydration = vi.fn(async () => {
      container.dataset.commissionListHydrated = 'true'
      homeUiStore.setListHydrationStatus('ready')
      return liveHandle
    })
    const retryCommissionListHydration = vi.fn(async () => liveHandle)
    let runDeferred: (() => void) | null = null

    const cleanup = mountHomePageClient({
      deps: {
        ...deps,
        loadCommissionListHydration,
        retryCommissionListHydration,
        scheduleDeferredMount: (task) => {
          runDeferred = task
          return () => {}
        },
      },
    })

    runDeferred!()
    await vi.waitFor(() => {
      expect(homeUiStore.getSnapshot().listHydrationStatus).toBe('ready')
    })

    // Dispatching retry while already ready/hydrated must be a strict no-op.
    window.dispatchEvent(new Event(COMMISSION_LIST_RETRY_EVENT))
    await Promise.resolve()
    expect(retryCommissionListHydration).not.toHaveBeenCalled()
    expect(liveDispose).not.toHaveBeenCalled()
    expect(homeUiStore.getSnapshot().listHydrationStatus).toBe('ready')
    expect(container.dataset.commissionListHydrated).toBe('true')

    // Even if only the DOM attribute marks hydrated='true', retry remains a no-op.
    homeUiStore.setListHydrationStatus('idle')
    window.dispatchEvent(new Event(COMMISSION_LIST_RETRY_EVENT))
    await Promise.resolve()
    expect(retryCommissionListHydration).not.toHaveBeenCalled()
    expect(liveDispose).not.toHaveBeenCalled()

    // Defense-in-depth: even if retry somehow returns the exact same handle reference, never dispose it.
    delete container.dataset.commissionListHydrated
    homeUiStore.setListHydrationStatus('failed')
    window.dispatchEvent(new Event(COMMISSION_LIST_RETRY_EVENT))
    await vi.waitFor(() => {
      expect(retryCommissionListHydration).toHaveBeenCalledOnce()
    })
    expect(liveDispose).not.toHaveBeenCalled()

    cleanup()
    expect(liveDispose).toHaveBeenCalledOnce()
  })

  it('aborts in-flight list hydration on cleanup (P2-3) and marks failed status when dynamic import rejects (P1-5)', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-catalog-version="v1"></div>'
    const container = document.getElementById('--------Commissions--------')!
    const { deps } = createMockMounts()

    // 1. Abort on cleanup while hydration promise is in flight (must NOT mark failed)
    let capturedSignal: AbortSignal | null = null
    const pendingHydration = createDeferred<{ dispose: () => void } | null>()
    let runDeferred: (() => void) | null = null
    const cleanup1 = mountHomePageClient({
      deps: {
        ...deps,
        loadCommissionListHydration: vi.fn(({ signal }) => {
          capturedSignal = signal
          return pendingHydration.promise
        }),
        scheduleDeferredMount: (task) => {
          runDeferred = task
          return () => {}
        },
      },
    })

    runDeferred!()
    expect(capturedSignal).not.toBeNull()
    expect(capturedSignal!.aborted).toBe(false)
    cleanup1()
    expect(capturedSignal!.aborted).toBe(true)
    expect(container.dataset.commissionListHydrated).toBeUndefined()

    // 2. Dynamic import rejection sets data-commission-list-hydrated="failed" + store listHydrationStatus='failed'
    homeUiStore.reset()
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    let runDeferred2: (() => void) | null = null
    const cleanup2 = mountHomePageClient({
      deps: {
        ...deps,
        loadCommissionListHydration: vi.fn(async () => {
          throw new Error('chunk load failed')
        }),
        scheduleDeferredMount: (task) => {
          runDeferred2 = task
          return () => {}
        },
      },
    })

    runDeferred2!()
    await vi.waitFor(() => {
      expect(container.dataset.commissionListHydrated).toBe('failed')
    })
    expect(homeUiStore.getSnapshot().listHydrationStatus).toBe('failed')

    cleanup2()
    errorSpy.mockRestore()
  })

  it('queues early inline hamburger clicks and skips idle delay when pre-mount pendingOpen is already set', async () => {
    document.body.innerHTML = `
      <button id="inline-menu" data-mobile-hamburger-inline-toggle="true" type="button">Menu</button>
      <div id="--------Commissions--------" data-catalog-version="v1"></div>
    `
    const first = createMockMounts()
    const cancelDeferred = vi.fn()
    const cleanupFirst = mountHomePageClient({
      deps: {
        ...first.deps,
        scheduleDeferredMount: () => cancelDeferred,
      },
    })

    const inlineMenu = document.getElementById('inline-menu')!
    inlineMenu.click()
    expect(inlineMenu.dataset.pendingOpen).toBe('true')
    expect(cancelDeferred).toHaveBeenCalledOnce()
    await vi.waitFor(() => {
      expect(first.order).toContain('listHydration')
    })
    cleanupFirst()

    // Pre-mount inline script already set data-pending-open before mountHomePageClient runs.
    inlineMenu.dataset.pendingOpen = 'true'
    const second = createMockMounts()
    const scheduleDeferredMount = vi.fn(() => () => {})
    const cleanupSecond = mountHomePageClient({
      deps: {
        ...second.deps,
        scheduleDeferredMount,
      },
    })
    expect(scheduleDeferredMount).not.toHaveBeenCalled()
    await vi.waitFor(() => {
      expect(second.order).toContain('listHydration')
    })
    cleanupSecond()
  })

  it('skips automatic idle list hydration by default even after window load, and wakes on pointer, key, locale, archived, search, or initial ?q= intent', async () => {
    document.body.innerHTML = `
      <div id="home-controls"><button id="early-btn" type="button">Nav</button></div>
      <div id="--------Commissions--------" data-catalog-version="v1"></div>
    `
    const { order, deps } = createMockMounts()
    const readyStateSpy = vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive')
    const idleWindow = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (handle: number) => void
    }
    const origRequestIdle = idleWindow.requestIdleCallback
    const origCancelIdle = idleWindow.cancelIdleCallback
    const requestIdleMock = vi.fn(() => 42)
    const cancelIdleMock = vi.fn()
    idleWindow.requestIdleCallback = requestIdleMock
    idleWindow.cancelIdleCallback = cancelIdleMock

    try {
      // 1. Even after window.load (and when readyState is complete), list hydration never auto-runs.
      const cleanup = mountHomePageClient({ deps })
      window.dispatchEvent(new Event('load'))
      await new Promise(resolve => setTimeout(resolve, 60))
      expect(requestIdleMock).not.toHaveBeenCalled()
      expect(deps.loadCommissionListHydration).not.toHaveBeenCalled()
      cleanup()

      readyStateSpy.mockReturnValue('complete')
      const cleanupComplete = mountHomePageClient({ deps })
      await new Promise(resolve => setTimeout(resolve, 60))
      expect(requestIdleMock).not.toHaveBeenCalled()
      expect(deps.loadCommissionListHydration).not.toHaveBeenCalled()
      cleanupComplete()

      // 2. Early pointer interaction wakes list hydration once.
      const cleanupPointer = mountHomePageClient({ deps })
      document.getElementById('early-btn')!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      await vi.waitFor(() => expect(order).toContain('listHydration'))
      expect(deps.loadCommissionListHydration).toHaveBeenCalledOnce()
      cleanupPointer()

      // 3. Global search shortcut wakes list hydration.
      deps.loadCommissionListHydration.mockClear()
      const cleanupKey = mountHomePageClient({ deps })
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }))
      await vi.waitFor(() => expect(deps.loadCommissionListHydration).toHaveBeenCalledOnce())
      cleanupKey()

      // 4. Locale switch event wakes list hydration.
      deps.loadCommissionListHydration.mockClear()
      const cleanupLocale = mountHomePageClient({ deps })
      window.dispatchEvent(new CustomEvent(HOME_LOCALE_SWITCHED_EVENT, {
        detail: { locale: 'ja' },
      }))
      await vi.waitFor(() => expect(deps.loadCommissionListHydration).toHaveBeenCalledOnce())
      cleanupLocale()

      // 5. Archived show request wakes list hydration.
      deps.loadCommissionListHydration.mockClear()
      const cleanupArchived = mountHomePageClient({ deps })
      window.dispatchEvent(new Event(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT))
      await vi.waitFor(() => expect(deps.loadCommissionListHydration).toHaveBeenCalledOnce())
      cleanupArchived()

      // 6. Search panel open event wakes list hydration.
      deps.loadCommissionListHydration.mockClear()
      const cleanupSearchEvent = mountHomePageClient({ deps })
      window.dispatchEvent(new Event(OPEN_COMMISSION_SEARCH_PANEL_EVENT))
      await vi.waitFor(() => expect(deps.loadCommissionListHydration).toHaveBeenCalledOnce())
      cleanupSearchEvent()

      // 7. Non-empty initial ?q= wakes list hydration immediately.
      deps.loadCommissionListHydration.mockClear()
      window.history.replaceState(null, '', '/?q=Lucia')
      const cleanupQuery = mountHomePageClient({ deps })
      expect(requestIdleMock).not.toHaveBeenCalled()
      await vi.waitFor(() => expect(deps.loadCommissionListHydration).toHaveBeenCalledOnce())
      cleanupQuery()
      window.history.replaceState(null, '', '/')
    }
    finally {
      idleWindow.requestIdleCallback = origRequestIdle
      idleWindow.cancelIdleCallback = origCancelIdle
      readyStateSpy.mockRestore()
    }
  })
})
