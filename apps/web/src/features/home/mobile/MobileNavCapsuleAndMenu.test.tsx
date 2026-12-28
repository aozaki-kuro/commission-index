// @vitest-environment jsdom
import type { HomeLocaleOption } from '@features/home/i18n/homeLocale'
import type { CharacterNavItem } from '@lib/characters/nav'
import type { MobileMenuControlsLabels } from './MobileNavCapsuleAndMenu'
import { ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT } from '@features/home/commission/archivedCharactersState'
import { MENU_TRANSITION_MS } from '@features/home/nav/hamburger/constants'
import {
  getHomeUiState,
  homeUiStore,
  setListHydrationStatus,
  setSearchOpen,
  setSearchProjection,
} from '@features/home/store/homeUiStore'
import { createDomHarness } from '@features/home/testUtils'
import { AGE_GATE_STATE_EVENT } from '@features/home/warning/ageGate'
import { clearLocationHash } from '@lib/navigation/hashAnchor'
import { getHomeNavigationTransaction, resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { act } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MobileNavCapsuleAndMenu } from './MobileNavCapsuleAndMenu'

const TEST_CONTROLS: MobileMenuControlsLabels = {
  openNavigationMenu: 'Open nav',
  closeNavigationMenu: 'Close nav',
  browseKeywordsButton: 'Tags',
  search: 'Search',
  byCharacter: 'By character',
  byDate: 'By date',
  activeCharacters: 'Active',
  archivedCharacters: 'Archived',
  noActiveCharacters: 'No active characters',
  noArchivedCharacters: 'No archived characters',
}

const ACTIVE_NAV_ITEMS: CharacterNavItem[] = [
  {
    displayName: 'Alpha',
    sectionId: 'alpha',
    titleId: 'alpha-title',
    sectionHash: '#alpha',
    titleHash: '#alpha-title',
  },
]

const ARCHIVED_NAV_ITEMS: CharacterNavItem[] = [
  {
    displayName: 'Beta',
    sectionId: 'beta',
    titleId: 'beta-title',
    sectionHash: '#beta',
    titleHash: '#beta-title',
  },
]

const MONTH_NAV_ITEMS: CharacterNavItem[] = [
  {
    displayName: '2026-01',
    sectionId: 'month-2026-01',
    titleId: 'month-2026-01-title',
    sectionHash: '#month-2026-01',
    titleHash: '#month-2026-01-title',
  },
]

const LOCALE_OPTIONS: HomeLocaleOption[] = [
  { locale: 'en', label: 'English', href: '/' },
  { locale: 'ja', label: '日本語', href: '/ja/' },
]

function setupSurroundingDom() {
  const wrapper = document.createElement('div')
  wrapper.innerHTML = `
    <div id="main-shell"></div>
    <section id="alpha"></section>
    <section id="beta"></section>
    <section id="month-2026-01"></section>
    <button id="outside-btn" type="button">Outside</button>
    <button id="search-browse-trigger" type="button">All</button>
    <button type="button" data-mobile-hamburger-inline-toggle="true" aria-expanded="false">Open nav</button>
  `
  document.body.append(wrapper)
  return wrapper
}

