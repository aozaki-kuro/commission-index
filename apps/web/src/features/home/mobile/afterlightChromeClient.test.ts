// @vitest-environment jsdom
import { ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT } from '@features/home/commission/archivedCharactersState'
import {
  getHomeUiState,
  homeUiStore,
  setListHydrationStatus,
  setSearchProjection,
  setSearchQuery,
} from '@features/home/store/homeUiStoreCore'
import { clearLocationHash } from '@lib/navigation/hashAnchor'
import { resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { OPEN_COMMISSION_SEARCH_PANEL_EVENT } from '@lib/navigation/jumpToCommissionSearch'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountAfterlightChrome } from './afterlightChromeClient'
import { AFTERLIGHT_THEME_STORAGE_KEY, DARK_THEME_COLOR, LIGHT_THEME_COLOR } from './afterlightTheme'

function setupAfterlightChromeDom() {
  document.head.innerHTML = `
    <meta name="color-scheme" content="light dark">
    <meta name="theme-color" content="${LIGHT_THEME_COLOR}">
  `
  document.body.innerHTML = `
    <div class="corner-left" id="corner-left">
      <button type="button" class="bare-trigger" id="open-index-btn" data-open-index="true">Index</button>
    </div>
    <div class="corner-right" id="corner-right">
      <button type="button" class="bare-trigger" id="corner-find" data-open-find="true">Find</button>
      <nav class="desktop-corner-lang" aria-label="Language">
        <a href="/" class="bare-trigger" data-locale="en" aria-current="page">EN</a>
        <span aria-hidden="true">/</span>
        <a href="/zh-tw/" class="bare-trigger" data-locale="zh-tw">繁</a>
        <span aria-hidden="true">/</span>
        <a href="/ja/" class="bare-trigger" data-locale="ja">日</a>
      </nav>
      <button type="button" class="bare-trigger" id="theme-corner-btn" data-theme-toggle="true" aria-label="Toggle theme">◐</button>
    </div>
    <aside class="desktop-spine" id="home-controls" data-known-section-ids="alpha,orion,timeline-year-2026">
      <a href="#top" class="spine-domain" data-spine-top-link="true">crystallize.cc</a>
      <nav class="spine-nav" aria-label="Order">
        <a href="/" id="spine-char" data-mode="character" data-view-mode="character" data-sidebar-view-mode-toggle="true" aria-current="page">Characters</a>
        <a href="/timeline/" id="spine-date" data-mode="timeline" data-view-mode="timeline" data-sidebar-view-mode-toggle="true">Chronology</a>
      </nav>
      <button type="button" class="spine-count num" id="spine-count" data-open-index="true">147</button>
    </aside>
    <section class="directory-band" id="directory" data-exhibition-directory="true">
      <nav class="dir-modes" aria-label="Order">
        <a href="/" class="dir-mode-btn" data-mode="character" data-view-mode="character" data-mobile-view-mode-toggle="true" aria-current="page">By character</a>
        <a href="/timeline/" class="dir-mode-btn" data-mode="timeline" data-view-mode="timeline" data-mobile-view-mode-toggle="true">By date</a>
      </nav>
      <div class="dir-names" id="dir-names-character" data-directory-names="character">
        <a class="dir-name-link" href="#alpha" data-dir-section-id="alpha"><span>Alpha</span><span class="num">24</span></a>
        <button type="button" class="dir-name-link dir-archived-toggle" data-toggle-archived-dir="true" aria-expanded="false" aria-controls="dir-archived-list">
          <span>Archived</span><span class="num">8</span><span class="disclosure-cue" aria-hidden="true"></span>
        </button>
      </div>
      <div class="dir-archived-names" id="dir-archived-list" hidden>
        <a class="dir-name-link dir-archived-char" href="#orion" data-archived-directory-char-link="true" data-section-id="orion"><span>Orion</span><span class="num">6</span></a>
      </div>
      <div class="dir-names" id="dir-names-timeline" data-directory-names="timeline" hidden>
        <a class="dir-name-link num" href="#timeline-year-2026" data-dir-section-id="timeline-year-2026"><span>2026</span><span>12</span></a>
      </div>
      <div class="dir-foot">
        <nav class="lang-links" aria-label="Language">
          <a href="/" data-locale="en" aria-current="page">EN</a>
          <a href="/zh-tw/" data-locale="zh-tw">繁體中文</a>
          <a href="/ja/" data-locale="ja">日本語</a>
        </nav>
        <div class="dir-info-links">
          <a href="/rss.xml" id="dir-rss-link">RSS</a>
          <a href="#colophon" id="about-jump-link">About</a>
        </div>
      </div>
    </section>
    <div id="--------Commissions--------">
      <div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true">
        <section id="alpha"><h2 id="title-alpha">Alpha</h2></section>
        <details class="archived-sec" id="archived-sec" data-archived-details="true">
          <summary>Archived (8)</summary>
          <div data-archived-sections-container="true" class="hidden">
            <section id="orion"><h2 id="title-orion">Orion</h2></section>
          </div>
        </details>
      </div>
    </div>
  `
}

