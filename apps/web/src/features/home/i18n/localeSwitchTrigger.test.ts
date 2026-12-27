// @vitest-environment jsdom
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canUseInPlaceLocaleSwitch, switchHomeLocale } from './localeSwitchTrigger'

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
})
