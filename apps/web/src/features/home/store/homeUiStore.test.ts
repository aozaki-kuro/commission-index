// @vitest-environment jsdom
import {
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { replaceCommissionViewModeInAddress } from '@features/home/commission/viewModeState'
import { HAMBURGER_MENU_OPEN_CHANGE_EVENT } from '@features/home/events'
import { AGE_GATE_STATE_EVENT } from '@features/home/warning/ageGate'
import { bindSoftNavMount } from '@lib/astro/softNavMount'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createHomeUiStore,
  getHomeUiState,
  homeUiStore,
  mountHomeUiStoreBridge,
  resetTransientHomeOverlays,
  setAgeGateOpen,
  setArchivedVisible,
  setFloatingSearchVisible,
  setHomeViewMode,
  setMobileMenuOpen,
  setSearchOpen,
  setSearchQuery,
  subscribeHomeUiState,
  toCommissionViewMode,
  toStoreViewMode,
} from './homeUiStoreCore'

describe('homeUiStore', () => {
  beforeEach(() => {
    homeUiStore.reset()
    document.body.innerHTML = ''
    document.documentElement.className = ''
    document.documentElement.style.overflow = ''
    document.body.style.overflow = ''
    delete document.documentElement.dataset.ageGateOpen
    delete document.documentElement.dataset.ageGateInitial
    window.history.replaceState(null, '', '/')
  })

  afterEach(() => {
    homeUiStore.reset()
  })

  it('exposes locked setters, subscriptions, and view-mode converters with stable snapshots', () => {
    const snapshots: ReturnType<typeof getHomeUiState>[] = []
    const unsubscribe = subscribeHomeUiState(() => {
      snapshots.push(getHomeUiState())
    })

    const initial = getHomeUiState()
    expect(initial).toEqual({
      viewMode: 'character',
      archivedVisible: false,
      searchQuery: '',
      searchOpen: false,
      mobileMenuOpen: false,
      ageGateOpen: false,
      floatingSearchVisible: false,
    })

    // No-op write should not notify subscribers or replace snapshot identity.
    setHomeViewMode('character')
    expect(getHomeUiState()).toBe(initial)
    expect(snapshots).toHaveLength(0)

    setHomeViewMode('date')
    setArchivedVisible(true)
    setSearchQuery('kaede')
    setSearchOpen(true)
    setMobileMenuOpen(true)
    setAgeGateOpen(true)
    setFloatingSearchVisible(true)

    expect(getHomeUiState()).toEqual({
      viewMode: 'date',
      archivedVisible: true,
      searchQuery: 'kaede',
      searchOpen: true,
      mobileMenuOpen: true,
      ageGateOpen: true,
      floatingSearchVisible: true,
    })
    expect(snapshots).toHaveLength(7)

    resetTransientHomeOverlays()
    expect(getHomeUiState()).toEqual({
      viewMode: 'date',
      archivedVisible: true,
      searchQuery: 'kaede',
      searchOpen: false,
      mobileMenuOpen: false,
      ageGateOpen: false,
      floatingSearchVisible: true,
    })

    expect(toStoreViewMode('timeline')).toBe('date')
    expect(toStoreViewMode('character')).toBe('character')
    expect(toCommissionViewMode('date')).toBe('timeline')
    expect(toCommissionViewMode('character')).toBe('character')

    unsubscribe()
  })

  it('bridges legacy window events and URL changes into homeUiStore', () => {
    window.history.replaceState(null, '', '/?view=timeline&q=alice')
    document.body.innerHTML = '<div data-commission-view-panel="character" data-archived-visibility="visible"></div>'
    document.documentElement.dataset.ageGateOpen = 'true'

    const cleanup = mountHomeUiStoreBridge()

    expect(getHomeUiState()).toMatchObject({
      viewMode: 'date',
      archivedVisible: true,
      searchQuery: 'alice',
      ageGateOpen: true,
    })

    replaceCommissionViewModeInAddress(window, 'character')
    expect(getHomeUiState().viewMode).toBe('character')

    window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
      detail: { visibility: 'hidden' },
    }))
    expect(getHomeUiState().archivedVisible).toBe(false)

    window.dispatchEvent(new CustomEvent(HAMBURGER_MENU_OPEN_CHANGE_EVENT, {
      detail: { open: true },
    }))
    expect(getHomeUiState().mobileMenuOpen).toBe(true)

    window.dispatchEvent(new CustomEvent(AGE_GATE_STATE_EVENT, {
      detail: { open: false },
    }))
    expect(getHomeUiState().ageGateOpen).toBe(false)

    cleanup()
  })

  it('tears down overlays, scroll locks, inert attributes, timers, WAAPI, and rIC on astro:before-swap', () => {
    const store = createHomeUiStore({
      searchOpen: true,
      mobileMenuOpen: true,
      ageGateOpen: true,
      archivedVisible: true,
      viewMode: 'date',
    })

    document.documentElement.classList.add('overflow-hidden', 'touch-none')
    document.documentElement.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'
    document.documentElement.dataset.ageGateOpen = 'true'
    document.documentElement.dataset.ageGateInitial = 'open'
    document.body.innerHTML = `
      <main id="app-main" data-base-ui-inert="" inert><button>Click</button></main>
      <div id="age-gate-marked" data-age-gate-inert="true" inert></div>
      <div id="mobile-character-menu" inert></div>
      <div id="unrelated-inert" inert></div>
    `

    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout')
    const cancelIdleCallback = vi.fn()
    vi.stubGlobal('cancelIdleCallback', cancelIdleCallback)

    const cancelAnimation = vi.fn()
    const portalCleanup = vi.fn()

    store.trackTimeout(42, window)
    store.trackIdleCallback(77, window)
    store.trackAnimation({ cancel: cancelAnimation } as unknown as Animation)
    store.registerSwapCleanup(portalCleanup)

    const cleanupBridge = mountHomeUiStoreBridge({ store, win: window, doc: document })
    document.dispatchEvent(new Event('astro:before-swap'))

    expect(store.getSnapshot()).toMatchObject({
      searchOpen: false,
      mobileMenuOpen: false,
      ageGateOpen: false,
    })
    expect(portalCleanup).toHaveBeenCalledOnce()
    expect(clearTimeoutSpy).toHaveBeenCalledWith(42)
    expect(cancelIdleCallback).toHaveBeenCalledWith(77)
    expect(cancelAnimation).toHaveBeenCalledOnce()
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(false)
    expect(document.documentElement.classList.contains('touch-none')).toBe(false)
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.body.style.overflow).toBe('')
    expect(document.documentElement.dataset.ageGateOpen).toBeUndefined()
    expect(document.documentElement.dataset.ageGateInitial).toBeUndefined()
    expect(document.getElementById('app-main')?.hasAttribute('inert')).toBe(false)
    expect(document.getElementById('age-gate-marked')?.hasAttribute('inert')).toBe(false)
    expect(document.getElementById('age-gate-marked')?.hasAttribute('data-age-gate-inert')).toBe(false)
    expect(document.getElementById('mobile-character-menu')?.hasAttribute('inert')).toBe(false)
    expect(document.getElementById('unrelated-inert')?.hasAttribute('inert')).toBe(true)

    cleanupBridge()
  })

  it('runs teardownForSwap on astro:before-swap across multi-cycle A -> B -> A soft navigations via bindSoftNavMount', () => {
    const store = createHomeUiStore()
    const cycleACleanup = vi.fn()
    const cycleBCleanup = vi.fn()
    const cycleA2Cleanup = vi.fn()
    const perCycleCleanups = [cycleACleanup, cycleBCleanup, cycleA2Cleanup]
    let cycleIndex = 0

    const unbind = bindSoftNavMount(() => {
      const cleanupBridge = mountHomeUiStoreBridge({ store, win: window, doc: document })
      const cycleCleanup = perCycleCleanups[cycleIndex]
      cycleIndex += 1
      if (cycleCleanup)
        store.registerSwapCleanup(cycleCleanup)
      return cleanupBridge
    })

    // Cycle 1 (Page A): bindSoftNavMount registered astro:before-swap before astro:page-load mounts the bridge.
    document.dispatchEvent(new Event('astro:page-load'))
    store.patch({
      searchOpen: true,
      mobileMenuOpen: true,
      ageGateOpen: true,
    })
    document.documentElement.classList.add('overflow-hidden', 'touch-none')
    document.body.innerHTML = `
      <main id="soft-nav-main" data-base-ui-inert="" inert></main>
      <aside id="unrelated-inert" inert></aside>
    `

    document.dispatchEvent(new Event('astro:before-swap'))

    expect(cycleACleanup).toHaveBeenCalledOnce()
    expect(cycleBCleanup).not.toHaveBeenCalled()
    expect(store.getSnapshot()).toMatchObject({
      searchOpen: false,
      mobileMenuOpen: false,
      ageGateOpen: false,
    })
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(false)
    expect(document.documentElement.classList.contains('touch-none')).toBe(false)
    expect(document.getElementById('soft-nav-main')?.hasAttribute('inert')).toBe(false)
    expect(document.getElementById('unrelated-inert')?.hasAttribute('inert')).toBe(true)

    // Cycle 2 (Page B -> Page A): re-registers fresh cleanups and tears down cleanly without re-running Cycle 1.
    document.dispatchEvent(new Event('astro:page-load'))
    store.patch({ searchOpen: true })
    document.dispatchEvent(new Event('astro:before-swap'))

    expect(cycleACleanup).toHaveBeenCalledOnce()
    expect(cycleBCleanup).toHaveBeenCalledOnce()
    expect(cycleA2Cleanup).not.toHaveBeenCalled()
    expect(store.getSnapshot().searchOpen).toBe(false)

    // Cycle 3 (Back to Page A): re-registers and runs once on swap.
    document.dispatchEvent(new Event('astro:page-load'))
    store.patch({ mobileMenuOpen: true })
    document.dispatchEvent(new Event('astro:before-swap'))

    expect(cycleACleanup).toHaveBeenCalledOnce()
    expect(cycleBCleanup).toHaveBeenCalledOnce()
    expect(cycleA2Cleanup).toHaveBeenCalledOnce()
    expect(store.getSnapshot().mobileMenuOpen).toBe(false)

    unbind()
  })
})
