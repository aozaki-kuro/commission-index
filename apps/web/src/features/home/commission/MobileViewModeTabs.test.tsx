// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { getHomeUiState, homeUiStore, setSearchQuery } from '@features/home/store/homeUiStore'
import { clearLocationHash } from '@lib/navigation/hashAnchor'
import { resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MobileViewModeTabs } from './MobileViewModeTabsIsland'

function createDomHarness() {
  let container: HTMLDivElement | null = null
  let root: ReturnType<typeof createRoot> | null = null

  const ensureMounted = () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    if (!container) {
      container = document.createElement('div')
      container.dataset.mobileViewTabs = 'true'
      document.body.append(container)
      root = createRoot(container)
    }
    return { container, root: root! }
  }

  return {
    get container() {
      return ensureMounted().container
    },
    async render(node: ReactNode) {
      const mounted = ensureMounted()
      await act(async () => mounted.root.render(node))
    },
    async unmount() {
      if (root) {
        const current = root
        root = null
        await act(async () => current.unmount())
      }
      container?.remove()
      container = null
    },
  }
}

describe('mobileViewModeTabs', () => {
  const dom = createDomHarness()

  beforeEach(() => {
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    window.history.replaceState(null, '', '/')
  })

  afterEach(async () => {
    await dom.unmount()
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    document.body.innerHTML = ''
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

  it('degrades to native <a href> navigation when catalog hydration failed', async () => {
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
  })

  it('replays pre-hydration pendingViewMode clicks seamlessly on mount', async () => {
    dom.container.dataset.pendingViewMode = 'timeline'

    await dom.render(
      <MobileViewModeTabs locale="en" viewMode="character" byCharacterLabel="By Character" byDateLabel="By Date" />,
    )

    expect(dom.container.dataset.pendingViewMode).toBeUndefined()
    expect(getHomeUiState().viewMode).toBe('date')
    expect(window.location.pathname).toBe('/timeline/')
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
