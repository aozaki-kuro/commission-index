// @vitest-environment jsdom
import {
  ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { homeUiStore, setSearchProjection } from '@features/home/store/homeUiStoreCore'
import { getHashAnchorLifecycle, resetHashAnchorState } from '@lib/navigation/hashAnchor'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountHomeHashTarget } from './homeHashTarget'

describe('homeHashTarget', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    history.replaceState(null, '', '/')
    homeUiStore.reset()
    resetHashAnchorState()
  })

  afterEach(() => {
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

    const primarySameClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    sameLink.dispatchEvent(primarySameClick)
    expect(primarySameClick.defaultPrevented).toBe(true)
    expect(scrollToHashWithoutWrite).toHaveBeenCalledWith('#item-1', document)

    const otherClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    document.getElementById('other')!.dispatchEvent(otherClick)
    expect(otherClick.defaultPrevented).toBe(false)
    cleanup()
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
})