describe('mobileNavCapsuleAndMenu', () => {
  const dom = createDomHarness()
  let surroundingDom: HTMLDivElement | null = null

  beforeEach(() => {
    vi.useFakeTimers()
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    window.history.replaceState(null, '', '/')
    delete document.documentElement.dataset.ageGateOpen
    delete document.documentElement.dataset.ageGateInitial
    surroundingDom = setupSurroundingDom()

    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false,
      media: '',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })))
  })

  afterEach(async () => {
    await dom.unmount()
    surroundingDom?.remove()
    surroundingDom = null
    homeUiStore.reset()
    vi.useRealTimers()
    Reflect.deleteProperty(HTMLElement.prototype, 'animate')
    document.body.innerHTML = ''
    document.documentElement.className = ''
  })

  it('renders SSR capsule shell with preserved data-* hooks, default-locked inert, and zero eager portal', () => {
    vi.stubGlobal('document', undefined)
    let html = ''
    try {
      html = renderToStaticMarkup(
        <MobileNavCapsuleAndMenu
          activeNavItems={ACTIVE_NAV_ITEMS}
          archivedNavItems={ARCHIVED_NAV_ITEMS}
          monthNavItems={MONTH_NAV_ITEMS}
          controls={TEST_CONTROLS}
          locale="en"
          localeOptions={LOCALE_OPTIONS}
          localeSwitcherLabel="Language"
        />,
      )
    }
    finally {
      vi.unstubAllGlobals()
    }

    expect(html).toContain('data-mobile-hamburger="true"')
    expect(html).toContain('data-mobile-hamburger-island="true"')
    expect(html).toContain('data-mobile-hamburger-toggle-wrap="true"')
    expect(html).toContain('data-mobile-floating-shell="true"')
    expect(html).toMatch(/data-mobile-floating-capsule="true"[^>]*\binert(?:=""|(?=\s|>))/)
    expect(html).toContain('data-mobile-keyword-trigger="true"')
    expect(html).toContain('data-mobile-capsule-divider="true"')
    expect(html).toContain('data-mobile-hamburger-toggle="true"')
    expect(html).toContain('data-mobile-hamburger-close="true"')
    expect(html).toContain('data-mobile-hamburger-close-icon="true"')
    expect(html).toContain('data-floating-search-visible=""')
  })

  it('opens with scroll lock, Base UI Dialog focus move, inert swapping, and restores opener focus on close', async () => {
    await dom.render(
      <MobileNavCapsuleAndMenu
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        controls={TEST_CONTROLS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
      />,
    )

    const root = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')!
    const capsule = document.querySelector<HTMLElement>('[data-mobile-floating-capsule="true"]')!
    const toggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-toggle="true"]')!
    const inlineToggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-inline-toggle="true"]')!
    const closeButton = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-close="true"]')!
    const panel = document.querySelector<HTMLElement>('[data-mobile-hamburger-panel="true"]')!
    const searchAction = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-search-action="true"]')!
    const outsideBtn = document.getElementById('outside-btn')!

    expect(root.className).toContain('opacity-100')
    expect(panel.getAttribute('role')).toBe('dialog')
    expect(panel.hasAttribute('inert')).toBe(true)
    expect(capsule.hasAttribute('inert')).toBe(false)
    expect(closeButton.hasAttribute('inert')).toBe(true)

    await act(async () => {
      toggle.click()
    })

    expect(root.dataset.mobileHamburgerOpen).toBe('true')
    expect(root.dataset.mobileHamburgerMounted).toBe('true')
    expect(getHomeUiState().mobileMenuOpen).toBe(true)
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(true)
    expect(panel.hasAttribute('inert')).toBe(false)
    expect(capsule.hasAttribute('inert')).toBe(true)
    expect(closeButton.hasAttribute('inert')).toBe(false)
    expect(document.activeElement).toBe(searchAction)

    // Focus on centered close disc restores focus to capsule toggle opener.
    await act(async () => {
      closeButton.focus()
      closeButton.click()
    })
    expect(root.dataset.mobileHamburgerOpen).toBe('false')
    expect(getHomeUiState().mobileMenuOpen).toBe(false)
    expect(document.activeElement).toBe(toggle)
    expect(panel.hasAttribute('inert')).toBe(true)
    expect(capsule.hasAttribute('inert')).toBe(false)
    expect(closeButton.hasAttribute('inert')).toBe(true)
    await act(async () => {
      vi.advanceTimersByTime(MENU_TRANSITION_MS)
    })
    expect(root.dataset.mobileHamburgerMounted).toBe('false')

    // Opening from masthead inline trigger restores focus to inlineToggle.
    await act(async () => {
      inlineToggle.click()
    })
    expect(root.dataset.mobileHamburgerOpen).toBe('true')
    await act(async () => {
      closeButton.focus()
      closeButton.click()
    })
    expect(document.activeElement).toBe(inlineToggle)
    await act(async () => {
      vi.advanceTimersByTime(MENU_TRANSITION_MS)
    })

    // External focus stays untouched when closing.
    await act(async () => {
      toggle.click()
    })
    await act(async () => {
      outsideBtn.focus()
      closeButton.click()
    })
    expect(document.activeElement).toBe(outsideBtn)
    await act(async () => {
      vi.advanceTimersByTime(MENU_TRANSITION_MS)
    })
    expect(root.dataset.mobileHamburgerMounted).toBe('false')
  })

  it('replays pre-hydration data-pending-open, dismisses on Escape, focuses jumped sections, and unlocks scroll on lg breakpoint', async () => {
    const mediaListeners: Array<(event: MediaQueryListEvent) => void> = []
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false,
      media: '',
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
        mediaListeners.push(listener)
      },
      removeEventListener: vi.fn(),
    })))

    const inlineToggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-inline-toggle="true"]')!
    inlineToggle.dataset.pendingOpen = 'true'

    await dom.render(
      <MobileNavCapsuleAndMenu
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        controls={TEST_CONTROLS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
      />,
    )

    const root = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')!
    const panel = document.querySelector<HTMLElement>('[data-mobile-hamburger-panel="true"]')!
    const navLink = document.querySelector<HTMLAnchorElement>('a[href="#alpha"]')!
    const sectionAlpha = document.getElementById('alpha')!

    expect(inlineToggle.dataset.mobileHamburgerReady).toBe('true')
    expect(inlineToggle.dataset.pendingOpen).toBeUndefined()
    expect(root.dataset.mobileHamburgerOpen).toBe('true')
    expect(inlineToggle.getAttribute('aria-expanded')).toBe('true')

    // Escape closes the Base UI Dialog and returns focus to inlineToggle.
    await act(async () => {
      panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(root.dataset.mobileHamburgerOpen).toBe('false')
    expect(inlineToggle.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(inlineToggle)

    await act(async () => {
      vi.advanceTimersByTime(MENU_TRANSITION_MS)
    })

    // Nav link jump moves focus to landed section.
    await act(async () => {
      inlineToggle.click()
    })
    await act(async () => {
      navLink.focus()
      navLink.click()
    })
    expect(root.dataset.mobileHamburgerOpen).toBe('false')
    expect(document.activeElement).toBe(sectionAlpha)

    await act(async () => {
      vi.advanceTimersByTime(MENU_TRANSITION_MS)
    })

    // Crossing lg breakpoint closes immediately and releases scroll lock.
    await act(async () => {
      inlineToggle.click()
    })
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(true)
    await act(async () => {
      for (const listener of mediaListeners)
        listener({ matches: true } as MediaQueryListEvent)
    })
    expect(root.dataset.mobileHamburgerOpen).toBe('false')
    expect(root.dataset.mobileHamburgerMounted).toBe('false')
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(false)
  })

  it('runs GPU WAAPI FLIP on Base UI Collapsible Active/Archived sections, settles data-collapsed on finish, and respects prefers-reduced-motion', async () => {
    const pendingResolvers: Array<() => void> = []
    const cancelMocks: Array<ReturnType<typeof vi.fn>> = []
    const animateMock = vi.fn(() => {
      let resolveFinished!: () => void
      const finished = new Promise<void>((resolve) => {
        resolveFinished = resolve
      })
      const cancel = vi.fn()
      pendingResolvers.push(resolveFinished)
      cancelMocks.push(cancel)
      return {
        finished,
        cancel,
      } as unknown as Animation
    })
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: animateMock,
    })

    // Mirror archivedCharactersToggle.ts: requesting archived visibility synchronously updates homeUiStore.
    const requestArchivedVisibility = vi.fn(() => {
      homeUiStore.setArchivedVisible(true)
    })

    await dom.render(
      <MobileNavCapsuleAndMenu
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        controls={TEST_CONTROLS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
        deps={{ requestArchivedVisibility }}
      />,
    )

    const toggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-toggle="true"]')!
    const activeSection = document.querySelector<HTMLElement>('[data-mobile-character-section="active"]')!
    const archivedSection = document.querySelector<HTMLElement>('[data-mobile-character-section="archived"]')!
    const activeToggle = document.querySelector<HTMLButtonElement>('[data-mobile-character-section-key="active"]')!
    const archivedToggle = document.querySelector<HTMLButtonElement>('[data-mobile-character-section-key="archived"]')!
    const activePanel = document.querySelector<HTMLElement>('[data-mobile-character-section-panel="active"]')!
    const archivedPanel = document.querySelector<HTMLElement>('[data-mobile-character-section-panel="archived"]')!

    await act(async () => {
      toggle.click()
    })

    // Base UI Collapsible slots & ARIA contracts stay intact with zero `[hidden]` (CSS 0fr grid owns collapse).
    expect(activeSection.dataset.slot).toBe('collapsible')
    expect(archivedSection.dataset.slot).toBe('collapsible')
    expect(activeToggle.dataset.slot).toBe('collapsible-trigger')
    expect(archivedToggle.dataset.slot).toBe('collapsible-trigger')
    expect(activePanel.dataset.slot).toBe('collapsible-panel')
    expect(archivedPanel.dataset.slot).toBe('collapsible-panel')
    expect(activeToggle.getAttribute('aria-expanded')).toBe('true')
    expect(activeToggle.getAttribute('aria-controls')).toBe('mobile-active-characters')
    expect(archivedToggle.getAttribute('aria-expanded')).toBe('false')
    expect(archivedToggle.getAttribute('aria-controls')).toBe('mobile-archived-characters')
    expect(activePanel.hasAttribute('data-collapsed')).toBe(false)
    expect(archivedPanel.hasAttribute('data-collapsed')).toBe(true)
    expect(activePanel.hasAttribute('inert')).toBe(false)
    expect(archivedPanel.hasAttribute('inert')).toBe(true)
    expect(activePanel.hasAttribute('hidden')).toBe(false)
    expect(archivedPanel.hasAttribute('hidden')).toBe(false)

    // Clicking Archived starts WAAPI FLIP: `aria-expanded` flips immediately, while `activePanel` stays uncollapsed
    // (no `data-collapsed`, no `hidden`) until WAAPI animations settle, and turns `inert` immediately so keyboard focus cannot enter it mid-close.
    await act(async () => {
      archivedToggle.click()
    })

    expect(animateMock).toHaveBeenCalled()
    expect(requestArchivedVisibility).toHaveBeenCalledWith(window, 'visible')
    expect(getHomeUiState().archivedVisible).toBe(true)
    // Flipping `archivedVisible` on first Archived open must NOT cancel the just-started FLIP animations.
    expect(cancelMocks.length).toBeGreaterThan(0)
    expect(cancelMocks.every(cancel => cancel.mock.calls.length === 0)).toBe(true)
    expect(activeToggle.getAttribute('aria-expanded')).toBe('false')
    expect(archivedToggle.getAttribute('aria-expanded')).toBe('true')
    expect(activePanel.hasAttribute('data-collapsed')).toBe(false)
    expect(archivedPanel.hasAttribute('data-collapsed')).toBe(false)
    expect(activePanel.hasAttribute('inert')).toBe(true)
    expect(archivedPanel.hasAttribute('inert')).toBe(false)
    expect(activePanel.hasAttribute('hidden')).toBe(false)
    expect(archivedPanel.hasAttribute('hidden')).toBe(false)

    // Once WAAPI finishes, `data-collapsed` lands on activePanel while `[hidden]` stays absent.
    await act(async () => {
      for (const resolve of pendingResolvers.splice(0, pendingResolvers.length))
        resolve()
      await Promise.resolve()
    })

    expect(activePanel.hasAttribute('data-collapsed')).toBe(true)
    expect(archivedPanel.hasAttribute('data-collapsed')).toBe(false)
    expect(activePanel.hasAttribute('hidden')).toBe(false)
    expect(archivedPanel.hasAttribute('hidden')).toBe(false)

    // Rapid toggle mid-slide settles cleanly and expands Active again.
    await act(async () => {
      activeToggle.click()
    })
    expect(activeToggle.getAttribute('aria-expanded')).toBe('true')
    expect(archivedToggle.getAttribute('aria-expanded')).toBe('false')
    expect(archivedPanel.hasAttribute('data-collapsed')).toBe(false)
    await act(async () => {
      for (const resolve of pendingResolvers.splice(0, pendingResolvers.length))
        resolve()
      await Promise.resolve()
    })
    expect(activePanel.hasAttribute('data-collapsed')).toBe(false)
    expect(archivedPanel.hasAttribute('data-collapsed')).toBe(true)

    // Under prefers-reduced-motion, section toggle snaps immediately without calling WAAPI animate().
    animateMock.mockClear()
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })))

    await act(async () => {
      archivedToggle.click()
    })
    expect(animateMock).not.toHaveBeenCalled()
    expect(activePanel.hasAttribute('data-collapsed')).toBe(true)
    expect(archivedPanel.hasAttribute('data-collapsed')).toBe(false)
    expect(activePanel.hasAttribute('hidden')).toBe(false)
    expect(archivedPanel.hasAttribute('hidden')).toBe(false)
  })

  it('runs search action on click (not pointerdown), bridges keyword trigger, and responds to age gate & swap teardown', async () => {
    const trackEvent = vi.fn()
    const jumpToSearch = vi.fn()
    const openSearchPanel = vi.fn(() => true)

    await dom.render(
      <MobileNavCapsuleAndMenu
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        controls={TEST_CONTROLS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
        deps={{ trackEvent, jumpToSearch, openSearchPanel }}
      />,
    )

    const root = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')!
    const toggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-toggle="true"]')!
    const keywordTrigger = document.querySelector<HTMLButtonElement>('[data-mobile-keyword-trigger="true"]')!
    const searchAction = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-search-action="true"]')!

    // Keyword trigger delegates to openCommissionSearchPanel and marks defaultPrevented to avoid duplicate document fallback.
    const keywordClickEvent = new MouseEvent('click', { bubbles: true, cancelable: true })
    await act(async () => {
      keywordTrigger.dispatchEvent(keywordClickEvent)
    })
    expect(openSearchPanel).toHaveBeenCalledOnce()
    expect(keywordClickEvent.defaultPrevented).toBe(true)

    await act(async () => {
      setSearchOpen(true)
    })
    expect(root.dataset.searchOpen).toBe('true')
    await act(async () => {
      setSearchOpen(false)
    })
    expect(root.dataset.searchOpen).toBeUndefined()

    // Search action inside menu runs on click, never pointerdown.
    await act(async () => {
      toggle.click()
    })
    const pointerDown = new Event('pointerdown', { bubbles: true, cancelable: true })
    searchAction.dispatchEvent(pointerDown)
    expect(pointerDown.defaultPrevented).toBe(true)
    expect(jumpToSearch).not.toHaveBeenCalled()

    await act(async () => {
      searchAction.click()
    })
    expect(jumpToSearch).toHaveBeenCalledWith({ topGap: 40, focusMode: 'immediate' })
    expect(trackEvent).toHaveBeenCalledOnce()

    await act(async () => {
      vi.advanceTimersByTime(MENU_TRANSITION_MS)
    })
  })

  it('un-hides Dialog on Frame 0 before opening on Frame 2 and keeps opacity-0 through 220ms close fade', async () => {
    const rafQueue: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    const flushNextFrame = (timestamp: number) => {
      const currentFrame = rafQueue.splice(0, rafQueue.length)
      for (const cb of currentFrame)
        cb(timestamp)
    }

    await dom.render(
      <MobileNavCapsuleAndMenu
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        controls={TEST_CONTROLS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
      />,
    )

    const root = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')!
    const toggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-toggle="true"]')!
    const closeButton = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-close="true"]')!
    const panel = document.querySelector<HTMLElement>('[data-mobile-hamburger-panel="true"]')!
    const viewport = document.querySelector<HTMLElement>('[data-slot="dialog-viewport"]')!
    const searchAction = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-search-action="true"]')!
    const viewModeLinks = Array.from(
      document.querySelectorAll<HTMLAnchorElement>('[data-mobile-hamburger-view-mode-toggle="true"]'),
    )
    expect(viewModeLinks).toHaveLength(2)
    expect(viewModeLinks[0]?.getAttribute('href')).toBe('/')
    expect(viewModeLinks[1]?.getAttribute('href')).toBe('/timeline/')

    // Closed state: DialogViewport and DialogPopup are hidden.
    expect(viewport.hasAttribute('hidden')).toBe(true)
    expect(panel.hasAttribute('hidden')).toBe(true)

    // Frame 0 (mounted=true, open=false): Dialog un-hides both viewport & panel at opacity-0 so 400ms fade & --i stagger can run.
    await act(async () => {
      toggle.click()
    })
    expect(root.dataset.mobileHamburgerMounted).toBe('true')
    expect(root.dataset.mobileHamburgerOpen).toBe('false')
    expect(viewport.hasAttribute('hidden')).toBe(false)
    expect(viewport.classList.contains('hidden')).toBe(false)
    expect(panel.hasAttribute('hidden')).toBe(false)
    expect(panel.classList.contains('hidden')).toBe(false)
    expect(panel.classList.contains('opacity-0')).toBe(true)

    // Frame 1 -> schedules Frame 2.
    await act(async () => {
      flushNextFrame(16)
    })
    expect(root.dataset.mobileHamburgerOpen).toBe('false')

    // Frame 2 -> commits open=true (triggers 400ms panel fade + --i row stagger + focus).
    await act(async () => {
      flushNextFrame(32)
    })
    expect(root.dataset.mobileHamburgerOpen).toBe('true')
    expect(panel.classList.contains('opacity-100')).toBe(true)
    expect(panel.hasAttribute('inert')).toBe(false)
    expect(document.activeElement).toBe(searchAction)

    // Close keeps Dialog un-hidden at opacity-0 for 220ms before hiding.
    await act(async () => {
      closeButton.click()
    })
    expect(root.dataset.mobileHamburgerOpen).toBe('false')
    expect(root.dataset.mobileHamburgerMounted).toBe('true')
    expect(panel.hasAttribute('hidden')).toBe(false)
    expect(panel.classList.contains('opacity-0')).toBe(true)
    expect(panel.hasAttribute('inert')).toBe(true)

    await act(async () => {
      vi.advanceTimersByTime(MENU_TRANSITION_MS)
    })
    expect(root.dataset.mobileHamburgerMounted).toBe('false')
    expect(panel.hasAttribute('hidden')).toBe(true)
  })

  it('closes immediately when searchOpen turns true while open or mid-open rAF and clears close timers on settle', async () => {
    let nextRafId = 1
    const rafMap = new Map<number, FrameRequestCallback>()
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextRafId++
      rafMap.set(id, cb)
      return id
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      rafMap.delete(id)
    })
    const flushNextFrame = (timestamp: number) => {
      const currentFrame = Array.from(rafMap.values())
      rafMap.clear()
      for (const cb of currentFrame)
        cb(timestamp)
    }

    await dom.render(
      <MobileNavCapsuleAndMenu
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        controls={TEST_CONTROLS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
      />,
    )

    const root = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')!
    const toggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-toggle="true"]')!
    const closeButton = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-close="true"]')!

    // Case 1: searchOpen=true while menu is fully open immediately closes & unlocks scroll.
    await act(async () => {
      toggle.click()
    })
    await act(async () => {
      flushNextFrame(16)
    })
    await act(async () => {
      flushNextFrame(32)
    })
    expect(root.dataset.mobileHamburgerOpen).toBe('true')
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(true)

    await act(async () => {
      setSearchOpen(true)
    })
    expect(root.dataset.mobileHamburgerOpen).toBe('false')
    expect(root.dataset.mobileHamburgerMounted).toBe('false')
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(false)

    await act(async () => {
      setSearchOpen(false)
    })

    // Case 2: searchOpen=true while opening (Frame 0, before Frame 2 rAF) cancels open rAFs cleanly.
    await act(async () => {
      toggle.click()
    })
    expect(root.dataset.mobileHamburgerMounted).toBe('true')
    expect(root.dataset.mobileHamburgerOpen).toBe('false')

    await act(async () => {
      setSearchOpen(true)
    })
    expect(root.dataset.mobileHamburgerMounted).toBe('false')
    await act(async () => {
      flushNextFrame(48)
      flushNextFrame(64)
    })
    expect(root.dataset.mobileHamburgerOpen).toBe('false')
    expect(root.dataset.mobileHamburgerMounted).toBe('false')

    await act(async () => {
      setSearchOpen(false)
    })

    // Case 3: natural close timer expiry finishes unmounting the menu panel cleanly.
    await act(async () => {
      toggle.click()
    })
    await act(async () => {
      flushNextFrame(80)
    })
    await act(async () => {
      flushNextFrame(96)
    })
    expect(root.dataset.mobileHamburgerOpen).toBe('true')

    await act(async () => {
      closeButton.click()
    })
    expect(root.dataset.mobileHamburgerOpen).toBe('false')
    expect(root.dataset.mobileHamburgerMounted).toBe('true')

    await act(async () => {
      vi.advanceTimersByTime(MENU_TRANSITION_MS)
    })
    expect(root.dataset.mobileHamburgerMounted).toBe('false')
  })

  it('keeps section links enabled when listHydrationStatus is failed (R2 P1-5) and drops cleared hashes from view/locale hrefs (R2 P2-3)', async () => {
    await dom.render(
      <MobileNavCapsuleAndMenu
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        controls={TEST_CONTROLS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
      />,
    )

    const alphaLink = document.querySelector<HTMLAnchorElement>('[data-mobile-nav-section-id="alpha"]')!
    await act(async () => {
      setSearchProjection({
        matchedPublicIds: new Set(['p-beta']),
        visibleSectionIds: new Set(['beta']),
        hasActiveSearch: true,
        hiddenArchivedMatchedCount: 1,
      })
    })
    expect(alphaLink.getAttribute('aria-disabled')).toBe('true')

    await act(async () => {
      setListHydrationStatus('failed')
    })
    expect(alphaLink.getAttribute('aria-disabled')).toBeNull()

    window.history.replaceState(null, '', '/#alpha-1234567')
    await act(async () => {
      window.dispatchEvent(new Event('hashchange'))
    })
    const timelineLink = document.querySelector<HTMLAnchorElement>(
      '[data-mobile-hamburger-view-mode-toggle="true"][data-view-mode="timeline"]',
    )!
    const jaLocaleLink = document.querySelector<HTMLAnchorElement>('a[href^="/ja/"]')!
    expect(timelineLink.getAttribute('href')).toBe('/timeline/#alpha-1234567')
    expect(jaLocaleLink.getAttribute('href')).toBe('/ja/#alpha-1234567')

    await act(async () => {
      clearLocationHash(window)
    })
    expect(timelineLink.getAttribute('href')).toBe('/timeline/')
    expect(jaLocaleLink.getAttribute('href')).toBe('/ja/')

    // Timeline year links use relative #hash hrefs (preserving ?q= on modified/new-tab clicks).
    const monthLink = document.querySelector<HTMLAnchorElement>('[data-mobile-nav-section-id="month-2026-01"]')!
    expect(monthLink.getAttribute('href')).toBe('#month-2026-01')
  })

  it('defers focus onto archived character section until archived container unhides after React commit', async () => {
    const listRoot = document.createElement('div')
    listRoot.id = '--------Commissions--------'
    listRoot.dataset.commissionListHydrated = 'true'
    listRoot.innerHTML = `
      <div data-commission-view-panel="character" data-commission-view-active="true" data-archived-visibility="hidden">
        <div data-archived-sections-container="true" class="hidden">
          <section id="beta-archived"></section>
        </div>
      </div>
    `
    document.body.append(listRoot)
    const archivedTarget = document.getElementById('beta-archived')!
    const focusSpy = vi.spyOn(archivedTarget, 'focus')

    await dom.render(
      <MobileNavCapsuleAndMenu
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={[
          {
            displayName: 'Beta',
            sectionId: 'beta-archived',
            titleId: 'title-beta-archived',
            sectionHash: '#beta-archived',
            titleHash: '#title-beta-archived',
          },
        ]}
        monthNavItems={MONTH_NAV_ITEMS}
        controls={TEST_CONTROLS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
        deps={{
          scrollToHashWithoutWrite: vi.fn(() => true),
        }}
      />,
    )

    // Open menu and click archived link while archived container is collapsed.
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-toggle="true"]')!.click()
    })
    const archivedLink = document.querySelector<HTMLAnchorElement>('[data-mobile-nav-section-id="beta-archived"]')!
    await act(async () => {
      archivedLink.click()
    })
    // Must NOT focus while container is still hidden.
    expect(focusSpy).not.toHaveBeenCalled()

    // Once React unhides archived container and dispatches ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, focus lands on section.
    const archivedContainer = listRoot.querySelector<HTMLElement>('[data-archived-sections-container="true"]')!
    archivedContainer.classList.remove('hidden')
    await act(async () => {
      window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
        detail: { visibility: 'visible' },
      }))
    })
    expect(focusSpy).toHaveBeenCalledTimes(1)
    expect(archivedTarget.getAttribute('tabindex')).toBe('-1')
  })

  it('closes menu and unlocks html scroll synchronously BEFORE committing a view-mode switch', async () => {
    await dom.render(
      <MobileNavCapsuleAndMenu
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        controls={TEST_CONTROLS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
      />,
    )

    const root = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')!
    const toggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-toggle="true"]')!
    const timelineLink = document.querySelector<HTMLAnchorElement>(
      '[data-mobile-hamburger-view-mode-toggle="true"][data-view-mode="timeline"]',
    )!

    await act(async () => {
      toggle.click()
    })
    expect(root.dataset.mobileHamburgerOpen).toBe('true')
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(true)

    let overflowHiddenAtCommit: boolean | null = null
    const unsub = getHomeNavigationTransaction().subscribe((event) => {
      if (event.reason === 'view') {
        overflowHiddenAtCommit = document.documentElement.classList.contains('overflow-hidden')
      }
    })

    await act(async () => {
      timelineLink.focus()
      timelineLink.click()
    })
    unsub()

    expect(overflowHiddenAtCommit).toBe(false)
    expect(root.dataset.mobileHamburgerOpen).toBe('false')
    expect(root.dataset.mobileHamburgerMounted).toBe('true')
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(false)
    expect(getHomeUiState().viewMode).toBe('date')
    expect(window.location.pathname).toBe('/timeline/')
    expect(document.activeElement).toBe(toggle)

    await act(async () => {
      vi.advanceTimersByTime(MENU_TRANSITION_MS)
    })
    expect(root.dataset.mobileHamburgerMounted).toBe('false')
  })

  it('marks the hidden bottom capsule inert while age gate is locked or closing, keeps menu close disc interactive, and restores focusability on handoff', async () => {
    document.documentElement.dataset.ageGateOpen = 'true'
    homeUiStore.setAgeGateOpen(true)

    await dom.render(
      <MobileNavCapsuleAndMenu
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        controls={TEST_CONTROLS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
      />,
    )

    const capsule = document.querySelector<HTMLElement>('[data-mobile-floating-capsule="true"]')!
    const closeButton = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-close="true"]')!
    const inlineToggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-inline-toggle="true"]')!

    // Locked state: hidden capsule is inert so keyboard Tab skips it.
    expect(capsule.hasAttribute('inert')).toBe(true)

    // Opening via masthead inline trigger keeps the centered close button interactive (not inert).
    await act(async () => {
      inlineToggle.click()
    })
    expect(capsule.hasAttribute('inert')).toBe(true)
    expect(closeButton.hasAttribute('inert')).toBe(false)
    await act(async () => {
      closeButton.click()
      vi.advanceTimersByTime(MENU_TRANSITION_MS)
    })
    expect(capsule.hasAttribute('inert')).toBe(true)

    // During 150ms closing handoff, store.ageGateOpen flips false at t=0ms while capsule stays inert until AGE_GATE_STATE_EVENT { open: false }.
    await act(async () => {
      document.documentElement.dataset.ageGateOpen = 'false'
      document.documentElement.dataset.ageGateClosing = 'true'
      homeUiStore.setAgeGateOpen(false)
    })
    expect(capsule.hasAttribute('inert')).toBe(true)

    // Once dock exit finishes and dispatches AGE_GATE_STATE_EVENT { open: false }, capsule becomes focusable again.
    await act(async () => {
      delete document.documentElement.dataset.ageGateClosing
      window.dispatchEvent(
        new CustomEvent(AGE_GATE_STATE_EVENT, {
          detail: { open: false },
        }),
      )
    })
    expect(capsule.hasAttribute('inert')).toBe(false)
  })
})