describe('afterlightChromeClient', () => {
  beforeEach(() => {
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    localStorage.clear()
    delete document.documentElement.dataset.theme
    delete document.documentElement.dataset.homeCvBypass
    delete document.documentElement.dataset.afterlightChromeReady
    delete document.documentElement.dataset.afterlightDirBound
    window.history.replaceState(null, '', '/')
    setupAfterlightChromeDom()

    Element.prototype.scrollIntoView = vi.fn()
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })))
  })

  afterEach(() => {
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    localStorage.clear()
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('splits Index vs Find focus intent cleanly, passes triggerEl for WebKit focus restore, and toggles light/dark theme with persistence', () => {
    const openEvents: Array<{ focusInput?: boolean, triggerEl?: HTMLElement | null }> = []
    const onOpen = (event: Event) => {
      openEvents.push((event as CustomEvent<{ focusInput?: boolean, triggerEl?: HTMLElement | null }>).detail ?? {})
    }
    window.addEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, onOpen)

    const cleanup = mountAfterlightChrome()
    expect(document.documentElement.dataset.afterlightChromeReady).toBe('true')

    const indexBtn = document.getElementById('open-index-btn')!
    const spineCount = document.getElementById('spine-count')!
    const findBtn = document.getElementById('corner-find')!

    // Mobile Index & desktop spine 147 open WITHOUT focusing the search input, passing triggerEl.
    indexBtn.click()
    spineCount.click()
    expect(openEvents[0]?.focusInput).toBe(false)
    expect(openEvents[0]?.triggerEl).toBe(indexBtn)
    expect(openEvents[1]?.focusInput).toBe(false)
    expect(openEvents[1]?.triggerEl).toBe(spineCount)

    // Find opens WITH search input focused, passing triggerEl.
    findBtn.click()
    expect(openEvents[2]?.focusInput).toBe(true)
    expect(openEvents[2]?.triggerEl).toBe(findBtn)

    // Theme toggle persists to `afterlight-theme` and syncs meta tags.
    const themeBtn = document.getElementById('theme-corner-btn')!
    themeBtn.click()
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem(AFTERLIGHT_THEME_STORAGE_KEY)).toBe('dark')
    expect(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content).toBe(DARK_THEME_COLOR)

    themeBtn.click()
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem(AFTERLIGHT_THEME_STORAGE_KEY)).toBe('light')
    expect(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content).toBe(LIGHT_THEME_COLOR)

    window.removeEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, onOpen)
    cleanup()
    expect(document.documentElement.dataset.afterlightChromeReady).toBeUndefined()
  })

  it('switches view mode in place via spine & directory links, respects modified clicks, and swaps directory strips', () => {
    const cleanup = mountAfterlightChrome()

    const spineChar = document.getElementById('spine-char') as HTMLAnchorElement
    const spineDate = document.getElementById('spine-date') as HTMLAnchorElement
    const charStrip = document.getElementById('dir-names-character')!
    const timelineStrip = document.getElementById('dir-names-timeline')!

    // Preserves ?q= and work-level #hash in hrefs.
    window.history.replaceState(null, '', '/#alpha-1234567')
    window.dispatchEvent(new Event('hashchange'))
    setSearchQuery('Summer')
    expect(spineDate.getAttribute('href')).toBe('/timeline/?q=Summer#alpha-1234567')

    clearLocationHash(window)
    expect(spineDate.getAttribute('href')).toBe('/timeline/?q=Summer')

    // Modified click (Cmd/Ctrl) is NEVER intercepted.
    const cmdClick = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      metaKey: true,
      button: 0,
    })
    spineDate.dispatchEvent(cmdClick)
    expect(cmdClick.defaultPrevented).toBe(false)
    expect(getHomeUiState().viewMode).toBe('character')

    // Unmodified primary click switches view in place & swaps directory strips.
    setSearchQuery('')
    spineDate.click()
    expect(getHomeUiState().viewMode).toBe('date')
    expect(window.location.pathname).toBe('/timeline/')
    expect(spineChar.getAttribute('aria-current')).toBeNull()
    expect(spineDate.getAttribute('aria-current')).toBe('page')
    expect(charStrip.hidden).toBe(true)
    expect(timelineStrip.hidden).toBe(false)

    // Switch back via directory mode link.
    const dirCharBtn = document.querySelector<HTMLAnchorElement>('.dir-modes a[data-view-mode="character"]')!
    dirCharBtn.click()
    expect(getHomeUiState().viewMode).toBe('character')
    expect(window.location.pathname).toBe('/')
    expect(charStrip.hidden).toBe(false)
    expect(timelineStrip.hidden).toBe(true)

    cleanup()
  })

  it('toggles Archived directory inline with zero scroll/focus steal, expands+lands on archived character link, and hides on 0 archived search matches', () => {
    const showSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)

    const cleanup = mountAfterlightChrome()

    const alphaLink = document.querySelector<HTMLAnchorElement>('a[data-dir-section-id="alpha"]')!
    const archivedToggle = document.querySelector<HTMLButtonElement>('[data-toggle-archived-dir="true"]')!
    const archivedDirList = document.getElementById('dir-archived-list')!
    const orionDirLink = document.querySelector<HTMLAnchorElement>('[data-archived-directory-char-link="true"]')!
    const orionSection = document.getElementById('orion')!

    // 1. Clicking Archived toggle expands #dir-archived-list inline with zero scroll & zero focus steal.
    archivedToggle.focus()
    archivedToggle.click()
    expect(archivedToggle.getAttribute('aria-expanded')).toBe('true')
    expect(archivedDirList.hidden).toBe(false)
    expect(document.activeElement).toBe(archivedToggle)
    expect(showSpy).not.toHaveBeenCalled()

    // 2. Active search with 0 archived matches hides BOTH the toggle and the inline list; clearing restores expanded state.
    setSearchProjection({
      matchedPublicIds: new Set(['p-alpha']),
      visibleSectionIds: new Set(['alpha']),
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 0,
    })
    expect(alphaLink.getAttribute('aria-disabled')).toBeNull()
    expect(archivedToggle.hidden).toBe(true)
    expect(archivedDirList.hidden).toBe(true)

    setSearchProjection({
      matchedPublicIds: new Set(['p-orion']),
      visibleSectionIds: new Set(['orion']),
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 1,
    })
    expect(alphaLink.getAttribute('aria-disabled')).toBe('true')
    expect(archivedToggle.hidden).toBe(false)
    expect(archivedDirList.hidden).toBe(false)
    expect(orionDirLink.getAttribute('aria-disabled')).toBeNull()

    setListHydrationStatus('failed')
    expect(alphaLink.getAttribute('aria-disabled')).toBeNull()
    expect(archivedToggle.hidden).toBe(false)
    setListHydrationStatus('ready')
    setSearchProjection({
      matchedPublicIds: null,
      visibleSectionIds: null,
      hasActiveSearch: false,
      hiddenArchivedMatchedCount: 0,
    })
    expect(archivedToggle.hidden).toBe(false)
    expect(archivedDirList.hidden).toBe(false)

    // 3. Clicking a specific archived character link expands archived <details> and scrolls directly to #orion.
    const archivedDetails = document.getElementById('archived-sec') as HTMLDetailsElement
    expect(archivedDetails.open).toBe(false)
    orionDirLink.click()

    expect(showSpy).toHaveBeenCalledOnce()
    expect(getHomeUiState().archivedVisible).toBe(true)
    expect(archivedDetails.open).toBe(true)
    expect(document.documentElement.dataset.homeCvBypass).toBe('true')
    expect(orionSection.scrollIntoView).toHaveBeenCalled()

    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    cleanup()
  })
})
