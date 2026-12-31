// @vitest-environment jsdom
import type { HomeScrollRestoreTier, HomeScrollSnapshot } from './homeScrollRestore'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { makeMockRect } from '@features/home/testUtils'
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

function createSnapshot(overrides: Partial<HomeScrollSnapshot> = {}): HomeScrollSnapshot {
  return {
    pathname: '/',
    search: '?view=timeline',
    view: 'timeline',
    locale: 'en',
    query: '',
    archivedVisible: false,
    anchorPublicId: null,
    anchorOffset: null,
    x: 0,
    y: 420,
    ...overrides,
  }
}

function mountPanelFixture({
  view = 'character',
  archivedVisibility = 'hidden',
  searchActive = 'false',
  entryHtml = '',
  hydrated = true,
}: {
  view?: 'character' | 'timeline'
  archivedVisibility?: 'hidden' | 'visible'
  searchActive?: 'true' | 'false'
  entryHtml?: string
  hydrated?: boolean
} = {}) {
  document.body.innerHTML = `
    <div id="--------Commissions--------" ${hydrated ? 'data-commission-list-hydrated="true"' : 'data-catalog-version="v1-test"'} data-search-active="${searchActive}">
      <div data-commission-view-panel="${view}" data-archived-visibility="${archivedVisibility}" data-commission-view-active="true">
        <div data-archived-sections-container="true" class="${archivedVisibility === 'hidden'
          ? 'hidden'
          : ''}">
          ${entryHtml}
        </div>
      </div>
    </div>
  `
}

function queueRaf() {
  const queued: FrameRequestCallback[] = []
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    queued.push(cb)
    return queued.length
  })
  return queued
}

