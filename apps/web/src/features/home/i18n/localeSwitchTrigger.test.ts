// @vitest-environment jsdom
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { createDeferred } from '@features/home/testUtils'
import { getHomeNavigationTransaction, resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canUseInPlaceLocaleSwitch, mountHomeLocalePopstate, switchHomeLocale } from './localeSwitchTrigger'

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

  it.each(['idle', 'loading', 'failed'] as const)(
    'falls back to location.assign on catalog-backed pages when listHydrationStatus is %s',
    async (status) => {
      document.body.innerHTML = '<div id="--------Commissions--------" data-catalog-version="v1"></div>'
      homeUiStore.setListHydrationStatus(status)
      expect(canUseInPlaceLocaleSwitch(document)).toBe(false)

      const { fakeWin, assign } = createMockWindow('https://crystallize.cc/timeline/?q=rain#alice-8962418')
      const loadModule = vi.fn()
      expect(await switchHomeLocale('ja', {
        historyMode: 'push',
        win: fakeWin,
        doc: document,
        loadModule,
      })).toBe(false)
      expect(loadModule).not.toHaveBeenCalled()
      expect(assign).toHaveBeenCalledWith('/ja/timeline/?q=rain#alice-8962418')
    },
  )

  it('switches in place when ready, and falls back if hydration fails mid-flight or DOM patch throws inside View Transition', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-catalog-version="v1"></div>'
    homeUiStore.setListHydrationStatus('ready')
    expect(canUseInPlaceLocaleSwitch(document)).toBe(true)

    const ok = createMockWindow('https://crystallize.cc/?q=rain')
    const applySpy = vi.fn()
    expect(await switchHomeLocale('ja', {
      historyMode: 'push',
      win: ok.fakeWin,
      doc: document,
      loadModule: () => Promise.resolve({ applyHomeLocaleToDocument: applySpy }),
    })).toBe(true)
    expect(applySpy).toHaveBeenCalledWith('ja', document)
    expect(ok.assign).not.toHaveBeenCalled()

    // Mid-flight hydration failure bails cleanly.
    const mid = createMockWindow('https://crystallize.cc/?q=alice')
    const deferred = createDeferred<{ applyHomeLocaleToDocument: typeof applySpy }>()
    const pending = switchHomeLocale('zh-tw', {
      historyMode: 'push',
      win: mid.fakeWin,
      doc: document,
      loadModule: () => deferred.promise,
    })
    document.getElementById('--------Commissions--------')!.dataset.commissionListHydrated = 'failed'
    deferred.resolve({
      applyHomeLocaleToDocument: vi.fn(),
    })
    expect(await pending).toBe(false)
    expect(mid.assign).toHaveBeenCalledWith('/zh-tw/?q=alice')

    // Error thrown inside startViewTransition propagates and falls back to location.assign.
    document.body.innerHTML = '<div id="--------Commissions--------"></div>'
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: vi.fn((cb: () => void) => ({
        ready: Promise.resolve(),
        finished: Promise.resolve(),
        updateCallbackDone: Promise.resolve().then(cb),
        skipTransition: vi.fn(),
      })),
    })
    try {
      const vtFail = createMockWindow('https://crystallize.cc/?q=rain')
      expect(await switchHomeLocale('ja', {
        historyMode: 'push',
        win: vtFail.fakeWin,
        doc: document,
        loadModule: () => Promise.resolve({
          applyHomeLocaleToDocument: () => {
            throw new Error('DOM patch failed')
          },
        }),
      })).toBe(false)
      expect(vtFail.assign).toHaveBeenCalledWith('/ja/?q=rain')
    }
    finally {
      Reflect.deleteProperty(document, 'startViewTransition')
    }
  })

  it('preserves homeNavigationTransaction popstate sequence while cancelling stale async locale loads', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------"></div>'
    window.history.replaceState(null, '', '/')
    const tx = getHomeNavigationTransaction()
    const unmountTx = tx.mount()
    const seenPopSeqs: number[] = []
    const unsub = tx.subscribe((e) => {
      if (e.reason === 'popstate')
        seenPopSeqs.push(e.seq)
    })
    const unmountPop = mountHomeLocalePopstate(window, document)

    const applySpy = vi.fn()
    const stale = createDeferred<{ applyHomeLocaleToDocument: typeof applySpy }>()
    const staleSwitch = switchHomeLocale('ja', {
      historyMode: 'push',
      win: window,
      doc: document,
      loadModule: () => stale.promise,
    })

    window.history.replaceState(null, '', '/timeline/')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(tx.getSequence()).toBe(seenPopSeqs.at(-1))

    stale.resolve({ applyHomeLocaleToDocument: applySpy })
    expect(await staleSwitch).toBe(false)
    expect(applySpy).not.toHaveBeenCalled()

    window.history.replaceState(null, '', '/ja/')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(tx.getSequence()).toBe(seenPopSeqs.at(-1))

    unmountPop()
    unsub()
    unmountTx()
    window.history.replaceState(null, '', '/')
  })
})
