// @vitest-environment jsdom
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import {
  getHomeNavigationTransaction,
  resetHomeNavigationTransaction,
} from '@lib/navigation/homeNavigationTransaction'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  canUseInPlaceLocaleSwitch,
  mountHomeLocalePopstate,
  switchHomeLocale,
} from './localeSwitchTrigger'

function createMockWindow(href: string) {
  const assign = vi.fn()
  const url = new URL(href)
  const fakeWin = {
    location: {
      href: url.href,
      pathname: url.pathname,
      search: url.search,
      hash: url.hash,
      assign,
    },
    history: {
      state: null,
      pushState: vi.fn(),
      replaceState: vi.fn(),
    },
    scrollX: 0,
    scrollY: 0,
    document,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as Window
  return { fakeWin, assign }
}

describe('localeSwitchTrigger hydration-failure fallback', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    homeUiStore.reset()
    resetHomeNavigationTransaction()
  })

  afterEach(() => {
    document.body.innerHTML = ''
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    vi.restoreAllMocks()
  })

  it('bails out of in-place locale switching when list hydration DOM attribute is failed', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-commission-list-hydrated="failed"></div>'
    expect(canUseInPlaceLocaleSwitch(document)).toBe(false)

    const { fakeWin, assign } = createMockWindow('https://crystallize.cc/timeline/?q=rain#alice-8962418')
    const loadModule = vi.fn()

    const switched = await switchHomeLocale('ja', {
      historyMode: 'push',
      win: fakeWin,
      doc: document,
      loadModule,
    })

    expect(switched).toBe(false)
    expect(loadModule).not.toHaveBeenCalled()
    expect(assign).toHaveBeenCalledWith('/ja/timeline/?q=rain#alice-8962418')
  })

  it('bails out when store listHydrationStatus is failed or flips to failed while locale chunk is loading', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------"></div>'
    expect(canUseInPlaceLocaleSwitch(document)).toBe(true)

    // Store status failed check (aligned with @search-core P1-5).
    homeUiStore.patch({ listHydrationStatus: 'failed' } as Record<string, unknown>)
    expect(canUseInPlaceLocaleSwitch(document)).toBe(false)

    homeUiStore.patch({ listHydrationStatus: 'idle' } as Record<string, unknown>)
    homeUiStore.reset()
    expect(canUseInPlaceLocaleSwitch(document)).toBe(true)

    // Hydration fails mid-flight while locale chunk is loading.
    const { fakeWin, assign } = createMockWindow('https://crystallize.cc/?q=alice')
    const applySpy = vi.fn()
    let resolveLoad!: () => void
    const loadModule = vi.fn(() => new Promise<{ applyHomeLocaleToDocument: typeof applySpy }>((resolve) => {
      resolveLoad = () => resolve({ applyHomeLocaleToDocument: applySpy })
    }))

    const pending = switchHomeLocale('zh-tw', {
      historyMode: 'push',
      win: fakeWin,
      doc: document,
      loadModule,
    })

    document.getElementById('--------Commissions--------')!.dataset.commissionListHydrated = 'failed'
    resolveLoad()

    expect(await pending).toBe(false)
    expect(applySpy).not.toHaveBeenCalled()
    expect(assign).toHaveBeenCalledWith('/zh-tw/?q=alice')
  })

  it('allows in-place locale switching on catalog-backed pages ONLY when listHydrationStatus is ready', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-catalog-version="v1"></div>'

    for (const status of ['idle', 'loading', 'failed'] as const) {
      homeUiStore.setListHydrationStatus(status)
      expect(canUseInPlaceLocaleSwitch(document)).toBe(false)

      const { fakeWin, assign } = createMockWindow('https://crystallize.cc/?q=rain')
      const loadModule = vi.fn()
      const switched = await switchHomeLocale('ja', {
        historyMode: 'push',
        win: fakeWin,
        doc: document,
        loadModule,
      })
      expect(switched).toBe(false)
      expect(loadModule).not.toHaveBeenCalled()
      expect(assign).toHaveBeenCalledWith('/ja/?q=rain')
    }

    // Strictly ready -> in-place switch runs cleanly without full page navigation.
    homeUiStore.setListHydrationStatus('ready')
    expect(canUseInPlaceLocaleSwitch(document)).toBe(true)

    const { fakeWin, assign } = createMockWindow('https://crystallize.cc/?q=rain')
    const applySpy = vi.fn()
    const switched = await switchHomeLocale('ja', {
      historyMode: 'push',
      win: fakeWin,
      doc: document,
      loadModule: () => Promise.resolve({ applyHomeLocaleToDocument: applySpy }),
    })
    expect(switched).toBe(true)
    expect(applySpy).toHaveBeenCalledWith('ja', document)
    expect(assign).not.toHaveBeenCalled()
  })

  it('preserves homeNavigationTransaction popstate sequence while still cancelling stale async locale loads', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------"></div>'
    window.history.replaceState(null, '', '/')

    const tx = getHomeNavigationTransaction()
    const unmountTx = tx.mount()
    const seenPopstateSeqs: number[] = []
    const unsub = tx.subscribe((event) => {
      if (event.reason === 'popstate') {
        seenPopstateSeqs.push(event.seq)
      }
    })
    const unmountLocalePopstate = mountHomeLocalePopstate(window, document)

    // Start an in-flight locale switch before popstate fires.
    const applySpy = vi.fn()
    let resolveStaleLoad!: () => void
    const staleSwitch = switchHomeLocale('ja', {
      historyMode: 'push',
      win: window,
      doc: document,
      loadModule: () => new Promise<{ applyHomeLocaleToDocument: typeof applySpy }>((resolve) => {
        resolveStaleLoad = () => resolve({ applyHomeLocaleToDocument: applySpy })
      }),
    })

    // Same-locale popstate (e.g. Back to `/` with saved scroll snapshot) must NOT bump tx sequence.
    window.history.replaceState(null, '', '/timeline/')
    window.dispatchEvent(new PopStateEvent('popstate'))
    const sameLocalePopSeq = seenPopstateSeqs.at(-1)!
    expect(tx.getSequence()).toBe(sameLocalePopSeq)

    // Resolving the stale locale switch after popstate must be ignored.
    resolveStaleLoad()
    expect(await staleSwitch).toBe(false)
    expect(applySpy).not.toHaveBeenCalled()

    // Cross-locale popstate must ALSO preserve the popstate sequence for scroll restoration.
    window.history.replaceState(null, '', '/ja/')
    window.dispatchEvent(new PopStateEvent('popstate'))
    const crossLocalePopSeq = seenPopstateSeqs.at(-1)!
    expect(tx.getSequence()).toBe(crossLocalePopSeq)

    unmountLocalePopstate()
    unsub()
    unmountTx()
    window.history.replaceState(null, '', '/')
  })

  it('propagates applyHomeLocaleToDocument errors out of View Transition and falls back to location.assign', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------"></div>'
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: vi.fn((cb: () => void | Promise<void>) => {
        const updateCallbackDone = Promise.resolve().then(() => cb())
        return {
          ready: Promise.resolve(),
          finished: Promise.resolve(),
          updateCallbackDone,
          skipTransition: vi.fn(),
        }
      }),
    })

    try {
      const { fakeWin, assign } = createMockWindow('https://crystallize.cc/?q=rain')
      const switched = await switchHomeLocale('ja', {
        historyMode: 'push',
        win: fakeWin,
        doc: document,
        loadModule: () => Promise.resolve({
          applyHomeLocaleToDocument: () => {
            throw new Error('DOM patch failed')
          },
        }),
      })
      expect(switched).toBe(false)
      expect(assign).toHaveBeenCalledWith('/ja/?q=rain')
    }
    finally {
      Reflect.deleteProperty(document, 'startViewTransition')
    }
  })
})