describe('mountHomeScrollRestore', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    document.head.querySelectorAll('link[data-home-scroll-expect="true"]').forEach(el => el.remove())
    document.documentElement.removeAttribute('data-home-scroll-prepainted')
    delete document.documentElement.dataset.homeCvBypass
    delete document.documentElement.dataset.homeScrollRestoreTimedOut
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

  it('persists rich scroll snapshots once on unload and restores on matching reload (Tier 3), with zero-rAF reveal at y=0 and single-rAF fallback', () => {
    vi.stubGlobal('scrollX', 10)
    vi.stubGlobal('scrollY', 420)
    const restoreScrollPosition = vi.fn()
    const tiers: HomeScrollRestoreTier[] = []

    const firstCleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
        restoreScrollPosition,
        onRestoreTierSelected: t => tiers.push(t),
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

    expect(JSON.parse(sessionStorage.getItem('home:scroll-state')!)).toMatchObject({
      pathname: '/',
      search: '?view=timeline',
      view: 'timeline',
      locale: 'en',
      archivedVisible: false,
      x: 10,
      y: 420,
    })

    // Non-prepainted reload uses a single rAF before scroll + immediate reveal.
    const queued = queueRaf()
    document.documentElement.setAttribute('data-home-scroll-restoring', 'true')
    const secondCleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
        onRestoreTierSelected: t => tiers.push(t),
      },
    })
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(true)
    expect(queued).toHaveLength(1)
    queued[0]!(0)
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 10, y: 420 })
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
    expect(sessionStorage.getItem('home:scroll-state')).toBeNull()
    expect(tiers).toEqual(['none', 'reload'])
    secondCleanup()

    // Reloading at y === 0, x === 0 without archived expanded reveals immediately with zero rAF delay.
    restoreScrollPosition.mockClear()
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame')
    rafSpy.mockClear()
    sessionStorage.setItem('home:scroll-state', JSON.stringify(createSnapshot({ x: 0, y: 0 })))
    const zeroCleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
      },
    })
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
    expect(rafSpy).not.toHaveBeenCalled()
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    expect(getHomeScrollRestoreState().completed).toBe(true)
    zeroCleanup()
  })

  it('captures and restores anchorPublicId + anchorOffset and archivedVisible on reload', () => {
    history.replaceState(null, '', '/ja/')
    mountPanelFixture({
      archivedVisibility: 'visible',
      entryHtml: '<div data-commission-entry="true" data-commission-search-key="alice::pub-archived-1"></div>',
    })
    const entry = document.querySelector<HTMLElement>('[data-commission-entry]')!
    vi.spyOn(entry, 'getBoundingClientRect').mockReturnValue(makeMockRect(40, 300))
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

    document.querySelector<HTMLElement>('[data-commission-view-panel]')!.dataset.archivedVisibility = 'hidden'
    vi.stubGlobal('scrollY', 0)
    vi.spyOn(entry, 'getBoundingClientRect').mockReturnValue(makeMockRect(1265, 300))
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
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 1225 })
    cleanup()
  })

  it('enforces Tier 1 (#hash, with unknown-hash fallthrough) and Tier 2 (Back/Forward history snapshot)', () => {
    sessionStorage.setItem('home:scroll-state', JSON.stringify(createSnapshot({ y: 300 })))
    history.replaceState(null, '', '/?view=timeline#section')
    const restoreScrollPosition = vi.fn()
    const onTier = vi.fn()

    const c1 = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
        onRestoreTierSelected: onTier,
      },
    })
    expect(onTier).toHaveBeenCalledWith('hash')
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('home:scroll-state')).toBeNull()
    c1()

    sessionStorage.setItem('home:scroll-state', JSON.stringify(createSnapshot({ y: 300 })))
    setHashAnchorState('#section', 'unknown')
    const cUnknown = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
        onRestoreTierSelected: onTier,
      },
    })
    expect(onTier).toHaveBeenLastCalledWith('reload')
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 300 })
    cUnknown()

    const historySnapshot = createSnapshot({
      pathname: '/timeline/',
      search: '?q=summer',
      query: 'summer',
      y: 880,
    })
    history.replaceState(withHomeScrollInHistoryState(null, historySnapshot), '', '/timeline/?q=summer')
    expect(readHistoryScrollSnapshot(window)).toEqual(historySnapshot)

    restoreScrollPosition.mockClear()
    const focusInitialSearch = vi.fn()
    const c2 = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'back_forward',
        restoreScrollPosition,
        focusInitialSearch,
        onRestoreTierSelected: onTier,
      },
    })
    expect(onTier).toHaveBeenLastCalledWith('history')
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 880 })
    expect(focusInitialSearch).not.toHaveBeenCalled()
    c2()
  })

  it('enforces Tier 4 (coordinated ?q= search focus + cancellations) and Tier 5 (saved view scroll memory)', () => {
    mountPanelFixture()
    history.replaceState(null, '', '/ja/?q=alice')
    const focusInitialSearch = vi.fn()
    const restoreScrollPosition = vi.fn()
    const onTier = vi.fn()

    const c4 = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
        focusInitialSearch,
        restoreScrollPosition,
        readSavedViewScrollY: () => 500,
        onRestoreTierSelected: onTier,
      },
    })
    expect(onTier).toHaveBeenCalledWith('search-query')
    expect(focusInitialSearch).not.toHaveBeenCalled()
    expect(notifyInitialSearchQueryReady({ query: 'alice' })).toBe(true)
    expect(focusInitialSearch).not.toHaveBeenCalled()
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))
    expect(focusInitialSearch).toHaveBeenCalledOnce()
    expect(notifyInitialSearchQueryReady({ query: 'alice' })).toBe(false)
    c4()

    // Explicit #hash or user scroll or view-switch prepaint skips Tier 4.
    focusInitialSearch.mockClear()
    history.replaceState(null, '', '/ja/?q=alice#alice-8962418')
    const cHash = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
        focusInitialSearch,
      },
    })
    expect(getHomeScrollRestoreState().tier).toBe('hash')
    expect(notifyInitialSearchQueryReady({ query: 'alice' })).toBe(false)
    cHash()

    history.replaceState(null, '', '/ja/?q=alice')
    const cWheel = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
        focusInitialSearch,
      },
    })
    window.dispatchEvent(new WheelEvent('wheel'))
    expect(getHomeScrollRestoreState()).toMatchObject({ initialSearchEligible: false, userCancelled: true, completed: true })
    expect(notifyInitialSearchQueryReady({ query: 'alice' })).toBe(false)
    cWheel()

    document.documentElement.setAttribute('data-home-view-switch-prepainted', 'true')
    history.replaceState(null, '', '/timeline/?q=alice')
    const cPrepainted = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
        focusInitialSearch,
      },
    })
    expect(document.documentElement.hasAttribute('data-home-view-switch-prepainted')).toBe(false)
    expect(getHomeScrollRestoreState().tier).toBe('none')
    cPrepainted()

    // Tier 5: saved view scroll memory.
    document.body.innerHTML = ''
    history.replaceState(null, '', '/timeline/')
    onTier.mockClear()
    const c5 = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
        focusInitialSearch,
        restoreScrollPosition,
        readSavedViewScrollY: view => (view === 'timeline'
          ? 540
          : undefined),
        onRestoreTierSelected: onTier,
      },
    })
    expect(onTier).toHaveBeenCalledWith('view-memory')
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 540 })
    c5()
  })

  it('restoreHistoryScrollSnapshot waits for archived expansion + expectedState, supports 250ms fallback, and aborts on superseded navSeq', () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    mountPanelFixture({
      archivedVisibility: 'hidden',
      entryHtml: '<div data-commission-entry="true" data-commission-search-key="alice::pub-arch"></div>',
    })
    vi.spyOn(document.querySelector<HTMLElement>('[data-commission-entry]')!, 'getBoundingClientRect')
      .mockReturnValue(makeMockRect(940, 300))

    const requestArchivedVisible = vi.fn()
    const restoreScrollPosition = vi.fn()
    const cancelArch = restoreHistoryScrollSnapshot(
      createSnapshot({
        pathname: '/',
        search: '',
        view: 'character',
        archivedVisible: true,
        anchorPublicId: 'pub-arch',
        anchorOffset: 40,
        y: 800,
      }),
      { requestArchivedVisible, restoreScrollPosition },
    )
    expect(requestArchivedVisible).toHaveBeenCalledWith(window)
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))
    expect(restoreScrollPosition).not.toHaveBeenCalled()

    document.querySelector('[data-archived-sections-container]')!.classList.remove('hidden')
    document.querySelector<HTMLElement>('[data-commission-view-panel]')!.dataset.archivedVisibility = 'visible'
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))
    expect(document.documentElement.dataset.homeCvBypass).toBe('true')
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 900 })
    cancelArch()

    // expectedState filter + immediate match + 250ms fallback + superseded navSeq abort.
    restoreScrollPosition.mockClear()
    const tx = getHomeNavigationTransaction()
    const seq = tx.invalidate()
    const timelineSnap = createSnapshot({
      pathname: '/timeline/',
      search: '?q=alice',
      query: 'alice',
      y: 650,
    })

    const c1 = restoreHistoryScrollSnapshot(timelineSnap, {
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
    c1()

    restoreScrollPosition.mockClear()
    homeUiStore.setSearchQuery('alice')
    const c2 = restoreHistoryScrollSnapshot(timelineSnap, {
      expectedNavSeq: seq,
      expectedState: { viewMode: 'timeline', hasActiveSearch: true, query: 'alice' },
      restoreScrollPosition,
    })
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 650 })
    c2()

    restoreScrollPosition.mockClear()
    document.getElementById('--------Commissions--------')!.dataset.searchActive = 'false'
    const c3 = restoreHistoryScrollSnapshot(timelineSnap, {
      expectedNavSeq: seq,
      expectedState: { viewMode: 'timeline', hasActiveSearch: true },
      commitFallbackTimeoutMs: 250,
      restoreScrollPosition,
    })
    vi.advanceTimersByTime(249)
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 650 })
    c3()

    restoreScrollPosition.mockClear()
    const c4 = restoreHistoryScrollSnapshot(timelineSnap, {
      expectedNavSeq: seq,
      expectedState: { viewMode: 'timeline', hasActiveSearch: true },
      commitFallbackTimeoutMs: 250,
      restoreScrollPosition,
    })
    tx.invalidate()
    vi.advanceTimersByTime(300)
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    c4()
  })

  it('cancels late auto-restore on user input (ignoring Shift), enforces 1.5s failsafe & BFCache pageshow, and tolerates storage errors', () => {
    for (const trigger of [
      () => window.dispatchEvent(new WheelEvent('wheel')),
      () => window.dispatchEvent(new Event('touchstart')),
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' })),
    ]) {
      const queued = queueRaf()
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
      document.documentElement.setAttribute('data-home-scroll-restoring', 'true')
      sessionStorage.setItem('home:scroll-state', JSON.stringify(createSnapshot({ y: 600 })))
      const restoreScrollPosition = vi.fn()
      const cleanup = mountHomeScrollRestore({
        deps: {
          readNavigationType: () => 'reload',
          restoreScrollPosition,
        },
      })

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }))
      expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(true)

      trigger()
      expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
      for (const cb of queued) cb(0)
      expect(restoreScrollPosition).not.toHaveBeenCalled()
      cleanup()
    }

    // 1.5s failsafe + BFCache pageshow.
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(99)
    document.documentElement.setAttribute('data-home-scroll-restoring', 'true')
    sessionStorage.setItem('home:scroll-state', JSON.stringify(createSnapshot({ y: 300 })))
    const failsafeCleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition: vi.fn(),
      },
    })
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(true)
    vi.advanceTimersByTime(1500)
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)

    document.documentElement.setAttribute('data-home-scroll-restoring', 'true')
    const pageShow = new Event('pageshow') as PageTransitionEvent
    Object.defineProperty(pageShow, 'persisted', { value: true })
    window.dispatchEvent(pageShow)
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
    failsafeCleanup()

    // sessionStorage access throwing reveals gracefully.
    vi.stubGlobal('sessionStorage', {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
      removeItem: () => { throw new Error('blocked') },
    })
    const errCleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition: vi.fn(),
      },
    })
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
    expect(() => window.dispatchEvent(new Event('beforeunload'))).not.toThrow()
    errCleanup()
  })

  it.each([
    {
      name: 'within 2px tolerance skips redundant scroll',
      scrollY: 421,
      cancelWheel: false,
      expectedY: null,
    },
    {
      name: 'drifted > 2px refines in 1 rAF',
      scrollY: 1200,
      cancelWheel: false,
      expectedY: 1225,
    },
    {
      name: 'user wheel cancels refinement',
      scrollY: 100,
      cancelWheel: true,
      expectedY: null,
    },
  ])('consumes data-home-scroll-prepainted: $name', ({ scrollY, cancelWheel, expectedY }) => {
    const queued = queueRaf()
    history.replaceState(null, '', '/ja/')
    mountPanelFixture({
      archivedVisibility: 'visible',
      entryHtml: '<div data-commission-entry="true" data-commission-search-key="alice::pub-arch-2"></div>',
    })
    vi.spyOn(document.querySelector<HTMLElement>('[data-commission-entry]')!, 'getBoundingClientRect')
      .mockReturnValue(makeMockRect(55, 300))

    document.documentElement.setAttribute('data-home-scroll-prepainted', 'true')
    document.documentElement.removeAttribute('data-home-scroll-restoring')
    vi.stubGlobal('scrollY', scrollY)

    const snapshot = expectedY === 1225
      ? createSnapshot({
          pathname: '/ja/',
          search: '',
          view: 'character',
          locale: 'ja',
          archivedVisible: true,
          anchorPublicId: 'pub-arch-2',
          anchorOffset: 30,
          y: 1200,
        })
      : createSnapshot({
          pathname: '/ja/',
          search: '',
          view: 'character',
          locale: 'ja',
          y: cancelWheel ? 1200 : 420,
        })
    sessionStorage.setItem('home:scroll-state', JSON.stringify(snapshot))

    const restoreScrollPosition = vi.fn()
    const cleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
      },
    })
    expect(document.documentElement.hasAttribute('data-home-scroll-prepainted')).toBe(false)
    expect(queued).toHaveLength(1)

    if (cancelWheel)
      window.dispatchEvent(new WheelEvent('wheel'))
    queued[0]!(0)

    if (expectedY === null) {
      expect(restoreScrollPosition).not.toHaveBeenCalled()
      if (cancelWheel)
        expect(getHomeScrollRestoreState().userCancelled).toBe(true)
    }
    else {
      expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: expectedY })
    }
    cleanup()
  })

  it('re-aligns Tier 3 ?q= reload once on first hasActiveSearch commit and waits for lazy archived mount past 1.5s failsafe', () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })

    // 1. Tier 3 ?q= one-shot re-alignment + wheel cancellation.
    history.replaceState(null, '', '/?q=alice')
    mountPanelFixture({
      archivedVisibility: 'visible',
      entryHtml: '<div data-commission-entry="true" data-commission-search-key="alice::pub-q-1"></div>',
    })
    const entry = document.querySelector<HTMLElement>('[data-commission-entry]')!
    vi.spyOn(entry, 'getBoundingClientRect').mockReturnValue(makeMockRect(1230, 300))

    const qSnap = createSnapshot({
      pathname: '/',
      search: '?q=alice',
      view: 'character',
      query: 'alice',
      anchorPublicId: 'pub-q-1',
      anchorOffset: 30,
      y: 1200,
    })
    sessionStorage.setItem('home:scroll-state', JSON.stringify(qSnap))

    const restoreScrollPosition = vi.fn()
    const cleanupQ = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
      },
    })
    expect(restoreScrollPosition).toHaveBeenCalledTimes(1)

    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'character', archivedVisible: false, hasActiveSearch: false },
    }))
    expect(restoreScrollPosition).toHaveBeenCalledTimes(1)

    vi.stubGlobal('scrollY', 1200)
    vi.spyOn(entry, 'getBoundingClientRect').mockReturnValue(makeMockRect(-670, 300))
    document.getElementById('--------Commissions--------')!.dataset.searchActive = 'true'
    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'character', archivedVisible: false, hasActiveSearch: true },
    }))
    expect(restoreScrollPosition).toHaveBeenCalledTimes(2)
    expect(restoreScrollPosition).toHaveBeenLastCalledWith(window, { x: 0, y: 500 })

    // Strictly one-shot.
    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'character', archivedVisible: false, hasActiveSearch: true },
    }))
    expect(restoreScrollPosition).toHaveBeenCalledTimes(2)
    cleanupQ()

    // Wheel cancels re-alignment.
    restoreScrollPosition.mockClear()
    vi.stubGlobal('scrollY', 0)
    document.getElementById('--------Commissions--------')!.dataset.searchActive = 'false'
    sessionStorage.setItem('home:scroll-state', JSON.stringify(qSnap))
    const cleanupQCancel = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
      },
    })
    window.dispatchEvent(new WheelEvent('wheel'))
    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'character', archivedVisible: false, hasActiveSearch: true },
    }))
    expect(restoreScrollPosition).toHaveBeenCalledTimes(1)
    cleanupQCancel()

    // 2. Lazy archived reload waits past 1.5s visual failsafe for list commit.
    history.replaceState(null, '', '/')
    mountPanelFixture({ hydrated: false, archivedVisibility: 'hidden' })
    sessionStorage.setItem('home:scroll-state', JSON.stringify(createSnapshot({
      pathname: '/',
      search: '',
      view: 'character',
      archivedVisible: true,
      anchorPublicId: 'pub-archived-lazy',
      anchorOffset: 24,
      y: 4200,
    })))
    document.documentElement.dataset.homeScrollRestoring = 'true'
    const requestArchivedVisible = vi.fn()
    restoreScrollPosition.mockClear()
    const cleanupLazy = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        requestArchivedVisible,
        restoreScrollPosition,
      },
    })

    expect(requestArchivedVisible).toHaveBeenCalledWith(window)
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1500)
    expect(document.documentElement.dataset.homeScrollRestoring).toBeUndefined()
    expect(restoreScrollPosition).not.toHaveBeenCalled()

    const panel = document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!
    const archivedContainer = document.querySelector<HTMLElement>('[data-archived-sections-container="true"]')!
    panel.dataset.archivedVisibility = 'visible'
    archivedContainer.classList.remove('hidden')
    archivedContainer.innerHTML = '<section id="bob" data-character-section="true"><article data-commission-entry="true" data-commission-public-id="pub-archived-lazy"></article></section>'
    vi.spyOn(archivedContainer.querySelector<HTMLElement>('[data-commission-public-id]')!, 'getBoundingClientRect')
      .mockReturnValue(makeMockRect(524, 300))

    window.dispatchEvent(new CustomEvent('home:commission-list-committed', {
      detail: { viewMode: 'character', archivedVisible: true, hasActiveSearch: false },
    }))
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 0, y: 500 })
    cleanupLazy()
  })

  it.each([
    {
      mode: 'reload' as const,
      url: '/',
      navType: 'reload' as const,
      expectedTier: 'reload' as const,
    },
    {
      mode: 'view-switch' as const,
      url: '/timeline/?q=alice',
      navType: 'navigate' as const,
      expectedTier: 'none' as const,
    },
  ])('cancels late forced scrolling when render-blocking rel="expect" timed out ($mode)', ({ mode, url, navType, expectedTier }) => {
    history.replaceState(null, '', url)
    const expectLink = document.createElement('link')
    expectLink.rel = 'expect'
    expectLink.href = '#home-scroll-restore-ready'
    expectLink.dataset.homeScrollExpect = 'true'
    document.head.appendChild(expectLink)

    const winRecord = window as unknown as Record<string, unknown>
    winRecord.__homeScrollRestoreExpectTimer = window.setTimeout(() => {}, 5000)
    document.documentElement.dataset.homeScrollRestoring = 'true'
    document.documentElement.dataset.homeScrollRestoreTimedOut = 'true'
    if (mode === 'reload') {
      sessionStorage.setItem('home:scroll-state', JSON.stringify(createSnapshot({
        pathname: '/',
        search: '',
        view: 'character',
        y: 1200,
      })))
    }

    const focusInitialSearch = vi.fn()
    const restoreScrollPosition = vi.fn()
    const cleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => navType,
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
    expect(document.head.querySelector('link[data-home-scroll-expect="true"]')).toBeNull()
    expect(winRecord.__homeScrollRestoreExpectTimer).toBeNull()
    expect(getHomeScrollRestoreState()).toMatchObject({ tier: expectedTier, userCancelled: true, completed: true })
    cleanup()
  })
})
