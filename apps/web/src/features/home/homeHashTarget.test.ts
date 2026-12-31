// @vitest-environment jsdom
import {
  ARCHIVED_CHARACTERS_COLLAPSED_EVENT,
  ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { homeUiStore, setSearchProjection } from '@features/home/store/homeUiStoreCore'
import { getHashAnchorLifecycle, resetHashAnchorState } from '@lib/navigation/hashAnchor'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountHomeHashTarget } from './homeHashTarget'

function mountPanel(inner: string, attrs = '') {
  document.body.innerHTML = `<div id="--------Commissions--------" ${attrs}>${inner}</div>`
}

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

  it('reveals collapsed archived targets on hashchange and cancels pending rAF on cleanup', () => {
    mountPanel(`<div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true"><div data-archived-sections-container="true"><article id="archived-item"></article></div></div>`)
    const showSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    let queuedFrame: FrameRequestCallback | null = null
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      queuedFrame = cb
      return 42
    })
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    const scrollToHashWithoutWrite = vi.fn(() => true)

    const cleanup = mountHomeHashTarget({
      deps: { scrollToHashWithoutWrite },
    })
    history.replaceState(null, '', '/#archived-item')
    window.dispatchEvent(new Event('hashchange'))

    expect(showSpy).toHaveBeenCalledOnce()
    expect(homeUiStore.getSnapshot().archivedVisible).toBe(true)
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#archived-item', state: 'pending', filteredOut: false })
    queuedFrame!(0)
    expect(scrollToHashWithoutWrite).toHaveBeenCalledWith('#archived-item', document)
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#archived-item', state: 'resolved' })

    // Re-trigger and verify cleanup cancels pending rAF.
    scrollToHashWithoutWrite.mockClear()
    window.dispatchEvent(new Event('hashchange'))
    cleanup()
    expect(cancelSpy).toHaveBeenCalledWith(42)
    expect(scrollToHashWithoutWrite).not.toHaveBeenCalled()
    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
  })

  it('intercepts same-hash primary clicks while keeping modified/disabled/cross-hash clicks native', () => {
    document.body.innerHTML = `
      <a id="same" href="#item-1">Same</a><a id="other" href="#item-2">Other</a>
      <a id="disabled" href="#item-2" aria-disabled="true">Disabled</a>
      <div id="item-1"></div><div id="item-2"></div>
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

    const ctrlClick = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
    document.getElementById('same')!.dispatchEvent(ctrlClick)
    expect(ctrlClick.defaultPrevented).toBe(false)

    const disabledClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    document.getElementById('disabled')!.dispatchEvent(disabledClick)
    expect(disabledClick.defaultPrevented).toBe(false)

    const primarySame = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    document.getElementById('same')!.dispatchEvent(primarySame)
    expect(primarySame.defaultPrevented).toBe(true)
    expect(document.documentElement.dataset.homeCvBypass).toBe('true')
    expect(scrollToHashWithoutWrite).toHaveBeenCalledWith('#item-1', document)

    delete document.documentElement.dataset.homeCvBypass
    const otherClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    document.getElementById('other')!.dispatchEvent(otherClick)
    expect(otherClick.defaultPrevented).toBe(false)
    expect(document.documentElement.dataset.homeCvBypass).toBe('true')
    cleanup()
  })

  it('waits for post-commit DOM on hydrated cross-view archived switch and filter-clear resolution', () => {
    mountPanel(
      `<div data-commission-view-panel="timeline" data-commission-view-active="true"><section id="timeline-year-2025"><article id="n-yuta-a4e82a4" data-commission-entry="true"></article></section></div>`,
      'data-commission-list-hydrated="true"',
    )
    history.replaceState(null, '', '/timeline/#n-yuta-a4e82a4')
    homeUiStore.setViewMode('date')

    const queued: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      queued.push(cb)
      return queued.length
    })
    const scrollToHashWithoutWrite = vi.fn(() => true)
    const showSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)

    const cleanup = mountHomeHashTarget({
      deps: { scrollToHashWithoutWrite },
    })
    queued.shift()!(0)
    scrollToHashWithoutWrite.mockClear()

    // Switch to character BEFORE React commits -> stays pending without scrolling stale timeline DOM.
    history.replaceState(null, '', '/#n-yuta-a4e82a4')
    homeUiStore.setViewMode('character')
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#n-yuta-a4e82a4', state: 'pending' })
    expect(scrollToHashWithoutWrite).not.toHaveBeenCalled()

    // Commit collapsed archived DOM -> requests expand and stays pending.
    document.getElementById('--------Commissions--------')!.innerHTML = `<div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true"><div data-archived-sections-container="true" class="hidden"><article id="n-yuta-a4e82a4" data-commission-entry="true"></article></div></div>`
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))
    expect(showSpy).toHaveBeenCalledOnce()
    expect(scrollToHashWithoutWrite).not.toHaveBeenCalled()

    // Commit expanded archived DOM -> resolves synchronously inside layout commit (zero extra rAF).
    const framesBefore = queued.length
    document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!.dataset.archivedVisibility = 'visible'
    document.querySelector('[data-archived-sections-container]')!.classList.remove('hidden')
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))
    expect(queued).toHaveLength(framesBefore)
    expect(scrollToHashWithoutWrite).toHaveBeenCalledWith('#n-yuta-a4e82a4', document)
    expect(getHashAnchorLifecycle()).toMatchObject({ state: 'resolved' })

    // Filter-hidden hash stays failed until React commits unhidden DOM after filter clear.
    document.getElementById('n-yuta-a4e82a4')!.classList.add('hidden')
    setSearchProjection({
      matchedPublicIds: new Set(['other']),
      visibleSectionIds: new Set(['alpha']),
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 0,
    })
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))
    expect(getHashAnchorLifecycle()).toMatchObject({ state: 'failed', filteredOut: true })

    scrollToHashWithoutWrite.mockClear()
    setSearchProjection({
      matchedPublicIds: null,
      visibleSectionIds: null,
      hasActiveSearch: false,
      hiddenArchivedMatchedCount: 0,
    })
    expect(getHashAnchorLifecycle()).toMatchObject({ state: 'pending', filteredOut: false })
    document.getElementById('n-yuta-a4e82a4')!.classList.remove('hidden')
    window.dispatchEvent(new CustomEvent('home:commission-list-committed'))
    expect(scrollToHashWithoutWrite).toHaveBeenCalledWith('#n-yuta-a4e82a4', document)
    expect(getHashAnchorLifecycle()).toMatchObject({ state: 'resolved' })

    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    cleanup()
  })

  it('keeps lazy archived hash pending until hydrated or failed, and clears archived hash on manual collapse', () => {
    const scrollToHashWithoutWrite = vi.fn(() => true)
    mountPanel(
      `<div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true"><section id="alpha" data-character-section="true"></section><div data-archived-sections-container="true" class="hidden"></div></div>`,
      'data-catalog-version="v1-test"',
    )
    history.replaceState(null, '', '/#bob-archived-4444444')
    const cleanup = mountHomeHashTarget({
      deps: { scrollToHashWithoutWrite },
    })
    expect(getHashAnchorLifecycle()).toMatchObject({ hash: '#bob-archived-4444444', state: 'pending' })

    // Hydration failure exits pending -> unknown.
    const root = document.getElementById('--------Commissions--------')!
    root.dataset.commissionListHydrated = 'failed'
    homeUiStore.patch({ listHydrationStatus: 'failed' })
    expect(getHashAnchorLifecycle()).toMatchObject({ state: 'unknown' })
    cleanup()

    // Manual collapse clears archived hash so it never bounces back open, while re-navigating to it works.
    homeUiStore.reset()
    mountPanel(
      `<div data-commission-view-panel="character" data-archived-visibility="visible" data-commission-view-active="true"><div data-archived-sections-container="true"><section id="orion"></section></div></div>`,
      'data-commission-list-hydrated="true"',
    )
    history.replaceState(null, '', '/#orion')
    homeUiStore.setArchivedVisible(true)
    const showSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    const cleanup2 = mountHomeHashTarget({
      deps: { scrollToHashWithoutWrite },
    })
    showSpy.mockClear()

    document.querySelector<HTMLElement>('[data-commission-view-panel]')!.dataset.archivedVisibility = 'hidden'
    document.querySelector('[data-archived-sections-container]')!.classList.add('hidden')
    homeUiStore.setArchivedVisible(false)
    window.dispatchEvent(new Event(ARCHIVED_CHARACTERS_COLLAPSED_EVENT))
    expect(window.location.hash).toBe('')
    expect(showSpy).not.toHaveBeenCalled()

    history.replaceState(null, '', '/#orion')
    window.dispatchEvent(new Event('hashchange'))
    expect(showSpy).toHaveBeenCalledOnce()
    expect(homeUiStore.getSnapshot().archivedVisible).toBe(true)

    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    cleanup2()
  })
})
