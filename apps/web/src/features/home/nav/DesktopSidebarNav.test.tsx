// @vitest-environment jsdom
import type { HomeLocaleOption } from '@features/home/i18n/homeLocale'
import type { CharacterNavItem } from '@lib/characters/nav'
import {
  ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT,
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
} from '@features/home/commission/archivedCharactersState'
import {
  getHomeUiState,
  homeUiStore,
  setListHydrationStatus,
  setSearchProjection,
  setSearchQuery,
} from '@features/home/store/homeUiStore'
import { createDomHarness } from '@features/home/testUtils'
import { clearLocationHash } from '@lib/navigation/hashAnchor'
import { resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { act } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopSidebarNav } from './DesktopSidebarNavIsland'
import {
  runCollapsibleDisclosureSlide,
  SIDEBAR_DISCLOSURE_CLOSE_EASING,
  SIDEBAR_DISCLOSURE_CLOSE_MS,
  SIDEBAR_DISCLOSURE_OPEN_EASING,
  SIDEBAR_DISCLOSURE_OPEN_MS,
} from './sidebarDisclosureSlide'

const ACTIVE_NAV_ITEMS: CharacterNavItem[] = [
  {
    displayName: 'Alpha',
    sectionId: 'alpha',
    sectionHash: '#alpha',
    titleId: 'title-alpha',
    titleHash: '#title-alpha',
  },
]

const ARCHIVED_NAV_ITEMS: CharacterNavItem[] = [
  {
    displayName: 'Orion',
    sectionId: 'orion',
    sectionHash: '#orion',
    titleId: 'title-orion',
    titleHash: '#title-orion',
  },
]

const MONTH_NAV_ITEMS: CharacterNavItem[] = [
  {
    displayName: '2026',
    sectionId: 'timeline-2026',
    sectionHash: '#timeline-2026',
    titleId: 'title-timeline-2026',
    titleHash: '#title-timeline-2026',
  },
]

const LOCALE_OPTIONS: HomeLocaleOption[] = [
  { locale: 'en', label: 'English', href: '/' },
  { locale: 'ja', label: '日本語', href: '/ja/' },
]

const CONTROLS = {
  search: 'Search',
  byCharacter: 'By Character',
  byDate: 'By Date',
  activeCharacters: 'Active',
  archivedCharacters: 'Archived',
  timelineTitle: 'Timeline',
  backToTop: 'Back to top',
}

