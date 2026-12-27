// @vitest-environment jsdom
import type { HomeScrollRestoreTier, HomeScrollSnapshot } from './homeScrollRestore'
import { resetHashAnchorState, setHashAnchorState } from '@lib/navigation/hashAnchor'
import {
  resetHomeNavigationTransaction,
  withHomeScrollInHistoryState,
} from '@lib/navigation/homeNavigationTransaction'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  captureHomeScrollSnapshot,
  mountHomeScrollRestore,
  readHistoryScrollSnapshot,
} from './homeScrollRestore'

describe('mountHomeScrollRestore', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    sessionStorage.clear()
    resetHashAnchorState()
    resetHomeNavigationTransaction()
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

    window.dispatchEvent(new Event('pagehide'))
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
        <div data-commission-entry="true" data-commission-search-key="alice::pub-archived-1"></div>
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

  it('enforces Tier 4 (initial ?q= search focus) and Tier 5 (saved view scroll memory)', () => {
    // Tier 4: fresh navigation with ?q=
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
    expect(focusInitialSearch).toHaveBeenCalledOnce()
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    cleanup4()

    // Tier 5: no hash, no history/reload snapshot, no ?q=, saved view scrollY > 0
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
    vi.useFakeTimers()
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
})
