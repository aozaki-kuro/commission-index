// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { getHomeUiState, homeUiStore } from '@features/home/store/homeUiStore'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountMobileViewModeTabs } from './mobileViewModeTabs'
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
    window.history.replaceState(null, '', '/')
  })

  afterEach(async () => {
    await dom.unmount()
    homeUiStore.reset()
  })

  it('renders Base UI line tabs with underline indicator and switches viewMode in store and URL', async () => {
    await dom.render(
      <MobileViewModeTabs byCharacterLabel="By Character" byDateLabel="By Date" />,
    )

    const tablist = dom.container.querySelector('[role="tablist"]')
    const tabs = Array.from(dom.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
    expect(tablist).not.toBeNull()
    expect(tabs).toHaveLength(2)
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true')
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('false')
    expect(tabs[0]?.querySelector('[data-slot="tabs-line-indicator"]')?.className).toContain('origin-left')
    expect(dom.container.dataset.mobileViewTabsReady).toBe('true')

    await act(async () => {
      tabs[1]?.click()
    })

    expect(getHomeUiState().viewMode).toBe('date')
    expect(window.location.search).toBe('?view=timeline')
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('false')
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('true')
  })

  it('replays pre-hydration pendingViewMode clicks seamlessly on mount', async () => {
    dom.container.dataset.pendingViewMode = 'timeline'

    await dom.render(
      <MobileViewModeTabs byCharacterLabel="By Character" byDateLabel="By Date" />,
    )

    expect(dom.container.dataset.pendingViewMode).toBeUndefined()
    expect(getHomeUiState().viewMode).toBe('date')
    expect(window.location.search).toBe('?view=timeline')
  })

  it('pre-hydration bridge handles clicks before React hydrates and yields once ready', () => {
    document.body.innerHTML = `
      <div data-mobile-view-tabs="true">
        <button type="button" role="tab" data-mobile-view-mode-toggle="true" data-view-mode="character" aria-selected="true">By Character</button>
        <button type="button" role="tab" data-mobile-view-mode-toggle="true" data-view-mode="timeline" aria-selected="false">By Date</button>
      </div>
    `
    const cleanup = mountMobileViewModeTabs()
    const dateTab = document.querySelector<HTMLButtonElement>('[data-view-mode="timeline"]')!

    dateTab.click()
    expect(window.location.search).toBe('?view=timeline')
    expect(dateTab.getAttribute('aria-selected')).toBe('true')
    expect(dateTab.hasAttribute('data-active')).toBe(true)

    cleanup()
  })

  it('renders zero-CLS SSR markup with line tab indicators', () => {
    const html = renderToStaticMarkup(
      <MobileViewModeTabs byCharacterLabel="By Character" byDateLabel="By Date" />,
    )
    expect(html).toContain('role="tablist"')
    expect(html).toContain('data-mobile-view-mode-toggle="true"')
    expect(html).toContain('data-slot="tabs-line-indicator"')
    expect(html).toContain('By Character')
    expect(html).toContain('By Date')
  })
})
