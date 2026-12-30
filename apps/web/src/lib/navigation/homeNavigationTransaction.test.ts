// @vitest-environment jsdom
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
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('invalidates stale async tokens across monotonic navigation sequences', () => {
    const tx = createHomeNavigationTransaction({ win: window })
    const first = tx.beginAsync()
    const bgFetch = tx.captureToken()

    expect(first.isCurrent()).toBe(true)
    expect(bgFetch.isCurrent()).toBe(true)
    expect(bgFetch.seq).toBe(first.seq)

    const second = tx.beginAsync()
    expect(second.seq).toBeGreaterThan(first.seq)
    expect(first.isCurrent()).toBe(false)
    expect(bgFetch.isCurrent()).toBe(false)
    expect(second.isCurrent()).toBe(true)

    tx.invalidate()
    expect(second.isCurrent()).toBe(false)
    tx.dispose()
  })

  it('pushes history on locale switch while preserving view, query, valid hash, and scroll', () => {
    window.history.replaceState({ custom: 1 }, '', '/timeline/?q=rain#alice-8962418')
    const pushSpy = vi.spyOn(window.history, 'pushState')
    const tx = createHomeNavigationTransaction({ win: window })
    const events: string[] = []
    tx.subscribe(e => events.push(`${e.reason}:${e.url}`))

    const commit = tx.commitLocaleSwitch('ja')
    expect(pushSpy).toHaveBeenCalledOnce()
    expect(window.location.pathname).toBe('/ja/timeline/')
    expect(window.location.search).toBe('?q=rain')
    expect(window.location.hash).toBe('#alice-8962418')
    expect(commit.reason).toBe('locale')
    expect(commit.localeChanged).toBe(true)
    expect(commit.viewChanged).toBe(false)
    expect(commit.restoreScrollY).toBeNull()
    expect(events).toEqual(['locale:/ja/timeline/?q=rain#alice-8962418'])
    tx.dispose()
  })

  it('flushes pending debounced ?q= before pushState on view switch, preserves shallow/inline-tabs scroll, and lands deep switches at list entry', () => {
    document.body.innerHTML = `
      <div id="commission-search"></div>
      <div id="--------Commissions--------"></div>
    `
    const searchEl = document.getElementById('commission-search')!
    const listRoot = document.getElementById('--------Commissions--------')!
    // Deep scroll in Character: search is at docY 460 (460 - 1200 = -740), list root top is -620.
    vi.spyOn(searchEl, 'getBoundingClientRect').mockReturnValue({
      top: -740,
      bottom: -680,
      height: 60,
    } as DOMRect)
    vi.spyOn(listRoot, 'getBoundingClientRect').mockReturnValue({
      top: -620,
      bottom: 1800,
      height: 2420,
    } as DOMRect)

    window.history.replaceState(null, '', '/#alice')
    vi.stubGlobal('scrollY', 1200)

    const replaceSpy = vi.spyOn(window.history, 'replaceState')
    const pushSpy = vi.spyOn(window.history, 'pushState')
    const tx = createHomeNavigationTransaction({ win: window, searchDebounceMs: 300 })

    tx.scheduleSearchQuery('summer')
    expect(tx.hasPendingSearchQuery()).toBe(true)
    expect(window.location.search).toBe('')

    // Deep view switch before the 300ms search debounce fires -> lands at list entry (460 - 24 = 436).
    const toTimeline = tx.commitViewSwitch('timeline', { source: 'sidebar' })
    expect(tx.hasPendingSearchQuery()).toBe(false)
    // Pending query was flushed onto leaving entry via replaceState BEFORE pushState.
    expect(replaceSpy).toHaveBeenCalledWith(null, '', '/?q=summer#alice')
    expect(pushSpy).toHaveBeenCalledWith(null, '', '/timeline/?q=summer')
    expect(window.location.pathname).toBe('/timeline/')
    expect(window.location.search).toBe('?q=summer')
    // Character section hash `#alice` was filtered out across views.
    expect(window.location.hash).toBe('')
    expect(toTimeline.restoreScrollY).toBe(436)
    expect(tx.getSavedViewScrollY('character', 'summer')).toBe(1200)

    // Advancing timers later must NOT trigger any late replaceState on the timeline entry.
    replaceSpy.mockClear()
    vi.advanceTimersByTime(500)
    expect(replaceSpy).not.toHaveBeenCalled()

    // Shallow scroll (list root still visible at top >= 0): switching back preserves scroll (null -> 0px drift).
    vi.stubGlobal('scrollY', 450)
    vi.spyOn(listRoot, 'getBoundingClientRect').mockReturnValue({
      top: 40,
      bottom: 2400,
      height: 2360,
    } as DOMRect)
    const backToCharShallow = tx.commitViewSwitch('character', { source: 'sidebar' })
    expect(window.location.pathname).toBe('/')
    expect(window.location.search).toBe('?q=summer')
    expect(backToCharShallow.restoreScrollY).toBeNull()

    // Inline tabs ALWAYS preserve scroll even if list root top is negative.
    vi.spyOn(listRoot, 'getBoundingClientRect').mockReturnValue({
      top: -50,
      bottom: 2400,
      height: 2450,
    } as DOMRect)
    const toTimelineInline = tx.commitViewSwitch('timeline', { source: 'inline-tabs' })
    expect(toTimelineInline.restoreScrollY).toBeNull()

    tx.dispose()
    document.body.innerHTML = ''
  })

  it('debounces search input via replaceState preserving history.state and cancels immediately on clear', () => {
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
    expect(replaceSpy).toHaveBeenCalledWith(
      existingState,
      '',
      '/ja/timeline/?ref=1&q=alice#timeline-year-2025',
    )
    expect(pushSpy).not.toHaveBeenCalled()

    // Schedule another input, then clear immediately before debounce fires.
    replaceSpy.mockClear()
    tx.scheduleSearchQuery('bob')
    const clearCommit = tx.clearSearchQuery()
    expect(clearCommit.reason).toBe('search-clear')
    expect(replaceSpy).toHaveBeenCalledWith(
      existingState,
      '',
      '/ja/timeline/?ref=1#timeline-year-2025',
    )
    expect(tx.hasPendingSearchQuery()).toBe(false)

    // No stale timer fires afterwards.
    replaceSpy.mockClear()
    vi.advanceTimersByTime(500)
    expect(replaceSpy).not.toHaveBeenCalled()

    // Cancelling a pending search query stops the debounce timer without writing history.
    expect(tx.cancelPendingSearchQuery()).toBe(false)
    tx.scheduleSearchQuery('transient')
    expect(tx.hasPendingSearchQuery()).toBe(true)
    expect(tx.cancelPendingSearchQuery()).toBe(true)
    expect(tx.hasPendingSearchQuery()).toBe(false)
    vi.advanceTimersByTime(500)
    expect(replaceSpy).not.toHaveBeenCalled()
    tx.dispose()
  })

  it('handles popstate without writing history, keeps uncommitted input on hash-only changes, and invalidates in-flight async', () => {
    window.history.replaceState(null, '', '/?q=old')
    const tx = createHomeNavigationTransaction({ win: window, searchDebounceMs: 300 })
    const unmount = tx.mount()
    const commits: Array<{ reason: string, preserveUncommittedInput: boolean, query: string }> = []
    tx.subscribe((event) => {
      commits.push({
        reason: event.reason,
        preserveUncommittedInput: event.preserveUncommittedInput,
        query: event.location.query,
      })
    })

    // Start typing (uncommitted debounced input).
    tx.scheduleSearchQuery('uncommitted')
    const replaceSpy = vi.spyOn(window.history, 'replaceState')
    const pushSpy = vi.spyOn(window.history, 'pushState')

    // Simulate hash-only popstate: uncommitted input must stay pending!
    window.history.replaceState(null, '', '/?q=old#alice-8962418')
    replaceSpy.mockClear()
    window.dispatchEvent(new PopStateEvent('popstate'))

    expect(pushSpy).not.toHaveBeenCalled()
    expect(replaceSpy).not.toHaveBeenCalled()
    expect(tx.hasPendingSearchQuery()).toBe(true)
    expect(commits.at(-1)).toEqual({
      reason: 'hash-only',
      preserveUncommittedInput: true,
      query: 'old',
    })

    // Simulate Back to a different ?q= and route with a saved history scroll snapshot.
    const asyncToken = tx.beginAsync()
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

    let receivedSnapshot = null
    tx.subscribe((event) => {
      receivedSnapshot = event.historyScrollSnapshot
    })
    window.dispatchEvent(new PopStateEvent('popstate', { state: backState }))

    expect(pushSpy).not.toHaveBeenCalled()
    expect(replaceSpy).not.toHaveBeenCalled()
    expect(asyncToken.isCurrent()).toBe(false)
    expect(tx.hasPendingSearchQuery()).toBe(false)
    expect(receivedSnapshot).toEqual(snapshot)
    expect(readHomeScrollFromHistoryState(backState)).toEqual(snapshot)
    expect((backState as Record<string, unknown>).keep).toBe(true)
    expect(HOME_HISTORY_SCROLL_STATE_FIELD in backState).toBe(true)

    unmount()
    tx.dispose()
  })

  it('stays BFCache safe: idempotent mount, keeps listeners on persisted pagehide, and never overwrites scroll on persisted pageshow', () => {
    const tx = createHomeNavigationTransaction({ win: window })
    const unmount1 = tx.mount()
    const unmount2 = tx.mount()
    expect(unmount1).toBe(unmount2)

    const reasons: Array<{ reason: string, restoreScrollY: number | null }> = []
    tx.subscribe((event) => {
      reasons.push({ reason: event.reason, restoreScrollY: event.restoreScrollY })
    })

    const pageHide = new Event('pagehide') as PageTransitionEvent
    Object.defineProperty(pageHide, 'persisted', { value: true })
    window.dispatchEvent(pageHide)

    const pageShow = new Event('pageshow') as PageTransitionEvent
    Object.defineProperty(pageShow, 'persisted', { value: true })
    window.dispatchEvent(pageShow)

    expect(reasons).toEqual([
      { reason: 'bfcache', restoreScrollY: null },
    ])

    // Listeners remain active after persisted pagehide/pageshow.
    window.history.replaceState(null, '', '/ja/')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(reasons.at(-1)?.reason).toBe('popstate')

    unmount1()
    tx.dispose()
  })

  it('stamps distinct per-entry scroll snapshots in default transaction so 3 sequential switches + 3 backs restore [333, 222, 111]', () => {
    // Track a simulated browser history stack mirroring pushState / replaceState.
    const stack: Array<{ url: string, state: unknown }> = [
      { url: '/', state: null },
    ]
    let index = 0
    const realReplace = window.history.replaceState.bind(window.history)
    const realPush = window.history.pushState.bind(window.history)

    vi.spyOn(window.history, 'replaceState').mockImplementation((state, unused, url) => {
      stack[index] = {
        url: String(url ?? stack[index]!.url),
        state,
      }
      realReplace(state, unused, url)
    })
    vi.spyOn(window.history, 'pushState').mockImplementation((state, unused, url) => {
      stack.splice(index + 1)
      stack.push({
        url: String(url ?? '/'),
        state,
      })
      index = stack.length - 1
      realPush(state, unused, url)
    })

    document.body.innerHTML = `
      <div data-commission-view-panel="character" data-archived-visibility="visible" data-commission-view-active="true">
        <div data-archived-sections-container="true">
          <div data-commission-entry="true" data-commission-search-key="alice::pub-a"></div>
        </div>
      </div>
    `
    const entry = document.querySelector<HTMLElement>('[data-commission-entry]')!
    vi.spyOn(entry, 'getBoundingClientRect').mockReturnValue({
      top: 18,
      bottom: 318,
      height: 300,
    } as DOMRect)

    // Default singleton must wire captureHomeScrollSnapshot automatically.
    const tx = getHomeNavigationTransaction()
    const unmount = tx.mount()

    // Entry 0: `/` scrolled to y=111 (archivedVisible: true, anchor pub-a @ +18) -> switch to `/timeline/`
    vi.stubGlobal('scrollX', 5)
    vi.stubGlobal('scrollY', 111)
    tx.commitViewSwitch('timeline')

    // Entry 1: `/timeline/` scrolled to y=222 -> switch to `/`
    vi.stubGlobal('scrollX', 0)
    vi.stubGlobal('scrollY', 222)
    tx.commitViewSwitch('character')

    // Entry 2: `/` scrolled to y=333 -> switch to `/timeline/`
    vi.stubGlobal('scrollX', 0)
    vi.stubGlobal('scrollY', 333)
    tx.commitViewSwitch('timeline')

    expect(stack).toHaveLength(4)

    const poppedYs: Array<number | null> = []
    const poppedSnapshots: Array<ReturnType<typeof readHomeScrollFromHistoryState>> = []
    tx.subscribe((event) => {
      if (event.reason === 'popstate') {
        poppedYs.push(event.restoreScrollY)
        poppedSnapshots.push(event.historyScrollSnapshot)
      }
    })

    // Simulate 3 sequential browser Back navigations.
    for (let step = 0; step < 3; step += 1) {
      index -= 1
      const target = stack[index]!
      realReplace(target.state, '', target.url)
      window.dispatchEvent(new PopStateEvent('popstate', { state: target.state }))
    }

    expect(poppedYs).toEqual([333, 222, 111])
    expect(poppedSnapshots.map(snap => snap?.y)).toEqual([333, 222, 111])
    expect(poppedSnapshots[2]).toMatchObject({
      pathname: '/',
      view: 'character',
      archivedVisible: true,
      anchorPublicId: 'pub-a',
      anchorOffset: 18,
      x: 5,
      y: 111,
    })

    unmount()
  })

  it('records archivedVisible: true ONLY when scroll position/anchor or focus is genuinely inside archived container', () => {
    document.body.innerHTML = `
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
      <footer id="colophon">Colophon</footer>
    `
    const activeEntry = document.getElementById('active-entry')!
    const archivedBox = document.getElementById('archived-box')!
    const archivedEntry = document.getElementById('archived-entry')!
    const activeLink = document.getElementById('active-link')!
    const archivedLink = document.getElementById('archived-link')!

    // 1. Expanded archived, scrolled back up to active character room, focus not in archived -> archivedVisible: false.
    vi.spyOn(activeEntry, 'getBoundingClientRect').mockReturnValue({ top: 120, bottom: 420, height: 300 } as DOMRect)
    vi.spyOn(archivedBox, 'getBoundingClientRect').mockReturnValue({ top: 2400, bottom: 5400, height: 3000 } as DOMRect)
    vi.spyOn(archivedEntry, 'getBoundingClientRect').mockReturnValue({ top: 2500, bottom: 2800, height: 300 } as DOMRect)
    activeLink.focus()
    vi.stubGlobal('scrollY', 0)
    expect(captureHomeScrollSnapshot(window, document)).toMatchObject({
      archivedVisible: false,
      anchorPublicId: 'pub-active',
    })

    // 2. Expanded archived, scrolled past archived into footer below (`archivedBox.bottom <= 0`) -> archivedVisible: false.
    vi.spyOn(activeEntry, 'getBoundingClientRect').mockReturnValue({ top: -4000, bottom: -3700, height: 300 } as DOMRect)
    vi.spyOn(archivedBox, 'getBoundingClientRect').mockReturnValue({ top: -3200, bottom: -100, height: 3100 } as DOMRect)
    vi.spyOn(archivedEntry, 'getBoundingClientRect').mockReturnValue({ top: -1500, bottom: -1200, height: 300 } as DOMRect)
    activeLink.blur()
    vi.stubGlobal('scrollY', 6200)
    expect(captureHomeScrollSnapshot(window, document)).toMatchObject({
      archivedVisible: false,
      anchorPublicId: null,
    })

    // 3. Expanded archived, scrolled inside archived section (`anchorInArchived`) -> archivedVisible: true.
    vi.spyOn(activeEntry, 'getBoundingClientRect').mockReturnValue({ top: -2000, bottom: -1700, height: 300 } as DOMRect)
    vi.spyOn(archivedBox, 'getBoundingClientRect').mockReturnValue({ top: -200, bottom: 2800, height: 3000 } as DOMRect)
    vi.spyOn(archivedEntry, 'getBoundingClientRect').mockReturnValue({ top: 48, bottom: 348, height: 300 } as DOMRect)
    vi.stubGlobal('scrollY', 3100)
    expect(captureHomeScrollSnapshot(window, document)).toMatchObject({
      archivedVisible: true,
      anchorPublicId: 'pub-arch',
      anchorOffset: 48,
    })

    // 4. Expanded archived, keyboard focus inside archived container -> archivedVisible: true even if scrolled above.
    vi.spyOn(activeEntry, 'getBoundingClientRect').mockReturnValue({ top: 120, bottom: 420, height: 300 } as DOMRect)
    vi.spyOn(archivedBox, 'getBoundingClientRect').mockReturnValue({ top: 2400, bottom: 5400, height: 3000 } as DOMRect)
    vi.spyOn(archivedEntry, 'getBoundingClientRect').mockReturnValue({ top: 2500, bottom: 2800, height: 300 } as DOMRect)
    archivedLink.focus()
    expect(captureHomeScrollSnapshot(window, document)).toMatchObject({
      archivedVisible: true,
      anchorPublicId: 'pub-active',
    })

    // 5. Archived-only search expanded, scrolled back to scrollY === 0 with first archived entry
    // completely below the viewport (`rect.top >= innerHeight`) and focus outside archived -> archivedVisible: false.
    activeEntry.classList.add('hidden')
    archivedLink.blur()
    vi.stubGlobal('innerHeight', 800)
    vi.stubGlobal('scrollY', 0)
    vi.spyOn(archivedBox, 'getBoundingClientRect').mockReturnValue({ top: 920, bottom: 3920, height: 3000 } as DOMRect)
    vi.spyOn(archivedEntry, 'getBoundingClientRect').mockReturnValue({ top: 960, bottom: 1260, height: 300 } as DOMRect)
    expect(captureHomeScrollSnapshot(window, document)).toMatchObject({
      archivedVisible: false,
      anchorPublicId: 'pub-arch',
      anchorOffset: 960,
    })
  })

  it('strips stale __homeNavScroll on search-input/search-clear and rejects mismatched history snapshots on popstate', () => {
    const staleSnapshot = {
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
    window.history.replaceState(
      withHomeScrollInHistoryState({ keepKey: 'yes' }, staleSnapshot),
      '',
      '/?q=old',
    )
    const tx = createHomeNavigationTransaction({ win: window, searchDebounceMs: 0 })
    const unmount = tx.mount()

    // Search input strips stale __homeNavScroll while keeping unrelated state keys.
    tx.scheduleSearchQuery('new')
    expect(readHomeScrollFromHistoryState(window.history.state)).toBeNull()
    expect((window.history.state as Record<string, unknown>).keepKey).toBe('yes')

    // Re-stamp a snapshot, then clear search -> strips stale snapshot too.
    window.history.replaceState(
      withHomeScrollInHistoryState({ keepKey: 'yes' }, staleSnapshot),
      '',
      '/?q=new',
    )
    tx.clearSearchQuery()
    expect(readHomeScrollFromHistoryState(window.history.state)).toBeNull()
    expect((window.history.state as Record<string, unknown>).keepKey).toBe('yes')

    // On popstate, a snapshot whose query/pathname mismatches the current URL is discarded.
    const received: Array<ReturnType<typeof readHomeScrollFromHistoryState>> = []
    tx.subscribe((event) => {
      if (event.reason === 'popstate') {
        received.push(event.historyScrollSnapshot)
      }
    })
    const mismatchedState = withHomeScrollInHistoryState(null, staleSnapshot)
    window.history.replaceState(mismatchedState, '', '/?q=different')
    window.dispatchEvent(new PopStateEvent('popstate', { state: mismatchedState }))
    expect(received).toEqual([null])

    unmount()
    tx.dispose()
  })
})
