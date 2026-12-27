// @vitest-environment jsdom
import { getHomeUiState, homeUiStore, setSearchQuery } from '@features/home/store/homeUiStore'
import { createDomHarness } from '@features/home/testUtils'
import { clearLocationHash } from '@lib/navigation/hashAnchor'
import { getHomeNavigationTransaction, resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { VIEW_SWITCH_SCROLL_INTENT_STORAGE_KEY } from '@lib/navigation/viewSwitchScroll'
import { act } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MobileViewModeTabs } from './MobileViewModeTabsIsland'

describe('mobileViewModeTabs', () => {
  const dom = createDomHarness((el) => {
    el.dataset.mobileViewTabs = 'true'
  })

  beforeEach(() => {
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    window.history.replaceState(null, '', '/')
  })

  afterEach(async () => {
    await dom.unmount()
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    sessionStorage.clear()
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('renders Base UI line tabs as real <a href> links, preserves Ctrl/Cmd clicks, and switches to /timeline/ in place', async () => {
    await dom.render(
      <MobileViewModeTabs locale="en" viewMode="character" byCharacterLabel="By Character" byDateLabel="By Date" />,
    )

    const tablist = dom.container.querySelector('[role="tablist"]')
    const tabs = Array.from(dom.container.querySelectorAll<HTMLAnchorElement>('[role="tab"]'))
    expect(tablist).not.toBeNull()
    expect(tabs).toHaveLength(2)
    expect(tabs[0]?.tagName).toBe('A')
    expect(tabs[1]?.tagName).toBe('A')
    expect(tabs[0]?.getAttribute('href')).toBe('/')
    expect(tabs[1]?.getAttribute('href')).toBe('/timeline/')
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true')
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('false')
    expect(tabs[0]?.querySelector('[data-slot="tabs-line-indicator"]')?.className).toContain('origin-left')
    expect(dom.container.dataset.mobileViewTabsReady).toBe('true')

    // Preserves ?q=, extra query params, and work-level #hash while dropping section hashes on href after hydration.
    window.history.replaceState(null, '', '/?utm=ref#alpha-1234567')
    await act(async () => {
      window.dispatchEvent(new Event('hashchange'))
      setSearchQuery('Summer')
    })
    expect(tabs[1]?.getAttribute('href')).toBe('/timeline/?utm=ref&q=Summer#alpha-1234567')

    // R2 P2-3: clearLocationHash silently strips the work-level hash and notifies nav islands immediately.
    await act(async () => {
      clearLocationHash(window)
    })
    expect(tabs[1]?.getAttribute('href')).toBe('/timeline/?utm=ref&q=Summer')

    // Section hash is dropped when building cross-view href.
    window.history.replaceState(null, '', '/?utm=ref#alpha')
    await act(async () => {
      window.dispatchEvent(new Event('hashchange'))
    })
    expect(tabs[1]?.getAttribute('href')).toBe('/timeline/?utm=ref&q=Summer')

    window.history.replaceState(null, '', '/')
    await act(async () => {
      window.dispatchEvent(new Event('hashchange'))
    })

    // Ctrl+click leaves current view untouched and does not prevent default navigation.
    const ctrlClick = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      button: 0,
    })
    await act(async () => {
      tabs[1]?.dispatchEvent(ctrlClick)
    })
    expect(ctrlClick.defaultPrevented).toBe(false)
    expect(getHomeUiState().viewMode).toBe('character')
    expect(window.location.pathname).toBe('/')

    // Unmodified primary click switches view in place to canonical /timeline/.
    await act(async () => {
      tabs[1]?.click()
    })
    expect(getHomeUiState().viewMode).toBe('date')
    expect(window.location.pathname).toBe('/timeline/')
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('false')
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('true')
  })

  it('degrades to native <a href> navigation when catalog hydration failed and records a one-shot preserve intent', async () => {
    vi.stubGlobal('scrollY', 510)
    const listRoot = document.createElement('div')
    listRoot.id = '--------Commissions--------'
    listRoot.dataset.catalogVersion = 'abc123'
    listRoot.dataset.commissionListHydrated = 'failed'
    document.body.append(listRoot)

    await dom.render(
      <MobileViewModeTabs locale="ja" viewMode="character" byCharacterLabel="キャラ別" byDateLabel="日付別" />,
    )

    const dateTab = dom.container.querySelector<HTMLAnchorElement>('[data-view-mode="timeline"]')!
    expect(dateTab.getAttribute('href')).toBe('/ja/timeline/')

    const primaryClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    await act(async () => {
      dateTab.dispatchEvent(primaryClick)
    })
    expect(primaryClick.defaultPrevented).toBe(false)
    expect(window.location.pathname).toBe('/')
    expect(JSON.parse(sessionStorage.getItem(VIEW_SWITCH_SCROLL_INTENT_STORAGE_KEY)!)).toMatchObject({
      pathname: '/ja/timeline/',
      search: '',
      mode: 'preserve',
      y: 510,
    })
  })

  it('commits inline-tabs view switch with preserve scroll policy (restoreScrollY: null)', async () => {
    vi.stubGlobal('scrollY', 540)
    const restoreValues: Array<number | null> = []
    const unsub = getHomeNavigationTransaction().subscribe((event) => {
      if (event.reason === 'view') {
        restoreValues.push(event.restoreScrollY)
      }
    })

    await dom.render(
      <MobileViewModeTabs locale="en" viewMode="character" byCharacterLabel="By Character" byDateLabel="By Date" />,
    )

    const dateTab = dom.container.querySelector<HTMLAnchorElement>('[data-view-mode="timeline"]')!
    await act(async () => {
      dateTab.click()
    })
    expect(restoreValues).toEqual([null])
    unsub()
  })

  it('renders zero-CLS SSR markup with real <a href> and route-accurate active tab', () => {
    const html = renderToStaticMarkup(
      <MobileViewModeTabs locale="zh-tw" viewMode="timeline" byCharacterLabel="依角色" byDateLabel="依日期" />,
    )
    expect(html).toContain('role="tablist"')
    expect(html).toContain('data-mobile-view-mode-toggle="true"')
    expect(html).toContain('data-slot="tabs-line-indicator"')
    expect(html).toContain('href="/zh-tw/"')
    expect(html).toContain('href="/zh-tw/timeline/"')
    expect(html).toContain('依角色')
    expect(html).toContain('依日期')
  })
})
