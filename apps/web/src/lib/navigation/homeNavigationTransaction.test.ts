// @vitest-environment jsdom
import { makeMockRect } from '@features/home/testUtils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  captureHomeScrollSnapshot,
  createHomeNavigationTransaction,
  getHomeNavigationTransaction,
  HOME_HISTORY_SCROLL_STATE_FIELD,
  readHomeScrollFromHistoryState,
  resetHomeNavigationTransaction,
  withHomeScrollInHistoryState,
} from './homeNavigationTransaction'

describe('homeNavigationTransaction', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetHomeNavigationTransaction()
    window.history.replaceState(null, '', '/')
    vi.stubGlobal('scrollX', 0)
    vi.stubGlobal('scrollY', 0)
  })

  afterEach(() => {
    resetHomeNavigationTransaction()
    document.body.innerHTML = ''
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('invalidates stale async tokens across monotonic navigation sequences and pushes locale switches', () => {
    window.history.replaceState({ custom: 1 }, '', '/timeline/?q=rain#alice-8962418')
    const pushSpy = vi.spyOn(window.history, 'pushState')
    const tx = createHomeNavigationTransaction({ win: window })
    const first = tx.beginAsync()
    const bgFetch = tx.captureToken()
    expect(first.isCurrent() && bgFetch.isCurrent() && bgFetch.seq === first.seq).toBe(true)

    const second = tx.beginAsync()
    expect(first.isCurrent()).toBe(false)
    expect(second.isCurrent()).toBe(true)

    const commit = tx.commitLocaleSwitch('ja')
    expect(pushSpy).toHaveBeenCalledOnce()
    expect(commit).toMatchObject({
      reason: 'locale',
      localeChanged: true,
      viewChanged: false,
      restoreScrollY: null,
      url: '/ja/timeline/?q=rain#alice-8962418',
    })

    tx.invalidate()
    expect(second.isCurrent()).toBe(false)
    tx.dispose()
  })

  it('flushes debounced ?q= before pushState, debounces search via replaceState, and cancels cleanly', () => {
    const existingState = { routerKey: 'abc' }
    window.history.replaceState(existingState, '', '/ja/timeline/?ref=1#timeline-year-2025')
    const replaceSpy = vi.spyOn(window.history, 'replaceState')
    const pushSpy = vi.spyOn(window.history, 'pushState')
    const tx = createHomeNavigationTransaction({ win: window, searchDebounceMs: 300 })

    tx.scheduleSearchQuery('a')
    vi.advanceTimersByTime(150)
    tx.scheduleSearchQuery('alice')
    vi.advanceTimersByTime(299)
    expect(replaceSpy).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(replaceSpy).toHaveBeenCalledWith(existingState, '', '/ja/timeline/?ref=1&q=alice#timeline-year-2025')
    expect(pushSpy).not.toHaveBeenCalled()

    replaceSpy.mockClear()
    tx.scheduleSearchQuery('bob')
    expect(tx.clearSearchQuery().reason).toBe('search-clear')
    expect(replaceSpy).toHaveBeenCalledWith(existingState, '', '/ja/timeline/?ref=1#timeline-year-2025')

    tx.scheduleSearchQuery('transient')
    expect(tx.cancelPendingSearchQuery()).toBe(true)
    replaceSpy.mockClear()
    vi.advanceTimersByTime(500)
    expect(replaceSpy).not.toHaveBeenCalled()

    // Flush pending query onto leaving entry BEFORE pushState on view switch.
    tx.scheduleSearchQuery('summer')
    tx.commitViewSwitch('character', { source: 'inline-tabs' })
    expect(replaceSpy).toHaveBeenCalledWith(existingState, '', '/ja/timeline/?ref=1&q=summer#timeline-year-2025')
    expect(pushSpy).toHaveBeenCalledWith(existingState, '', '/ja/?ref=1&q=summer')
    tx.dispose()
  })

  it('handles popstate without writing history, preserves draft on hash-only popstate, and stays BFCache safe', () => {
    window.history.replaceState(null, '', '/?q=old')
    const tx = createHomeNavigationTransaction({ win: window, searchDebounceMs: 300 })
    const unmount = tx.mount()
    expect(tx.mount()).toBe(unmount)

    const commits: Array<{ reason: string, preserveUncommittedInput: boolean, snapshot: unknown }> = []
    tx.subscribe(e => commits.push({ reason: e.reason, preserveUncommittedInput: e.preserveUncommittedInput, snapshot: e.historyScrollSnapshot }))

    tx.scheduleSearchQuery('uncommitted')
    const replaceSpy = vi.spyOn(window.history, 'replaceState')
    const pushSpy = vi.spyOn(window.history, 'pushState')

    window.history.replaceState(null, '', '/?q=old#alice-8962418')
    replaceSpy.mockClear()
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(pushSpy).not.toHaveBeenCalled()
    expect(tx.hasPendingSearchQuery()).toBe(true)
    expect(commits.at(-1)).toMatchObject({ reason: 'hash-only', preserveUncommittedInput: true })

    const snapshot = {
      pathname: '/ja/timeline/',
      search: '?q=back',
      view: 'timeline' as const,
      locale: 'ja' as const,
      query: 'back',
      archivedVisible: false,
      anchorPublicId: 'pub-1',
      anchorOffset: 24,
      x: 0,
      y: 777,
    }
    const backState = withHomeScrollInHistoryState({ keep: true }, snapshot)
    window.history.replaceState(backState, '', '/ja/timeline/?q=back')
    replaceSpy.mockClear()
    window.dispatchEvent(new PopStateEvent('popstate', { state: backState }))
    expect(tx.hasPendingSearchQuery()).toBe(false)
    expect(commits.at(-1)?.snapshot).toEqual(snapshot)
    expect(readHomeScrollFromHistoryState(backState)).toEqual(snapshot)
    expect(HOME_HISTORY_SCROLL_STATE_FIELD in backState).toBe(true)

    // BFCache persisted pagehide/pageshow keeps listeners active and never overwrites scroll.
    const pageHide = Object.assign(new Event('pagehide'), { persisted: true })
    const pageShow = Object.assign(new Event('pageshow'), { persisted: true })
    window.dispatchEvent(pageHide)
    window.dispatchEvent(pageShow)
    expect(commits.at(-1)?.reason).toBe('bfcache')

    window.history.replaceState(null, '', '/ja/')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(commits.at(-1)?.reason).toBe('popstate')

    unmount()
    tx.dispose()
  })

  it('stamps distinct per-entry scroll snapshots across 3 switches + 3 backs and strips stale snapshots on search', () => {
    const stack: Array<{ url: string, state: unknown }> = [
      { url: '/', state: null },
    ]
    let idx = 0
    const realReplace = window.history.replaceState.bind(window.history)
    const realPush = window.history.pushState.bind(window.history)
    vi.spyOn(window.history, 'replaceState').mockImplementation((state, u, url) => {
      stack[idx] = {
        url: String(url ?? stack[idx]!.url),
        state,
      }
      realReplace(state, u, url)
    })
    vi.spyOn(window.history, 'pushState').mockImplementation((state, u, url) => {
      stack.splice(idx + 1)
      stack.push({
        url: String(url ?? '/'),
        state,
      })
      idx = stack.length - 1
      realPush(state, u, url)
    })

    document.body.innerHTML = `<div data-commission-view-panel="character" data-archived-visibility="visible" data-commission-view-active="true"><div data-archived-sections-container="true"><section data-character-section="true"><div data-commission-entry="true" data-commission-search-key="alice::pub-a"></div></section></div></div>`
    vi.spyOn(document.querySelector('[data-commission-entry]')!, 'getBoundingClientRect').mockReturnValue(makeMockRect(18, 300))

    const tx = getHomeNavigationTransaction()
    const unmount = tx.mount()
    for (const [y, mode] of [
      [111, 'timeline'],
      [222, 'character'],
      [333, 'timeline'],
    ] as const) {
      vi.stubGlobal('scrollY', y)
      tx.commitViewSwitch(mode)
    }

    const poppedYs: Array<number | null> = []
    tx.subscribe((e) => {
      if (e.reason === 'popstate')
        poppedYs.push(e.restoreScrollY)
    })
    for (let i = 0; i < 3; i += 1) {
      idx -= 1
      realReplace(stack[idx]!.state, '', stack[idx]!.url)
      window.dispatchEvent(new PopStateEvent('popstate', { state: stack[idx]!.state }))
    }
    expect(poppedYs).toEqual([333, 222, 111])

    // Search-input/clear strips stale __homeNavScroll while keeping unrelated state keys; mismatched popstate snapshot is ignored.
    const stale = {
      pathname: '/',
      search: '?q=old',
      view: 'character' as const,
      locale: 'en' as const,
      query: 'old',
      archivedVisible: false,
      anchorPublicId: null,
      anchorOffset: null,
      x: 0,
      y: 555,
    }
    realReplace(withHomeScrollInHistoryState({ keepKey: 'yes' }, stale), '', '/?q=old')
    const tx2 = createHomeNavigationTransaction({ win: window, searchDebounceMs: 0 })
    const unmount2 = tx2.mount()
    tx2.scheduleSearchQuery('new')
    expect(readHomeScrollFromHistoryState(window.history.state)).toBeNull()
    expect((window.history.state as Record<string, unknown>).keepKey).toBe('yes')

    const mismatched: unknown[] = []
    tx2.subscribe((e) => {
      if (e.reason === 'popstate')
        mismatched.push(e.historyScrollSnapshot)
    })
    const mismatchState = withHomeScrollInHistoryState(null, stale)
    realReplace(mismatchState, '', '/?q=different')
    window.dispatchEvent(new PopStateEvent('popstate', { state: mismatchState }))
    expect(mismatched).toEqual([null])

    unmount2()
    tx2.dispose()
    unmount()
  })

  it.each([
    [
      'scrolled at active room',
      {
        activeTop: 120,
        archBoxTop: 2400,
        archTop: 2500,
        focus: 'active',
        activeHidden: false,
      },
      false,
      'pub-active',
    ],
    [
      'scrolled past archived into footer',
      {
        activeTop: -4000,
        archBoxTop: -3200,
        archTop: -1500,
        focus: 'none',
        activeHidden: false,
      },
      false,
      null,
    ],
    [
      'scrolled inside archived section',
      {
        activeTop: -2000,
        archBoxTop: -200,
        archTop: 48,
        focus: 'none',
        activeHidden: false,
      },
      true,
      'pub-arch',
    ],
    [
      'keyboard focus inside archived container',
      {
        activeTop: 120,
        archBoxTop: 2400,
        archTop: 2500,
        focus: 'archived',
        activeHidden: false,
      },
      true,
      'pub-active',
    ],
    [
      'archived-only search scrolled above viewport',
      {
        activeTop: 120,
        archBoxTop: 920,
        archTop: 960,
        focus: 'none',
        activeHidden: true,
      },
      false,
      'pub-arch',
    ],
  ] as const)('captureHomeScrollSnapshot archivedVisible heuristic (%s)', (_label, cfg, expectedArchived, expectedAnchor) => {
    vi.stubGlobal('innerHeight', 800)
    document.body.innerHTML = `
      <div data-commission-view-panel="character" data-archived-visibility="visible" data-commission-view-active="true">
        <section id="active-room" data-character-section="true">
          <div id="active-entry" data-commission-entry="true" data-commission-public-id="pub-active" class="${cfg.activeHidden ? 'hidden' : ''}">
            <a id="active-link" href="#active-entry">Active</a>
          </div>
        </section>
        <div id="archived-box" data-archived-sections-container="true">
          <section id="archived-room" data-character-section="true">
            <div id="archived-entry" data-commission-entry="true" data-commission-public-id="pub-arch">
              <a id="archived-link" href="#archived-entry">Archived</a>
            </div>
          </section>
        </div>
      </div>
    `
    vi.spyOn(document.getElementById('active-entry')!, 'getBoundingClientRect').mockReturnValue(makeMockRect(cfg.activeTop, 300))
    vi.spyOn(document.getElementById('archived-box')!, 'getBoundingClientRect').mockReturnValue(makeMockRect(cfg.archBoxTop, 3000))
    vi.spyOn(document.getElementById('archived-entry')!, 'getBoundingClientRect').mockReturnValue(makeMockRect(cfg.archTop, 300))
    if (cfg.focus === 'active')
      document.getElementById('active-link')!.focus()
    else if (cfg.focus === 'archived')
      document.getElementById('archived-link')!.focus()

    expect(captureHomeScrollSnapshot(window, document)).toMatchObject({
      archivedVisible: expectedArchived,
      anchorPublicId: expectedAnchor,
    })
  })

  it('skips card measurements inside completely above-fold sections while preserving below-fold fallback', () => {
    document.body.innerHTML = `
      <div data-commission-view-panel="character" data-commission-view-active="true">
        <section id="above" data-character-section="true">
          <div id="above-card" data-commission-entry="true" data-commission-public-id="pub-above"></div>
        </section>
        <section id="below" data-character-section="true">
          <div id="below-card" data-commission-entry="true" data-commission-public-id="pub-below"></div>
        </section>
      </div>
    `
    const aboveSection = document.getElementById('above')!
    const belowSection = document.getElementById('below')!
    const aboveCard = document.getElementById('above-card')!
    const belowCard = document.getElementById('below-card')!

    vi.spyOn(aboveSection, 'getBoundingClientRect').mockReturnValue(makeMockRect(-1200, 800))
    vi.spyOn(belowSection, 'getBoundingClientRect').mockReturnValue(makeMockRect(1200, 600))
    const aboveCardRectSpy = vi.spyOn(aboveCard, 'getBoundingClientRect').mockReturnValue(makeMockRect(-900, 300))
    vi.spyOn(belowCard, 'getBoundingClientRect').mockReturnValue(makeMockRect(1260, 300))
    vi.stubGlobal('innerHeight', 800)

    const snapshot = captureHomeScrollSnapshot(window, document)
    expect(aboveCardRectSpy).not.toHaveBeenCalled()
    expect(snapshot.anchorPublicId).toBe('pub-below')
    expect(snapshot.anchorOffset).toBe(1260)
  })
})
