// @vitest-environment jsdom
import type { HomeScrollRestoreTier, HomeScrollSnapshot } from './homeScrollRestore'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { resetHashAnchorState, setHashAnchorState } from '@lib/navigation/hashAnchor'
import {
  getHomeNavigationTransaction,
  resetHomeNavigationTransaction,
  withHomeScrollInHistoryState,
} from '@lib/navigation/homeNavigationTransaction'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  captureHomeScrollSnapshot,
  getHomeScrollRestoreState,
  mountHomeScrollRestore,
  notifyInitialSearchQueryReady,
  readHistoryScrollSnapshot,
  resetHomeScrollRestoreCoordinator,
  restoreHistoryScrollSnapshot,
} from './homeScrollRestore'

describe('mountHomeScrollRestore', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    document.documentElement.removeAttribute('data-home-scroll-prepainted')
    delete document.documentElement.dataset.homeCvBypass
    sessionStorage.clear()
    homeUiStore.reset()
    resetHashAnchorState()
    resetHomeNavigationTransaction()
    resetHomeScrollRestoreCoordinator()
    history.replaceState(null, '', '/?view=timeline')
    document.documentElement.setAttribute('data-home-scroll-restoring', 'true')
    vi.stubGlobal('scrollX', 0)
    vi.stubGlobal('scrollY', 0)
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
  })

  afterEach(() => {
    resetHashAnchorState()
    resetHomeNavigationTransaction()
    resetHomeScrollRestoreCoordinator()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('persists rich scroll snapshots on unload and restores them across matching reloads (Tier 3)', () => {
    vi.stubGlobal('scrollX', 10)
    vi.stubGlobal('scrollY', 420)
    const restoreScrollPosition = vi.fn()
    const tiers: HomeScrollRestoreTier[] = []

    const firstCleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
        restoreScrollPosition,
        onRestoreTierSelected: tier => tiers.push(tier),
      },
    })
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')
    window.dispatchEvent(new Event('beforeunload'))
    window.dispatchEvent(new Event('pagehide'))
    expect(setItemSpy).toHaveBeenCalledTimes(1)
    setItemSpy.mockRestore()
    firstCleanup()

    const persisted = JSON.parse(sessionStorage.getItem('home:scroll-state')!) as HomeScrollSnapshot
    expect(persisted).toMatchObject({
      pathname: '/',
      search: '?view=timeline',
      view: 'timeline',
      locale: 'en',
      query: '',
      archivedVisible: false,
      x: 10,
      y: 420,
    })

    document.documentElement.setAttribute('data-home-scroll-restoring', 'true')
    const secondCleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
        onRestoreTierSelected: tier => tiers.push(tier),
      },
    })
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 10, y: 420 })
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
    expect(sessionStorage.getItem('home:scroll-state')).toBeNull()
    expect(tiers).toEqual(['none', 'reload'])
    secondCleanup()
  })

  it('uses anchorPublicId + anchorOffset and restores archivedVisible on reload when available', () => {
    history.replaceState(null, '', '/ja/')
    document.body.innerHTML = `
      <div data-commission-view-panel="character" data-archived-visibility="visible" data-commission-view-active="true">
        <div data-archived-sections-container="true">
          <div data-commission-entry="true" data-commission-search-key="alice::pub-archived-1"></div>
        </div>
      </div>
    `
    const entry = document.querySelector<HTMLElement>('[data-commission-entry]')!
    vi.spyOn(entry, 'getBoundingClientRect').mockReturnValue({
      top: 40,
      bottom: 340,
      height: 300,
    } as DOMRect)
    vi.stubGlobal('scrollY', 1200)

    const snapshot = captureHomeScrollSnapshot(window, document)
    expect(snapshot).toMatchObject({
      pathname: '/ja/',
      view: 'character',
      locale: 'ja',
      archivedVisible: true,
      anchorPublicId: 'pub-archived-1',
      anchorOffset: 40,
      y: 1200,
    })

    // Simulate reload where archived starts collapsed and the artwork shifted by +25px.
    const panel = document.querySelector<HTMLElement>('[data-commission-view-panel]')!
    panel.dataset.archivedVisibility = 'hidden'
    vi.stubGlobal('scrollY', 0)
    vi.spyOn(entry, 'getBoundingClientRect').mockReturnValue({
      top: 1265,
      bottom: 1565,
      height: 300,
    } as DOMRect)
    sessionStorage.setItem('home:scroll-state', JSON.stringify(snapshot))

    const requestArchivedVisible = vi.fn()
    const restoreScrollPosition = vi.fn()
    const cleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        requestArchivedVisible,
        restoreScrollPosition,
      },
    })

    expect(requestArchivedVisible).toHaveBeenCalledWith(window)
    // 0 + 1265 - 40 = 1225
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 1225 })
    cleanup()
  })

  it('enforces Tier 1 (explicit #hash) over reload and Back/Forward snapshots, and falls through if hash is unknown', () => {
    sessionStorage.setItem('home:scroll-state', JSON.stringify({
      pathname: '/',
      search: '?view=timeline',
      x: 0,
      y: 300,
    }))
    history.replaceState(null, '', '/?view=timeline#section')
    const restoreScrollPosition = vi.fn()
    const onTier = vi.fn()

    const cleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
        onRestoreTierSelected: onTier,
      },
    })
    expect(onTier).toHaveBeenCalledWith('hash')
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('home:scroll-state')).toBeNull()
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
    cleanup()

    // When the hash is explicitly confirmed unknown, reload snapshot (Tier 3) applies.
    sessionStorage.setItem('home:scroll-state', JSON.stringify({
      pathname: '/',
      search: '?view=timeline',
      x: 0,
      y: 300,
    }))
    setHashAnchorState('#section', 'unknown')
    const cleanup2 = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
        onRestoreTierSelected: onTier,
      },
    })
    expect(onTier).toHaveBeenLastCalledWith('reload')
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 300 })
    cleanup2()
  })

  it('enforces Tier 2 (Back/Forward history snapshot) over Tier 3/4', () => {
    const historySnapshot: HomeScrollSnapshot = {
      pathname: '/timeline/',
      search: '?q=summer',
      view: 'timeline',
      locale: 'en',
      query: 'summer',
      archivedVisible: false,
      anchorPublicId: null,
      anchorOffset: null,
      x: 0,
      y: 880,
    }
    history.replaceState(withHomeScrollInHistoryState(null, historySnapshot), '', '/timeline/?q=summer')
    expect(readHistoryScrollSnapshot(window)).toEqual(historySnapshot)

    const restoreScrollPosition = vi.fn()
    const focusInitialSearch = vi.fn()
    const onTier = vi.fn()

    const cleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'back_forward',
        restoreScrollPosition,
        focusInitialSearch,
        onRestoreTierSelected: onTier,
      },
    })

    expect(onTier).toHaveBeenCalledWith('history')
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 880 })
    expect(focusInitialSearch).not.toHaveBeenCalled()
    cleanup()
  })

  it('enforces Tier 4 (coordinated initial ?q= search focus after list commit) and Tier 5 (saved view scroll memory)', () => {
    // Tier 4: fresh navigation with ?q= waits for notifyInitialSearchQueryReady + list commit.
    document.body.innerHTML = '<div id="--------Commissions--------" data-commission-list-hydrated="true"></div>'
    history.replaceState(null, '', '/ja/?q=alice')
    const focusInitialSearch = vi.fn()
    const restoreScrollPosition = vi.fn()
    const onTier = vi.fn()

    const cleanup4 = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
        focusInitialSearch,
        restoreScrollPosition,
        readSavedViewScrollY: () => 500,
        onRestoreTierSelected: onTier,
      },
    })
    expect(onTier).toHaveBeenCalledWith('search-query')
    expect(getHomeScrollRestoreState()).toMatchObject({
      tier: 'search-query',
      initialSearchEligible: true,
      userCancelled: false,
      completed: false,
    })
    // Must not jump prematurely before search filtering & list commit complete.
    expect(focusInitialSearch).not.toHaveBeenCalled()
    expect(restoreScrollPosition).not.toHaveBeenCalled()

    expect(notifyInitialSearchQueryReady({ query: 'alice' })).toBe(true)
    // Still waits for `home:commission-list-committed` on a hydrated list.
    expect(focusInitialSearch).not.toHaveBeenCalled()

    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))
    expect(focusInitialSearch).toHaveBeenCalledOnce()
    expect(getHomeScrollRestoreState().completed).toBe(true)
    // Calling again is a no-op.
    expect(notifyInitialSearchQueryReady({ query: 'alice' })).toBe(false)
    cleanup4()

    // Tier 4 never runs when Tiers 1-3 claimed restoration (e.g. explicit #hash + ?q=).
    focusInitialSearch.mockClear()
    history.replaceState(null, '', '/ja/?q=alice#alice-8962418')
    const cleanupHash = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
        focusInitialSearch,
      },
    })
    expect(getHomeScrollRestoreState().tier).toBe('hash')
    expect(notifyInitialSearchQueryReady({ query: 'alice' })).toBe(false)
    expect(focusInitialSearch).not.toHaveBeenCalled()
    cleanupHash()

    // Tier 4 cancels immediately if user scrolls before notifyInitialSearchQueryReady runs.
    focusInitialSearch.mockClear()
    history.replaceState(null, '', '/ja/?q=alice')
    const cleanupCancel = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
        focusInitialSearch,
      },
    })
    window.dispatchEvent(new WheelEvent('wheel'))
    expect(getHomeScrollRestoreState()).toMatchObject({
      tier: 'search-query',
      initialSearchEligible: false,
      userCancelled: true,
      completed: true,
    })
    expect(notifyInitialSearchQueryReady({ query: 'alice' })).toBe(false)
    expect(focusInitialSearch).not.toHaveBeenCalled()
    cleanupCancel()

    // Tier 4 skips auto-jump when a pre-hydration view-switch intent already positioned the viewport.
    focusInitialSearch.mockClear()
    document.documentElement.setAttribute('data-home-view-switch-prepainted', 'true')
    history.replaceState(null, '', '/timeline/?q=alice')
    const cleanupPrepaintedSwitch = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
        focusInitialSearch,
      },
    })
    expect(document.documentElement.hasAttribute('data-home-view-switch-prepainted')).toBe(false)
    expect(getHomeScrollRestoreState().tier).toBe('none')
    expect(notifyInitialSearchQueryReady({ query: 'alice' })).toBe(false)
    expect(focusInitialSearch).not.toHaveBeenCalled()
    cleanupPrepaintedSwitch()

    // Tier 5: no hash, no history/reload snapshot, no ?q=, saved view scrollY > 0
    document.body.innerHTML = ''
    history.replaceState(null, '', '/timeline/')
    onTier.mockClear()
    const cleanup5 = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
        focusInitialSearch,
        restoreScrollPosition,
        readSavedViewScrollY: view =>
          view === 'timeline'
            ? 540
            : undefined,
        onRestoreTierSelected: onTier,
      },
    })
    expect(onTier).toHaveBeenCalledWith('view-memory')
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 540 })
    cleanup5()
  })

  it('restores in-place popstate history snapshots after archived expansion + list commit and cancels on user input', () => {
    document.body.innerHTML = `
      <div id="--------Commissions--------" data-commission-list-hydrated="true">
        <div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true">
          <div data-archived-sections-container="true" class="hidden">
            <div data-commission-entry="true" data-commission-search-key="alice::pub-arch"></div>
          </div>
        </div>
      </div>
    `
    const entry = document.querySelector<HTMLElement>('[data-commission-entry]')!
    vi.spyOn(entry, 'getBoundingClientRect').mockReturnValue({
      top: 940,
      bottom: 1240,
      height: 300,
    } as DOMRect)

    const snapshot: HomeScrollSnapshot = {
      pathname: '/',
      search: '',
      view: 'character',
      locale: 'en',
      query: '',
      archivedVisible: true,
      anchorPublicId: 'pub-arch',
      anchorOffset: 40,
      x: 0,
      y: 800,
    }
    const requestArchivedVisible = vi.fn()
    const restoreScrollPosition = vi.fn()

    const cancel = restoreHistoryScrollSnapshot(snapshot, {
      requestArchivedVisible,
      restoreScrollPosition,
    })
    expect(requestArchivedVisible).toHaveBeenCalledWith(window)
    expect(restoreScrollPosition).not.toHaveBeenCalled()

    // First commit while archived is still hidden waits for archived expansion commit.
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))
    expect(restoreScrollPosition).not.toHaveBeenCalled()

    // Once archived container is unhidden and committed, anchor offset (0 + 940 - 40 = 900) applies
    // and content-visibility is bypassed so freshly mounted plates measure at true rendered height.
    document.querySelector('[data-archived-sections-container]')!.classList.remove('hidden')
    document.querySelector<HTMLElement>('[data-commission-view-panel]')!.dataset.archivedVisibility = 'visible'
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))
    expect(document.documentElement.dataset.homeCvBypass).toBe('true')
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 900 })
    cancel()
  })

  it('cancels late auto-restore on user wheel, touch, or non-modifier keydown and reveals shell', () => {
    for (const trigger of [
      () => window.dispatchEvent(new WheelEvent('wheel')),
      () => window.dispatchEvent(new Event('touchstart')),
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' })),
    ]) {
      const queued: FrameRequestCallback[] = []
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        queued.push(cb)
        return queued.length
      })
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

      document.documentElement.setAttribute('data-home-scroll-restoring', 'true')
      sessionStorage.setItem('home:scroll-state', JSON.stringify({
        pathname: '/',
        search: '?view=timeline',
        x: 0,
        y: 600,
      }))
      const restoreScrollPosition = vi.fn()
      const cleanup = mountHomeScrollRestore({
        deps: {
          readNavigationType: () => 'reload',
          restoreScrollPosition,
        },
      })

      // Modifier-only keydown must NOT cancel restore.
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }))
      expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(true)

      // Actual user scroll input cancels restore and reveals shell immediately.
      trigger()
      expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)

      // Even if a stale frame callback fires, restore does NOT run.
      for (const cb of queued) cb(0)
      expect(restoreScrollPosition).not.toHaveBeenCalled()
      cleanup()
    }
  })

  it('keeps the 1.5s failsafe reveal when animation frames stall and handles BFCache pageshow', () => {
    // Only fake timeout timers so Sinon never wraps `beforeEach`'s `requestAnimationFrame` spy
    // (restoring a spy created over fake-timer rAF leaks a dead rAF across `isolate: false` files).
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(99)
    sessionStorage.setItem('home:scroll-state', JSON.stringify({
      pathname: '/',
      search: '?view=timeline',
      x: 0,
      y: 300,
    }))
    const cleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition: vi.fn(),
      },
    })

    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(true)
    vi.advanceTimersByTime(1500)
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)

    // Persisted pageshow reveals shell without error.
    document.documentElement.setAttribute('data-home-scroll-restoring', 'true')
    const pageShow = new Event('pageshow') as PageTransitionEvent
    Object.defineProperty(pageShow, 'persisted', { value: true })
    window.dispatchEvent(pageShow)
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
    cleanup()
  })

  it('reveals shell gracefully when sessionStorage access throws', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    })
    const cleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition: vi.fn(),
      },
    })
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
    expect(() => window.dispatchEvent(new Event('beforeunload'))).not.toThrow()
    cleanup()
  })

  it('reveals immediately with zero rAF delay when reloading at y === 0, x === 0 without archived expanded', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame')
    const restoreScrollPosition = vi.fn()
    const onTier = vi.fn()
    sessionStorage.setItem('home:scroll-state', JSON.stringify({
      pathname: '/',
      search: '?view=timeline',
      view: 'timeline',
      locale: 'en',
      query: '',
      archivedVisible: false,
      anchorPublicId: null,
      anchorOffset: null,
      x: 0,
      y: 0,
    }))

    const cleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
        onRestoreTierSelected: onTier,
      },
    })

    expect(onTier).toHaveBeenCalledWith('reload')
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
    expect(rafSpy).not.toHaveBeenCalled()
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    expect(getHomeScrollRestoreState().completed).toBe(true)
    cleanup()
  })

  it('consumes data-home-scroll-prepainted immediately and only refines in 1 rAF when scroll drifted > 2px', () => {
    // Case 1: within 2px tolerance -> no redundant restoreScrollPosition call, shell stays revealed.
    const queued1: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      queued1.push(cb)
      return queued1.length
    })
    document.documentElement.setAttribute('data-home-scroll-prepainted', 'true')
    document.documentElement.removeAttribute('data-home-scroll-restoring')
    vi.stubGlobal('scrollX', 0)
    vi.stubGlobal('scrollY', 421)
    sessionStorage.setItem('home:scroll-state', JSON.stringify({
      pathname: '/',
      search: '?view=timeline',
      x: 0,
      y: 420,
    }))
    const restoreScrollPosition = vi.fn()

    const cleanup1 = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
      },
    })
    expect(document.documentElement.hasAttribute('data-home-scroll-prepainted')).toBe(false)
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
    expect(queued1).toHaveLength(1)
    queued1[0]!(0)
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    cleanup1()

    // Case 2: drifted > 2px on archived deep reload -> single rAF refines to exact anchor position.
    const queued2: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      queued2.push(cb)
      return queued2.length
    })
    history.replaceState(null, '', '/ja/')
    document.body.innerHTML = `
      <div data-commission-view-panel="character" data-archived-visibility="visible" data-commission-view-active="true">
        <div data-commission-entry="true" data-commission-search-key="alice::pub-arch-2"></div>
      </div>
    `
    const entry = document.querySelector<HTMLElement>('[data-commission-entry]')!
    vi.spyOn(entry, 'getBoundingClientRect').mockReturnValue({
      top: 55,
      bottom: 355,
      height: 300,
    } as DOMRect)
    vi.stubGlobal('scrollY', 1200)
    document.documentElement.setAttribute('data-home-scroll-prepainted', 'true')
    sessionStorage.setItem('home:scroll-state', JSON.stringify({
      pathname: '/ja/',
      search: '',
      view: 'character',
      locale: 'ja',
      query: '',
      archivedVisible: true,
      anchorPublicId: 'pub-arch-2',
      anchorOffset: 30,
      x: 0,
      y: 1200,
    }))

    const cleanup2 = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
      },
    })
    expect(queued2).toHaveLength(1)
    queued2[0]!(0)
    // 1200 + 55 - 30 = 1225 (25px drift > 2px tolerance -> refines)
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 1225 })
    cleanup2()

    // Case 3: user scrolls before the single refinement rAF -> cancels refinement immediately.
    restoreScrollPosition.mockClear()
    const queued3: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      queued3.push(cb)
      return queued3.length
    })
    vi.stubGlobal('scrollY', 100)
    document.documentElement.setAttribute('data-home-scroll-prepainted', 'true')
    sessionStorage.setItem('home:scroll-state', JSON.stringify({
      pathname: '/ja/',
      search: '',
      x: 0,
      y: 1200,
    }))

    const cleanup3 = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
      },
    })
    window.dispatchEvent(new WheelEvent('wheel'))
    queued3[0]!(0)
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    expect(getHomeScrollRestoreState().userCancelled).toBe(true)
    cleanup3()
  })

  it('uses a single rAF before scroll + immediate reveal on the non-prepainted fallback path', () => {
    const queued: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      queued.push(cb)
      return queued.length
    })
    sessionStorage.setItem('home:scroll-state', JSON.stringify({
      pathname: '/',
      search: '?view=timeline',
      x: 0,
      y: 500,
    }))
    const restoreScrollPosition = vi.fn()

    const cleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
      },
    })

    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(true)
    expect(queued).toHaveLength(1)

    // Single rAF restores scroll AND reveals immediately (no 3-rAF stall).
    queued[0]!(0)
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 500 })
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
    expect(queued).toHaveLength(1)
    cleanup()
  })

  it('restoreHistoryScrollSnapshot honors expectedState, ignores unrelated commits, supports 250ms fallback, and aborts on superseded navSeq', () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    document.body.innerHTML = `
      <div id="--------Commissions--------" data-commission-list-hydrated="true" data-search-active="false">
        <div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true"></div>
      </div>
    `
    const snapshot: HomeScrollSnapshot = {
      pathname: '/timeline/',
      search: '?q=alice',
      view: 'timeline',
      locale: 'en',
      query: 'alice',
      archivedVisible: false,
      anchorPublicId: null,
      anchorOffset: null,
      x: 0,
      y: 650,
    }
    const tx = getHomeNavigationTransaction()
    const seq = tx.invalidate()
    const restoreScrollPosition = vi.fn()

    // 1. Ignores unrelated commit (character, hasActiveSearch: false) until matching timeline commit arrives.
    const cancel1 = restoreHistoryScrollSnapshot(snapshot, {
      expectedNavSeq: seq,
      expectedState: { viewMode: 'timeline', hasActiveSearch: true },
      restoreScrollPosition,
    })

    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'character', archivedVisible: false, hasActiveSearch: false },
    }))
    expect(restoreScrollPosition).not.toHaveBeenCalled()

    document.getElementById('--------Commissions--------')!.dataset.searchActive = 'true'
    document.querySelector<HTMLElement>('[data-commission-view-panel]')!.dataset.commissionViewPanel = 'timeline'
    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'timeline', archivedVisible: false, hasActiveSearch: true },
    }))
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 650 })
    cancel1()

    // 2. Immediately restores when DOM/store already satisfies expectedState (no wait needed).
    restoreScrollPosition.mockClear()
    homeUiStore.setSearchQuery('alice')
    const cancel2 = restoreHistoryScrollSnapshot(snapshot, {
      expectedNavSeq: seq,
      expectedState: { viewMode: 'timeline', hasActiveSearch: true, query: 'alice' },
      restoreScrollPosition,
    })
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 650 })
    cancel2()

    // 3. Bounded 250ms timeout fallback fires when unchanged match set emits no commit.
    restoreScrollPosition.mockClear()
    document.getElementById('--------Commissions--------')!.dataset.searchActive = 'false'
    const cancel3 = restoreHistoryScrollSnapshot(snapshot, {
      expectedNavSeq: seq,
      expectedState: { viewMode: 'timeline', hasActiveSearch: true },
      commitFallbackTimeoutMs: 250,
      restoreScrollPosition,
    })
    vi.advanceTimersByTime(249)
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 650 })
    cancel3()

    // 4. Superseded navSeq aborts restoration cleanly even when commit or fallback fires.
    restoreScrollPosition.mockClear()
    const cancel4 = restoreHistoryScrollSnapshot(snapshot, {
      expectedNavSeq: seq,
      expectedState: { viewMode: 'timeline', hasActiveSearch: true },
      commitFallbackTimeoutMs: 250,
      restoreScrollPosition,
    })
    tx.invalidate()
    vi.advanceTimersByTime(300)
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    cancel4()
  })

  it('re-aligns Tier 3 reload with active ?q= once on first hasActiveSearch commit and cancels on user scroll', () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    history.replaceState(null, '', '/?q=alice')
    document.body.innerHTML = `
      <div id="--------Commissions--------" data-commission-list-hydrated="true" data-search-active="false">
        <div data-commission-view-panel="character" data-commission-view-active="true">
          <div data-commission-entry="true" data-commission-search-key="alice::pub-q-1"></div>
        </div>
      </div>
    `
    const entry = document.querySelector<HTMLElement>('[data-commission-entry]')!
    vi.spyOn(entry, 'getBoundingClientRect').mockReturnValue({
      top: 1230,
      bottom: 1530,
      height: 300,
    } as DOMRect)

    const reloadSnapshot: HomeScrollSnapshot = {
      pathname: '/',
      search: '?q=alice',
      view: 'character',
      locale: 'en',
      query: 'alice',
      archivedVisible: false,
      anchorPublicId: 'pub-q-1',
      anchorOffset: 30,
      x: 0,
      y: 1200,
    }
    sessionStorage.setItem('home:scroll-state', JSON.stringify(reloadSnapshot))

    const restoreScrollPosition = vi.fn()
    const cleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
      },
    })

    // Initial unfiltered SSR restore lands at 0 + 1230 - 30 = 1200.
    expect(restoreScrollPosition).toHaveBeenCalledTimes(1)
    expect(restoreScrollPosition).toHaveBeenLastCalledWith(window, { x: 0, y: 1200 })

    // Non-search commit (initial hydration) must NOT trigger re-alignment.
    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'character', archivedVisible: false, hasActiveSearch: false },
    }))
    expect(restoreScrollPosition).toHaveBeenCalledTimes(1)

    // Async search filtering hides entries above pub-q-1, shifting its rect.top to 430 (at scrollY 1200 -> target 1600? Simulate scrollY 1200, rect.top -670 -> 1200 + (-670) - 30 = 500).
    vi.stubGlobal('scrollY', 1200)
    vi.spyOn(entry, 'getBoundingClientRect').mockReturnValue({
      top: -670,
      bottom: -370,
      height: 300,
    } as DOMRect)
    document.getElementById('--------Commissions--------')!.dataset.searchActive = 'true'
    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'character', archivedVisible: false, hasActiveSearch: true },
    }))

    expect(restoreScrollPosition).toHaveBeenCalledTimes(2)
    expect(restoreScrollPosition).toHaveBeenLastCalledWith(window, { x: 0, y: 500 })

    // Strictly one-shot: subsequent hasActiveSearch commits do not re-trigger.
    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'character', archivedVisible: false, hasActiveSearch: true },
    }))
    expect(restoreScrollPosition).toHaveBeenCalledTimes(2)
    cleanup()

    // Case 2: user scrolls before search commit -> cancels re-alignment cleanly.
    restoreScrollPosition.mockClear()
    vi.stubGlobal('scrollY', 0)
    document.getElementById('--------Commissions--------')!.dataset.searchActive = 'false'
    sessionStorage.setItem('home:scroll-state', JSON.stringify(reloadSnapshot))
    const cleanup2 = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
      },
    })
    expect(restoreScrollPosition).toHaveBeenCalledTimes(1)

    window.dispatchEvent(new WheelEvent('wheel'))
    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'character', archivedVisible: false, hasActiveSearch: true },
    }))
    expect(restoreScrollPosition).toHaveBeenCalledTimes(1)
    cleanup2()
  })

  it('waits for lazy archived sections to mount on reload before resolving an archived anchorPublicId', () => {
    document.body.innerHTML = `
      <div id="--------Commissions--------" data-catalog-version="v1-test">
        <div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true">
          <div data-archived-sections-container="true" class="hidden"></div>
        </div>
      </div>
    `
    history.replaceState(null, '', '/')
    sessionStorage.setItem('home:scroll-state', JSON.stringify({
      pathname: '/',
      search: '',
      view: 'character',
      locale: 'en',
      query: '',
      archivedVisible: true,
      anchorPublicId: 'pub-archived-lazy',
      anchorOffset: 24,
      x: 0,
      y: 4200,
    }))
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })

    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    try {
      document.documentElement.dataset.homeScrollRestoring = 'true'
      const requestArchivedVisible = vi.fn()
      const restoreScrollPosition = vi.fn()
      const cleanup = mountHomeScrollRestore({
        deps: {
          readNavigationType: () => 'reload',
          requestArchivedVisible,
          restoreScrollPosition,
        },
      })

      expect(requestArchivedVisible).toHaveBeenCalledWith(window)
      // Must not prematurely clamp-scroll before lazy archived sections mount.
      expect(restoreScrollPosition).not.toHaveBeenCalled()

      // Past 1.5s visual failsafe: reveals the shell without firing a premature clamped scroll,
      // and keeps the commit listener alive for a slow catalog mount.
      vi.advanceTimersByTime(1500)
      expect(document.documentElement.dataset.homeScrollRestoring).toBeUndefined()
      expect(restoreScrollPosition).not.toHaveBeenCalled()

      // React mounts archived sections and fires list commit -> restores exact anchor position.
      const panel = document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!
      const archivedContainer = document.querySelector<HTMLElement>('[data-archived-sections-container="true"]')!
      panel.dataset.archivedVisibility = 'visible'
      archivedContainer.classList.remove('hidden')
      archivedContainer.innerHTML = '<section id="bob" data-character-section="true"><article data-commission-entry="true" data-commission-public-id="pub-archived-lazy"></article></section>'
      const entry = archivedContainer.querySelector<HTMLElement>('[data-commission-public-id="pub-archived-lazy"]')!
      vi.spyOn(entry, 'getBoundingClientRect').mockReturnValue({
        top: 524,
        bottom: 824,
        height: 300,
      } as DOMRect)

      window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
        detail: { viewMode: 'character', archivedVisible: true, hasActiveSearch: false },
      }))

      expect(restoreScrollPosition).toHaveBeenCalledTimes(1)
      expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 500 })
      cleanup()
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('cancels late forced reload scroll when the render-blocking rel="expect" guard timed out and cleans up expect link on reveal', () => {
    history.replaceState(null, '', '/')
    const expectLink = document.createElement('link')
    expectLink.rel = 'expect'
    expectLink.href = '#home-scroll-restore-ready'
    expectLink.dataset.homeScrollExpect = 'true'
    document.head.appendChild(expectLink)

    const timerFired = vi.fn()
    const winRecord = window as unknown as Record<string, unknown>
    winRecord.__homeScrollRestoreExpectTimer = window.setTimeout(timerFired, 5000)

    document.documentElement.dataset.homeScrollRestoring = 'true'
    document.documentElement.dataset.homeScrollRestoreTimedOut = 'true'
    sessionStorage.setItem('home:scroll-state', JSON.stringify({
      pathname: '/',
      search: '',
      view: 'character',
      locale: 'en',
      query: '',
      archivedVisible: false,
      anchorPublicId: null,
      anchorOffset: null,
      x: 0,
      y: 1200,
    }))

    const restoreScrollPosition = vi.fn()
    const cleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
      },
    })

    expect(restoreScrollPosition).not.toHaveBeenCalled()
    expect(document.documentElement.dataset.homeScrollRestoring).toBeUndefined()
    expect(document.documentElement.dataset.homeScrollRestoreTimedOut).toBeUndefined()
    expect(document.head.querySelector('link[data-home-scroll-expect="true"]')).toBeNull()
    expect(winRecord.__homeScrollRestoreExpectTimer).toBeNull()
    expect(sessionStorage.getItem('home:scroll-state')).toBeNull()
    expect(getHomeScrollRestoreState()).toMatchObject({
      tier: 'reload',
      userCancelled: true,
      completed: true,
    })

    cleanup()
  })

  it('cancels Tier 4 (?q=) and Tier 5 (view-memory) late forced scrolling when a view-switch rel="expect" guard timed out', () => {
    history.replaceState(null, '', '/timeline/?q=alice')
    document.documentElement.dataset.homeScrollRestoring = 'true'
    document.documentElement.dataset.homeScrollRestoreTimedOut = 'true'

    const focusInitialSearch = vi.fn()
    const restoreScrollPosition = vi.fn()
    const cleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
        focusInitialSearch,
        restoreScrollPosition,
        readSavedViewScrollY: () => 900,
      },
    })

    expect(restoreScrollPosition).not.toHaveBeenCalled()
    expect(notifyInitialSearchQueryReady({ query: 'alice' })).toBe(false)
    expect(focusInitialSearch).not.toHaveBeenCalled()
    expect(document.documentElement.dataset.homeScrollRestoring).toBeUndefined()
    expect(document.documentElement.dataset.homeScrollRestoreTimedOut).toBeUndefined()
    expect(getHomeScrollRestoreState()).toMatchObject({
      tier: 'none',
      initialSearchEligible: false,
      userCancelled: true,
      completed: true,
    })

    cleanup()
  })

  it('keeps archived collapsed on reload when scrolled back up to an active character, and restores expanded when scrolled or focused inside archived', () => {
    history.replaceState(null, '', '/')
    document.body.innerHTML = `
      <div id="--------Commissions--------" data-commission-list-hydrated="true">
        <div data-commission-view-panel="character" data-archived-visibility="visible" data-commission-view-active="true">
          <section id="active-room">
            <div id="active-entry" data-commission-entry="true" data-commission-public-id="pub-active">
              <a id="active-link" href="#active-entry">Active</a>
            </div>
          </section>
          <details id="archived-sec" data-archived-details="true" open>
            <summary>Earlier works</summary>
            <div id="archived-box" data-archived-sections-container="true">
              <section id="archived-room">
                <div id="archived-entry" data-commission-entry="true" data-commission-public-id="pub-arch">
                  <a id="archived-link" href="#archived-entry">Archived</a>
                </div>
              </section>
            </div>
          </details>
        </div>
      </div>
    `
    const activeEntry = document.getElementById('active-entry')!
    const archivedBox = document.getElementById('archived-box')!
    const archivedEntry = document.getElementById('archived-entry')!
    const activeLink = document.getElementById('active-link')!
    const archivedLink = document.getElementById('archived-link')!

    // Case A: Archived is expanded, but user scrolled back up to an active character (focus not in archived).
    vi.spyOn(activeEntry, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 400, height: 300 } as DOMRect)
    vi.spyOn(archivedBox, 'getBoundingClientRect').mockReturnValue({ top: 2400, bottom: 5400, height: 3000 } as DOMRect)
    vi.spyOn(archivedEntry, 'getBoundingClientRect').mockReturnValue({ top: 2500, bottom: 2800, height: 300 } as DOMRect)
    activeLink.focus()
    vi.stubGlobal('scrollY', 320)

    const cleanupPersistActive = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
      },
    })
    window.dispatchEvent(new Event('pagehide'))
    cleanupPersistActive()

    const savedAtActive = JSON.parse(sessionStorage.getItem('home:scroll-state') ?? 'null') as HomeScrollSnapshot
    expect(savedAtActive.archivedVisible).toBe(false)
    expect(savedAtActive.anchorPublicId).toBe('pub-active')

    // Reload from that snapshot must NOT expand archived.
    const requestArchivedOnActiveReload = vi.fn()
    const restoreScrollOnActiveReload = vi.fn()
    document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!.dataset.archivedVisibility = 'hidden'
    const cleanupReloadActive = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        requestArchivedVisible: requestArchivedOnActiveReload,
        restoreScrollPosition: restoreScrollOnActiveReload,
      },
    })
    expect(requestArchivedOnActiveReload).not.toHaveBeenCalled()
    expect(restoreScrollOnActiveReload).toHaveBeenCalledWith(window, { x: 0, y: 320 })
    cleanupReloadActive()

    // Case B: Expanded archived + scrolled inside an archived section -> persists archivedVisible: true -> reload expands & lands.
    document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!.dataset.archivedVisibility = 'visible'
    vi.spyOn(activeEntry, 'getBoundingClientRect').mockReturnValue({ top: -2000, bottom: -1700, height: 300 } as DOMRect)
    vi.spyOn(archivedBox, 'getBoundingClientRect').mockReturnValue({ top: -200, bottom: 2800, height: 3000 } as DOMRect)
    vi.spyOn(archivedEntry, 'getBoundingClientRect').mockReturnValue({ top: 64, bottom: 364, height: 300 } as DOMRect)
    activeLink.blur()
    vi.stubGlobal('scrollY', 3100)

    const cleanupPersistArchived = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
      },
    })
    window.dispatchEvent(new Event('pagehide'))
    cleanupPersistArchived()

    const savedInArchived = JSON.parse(sessionStorage.getItem('home:scroll-state') ?? 'null') as HomeScrollSnapshot
    expect(savedInArchived.archivedVisible).toBe(true)
    expect(savedInArchived.anchorPublicId).toBe('pub-arch')

    const requestArchivedOnArchivedReload = vi.fn()
    const restoreScrollOnArchivedReload = vi.fn()
    document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!.dataset.archivedVisibility = 'hidden'
    const cleanupReloadArchived = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        requestArchivedVisible: requestArchivedOnArchivedReload,
        restoreScrollPosition: restoreScrollOnArchivedReload,
      },
    })
    expect(requestArchivedOnArchivedReload).toHaveBeenCalledWith(window)
    expect(restoreScrollOnArchivedReload).toHaveBeenCalledWith(window, { x: 0, y: 3100 })
    cleanupReloadArchived()

    // Case C: Expanded archived + keyboard focus inside archived container -> persists archivedVisible: true.
    document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!.dataset.archivedVisibility = 'visible'
    vi.spyOn(activeEntry, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 400, height: 300 } as DOMRect)
    vi.spyOn(archivedBox, 'getBoundingClientRect').mockReturnValue({ top: 2400, bottom: 5400, height: 3000 } as DOMRect)
    vi.spyOn(archivedEntry, 'getBoundingClientRect').mockReturnValue({ top: 2500, bottom: 2800, height: 300 } as DOMRect)
    archivedLink.focus()
    vi.stubGlobal('scrollY', 320)

    const cleanupPersistFocused = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
      },
    })
    window.dispatchEvent(new Event('pagehide'))
    cleanupPersistFocused()

    const savedFocused = JSON.parse(sessionStorage.getItem('home:scroll-state') ?? 'null') as HomeScrollSnapshot
    expect(savedFocused.archivedVisible).toBe(true)
  })
})