describe('desktopSidebarNav & sidebarDisclosureSlide', () => {
  const dom = createDomHarness()

  beforeEach(() => {
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    window.history.replaceState(null, '', '/')
    Element.prototype.scrollIntoView = vi.fn()
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query === '(min-width: 64rem)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })))
  })

  afterEach(async () => {
    await dom.unmount()
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    document.body.innerHTML = ''
  })

  it('renders chromeless Base UI Collapsible sidebars, toggles view mode, archived, and back-to-top', async () => {
    const mainSections = document.createElement('div')
    mainSections.innerHTML = `
      <div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true">
        <section id="alpha"><h2 id="title-alpha">Alpha</h2></section>
        <div data-archived-sections-container="true" class="hidden">
          <section id="orion"><h2 id="title-orion">Orion</h2></section>
        </div>
      </div>
    `
    document.body.append(mainSections)

    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.stubGlobal('scrollY', 0)

    await dom.render(
      <DesktopSidebarNav
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
        controls={CONTROLS}
      />,
    )

    const controlsAside = dom.container.querySelector('#home-controls')
    const charListAside = dom.container.querySelector('#character-list')
    expect(controlsAside).not.toBeNull()
    expect(charListAside).not.toBeNull()
    expect(charListAside?.innerHTML).toContain('pl-[clamp(1rem,calc(50vw-31rem),3rem)]')

    // Language disclosure uses Base UI Collapsible with chromeless trigger
    const localeTrigger = dom.container.querySelector<HTMLButtonElement>('[data-sidebar-locale-menu] button')!
    expect(localeTrigger.getAttribute('aria-expanded')).toBe('false')
    expect(localeTrigger.className).toContain('bg-transparent')
    expect(localeTrigger.className).toContain('hover:opacity-70')

    await act(async () => {
      localeTrigger.click()
    })
    expect(localeTrigger.getAttribute('aria-expanded')).toBe('true')

    // View mode toggle uses real <a href>, preserves Ctrl/Cmd clicks & ?q=, and switches to /timeline/
    const charToggle = dom.container.querySelector<HTMLAnchorElement>('[data-sidebar-view-mode-toggle="true"][data-view-mode="character"]')!
    const dateToggle = dom.container.querySelector<HTMLAnchorElement>('[data-sidebar-view-mode-toggle="true"][data-view-mode="timeline"]')!
    expect(charToggle.tagName).toBe('A')
    expect(charToggle.getAttribute('href')).toBe('/')
    expect(dateToggle.getAttribute('href')).toBe('/timeline/')

    await act(async () => {
      setSearchQuery('Summer')
    })
    expect(dateToggle.getAttribute('href')).toBe('/timeline/?q=Summer')

    const cmdClick = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      metaKey: true,
      button: 0,
    })
    await act(async () => {
      dateToggle.dispatchEvent(cmdClick)
    })
    expect(cmdClick.defaultPrevented).toBe(false)
    expect(getHomeUiState().viewMode).toBe('character')

    await act(async () => {
      setSearchQuery('')
      dateToggle.click()
    })
    expect(getHomeUiState().viewMode).toBe('date')
    expect(window.location.pathname).toBe('/timeline/')
    expect(dom.container.querySelector('[data-sidebar-nav-panel="timeline"]')?.classList.contains('hidden')).toBe(false)
    expect(dom.container.querySelector('[data-sidebar-nav-panel="character"]')?.classList.contains('hidden')).toBe(true)

    // Switch back to character view to verify declarative search section availability & archived disclosure
    await act(async () => {
      charToggle.click()
    })
    expect(window.location.pathname).toBe('/')

    // Declarative section availability from homeUiStore (zero DOM scraping)
    const alphaLink = dom.container.querySelector<HTMLAnchorElement>('[data-sidebar-section-id="alpha"]')!
    expect(alphaLink.getAttribute('aria-disabled')).toBeNull()
    await act(async () => {
      setSearchProjection({
        matchedPublicIds: new Set(['p-orion']),
        visibleSectionIds: new Set(['orion']),
        hasActiveSearch: true,
        hiddenArchivedMatchedCount: 1,
      })
    })
    expect(alphaLink.getAttribute('aria-disabled')).toBe('true')
    expect(alphaLink.tabIndex).toBe(-1)

    // Defense-in-depth (R2 P1-5): when listHydrationStatus === 'failed', section links stay enabled.
    await act(async () => {
      setListHydrationStatus('failed')
    })
    expect(alphaLink.getAttribute('aria-disabled')).toBeNull()
    await act(async () => {
      setListHydrationStatus('ready')
      setSearchProjection({
        matchedPublicIds: null,
        visibleSectionIds: null,
        hasActiveSearch: false,
        hiddenArchivedMatchedCount: 0,
      })
    })
    expect(alphaLink.getAttribute('aria-disabled')).toBeNull()

    // R2 P2-3: clearing a work-level #hash via clearLocationHash immediately drops it from view & locale hrefs.
    window.history.replaceState(null, '', '/#alpha-1234567')
    await act(async () => {
      window.dispatchEvent(new Event('hashchange'))
    })
    expect(dateToggle.getAttribute('href')).toBe('/timeline/#alpha-1234567')
    const jaLocaleLink = dom.container.querySelector<HTMLAnchorElement>('[data-sidebar-locale-menu] a[href^="/ja/"]')!
    expect(jaLocaleLink.getAttribute('href')).toBe('/ja/#alpha-1234567')

    await act(async () => {
      clearLocationHash(window)
    })
    expect(dateToggle.getAttribute('href')).toBe('/timeline/')
    expect(jaLocaleLink.getAttribute('href')).toBe('/ja/')

    // Archived Collapsible syncs with archived events & requests show on trigger click
    const showSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    const archivedTrigger = dom.container.querySelector<HTMLButtonElement>('[data-sidebar-archived-details="true"] [data-load-archived-characters="true"]')!
    expect(archivedTrigger.getAttribute('aria-expanded')).toBe('false')

    await act(async () => {
      archivedTrigger.click()
    })
    expect(showSpy).toHaveBeenCalledOnce()
    expect(archivedTrigger.getAttribute('aria-expanded')).toBe('true')

    await act(async () => {
      window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
        detail: { visibility: 'hidden' },
      }))
    })
    expect(archivedTrigger.getAttribute('aria-expanded')).toBe('false')

    await act(async () => {
      window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
        detail: { visibility: 'visible' },
      }))
    })
    expect(archivedTrigger.getAttribute('aria-expanded')).toBe('true')

    // Clicking an archived character link while archived sections are hidden requests archived visibility.
    await act(async () => {
      window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
        detail: { visibility: 'hidden' },
      }))
    })
    showSpy.mockClear()
    const archivedLink = dom.container.querySelector<HTMLAnchorElement>('[data-sidebar-character-status="archived"]')!
    await act(async () => {
      archivedLink.click()
    })
    expect(showSpy).toHaveBeenCalledOnce()
    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)

    // Back-to-top activates above scroll threshold
    const backToTop = dom.container.querySelector<HTMLButtonElement>('[data-sidebar-back-to-top-button="true"]')!
    expect(backToTop.disabled).toBe(true)
    expect(backToTop.tabIndex).toBe(-1)

    await act(async () => {
      vi.stubGlobal('scrollY', 500)
      window.dispatchEvent(new Event('scroll'))
    })
    expect(backToTop.disabled).toBe(false)
    expect(backToTop.tabIndex).toBe(0)

    await act(async () => {
      backToTop.click()
    })
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })

    mainSections.remove()
  })

  it('runs GPU counter-translated WAAPI slide with 240ms/120ms curves and respects prefers-reduced-motion', async () => {
    const parent = document.createElement('div')
    const root = document.createElement('div')
    const clip = document.createElement('div')
    const content = document.createElement('ul')
    const follower = document.createElement('div')
    clip.append(content)
    root.append(clip)
    parent.append(root, follower)
    document.body.append(parent)

    vi.spyOn(clip, 'getBoundingClientRect').mockReturnValue({
      height: 80,
      width: 150,
      top: 0,
      left: 0,
      right: 150,
      bottom: 80,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })

    const createdAnimations: Array<{ keyframes: Keyframe[], options: KeyframeAnimationOptions, cancel: ReturnType<typeof vi.fn>, resolve: () => void }> = []
    const mockAnimate = (el: HTMLElement) => {
      el.animate = vi.fn((keyframes: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions) => {
        let resolveFinished!: () => void
        const finished = new Promise<void>((res) => {
          resolveFinished = res
        })
        const cancel = vi.fn()
        createdAnimations.push({
          keyframes: keyframes as Keyframe[],
          options: options as KeyframeAnimationOptions,
          cancel,
          resolve: resolveFinished,
        })
        return { finished, cancel } as unknown as Animation
      })
    }

    mockAnimate(clip)
    mockAnimate(content)
    mockAnimate(follower)

    // Open: 240ms cubic-bezier(0.22, 1, 0.36, 1)
    runCollapsibleDisclosureSlide({ root, clip, open: true, win: window })
    expect(createdAnimations).toHaveLength(3)
    expect(createdAnimations[0]?.options).toMatchObject({
      duration: SIDEBAR_DISCLOSURE_OPEN_MS,
      easing: SIDEBAR_DISCLOSURE_OPEN_EASING,
    })
    expect(createdAnimations[0]?.keyframes).toEqual([
      { transform: 'translateY(-80px)', opacity: 0 },
      { transform: 'none', opacity: 1 },
    ])
    expect(createdAnimations[1]?.keyframes).toEqual([
      { transform: 'translateY(80px)' },
      { transform: 'none' },
    ])
    expect(createdAnimations[2]?.keyframes).toEqual([
      { transform: 'translateY(-80px)' },
      { transform: 'none' },
    ])

    // Close: 120ms ease-in + data-closing set until settled
    createdAnimations.length = 0
    const settleClose = runCollapsibleDisclosureSlide({ root, clip, open: false, win: window })
    expect(clip.hasAttribute('data-closing')).toBe(true)
    expect(createdAnimations[0]?.options).toMatchObject({
      duration: SIDEBAR_DISCLOSURE_CLOSE_MS,
      easing: SIDEBAR_DISCLOSURE_CLOSE_EASING,
    })

    settleClose()
    expect(clip.hasAttribute('data-closing')).toBe(false)
    expect(createdAnimations[0]?.cancel).toHaveBeenCalledOnce()

    // prefers-reduced-motion skips WAAPI instantaneously
    createdAnimations.length = 0
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })))
    runCollapsibleDisclosureSlide({ root, clip, open: false, win: window })
    expect(createdAnimations).toHaveLength(0)
    expect(clip.hasAttribute('data-closing')).toBe(false)

    parent.remove()
  })

  it('keeps CollapsiblePanel unhidden throughout the 120ms close WAAPI and handles rapid reopen cleanly', async () => {
    await dom.render(
      <DesktopSidebarNav
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
        controls={CONTROLS}
      />,
    )

    const localeRoot = dom.container.querySelector<HTMLElement>('[data-sidebar-locale-menu]')!
    const localeTrigger = localeRoot.querySelector<HTMLButtonElement>('button')!
    const localePanel = localeRoot.querySelector<HTMLElement>('[data-slot="collapsible-panel"]')!
    const localeClip = localeRoot.querySelector<HTMLElement>('[data-sidebar-disclosure-clip]')!
    const localeContent = localeClip.firstElementChild as HTMLElement
    const follower = localeRoot.nextElementSibling as HTMLElement

    vi.spyOn(localeClip, 'getBoundingClientRect').mockReturnValue({
      height: 84,
      width: 150,
      top: 0,
      left: 0,
      right: 150,
      bottom: 84,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })

    const animations: Array<{
      target: HTMLElement
      keyframes: Keyframe[]
      options: KeyframeAnimationOptions
      cancel: ReturnType<typeof vi.fn>
      resolve: () => void
    }> = []

    const attachMockAnimate = (el: HTMLElement) => {
      el.animate = vi.fn((keyframes: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions) => {
        let resolveFinished!: () => void
        const finished = new Promise<void>((res) => {
          resolveFinished = res
        })
        const cancel = vi.fn()
        animations.push({
          target: el,
          keyframes: keyframes as Keyframe[],
          options: options as KeyframeAnimationOptions,
          cancel,
          resolve: resolveFinished,
        })
        return { finished, cancel } as unknown as Animation
      })
    }

    attachMockAnimate(localeClip)
    attachMockAnimate(localeContent)
    attachMockAnimate(follower)

    // Open Language disclosure
    await act(async () => {
      localeTrigger.click()
    })
    expect(localeTrigger.getAttribute('aria-expanded')).toBe('true')
    expect(localePanel.hasAttribute('hidden')).toBe(false)
    await act(async () => {
      for (const anim of animations)
        anim.resolve()
      await Promise.resolve()
    })
    animations.length = 0

    // Close Language disclosure: trigger flips immediately, panel stays UNHIDDEN while close WAAPI runs
    await act(async () => {
      localeTrigger.click()
    })
    expect(localeTrigger.getAttribute('aria-expanded')).toBe('false')
    expect(localePanel.hasAttribute('hidden')).toBe(false)
    expect(localeClip.hasAttribute('data-closing')).toBe(true)
    expect(animations).toHaveLength(3)
    expect(animations[2]?.target).toBe(follower)
    expect(animations[2]?.keyframes).toEqual([
      { transform: 'none' },
      { transform: 'translateY(-84px)' },
    ])

    // Verify `hidden` commits BEFORE `animation.cancel()` runs on natural WAAPI finish
    let hiddenWhenCancelled = false
    animations[2]!.cancel.mockImplementation(() => {
      hiddenWhenCancelled = localePanel.hasAttribute('hidden')
    })

    await act(async () => {
      for (const anim of animations)
        anim.resolve()
      await Promise.resolve()
    })

    expect(hiddenWhenCancelled).toBe(true)
    expect(localePanel.hasAttribute('hidden')).toBe(true)
    expect(localeClip.hasAttribute('data-closing')).toBe(false)

    // Rapid reopen mid-close: close starts -> immediately click trigger again -> stays unhidden and animates open
    animations.length = 0
    await act(async () => {
      localeTrigger.click()
    })
    await act(async () => {
      for (const anim of animations)
        anim.resolve()
      await Promise.resolve()
    })
    animations.length = 0

    await act(async () => {
      localeTrigger.click()
    })
    expect(localeTrigger.getAttribute('aria-expanded')).toBe('false')
    expect(localePanel.hasAttribute('hidden')).toBe(false)
    const midCloseAnims = [...animations]

    await act(async () => {
      localeTrigger.click()
    })
    expect(localeTrigger.getAttribute('aria-expanded')).toBe('true')
    expect(localePanel.hasAttribute('hidden')).toBe(false)
    expect(localeClip.hasAttribute('data-closing')).toBe(false)
    expect(midCloseAnims[0]?.cancel).toHaveBeenCalledOnce()
  })

  it('replays one-shot pre-hydration locale and archived disclosure intents once on mount', async () => {
    const mainSections = document.createElement('div')
    mainSections.innerHTML = `
      <div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true">
        <section id="alpha"><h2 id="title-alpha">Alpha</h2></section>
        <div data-archived-sections-container="true" class="hidden">
          <section id="orion"><h2 id="title-orion">Orion</h2></section>
        </div>
      </div>
    `
    document.body.append(mainSections)

    const showSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)

    document.documentElement.dataset.sidebarPendingLocaleOpen = 'true'
    document.documentElement.dataset.sidebarPendingArchivedOpen = 'true'

    await dom.render(
      <DesktopSidebarNav
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
        controls={CONTROLS}
      />,
    )

    expect(document.documentElement.dataset.sidebarPendingLocaleOpen).toBeUndefined()
    expect(document.documentElement.dataset.sidebarPendingArchivedOpen).toBeUndefined()
    expect(dom.container.querySelector<HTMLButtonElement>('[data-sidebar-locale-menu] button')?.getAttribute('aria-expanded')).toBe('true')
    expect(dom.container.querySelector<HTMLButtonElement>('[data-sidebar-archived-details="true"] [data-load-archived-characters="true"]')?.getAttribute('aria-expanded')).toBe('true')
    expect(getHomeUiState().archivedVisible).toBe(true)
    expect(showSpy).toHaveBeenCalledOnce()

    // When pre-hydration archived expand already flipped DOM visibility, replay clears the flag without double-dispatching.
    await dom.unmount()
    showSpy.mockClear()
    mainSections.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!.dataset.archivedVisibility = 'visible'
    document.documentElement.dataset.sidebarPendingArchivedOpen = 'true'

    await dom.render(
      <DesktopSidebarNav
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
        controls={CONTROLS}
      />,
    )

    expect(document.documentElement.dataset.sidebarPendingArchivedOpen).toBeUndefined()
    expect(getHomeUiState().archivedVisible).toBe(true)
    expect(showSpy).not.toHaveBeenCalled()

    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    mainSections.remove()
  })

  it('bypasses offscreen content-visibility on enabled sidebar character clicks without bypassing disabled links', async () => {
    delete document.documentElement.dataset.homeCvBypass
    await dom.render(
      <DesktopSidebarNav
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
        controls={CONTROLS}
        emptySectionIds={['orion']}
      />,
    )

    const disabledLink = dom.container.querySelector<HTMLAnchorElement>('[data-sidebar-section-id="orion"]')!
    await act(async () => {
      disabledLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
    })
    expect(document.documentElement.dataset.homeCvBypass).toBeUndefined()

    const activeLink = dom.container.querySelector<HTMLAnchorElement>('[data-sidebar-section-id="alpha"]')!
    await act(async () => {
      activeLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
    })
    expect(document.documentElement.dataset.homeCvBypass).toBe('true')
    delete document.documentElement.dataset.homeCvBypass
  })

  it('renders SSR landmark markup cleanly without browser globals', () => {
    const html = renderToStaticMarkup(
      <DesktopSidebarNav
        activeNavItems={ACTIVE_NAV_ITEMS}
        archivedNavItems={ARCHIVED_NAV_ITEMS}
        monthNavItems={MONTH_NAV_ITEMS}
        locale="en"
        localeOptions={LOCALE_OPTIONS}
        localeSwitcherLabel="Language"
        controls={CONTROLS}
      />,
    )
    expect(html).toContain('id="home-controls"')
    expect(html).toContain('id="character-list"')
    expect(html).toContain('data-sidebar-locale-menu')
    expect(html).toContain('data-sidebar-archived-details="true"')
    expect(html).toContain('pl-[clamp(1rem,calc(50vw-31rem),3rem)]')
  })
})
