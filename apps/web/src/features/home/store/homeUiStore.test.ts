// @vitest-environment jsdom
import {
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { replaceCommissionViewModeInAddress } from '@features/home/commission/viewModeState'
import { HAMBURGER_MENU_OPEN_CHANGE_EVENT } from '@features/home/events'
import { getHomeLocaleMessages } from '@features/home/i18n/homeLocale'
import { AGE_GATE_STATE_EVENT } from '@features/home/warning/ageGate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  getHomeUiState,
  homeUiStore,
  mountHomeUiStoreBridge,
  resetTransientHomeOverlays,
  setAgeGateOpen,
  setArchivedVisible,
  setFloatingSearchVisible,
  setHomeLocale,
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

  it('exposes locked setters, subscriptions, locale updates, and view-mode converters with stable snapshots', () => {
    const snapshots: ReturnType<typeof getHomeUiState>[] = []
    const unsubscribe = subscribeHomeUiState(() => {
      snapshots.push(getHomeUiState())
    })

    const initial = getHomeUiState()
    expect(initial).toEqual({
      locale: 'en',
      localeMessages: null,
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

    const jaMessages = getHomeLocaleMessages('ja')
    setHomeLocale('ja', jaMessages)
    setHomeViewMode('date')
    setArchivedVisible(true)
    setSearchQuery('kaede')
    setSearchOpen(true)
    setMobileMenuOpen(true)
    setAgeGateOpen(true)
    setFloatingSearchVisible(true)

    expect(getHomeUiState()).toEqual({
      locale: 'ja',
      localeMessages: jaMessages,
      viewMode: 'date',
      archivedVisible: true,
      searchQuery: 'kaede',
      searchOpen: true,
      mobileMenuOpen: true,
      ageGateOpen: true,
      floatingSearchVisible: true,
    })
    expect(snapshots).toHaveLength(8)

    resetTransientHomeOverlays()
    expect(getHomeUiState()).toEqual({
      locale: 'ja',
      localeMessages: jaMessages,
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

  it('bridges window events and URL changes (including locale pathname) into homeUiStore', () => {
    window.history.replaceState(null, '', '/zh-tw/?view=timeline&q=alice')
    document.body.innerHTML = '<div data-commission-view-panel="character" data-archived-visibility="visible"></div>'
    document.documentElement.dataset.ageGateOpen = 'true'

    const cleanup = mountHomeUiStoreBridge()

    expect(getHomeUiState()).toMatchObject({
      locale: 'zh-tw',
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
})
