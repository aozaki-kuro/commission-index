// @vitest-environment jsdom
import { ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT } from '@features/home/commission/archivedCharactersState'
import { HOME_LOCALE_SWITCHED_EVENT } from '@features/home/events'
import { COMMISSION_LIST_RETRY_EVENT } from '@features/home/listing/listingContracts'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { createDeferred } from '@features/home/testUtils'
import { getHomeNavigationTransaction, resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { OPEN_COMMISSION_SEARCH_PANEL_EVENT } from '@lib/navigation/jumpToCommissionSearch'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountHomePageClient } from './homePageClient'

function createMockMounts() {
  const order: string[] = []
  const cleanups: string[] = []
  const make = (name: string) => vi.fn(() => {
    order.push(name)
    return () => cleanups.push(name)
  })
  const makeHydrator = (label: string) => vi.fn(async ({ disposeImageFadeIn }: { disposeImageFadeIn: () => void, signal: AbortSignal }) => {
    order.push(label)
    disposeImageFadeIn()
    return {
      dispose: () => cleanups.push(label),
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
      restoreHistoryScrollSnapshot: vi.fn(() => vi.fn()),
      loadCommissionListHydration: makeHydrator('listHydration'),
      retryCommissionListHydration: makeHydrator('listHydrationRetry'),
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
    vi.restoreAllMocks()
  })

  it('mounts critical modules in order and loads list hydration once when scheduled', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-catalog-version="v1"></div>'
    const { order, cleanups, deps } = createMockMounts()
    let runDeferred: (() => void) | null = null
    const cleanup = mountHomePageClient({
      deps: {
        ...deps,
        scheduleDeferredMount: (task) => {
          runDeferred = task
          return vi.fn()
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
    await vi.waitFor(() => expect(order).toContain('listHydration'))
    expect(deps.loadCommissionListHydration).toHaveBeenCalledOnce()
    expect(cleanups).toContain('imageFadeIn')

    cleanup()
    expect(cleanups).toEqual(expect.arrayContaining(['listHydration', 'hashTarget']))
  })

  it('ignores non-trigger hover on desktop spine background/#top and does not auto-hydrate on window.load', () => {
    document.body.innerHTML = `
      <aside id="home-controls">
        <a id="spine-top" href="#top" data-spine-top-link="true">crystallize.cc</a>
        <a id="spine-timeline" href="/timeline/" data-view-mode="timeline">Chronology</a>
        <button id="spine-index" data-open-index="true"><span data-spine-index-label="true">Index</span></button>
      </aside>
      <div id="--------Commissions--------" data-catalog-version="v1"></div>
    `
    const { deps } = createMockMounts()
    const cleanup = mountHomePageClient({ deps })

    window.dispatchEvent(new Event('load'))
    document.getElementById('home-controls')!.dispatchEvent(new Event('pointerover', { bubbles: true }))
    document.getElementById('spine-top')!.dispatchEvent(new Event('pointerover', { bubbles: true }))
    document.getElementById('spine-index')!.dispatchEvent(new Event('click', { bubbles: true }))
    expect(deps.loadCommissionListHydration).not.toHaveBeenCalled()

    cleanup()
  })

  it.each([
    [
      'pointerdown on spine view-mode link',
      () => {
        document.getElementById('spine-timeline')!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      },
    ],
    [
      'pointerover on spine view-mode link',
      () => {
        document.getElementById('spine-timeline')!.dispatchEvent(new Event('pointerover', { bubbles: true }))
      },
    ],
    [
      'global Cmd+K shortcut',
      () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }))
      },
    ],
    [
      'locale switch event',
      () => {
        window.dispatchEvent(new CustomEvent(HOME_LOCALE_SWITCHED_EVENT, {
          detail: { locale: 'ja' },
        }))
      },
    ],
    [
      'archived show request',
      () => {
        window.dispatchEvent(new Event(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT))
      },
    ],
    [
      'search panel open event',
      () => {
        window.dispatchEvent(new Event(OPEN_COMMISSION_SEARCH_PANEL_EVENT))
      },
    ],
    [
      'non-empty initial ?q=',
      () => {
        window.history.replaceState(null, '', '/?q=Lucia')
      },
      true,
    ],
  ] as Array<[string, () => void, boolean?]>)(
    'wakes intent-driven list hydration on %s',
    async (_label, trigger, beforeMount) => {
      document.body.innerHTML = `
        <aside id="home-controls">
          <a id="spine-timeline" href="/timeline/" data-view-mode="timeline">Chronology</a>
        </aside>
        <div id="--------Commissions--------" data-catalog-version="v1"></div>
      `
      if (beforeMount)
        trigger()
      const { deps } = createMockMounts()
      const cleanup = mountHomePageClient({ deps })
      if (!beforeMount)
        trigger()
      await vi.waitFor(() => expect(deps.loadCommissionListHydration).toHaveBeenCalledOnce())
      cleanup()
    },
  )

  it('syncs head metadata on view switch and forwards popstate historyScrollSnapshot to restoreHistoryScrollSnapshot', () => {
    document.head.innerHTML = `
      <title>Commission Index</title>
      <link rel="canonical" href="https://crystallize.cc/">
      <meta property="og:title" content="Commission Index">
      <meta property="og:url" content="https://crystallize.cc/">
      <meta name="twitter:title" content="Commission Index">
    `
    document.body.innerHTML = `
      <div id="--------Commissions--------" data-commission-list-hydrated="true"
        data-title-character="Commission Index" data-title-timeline="Timeline | Commission Index">
        <div data-commission-view-panel="character" data-commission-view-active="true"></div>
      </div>
    `
    const restoreScrollSpy = vi.fn()
    const { deps } = createMockMounts()
    const cleanup = mountHomePageClient({
      deps: {
        ...deps,
        restoreScrollPosition: restoreScrollSpy,
        scheduleDeferredMount: () => () => {},
      },
    })

    getHomeNavigationTransaction().commitViewSwitch('timeline')
    expect(document.title).toBe('Timeline | Commission Index')
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe('https://crystallize.cc/timeline/')
    expect(document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content).toBe('https://crystallize.cc/timeline/')

    // Locale switch never mutates scroll position.
    restoreScrollSpy.mockClear()
    getHomeNavigationTransaction().commitLocaleSwitch('ja')
    expect(restoreScrollSpy).not.toHaveBeenCalled()

    // Popstate with historyScrollSnapshot forwards expectedNavSeq and expectedState.
    const unmountNav = getHomeNavigationTransaction().mount()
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
    const state = { __homeNavScroll: archivedSnapshot }
    window.history.replaceState(state, '', '/?q=Rain')
    window.dispatchEvent(new PopStateEvent('popstate', { state }))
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
  })

  it('manages retry hydration lifecycle: aborts stale attempts, ignores retry when ready, and marks failed on rejection', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-catalog-version="v1"></div>'
    const container = document.getElementById('--------Commissions--------')!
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

    runDeferred!()
    window.dispatchEvent(new Event(COMMISSION_LIST_RETRY_EVENT))
    expect(signals[0]!.aborted).toBe(true)
    expect(signals[1]!.aborted).toBe(false)

    // Late resolution of aborted attempt disposes immediately.
    firstAttempt.resolve({ dispose: firstDispose })
    await Promise.resolve()
    expect(firstDispose).toHaveBeenCalledOnce()

    // Active retry resolves, marks ready, and subsequent retry event is a strict no-op.
    container.dataset.commissionListHydrated = 'true'
    homeUiStore.setListHydrationStatus('ready')
    retryAttempt.resolve({ dispose: retryDispose })
    await Promise.resolve()
    window.dispatchEvent(new Event(COMMISSION_LIST_RETRY_EVENT))
    expect(signals).toHaveLength(2)
    expect(retryDispose).not.toHaveBeenCalled()

    cleanup()
    expect(signals[1]!.aborted).toBe(true)
    expect(retryDispose).toHaveBeenCalledOnce()

    // Rejection marks container and store failed.
    delete container.dataset.commissionListHydrated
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
    await vi.waitFor(() => expect(container.dataset.commissionListHydrated).toBe('failed'))
    expect(homeUiStore.getSnapshot().listHydrationStatus).toBe('failed')
    cleanup2()
    errorSpy.mockRestore()
  })
})
