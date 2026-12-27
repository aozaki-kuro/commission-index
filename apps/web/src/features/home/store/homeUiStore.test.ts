// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { replaceCommissionViewModeInAddress } from '@features/home/commission/viewModeState'
import { HAMBURGER_MENU_OPEN_CHANGE_EVENT } from '@features/home/events'
import { getHomeLocaleMessages } from '@features/home/i18n/homeLocale'
import { AGE_GATE_STATE_EVENT } from '@features/home/warning/ageGate'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  clearSearchProjection,
  createHomeUiStore,
  createInitialHomeUiSnapshot,
  getHomeUiState,
  homeUiStore,
  HomeUiStoreProvider,
  mountHomeUiStoreBridge,
  resetTransientHomeOverlays,
  setAgeGateOpen,
  setArchivedVisible,
  setFloatingSearchVisible,
  setHomeLocale,
  setHomeUiServerSnapshot,
  setHomeViewMode,
  setListHydrationStatus,
  setMobileMenuOpen,
  setSearchIndexStatus,
  setSearchOpen,
  setSearchProjection,
  setSearchQuery,
  subscribeHomeUiState,
  toCommissionViewMode,
  toStoreViewMode,
  useHomeUiState,
} from './homeUiStore'

function SnapshotProbe() {
  const locale = useHomeUiState(state => state.locale)
  const viewMode = useHomeUiState(state => state.viewMode)
  const archivedVisible = useHomeUiState(state => state.archivedVisible)
  const searchIndexStatus = useHomeUiState(state => state.searchIndexStatus)
  return createElement(
    'div',
    {
      'data-locale': locale,
      'data-view-mode': viewMode,
      'data-archived-visible': String(archivedVisible),
      'data-search-index-status': searchIndexStatus,
    },
    `${locale}:${viewMode}:${archivedVisible}`,
  )
}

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
    document.body.innerHTML = ''
    document.documentElement.className = ''
    document.documentElement.style.overflow = ''
    document.body.style.overflow = ''
    delete document.documentElement.dataset.ageGateOpen
    delete document.documentElement.dataset.ageGateInitial
    window.history.replaceState(null, '', '/')
  })

  it('keeps homeUiStoreCore 100% vanilla TS with zero React imports', () => {
    const corePath = resolve(__dirname, './homeUiStoreCore.ts')
    const source = readFileSync(corePath, 'utf8')
    expect(source).not.toMatch(/from\s+['"]react(?:\/[^'"]*)?['"]/)
  })

  it('exposes locked setters, search projection state, subscriptions, locale updates, and view-mode converters', () => {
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
      matchedPublicIds: null,
      visibleSectionIds: null,
      hasActiveSearch: false,
      searchIndexStatus: 'idle',
      listHydrationStatus: 'idle',
      hiddenArchivedMatchedCount: 0,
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
    setSearchIndexStatus('ready')
    setListHydrationStatus('loading')
    setListHydrationStatus('ready')

    const matchedIds = new Set(['00000000-0000-4000-8000-000000000001'])
    const sectionIds = new Set(['alpha'])
    setSearchProjection({
      matchedPublicIds: matchedIds,
      visibleSectionIds: sectionIds,
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 2,
    })

    const afterProjection = getHomeUiState()
    expect(afterProjection).toEqual({
      locale: 'ja',
      localeMessages: jaMessages,
      viewMode: 'date',
      archivedVisible: true,
      searchQuery: 'kaede',
      searchOpen: true,
      mobileMenuOpen: true,
      ageGateOpen: true,
      floatingSearchVisible: true,
      matchedPublicIds: matchedIds,
      visibleSectionIds: sectionIds,
      hasActiveSearch: true,
      searchIndexStatus: 'ready',
      listHydrationStatus: 'ready',
      hiddenArchivedMatchedCount: 2,
    })
    expect(snapshots).toHaveLength(12)

    // Equivalent Sets must not notify subscribers or replace Set references.
    setSearchProjection({
      matchedPublicIds: new Set(['00000000-0000-4000-8000-000000000001']),
      visibleSectionIds: new Set(['alpha']),
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 2,
    })
    expect(getHomeUiState()).toBe(afterProjection)
    expect(getHomeUiState().matchedPublicIds).toBe(matchedIds)
    expect(getHomeUiState().visibleSectionIds).toBe(sectionIds)
    expect(snapshots).toHaveLength(12)

    clearSearchProjection()
    expect(getHomeUiState()).toMatchObject({
      matchedPublicIds: null,
      visibleSectionIds: null,
      hasActiveSearch: false,
      hiddenArchivedMatchedCount: 0,
    })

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
      matchedPublicIds: null,
      visibleSectionIds: null,
      hasActiveSearch: false,
      searchIndexStatus: 'ready',
      listHydrationStatus: 'ready',
      hiddenArchivedMatchedCount: 0,
    })

    expect(toStoreViewMode('timeline')).toBe('date')
    expect(toStoreViewMode('character')).toBe('character')
    expect(toCommissionViewMode('date')).toBe('timeline')
    expect(toCommissionViewMode('character')).toBe('character')

    unsubscribe()
  })

  it('supports route-specific immutable SSR initial snapshots without leaking English/character defaults', () => {
    const jaTimelineSnapshot = createInitialHomeUiSnapshot({
      locale: 'ja',
      viewMode: 'date',
      archivedVisible: false,
    })
    expect(Object.isFrozen(jaTimelineSnapshot)).toBe(true)
    expect(jaTimelineSnapshot.locale).toBe('ja')
    expect(jaTimelineSnapshot.viewMode).toBe('date')
    expect(jaTimelineSnapshot.archivedVisible).toBe(false)

    // Custom store uses its initial snapshot for getServerSnapshot() as well as getSnapshot().
    const customStore = createHomeUiStore({
      locale: 'zh-tw',
      viewMode: 'date',
      archivedVisible: true,
    })
    expect(customStore.getServerSnapshot()).toMatchObject({
      locale: 'zh-tw',
      viewMode: 'date',
      archivedVisible: true,
    })
    expect(customStore.getSnapshot()).toBe(customStore.getServerSnapshot())

    // HomeUiStoreProvider injects route-specific snapshots cleanly into renderToString without mutating global store.
    const zhTwTimelineHtml = renderToString(
      createElement(
        HomeUiStoreProvider,
        {
          initialSnapshot: createInitialHomeUiSnapshot({
            locale: 'zh-tw',
            viewMode: 'date',
            archivedVisible: false,
          }),
        },
        createElement(SnapshotProbe),
      ),
    )
    expect(zhTwTimelineHtml).toContain('data-locale="zh-tw"')
    expect(zhTwTimelineHtml).toContain('data-view-mode="date"')
    expect(zhTwTimelineHtml).toContain('zh-tw:date:false')

    const jaArchivedHtml = renderToString(
      createElement(
        HomeUiStoreProvider,
        {
          initialSnapshot: createInitialHomeUiSnapshot({
            locale: 'ja',
            viewMode: 'character',
            archivedVisible: true,
          }),
        },
        createElement(SnapshotProbe),
      ),
    )
    expect(jaArchivedHtml).toContain('data-locale="ja"')
    expect(jaArchivedHtml).toContain('data-view-mode="character"')
    expect(jaArchivedHtml).toContain('data-archived-visible="true"')
    expect(jaArchivedHtml).toContain('ja:character:true')

    // Global singleton remained untouched by provider-scoped SSR renders.
    expect(homeUiStore.getServerSnapshot().locale).toBe('en')
    expect(homeUiStore.getServerSnapshot().viewMode).toBe('character')

    // Singleton setServerSnapshot also works when explicitly configured and resets on reset().
    setHomeUiServerSnapshot({ locale: 'ja', viewMode: 'date', archivedVisible: false })
    expect(homeUiStore.getServerSnapshot()).toMatchObject({
      locale: 'ja',
      viewMode: 'date',
      archivedVisible: false,
    })
    homeUiStore.reset()
    expect(homeUiStore.getServerSnapshot()).toMatchObject({
      locale: 'en',
      viewMode: 'character',
      archivedVisible: false,
    })
  })

  it('bridges window events and both canonical /timeline/ and legacy ?view=timeline URLs into homeUiStore', () => {
    window.history.replaceState(null, '', '/zh-tw/timeline/?q=alice')
    document.body.innerHTML = '<div id="--------Commissions--------" data-commission-list-hydrated="failed"><div data-commission-view-panel="character" data-archived-visibility="visible"></div></div>'
    document.documentElement.dataset.ageGateOpen = 'true'

    const cleanup = mountHomeUiStoreBridge()

    expect(getHomeUiState()).toMatchObject({
      locale: 'zh-tw',
      viewMode: 'date',
      archivedVisible: true,
      searchQuery: 'alice',
      ageGateOpen: true,
      listHydrationStatus: 'failed',
    })

    // Legacy ?view=timeline on character pathname still resolves cleanly.
    window.history.replaceState(null, '', '/ja/?view=timeline&q=bob')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(getHomeUiState().viewMode).toBe('date')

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
