// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT } from '@features/home/commission/archivedCharactersState'
import { COMMISSION_VIEW_MODE_CHANGE_EVENT } from '@features/home/events'
import { getHomeLocaleMessages } from '@features/home/i18n/homeLocale'
import { createDomHarness } from '@features/home/testUtils'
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
  setHomeLocale,
  setHomeUiServerSnapshot,
  setHomeViewMode,
  setListHydrationStatus,
  setSearchIndexStatus,
  setSearchOpen,
  setSearchProjection,
  setSearchQuery,
  subscribeHomeUiState,
  toCommissionViewMode,
  toStoreViewMode,
  useHomeUiSelector,
  useHomeUiState,
} from './homeUiStore'

function SnapshotProbe() {
  const locale = useHomeUiState(s => s.locale)
  const viewMode = useHomeUiState(s => s.viewMode)
  const archived = useHomeUiState(s => s.archivedVisible)
  return createElement('div', null, `${locale}:${viewMode}:${archived}`)
}

describe('homeUiStore', () => {
  beforeEach(() => {
    homeUiStore.reset()
    document.body.innerHTML = ''
    delete document.documentElement.dataset.ageGateOpen
    window.history.replaceState(null, '', '/')
  })

  afterEach(() => {
    homeUiStore.reset()
    document.body.innerHTML = ''
    window.history.replaceState(null, '', '/')
  })

  it('keeps homeUiStoreCore 100% vanilla TS with zero React imports', () => {
    const source = readFileSync(resolve(__dirname, './homeUiStoreCore.ts'), 'utf8')
    expect(source).not.toMatch(/from\s+['"]react(?:\/[^'"]*)?['"]/)
  })

  it('deduplicates no-op writes and equivalent Set projections, and resets transient overlays cleanly', () => {
    let notifyCount = 0
    const unsub = subscribeHomeUiState(() => {
      notifyCount += 1
    })
    const initial = getHomeUiState()

    setHomeViewMode('character')
    expect(getHomeUiState()).toBe(initial)
    expect(notifyCount).toBe(0)

    const jaMessages = getHomeLocaleMessages('ja')
    setHomeLocale('ja', jaMessages)
    setHomeViewMode('date')
    setArchivedVisible(true)
    setSearchQuery('kaede')
    setSearchOpen(true)
    setAgeGateOpen(true)
    setSearchIndexStatus('ready')
    setListHydrationStatus('ready')

    const matchedIds = new Set(['00000000-0000-4000-8000-000000000001'])
    const sectionIds = new Set(['alpha'])
    setSearchProjection({
      matchedPublicIds: matchedIds,
      visibleSectionIds: sectionIds,
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 2,
    })

    const snap = getHomeUiState()
    expect(snap).toMatchObject({
      locale: 'ja',
      localeMessages: jaMessages,
      viewMode: 'date',
      archivedVisible: true,
      searchQuery: 'kaede',
      searchOpen: true,
      ageGateOpen: true,
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 2,
    })
    const countBeforeDup = notifyCount

    setSearchProjection({
      matchedPublicIds: new Set(['00000000-0000-4000-8000-000000000001']),
      visibleSectionIds: new Set(['alpha']),
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 2,
    })
    expect(getHomeUiState()).toBe(snap)
    expect(getHomeUiState().matchedPublicIds).toBe(matchedIds)
    expect(notifyCount).toBe(countBeforeDup)

    clearSearchProjection()
    resetTransientHomeOverlays()
    expect(getHomeUiState()).toMatchObject({
      locale: 'ja',
      searchQuery: 'kaede',
      searchOpen: false,
      ageGateOpen: false,
      matchedPublicIds: null,
      hasActiveSearch: false,
    })
    expect([
      toStoreViewMode('timeline'),
      toStoreViewMode('character'),
      toCommissionViewMode('date'),
      toCommissionViewMode('character'),
    ])
      .toEqual([
        'date',
        'character',
        'timeline',
        'character',
      ])
    unsub()
  })

  it('supports route-specific immutable SSR snapshots without mutating the global store', () => {
    const customStore = createHomeUiStore({ locale: 'zh-tw', viewMode: 'date', archivedVisible: true })
    expect(Object.isFrozen(customStore.getServerSnapshot())).toBe(true)
    expect(customStore.getSnapshot()).toBe(customStore.getServerSnapshot())

    const html = renderToString(
      createElement(HomeUiStoreProvider, {
        initialSnapshot: createInitialHomeUiSnapshot({ locale: 'ja', viewMode: 'date', archivedVisible: true }),
      }, createElement(SnapshotProbe)),
    )
    expect(html).toContain('ja:date:true')
    expect(homeUiStore.getServerSnapshot()).toMatchObject({ locale: 'en', viewMode: 'character' })

    setHomeUiServerSnapshot({ locale: 'ja', viewMode: 'date', archivedVisible: false })
    expect(homeUiStore.getServerSnapshot()).toMatchObject({ locale: 'ja', viewMode: 'date' })
    homeUiStore.reset()
    expect(homeUiStore.getServerSnapshot()).toMatchObject({ locale: 'en', viewMode: 'character' })
  })

  it('bridges window events and canonical/legacy URLs into homeUiStore', () => {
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

    window.history.replaceState(null, '', '/ja/?view=timeline&q=bob')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(getHomeUiState().viewMode).toBe('date')

    window.history.replaceState(null, '', '/ja/')
    window.dispatchEvent(new Event(COMMISSION_VIEW_MODE_CHANGE_EVENT))
    expect(getHomeUiState().viewMode).toBe('character')

    window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
      detail: { visibility: 'hidden' },
    }))
    expect(getHomeUiState().archivedVisible).toBe(false)

    window.dispatchEvent(new CustomEvent(AGE_GATE_STATE_EVENT, {
      detail: { open: false },
    }))
    expect(getHomeUiState().ageGateOpen).toBe(false)
    cleanup()
  })

  it('recomputes useHomeUiSelector when a prop-dependent selector changes against the same store snapshot', async () => {
    const dom = createDomHarness()
    const scopedStore = createHomeUiStore({ locale: 'en', viewMode: 'character' })

    function PropSelectorProbe({ prefix }: { prefix: string }) {
      const slice = useHomeUiSelector(state => ({ label: `${prefix}:${state.locale}` }), scopedStore)
      return createElement('span', { id: 'prop-slice' }, slice.label)
    }

    await dom.render(createElement(PropSelectorProbe, { prefix: 'first' }))
    expect(document.getElementById('prop-slice')?.textContent).toBe('first:en')

    // Re-render with new prop (new selector closure) while store snapshot reference is unchanged.
    await dom.render(createElement(PropSelectorProbe, { prefix: 'second' }))
    expect(document.getElementById('prop-slice')?.textContent).toBe('second:en')

    await dom.unmount()
  })
})
