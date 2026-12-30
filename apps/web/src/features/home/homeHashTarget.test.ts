// @vitest-environment jsdom
import {
  ARCHIVED_CHARACTERS_COLLAPSED_EVENT,
  ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { homeUiStore, setSearchProjection } from '@features/home/store/homeUiStoreCore'
import { getHashAnchorLifecycle, resetHashAnchorState } from '@lib/navigation/hashAnchor'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountHomeHashTarget } from './homeHashTarget'

describe('homeHashTarget', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    delete document.documentElement.dataset.homeCvBypass
    history.replaceState(null, '', '/')
    homeUiStore.reset()
    resetHashAnchorState()
  })

  afterEach(() => {
    delete document.documentElement.dataset.homeCvBypass
    homeUiStore.reset()
    resetHashAnchorState()
    vi.restoreAllMocks()
  })

  it('reveals archived sections when needed, marks lifecycle pending -> resolved, and scrolls on hashchange', () => {
    document.body.innerHTML = `
      <div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true">
        <div data-archived-sections-container="true">
          <article id="archived-item"></article>
        </div>
      </div>
    `
    const showSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    let queuedFrame: FrameRequestCallback | null = null
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      queuedFrame = cb
      return 7
    })
    const scrollToHashWithoutWrite = vi.fn(() => true)

    const cleanup = mountHomeHashTarget({
      deps: { scrollToHashWithoutWrite },
    })
    history.replaceState(null, '', '/#archived-item')
    window.dispatchEvent(new Event('hashchange'))

    expect(showSpy).toHaveBeenCalledOnce()
    expect(homeUiStore.getSnapshot().archivedVisible).toBe(true)
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#archived-item', state: 'pending', filteredOut: false })
    expect(scrollToHashWithoutWrite).not.toHaveBeenCalled()

    queuedFrame!(0)
    expect(scrollToHashWithoutWrite).toHaveBeenCalledWith('#archived-item', document)
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#archived-item', state: 'resolved', filteredOut: false })

    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    cleanup()
  })

  it('marks filter-hidden hash target as failed (filteredOut: true) without scrolling, then resolves when filter clears', () => {
    document.body.innerHTML = `
      <div data-commission-view-panel="character" data-commission-view-active="true">
        <section id="alpha">
          <article id="alpha-1234567" data-commission-entry="true" class="hidden"></article>
        </section>
      </div>
    `
    history.replaceState(null, '', '/?q=other#alpha-1234567')
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
    const scrollToHashWithoutWrite = vi.fn(() => true)

    const cleanup = mountHomeHashTarget({
      deps: { scrollToHashWithoutWrite },
    })

    expect(scrollToHashWithoutWrite).not.toHaveBeenCalled()
    expect(getHashAnchorLifecycle()).toMatchObject({
      hash: '#alpha-1234567',
      state: 'failed',
      filteredOut: true,
    })

    // Clearing the filter unhides the entry and re-evaluates the hash target automatically.
    document.getElementById('alpha-1234567')!.classList.remove('hidden')
    setSearchProjection({
      matchedPublicIds: null,
      visibleSectionIds: null,
      hasActiveSearch: false,
      hiddenArchivedMatchedCount: 0,
    })
    // Trigger store change from active -> inactive
    setSearchProjection({
      matchedPublicIds: new Set(['x']),
      visibleSectionIds: new Set(['alpha']),
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 0,
    })
    setSearchProjection({
      matchedPublicIds: null,
      visibleSectionIds: null,
      hasActiveSearch: false,
      hiddenArchivedMatchedCount: 0,
    })

    expect(scrollToHashWithoutWrite).toHaveBeenCalledWith('#alpha-1234567', document)
    expect(getHashAnchorLifecycle()).toMatchObject({
      hash: '#alpha-1234567',
      state: 'resolved',
      filteredOut: false,
    })
    cleanup()
  })

  it('intercepts same-hash primary clicks without preventing modified or cross-hash navigation', () => {
    document.body.innerHTML = `
      <a id="same" href="#item-1">Same</a>
      <a id="other" href="#item-2">Other</a>
      <a id="disabled" href="#item-2" aria-disabled="true">Disabled</a>
      <div id="item-1"></div>
      <div id="item-2"></div>
    `
    history.replaceState(null, '', '/#item-1')
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
    const scrollToHashWithoutWrite = vi.fn(() => true)
    const cleanup = mountHomeHashTarget({
      deps: { scrollToHashWithoutWrite },
    })
    scrollToHashWithoutWrite.mockClear()

    const sameLink = document.getElementById('same')!
    const ctrlClick = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
    sameLink.dispatchEvent(ctrlClick)
    expect(ctrlClick.defaultPrevented).toBe(false)
    expect(document.documentElement.dataset.homeCvBypass).toBeUndefined()

    const disabledClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    document.getElementById('disabled')!.dispatchEvent(disabledClick)
    expect(disabledClick.defaultPrevented).toBe(false)
    expect(document.documentElement.dataset.homeCvBypass).toBeUndefined()

    const primarySameClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    sameLink.dispatchEvent(primarySameClick)
    expect(primarySameClick.defaultPrevented).toBe(true)
    expect(document.documentElement.dataset.homeCvBypass).toBe('true')
    expect(scrollToHashWithoutWrite).toHaveBeenCalledWith('#item-1', document)

    // Cross-hash click bypasses offscreen content-visibility synchronously before native jump.
    delete document.documentElement.dataset.homeCvBypass
    const otherClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    document.getElementById('other')!.dispatchEvent(otherClick)
    expect(otherClick.defaultPrevented).toBe(false)
    expect(document.documentElement.dataset.homeCvBypass).toBe('true')
    cleanup()
  })

  it('waits for post-commit DOM on hydrated cross-view /timeline/#archived -> / switch and expands archived before resolving', () => {
    document.body.innerHTML = `
      <div id="--------Commissions--------" data-commission-list-hydrated="true">
        <div data-commission-view-panel="timeline" data-commission-view-active="true">
          <section id="timeline-year-2025">
            <article id="n-yuta-a4e82a4" data-commission-entry="true"></article>
          </section>
        </div>
      </div>
    `
    history.replaceState(null, '', '/timeline/#n-yuta-a4e82a4')
    homeUiStore.setViewMode('date')

    const queuedFrames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      queuedFrames.push(cb)
      return queuedFrames.length
    })
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    const scrollToHashWithoutWrite = vi.fn(() => true)
    const showSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)

    const cleanup = mountHomeHashTarget({
      deps: { scrollToHashWithoutWrite },
    })

    // Initial mount on timeline resolves normally once its frame runs.
    queuedFrames.shift()!(0)
    expect(scrollToHashWithoutWrite).toHaveBeenCalledTimes(1)
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#n-yuta-a4e82a4', state: 'resolved' })
    scrollToHashWithoutWrite.mockClear()

    // Switch view from /timeline/#n-yuta-a4e82a4 -> /#n-yuta-a4e82a4 BEFORE React commits character DOM.
    history.replaceState(null, '', '/#n-yuta-a4e82a4')
    homeUiStore.setViewMode('character')

    // Must stay pending and NOT scroll stale timeline DOM before React commits.
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#n-yuta-a4e82a4', state: 'pending', filteredOut: false })
    expect(scrollToHashWithoutWrite).not.toHaveBeenCalled()
    expect(showSpy).not.toHaveBeenCalled()

    // React commits Character DOM with #n-yuta-a4e82a4 inside collapsed archived container.
    document.getElementById('--------Commissions--------')!.innerHTML = `
      <div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true">
        <div data-archived-sections-container="true" class="hidden">
          <article id="n-yuta-a4e82a4" data-commission-entry="true"></article>
        </div>
      </div>
    `
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))

    // Must request archived expansion, keep state pending, and NOT scroll while archived is still hidden.
    expect(showSpy).toHaveBeenCalledOnce()
    expect(homeUiStore.getSnapshot().archivedVisible).toBe(true)
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#n-yuta-a4e82a4', state: 'pending', filteredOut: false })
    expect(scrollToHashWithoutWrite).not.toHaveBeenCalled()

    // React commits expanded archived DOM and dispatches committed event -> resolves synchronously
    // inside the layout commit with zero extra rAF delay (eliminating 1-frame cross-view flash).
    const framesBeforeCommit = queuedFrames.length
    const panel = document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!
    const archivedContainer = document.querySelector<HTMLElement>('[data-archived-sections-container="true"]')!
    panel.dataset.archivedVisibility = 'visible'
    archivedContainer.classList.remove('hidden')
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))

    expect(queuedFrames.length).toBe(framesBeforeCommit)
    expect(scrollToHashWithoutWrite).toHaveBeenCalledWith('#n-yuta-a4e82a4', document)
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#n-yuta-a4e82a4', state: 'resolved', filteredOut: false })
    expect(cancelSpy).toBeDefined()

    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    cleanup()
  })

  it('waits for post-commit DOM when clearing a search filter that hid an explicit hash target', () => {
    document.body.innerHTML = `
      <div id="--------Commissions--------" data-commission-list-hydrated="true">
        <div data-commission-view-panel="character" data-commission-view-active="true">
          <section id="alpha" data-character-section="true">
            <article id="alpha-1234567" data-commission-entry="true" class="hidden"></article>
          </section>
        </div>
      </div>
    `
    history.replaceState(null, '', '/?q=other#alpha-1234567')
    setSearchProjection({
      matchedPublicIds: new Set(['other-id']),
      visibleSectionIds: new Set(['alpha']),
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 0,
    })

    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
    const scrollToHashWithoutWrite = vi.fn(() => true)

    const cleanup = mountHomeHashTarget({
      deps: { scrollToHashWithoutWrite },
    })
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#alpha-1234567', state: 'failed', filteredOut: true })
    expect(scrollToHashWithoutWrite).not.toHaveBeenCalled()

    // Store clears filter BEFORE React removes `.hidden` from the card.
    setSearchProjection({
      matchedPublicIds: null,
      visibleSectionIds: null,
      hasActiveSearch: false,
      hiddenArchivedMatchedCount: 0,
    })
    // Must stay pending instead of prematurely reading still-hidden DOM and getting stuck in `failed`.
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#alpha-1234567', state: 'pending', filteredOut: false })
    expect(scrollToHashWithoutWrite).not.toHaveBeenCalled()

    // React commits unhidden card and fires `home:commission-list-committed`.
    document.getElementById('alpha-1234567')!.classList.remove('hidden')
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))

    expect(scrollToHashWithoutWrite).toHaveBeenCalledWith('#alpha-1234567', document)
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#alpha-1234567', state: 'resolved', filteredOut: false })
    cleanup()
  })

  it('keeps an unresolved hash pending while lazy archived sections are unhydrated, then resolves after commit', () => {
    document.body.innerHTML = `
      <div id="--------Commissions--------" data-catalog-version="v1-test">
        <div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true">
          <section id="alpha" data-character-section="true"></section>
          <div data-archived-sections-container="true" class="hidden"></div>
        </div>
      </div>
    `
    history.replaceState(null, '', '/#bob-archived-4444444')

    const scrollToHashWithoutWrite = vi.fn(() => true)
    const cleanup = mountHomeHashTarget({
      deps: { scrollToHashWithoutWrite },
    })

    // Must stay `pending` (never `unknown`) so offscreen cleanup and scroll restore wait for lazy archived hydration.
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#bob-archived-4444444', state: 'pending', filteredOut: false })
    expect(scrollToHashWithoutWrite).not.toHaveBeenCalled()

    // Simulate React hydrating and mounting archived sections into the container.
    const root = document.getElementById('--------Commissions--------')!
    const panel = document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!
    const archivedContainer = document.querySelector<HTMLElement>('[data-archived-sections-container="true"]')!
    root.dataset.commissionListHydrated = 'true'
    panel.dataset.archivedVisibility = 'visible'
    archivedContainer.classList.remove('hidden')
    archivedContainer.innerHTML = '<section id="bob-archived" data-character-section="true"><article id="bob-archived-4444444" data-commission-entry="true"></article></section>'
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))

    expect(scrollToHashWithoutWrite).toHaveBeenCalledWith('#bob-archived-4444444', document)
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#bob-archived-4444444', state: 'resolved', filteredOut: false })
    cleanup()

    // Hydration failure while waiting for a lazy archived hash settles out of `pending`.
    document.body.innerHTML = `
      <div id="--------Commissions--------" data-catalog-version="v1-test">
        <div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true">
          <section id="alpha" data-character-section="true"></section>
          <div data-archived-sections-container="true" class="hidden"></div>
        </div>
      </div>
    `
    history.replaceState(null, '', '/#bob-archived-4444444')
    const cleanupFailed = mountHomeHashTarget({
      deps: { scrollToHashWithoutWrite },
    })
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#bob-archived-4444444', state: 'pending', filteredOut: false })

    document.getElementById('--------Commissions--------')!.dataset.commissionListHydrated = 'failed'
    homeUiStore.patch({ listHydrationStatus: 'failed' })
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#bob-archived-4444444', state: 'unknown', filteredOut: false })
    cleanupFailed()
  })

  it('cancels a pending animation frame on cleanup', () => {
    document.body.innerHTML = '<div id="item-1"></div>'
    history.replaceState(null, '', '/#item-1')
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42)
    const scrollToHashWithoutWrite = vi.fn(() => true)

    const cleanup = mountHomeHashTarget({
      deps: { scrollToHashWithoutWrite },
    })
    cleanup()

    expect(cancelSpy).toHaveBeenCalledWith(42)
    expect(scrollToHashWithoutWrite).not.toHaveBeenCalled()
  })

  it('clears an archived hash when the user manually collapses archived so it never bounces back open', () => {
    document.body.innerHTML = `
      <div id="--------Commissions--------" data-commission-list-hydrated="true">
        <div data-commission-view-panel="character" data-archived-visibility="visible" data-commission-view-active="true">
          <details class="archived-sec" id="archived-sec" open>
            <summary>Archived</summary>
            <div data-archived-sections-container="true">
              <section id="orion"><article id="orion-1234567"></article></section>
            </div>
          </details>
        </div>
      </div>
    `
    history.replaceState(null, '', '/#orion')
    homeUiStore.setArchivedVisible(true)

    const showSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    const scrollToHashWithoutWrite = vi.fn(() => true)
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })

    const cleanup = mountHomeHashTarget({
      deps: { scrollToHashWithoutWrite },
    })
    showSpy.mockClear()

    // User manually collapses archived `<details>` -> clears `#orion` via replaceState and never re-expands.
    document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!.dataset.archivedVisibility = 'hidden'
    document.querySelector('[data-archived-sections-container]')!.classList.add('hidden')
    homeUiStore.setArchivedVisible(false)
    window.dispatchEvent(new Event(ARCHIVED_CHARACTERS_COLLAPSED_EVENT))
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))

    expect(window.location.hash).toBe('')
    expect(homeUiStore.getSnapshot().archivedVisible).toBe(false)
    expect(showSpy).not.toHaveBeenCalled()

    // Explicitly navigating back to the SAME archived hash (`#orion`) later clears `dismissedArchivedHash`
    // and re-expands + scrolls cleanly.
    scrollToHashWithoutWrite.mockClear()
    history.replaceState(null, '', '/#orion')
    window.dispatchEvent(new Event('hashchange'))

    expect(showSpy).toHaveBeenCalledOnce()
    expect(homeUiStore.getSnapshot().archivedVisible).toBe(true)
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#orion', state: 'pending', filteredOut: false })

    document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!.dataset.archivedVisibility = 'visible'
    document.querySelector('[data-archived-sections-container]')!.classList.remove('hidden')
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))

    expect(scrollToHashWithoutWrite).toHaveBeenCalledWith('#orion', document)
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#orion', state: 'resolved', filteredOut: false })

    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    cleanup()
  })
})
