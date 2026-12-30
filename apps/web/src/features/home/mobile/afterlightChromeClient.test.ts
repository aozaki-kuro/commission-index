// @vitest-environment jsdom
import { ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT } from '@features/home/commission/archivedCharactersState'
import {
  COMMISSION_LIST_COMMITTED_EVENT,
  OPENING_PLATE_PRESERVE_SLOT_STORAGE_KEY,
} from '@features/home/listing/listingConstants'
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

function installJsdomDialogPolyfill() {
  if (typeof HTMLDialogElement === 'undefined')
    return
  Object.defineProperty(HTMLDialogElement.prototype, 'open', {
    configurable: true,
    get() {
      return this.hasAttribute('open')
    },
    set(val: boolean) {
      if (val)
        this.setAttribute('open', '')
      else
        this.removeAttribute('open')
    },
  })
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
}

function setupAfterlightChromeDom() {
  document.head.innerHTML = `
    <meta name="color-scheme" content="light dark">
    <meta name="theme-color" content="${LIGHT_THEME_COLOR}">
  `
  document.body.innerHTML = `
    <div class="corner-left" id="corner-left">
      <button type="button" class="bare-trigger" id="open-index-btn" data-open-index="true" data-i18n-control="index">Index</button>
    </div>
    <nav class="mobile-top-lang" id="mobile-top-lang" aria-label="Language">
      <a href="/" class="bare-trigger" data-locale="en" aria-current="page">EN</a>
      <span aria-hidden="true">/</span>
      <a href="/zh-tw/" class="bare-trigger" data-locale="zh-tw">繁</a>
      <span aria-hidden="true">/</span>
      <a href="/ja/" class="bare-trigger" data-locale="ja">日</a>
    </nav>
    <div class="corner-right" id="corner-right">
      <button type="button" class="bare-trigger corner-find-trigger" id="corner-find" data-open-find="true">
        <span data-i18n-control="find">Find</span>
        <span class="corner-find-count num" id="corner-find-count" hidden></span>
      </button>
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
        <a href="/" class="dir-mode-btn" data-mode="character" data-view-mode="character" data-mobile-view-mode-toggle="true" aria-current="page"><span>By character</span><span class="mode-dot" aria-hidden="true"></span></a>
        <a href="/timeline/" class="dir-mode-btn" data-mode="timeline" data-view-mode="timeline" data-mobile-view-mode-toggle="true"><span>By date</span><span class="mode-dot" aria-hidden="true"></span></a>
      </nav>
      <div class="dir-names-stage">
        <div class="dir-names" id="dir-names-character" data-directory-names="character">
          <a class="dir-name-link" href="#alpha" data-dir-section-id="alpha"><span>Alpha</span><span class="num">24</span></a>
          <button type="button" class="dir-name-link dir-archived-toggle" data-toggle-archived-dir="true" aria-expanded="false" aria-controls="dir-archived-list">
            <span class="dir-archived-label"><span data-i18n-control="archivedCharacters">Archived</span><span class="disclosure-cue" aria-hidden="true"></span></span>
            <span class="num">8</span>
          </button>
        </div>
        <div class="dir-names" id="dir-names-timeline" data-directory-names="timeline" data-dir-strip-inactive="true" aria-hidden="true" inert>
          <a class="dir-name-link num" href="#timeline-year-2026" data-dir-section-id="timeline-year-2026"><span>2026</span><span>12</span></a>
        </div>
      </div>
      <div class="dir-archived-names" id="dir-archived-list" hidden>
        <a class="dir-name-link dir-archived-char" href="#orion" data-archived-directory-char-link="true" data-section-id="orion"><span>Orion</span><span class="num">6</span></a>
      </div>
      <div class="dir-floor" aria-hidden="true"></div>
    </section>
    <dialog class="index-sheet" id="index-dialog" aria-labelledby="index-sheet-title" tabindex="-1" closedby="any">
      <div class="index-sheet-inner">
        <div class="index-sheet-top">
          <h2 id="index-sheet-title" data-i18n-control="index">Index</h2>
          <div class="index-sheet-actions">
            <button type="button" class="bare-trigger index-sheet-find-btn" id="index-to-find-btn" data-index-to-find="true" data-i18n-control="find">Find</button>
            <button type="button" class="bare-trigger" id="close-index-btn" data-close-index="true" data-i18n-control="close">Close</button>
          </div>
        </div>
        <nav class="dir-modes index-sheet-modes" aria-label="Order">
          <a href="/" class="dir-mode-btn" data-mode="character" data-view-mode="character" data-index-view-mode-toggle="true" aria-current="page">By character</a>
          <a href="/timeline/" class="dir-mode-btn" data-mode="timeline" data-view-mode="timeline" data-index-view-mode-toggle="true">By date</a>
        </nav>
        <div class="index-sheet-filter" id="index-sheet-filter" hidden>
          <div class="index-sheet-filter-meta">
            <button type="button" class="index-sheet-filter-query" id="index-sheet-filter-q" data-index-edit-find="true"></button>
            <span class="num index-sheet-filter-count" id="index-sheet-filter-count" data-template-one="{n} work" data-template-other="{n} works"></span>
          </div>
          <button type="button" class="index-sheet-clear-btn" id="index-sheet-clear-btn" data-index-clear-search="true" data-i18n-control="clear">Clear</button>
        </div>
        <div class="index-sheet-chapters">
          <div class="dir-names index-sheet-names" id="index-names-character" data-directory-names="character">
            <a class="dir-name-link index-section-link" href="#alpha" data-index-section-id="alpha" data-dir-section-id="alpha"><span>Alpha</span><span class="num">24</span></a>
          </div>
          <div class="index-sheet-archived-annex" id="index-archived-annex" data-directory-names="character">
            <button type="button" class="dir-archived-toggle index-archived-toggle" id="index-archived-toggle" data-toggle-index-archived="true" aria-expanded="false" aria-controls="index-archived-list">
              <span class="dir-archived-label"><span data-i18n-control="archivedCharacters">Archived</span><span class="disclosure-cue" aria-hidden="true"></span></span>
              <span class="num">8</span>
            </button>
            <div class="dir-archived-names index-sheet-archived-names" id="index-archived-list" hidden>
              <a class="dir-name-link dir-archived-char index-section-link" href="#orion" data-archived-directory-char-link="true" data-index-nav-link="true" data-section-id="orion"><span>Orion</span><span class="num">6</span></a>
            </div>
          </div>
          <div class="dir-names index-sheet-names" id="index-names-timeline" data-directory-names="timeline" hidden>
            <a class="dir-name-link num index-section-link" href="#timeline-year-2026" data-index-section-id="timeline-year-2026" data-dir-section-id="timeline-year-2026"><span>2026</span><span>12</span></a>
          </div>
        </div>
        <div class="dir-foot index-sheet-foot">
          <nav class="lang-links" aria-label="Language">
            <a href="/" data-locale="en" aria-current="page">EN</a>
            <a href="/zh-tw/" data-locale="zh-tw">繁體中文</a>
            <a href="/ja/" data-locale="ja">日本語</a>
          </nav>
          <div class="dir-info-links">
            <a href="/rss.xml" id="index-rss-link">RSS</a>
            <a href="#colophon" id="index-about-link" data-index-colophon-link="true">About</a>
          </div>
        </div>
      </div>
    </dialog>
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
    <footer id="colophon">Colophon</footer>
  `
}

describe('afterlightChromeClient', () => {
  beforeEach(() => {
    installJsdomDialogPolyfill()
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    localStorage.clear()
    sessionStorage.clear()
    delete document.documentElement.dataset.leadSlot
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
    sessionStorage.clear()
    delete document.documentElement.dataset.leadSlot
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('opens pure-SSR #index-dialog without waking search, hands off to Find on request, and toggles theme with persistence', () => {
    const openEvents: Array<{ focusInput?: boolean, triggerEl?: HTMLElement | null }> = []
    const onOpen = (event: Event) => {
      openEvents.push((event as CustomEvent<{ focusInput?: boolean, triggerEl?: HTMLElement | null }>).detail ?? {})
    }
    window.addEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, onOpen)

    const cleanup = mountAfterlightChrome()
    expect(document.documentElement.dataset.afterlightChromeReady).toBe('true')

    const indexDialog = document.getElementById('index-dialog') as HTMLDialogElement
    const indexBtn = document.getElementById('open-index-btn')!
    const spineCount = document.getElementById('spine-count')!
    const findBtn = document.getElementById('corner-find')!

    // 1. Mobile Index opens pure-SSR #index-dialog (zero search panel event!) and restores focus on close.
    indexBtn.click()
    expect(indexDialog.open).toBe(true)
    expect(document.activeElement).toBe(indexDialog)
    expect(openEvents).toHaveLength(0)

    document.getElementById('close-index-btn')!.click()
    expect(indexDialog.open).toBe(false)
    expect(document.activeElement).toBe(indexBtn)

    // 2. Desktop spine 147 opens #index-dialog; clicking Find inside Index closes Index and opens Find with focusInput: true.
    spineCount.click()
    expect(indexDialog.open).toBe(true)
    document.getElementById('index-to-find-btn')!.click()
    expect(indexDialog.open).toBe(false)
    expect(openEvents).toHaveLength(1)
    expect(openEvents[0]?.focusInput).toBe(true)
    expect(openEvents[0]?.triggerEl).toBe(spineCount)

    // 2b. Pressing `/` or `Cmd+K` while #index-dialog is open closes Index cleanly and hands off to Find without stacking.
    indexBtn.click()
    expect(indexDialog.open).toBe(true)
    indexDialog.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }))
    expect(indexDialog.open).toBe(false)
    expect(openEvents).toHaveLength(2)
    expect(openEvents[1]?.focusInput).toBe(true)
    expect(openEvents[1]?.triggerEl).toBe(indexBtn)

    // 2c. Reverse order: opening Index while #find-dialog is open closes #find-dialog cleanly (never stacks modals).
    const mockFindDialog = document.createElement('dialog')
    mockFindDialog.id = 'find-dialog'
    document.body.appendChild(mockFindDialog)
    mockFindDialog.showModal()
    expect(mockFindDialog.open).toBe(true)
    indexBtn.click()
    expect(mockFindDialog.open).toBe(false)
    expect(indexDialog.open).toBe(true)
    document.getElementById('close-index-btn')!.click()
    mockFindDialog.remove()

    // 3. Corner Find opens search dialog WITH search input focused.
    findBtn.click()
    expect(openEvents).toHaveLength(3)
    expect(openEvents[2]?.focusInput).toBe(true)
    expect(openEvents[2]?.triggerEl).toBe(findBtn)

    // 4. Theme toggle persists to `afterlight-theme` and syncs meta tags.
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

  it('syncs Find corner count badge and Index active filter row with one-tap Clear', () => {
    const cleanup = mountAfterlightChrome()
    const cornerCount = document.getElementById('corner-find-count')!
    const indexFilter = document.getElementById('index-sheet-filter')!
    const indexFilterQ = document.getElementById('index-sheet-filter-q')!
    const indexFilterCount = document.getElementById('index-sheet-filter-count')!

    expect(cornerCount.hidden).toBe(true)
    expect(indexFilter.hidden).toBe(true)

    setSearchQuery('七市')
    setSearchProjection({
      matchedPublicIds: new Set(['p1', 'p2', 'p3', 'p4', 'p5']),
      visibleSectionIds: new Set(['alpha']),
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 2,
    })

    // Corner badge and Index count report visible matches (`5 - 2 = 3`), matching `#filter-count`.
    expect(cornerCount.hidden).toBe(false)
    expect(cornerCount.textContent).toBe('3')
    expect(indexFilter.hidden).toBe(false)
    expect(indexFilterQ.textContent).toBe('七市')
    expect(indexFilterCount.textContent).toBe('3 works')

    // Keyboard Clear inside open #index-dialog resets search and moves focus to #close-index-btn (never drops to BODY).
    const indexDialog = document.getElementById('index-dialog') as HTMLDialogElement
    document.getElementById('open-index-btn')!.click()
    const clearBtn = document.getElementById('index-sheet-clear-btn')!
    clearBtn.focus()
    clearBtn.click()
    expect(getHomeUiState().searchQuery).toBe('')
    expect(getHomeUiState().hasActiveSearch).toBe(false)
    expect(cornerCount.hidden).toBe(true)
    expect(indexFilter.hidden).toBe(true)
    expect(indexDialog.open).toBe(true)
    expect(document.activeElement).toBe(document.getElementById('close-index-btn'))

    // Post-commit list sync refreshes aria-current="location" inside open #index-dialog.
    const alphaSection = document.getElementById('alpha')!
    alphaSection.getBoundingClientRect = () => ({
      top: 40,
      bottom: 400,
      left: 0,
      right: 390,
      width: 390,
      height: 360,
      x: 0,
      y: 40,
      toJSON: () => ({}),
    })
    window.dispatchEvent(new CustomEvent(COMMISSION_LIST_COMMITTED_EVENT))
    expect(indexDialog.querySelector('a[data-index-section-id="alpha"]')?.getAttribute('aria-current')).toBe('location')

    cleanup()
  })

  it('switches view mode in place via spine, directory, and Index links and swaps both directory strips', () => {
    const cleanup = mountAfterlightChrome()

    const spineChar = document.getElementById('spine-char') as HTMLAnchorElement
    const spineDate = document.getElementById('spine-date') as HTMLAnchorElement
    const charStrip = document.getElementById('dir-names-character')!
    const timelineStrip = document.getElementById('dir-names-timeline')!
    const indexCharStrip = document.getElementById('index-names-character')!
    const indexTimelineStrip = document.getElementById('index-names-timeline')!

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

    // Unmodified primary click switches view in place & swaps BOTH inline directory and Index sheet strips.
    setSearchQuery('')
    spineDate.click()
    expect(getHomeUiState().viewMode).toBe('date')
    expect(window.location.pathname).toBe('/timeline/')
    expect(spineChar.getAttribute('aria-current')).toBeNull()
    expect(spineDate.getAttribute('aria-current')).toBe('page')
    expect(charStrip.hidden).toBe(false)
    expect(charStrip.dataset.dirStripInactive).toBe('true')
    expect(charStrip.getAttribute('aria-hidden')).toBe('true')
    expect(charStrip.hasAttribute('inert')).toBe(true)
    expect(timelineStrip.hidden).toBe(false)
    expect(timelineStrip.dataset.dirStripInactive).toBeUndefined()
    expect(timelineStrip.getAttribute('aria-hidden')).toBeNull()
    expect(timelineStrip.hasAttribute('inert')).toBe(false)
    expect(indexCharStrip.hidden).toBe(true)
    expect(indexTimelineStrip.hidden).toBe(false)

    // Switch back via directory mode link.
    const dirCharBtn = document.querySelector<HTMLAnchorElement>('.dir-modes a[data-view-mode="character"]')!
    dirCharBtn.click()
    expect(getHomeUiState().viewMode).toBe('character')
    expect(window.location.pathname).toBe('/')
    expect(charStrip.hidden).toBe(false)
    expect(charStrip.dataset.dirStripInactive).toBeUndefined()
    expect(charStrip.getAttribute('aria-hidden')).toBeNull()
    expect(charStrip.hasAttribute('inert')).toBe(false)
    expect(timelineStrip.hidden).toBe(false)
    expect(timelineStrip.dataset.dirStripInactive).toBe('true')
    expect(timelineStrip.getAttribute('aria-hidden')).toBe('true')
    expect(timelineStrip.hasAttribute('inert')).toBe(true)
    expect(indexCharStrip.hidden).toBe(false)
    expect(indexTimelineStrip.hidden).toBe(true)

    cleanup()
  })

  it('toggles Archived inline in both directory and Index sheet, expands+lands on archived character, and jumps cleanly from Index', () => {
    const showSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)

    const cleanup = mountAfterlightChrome()

    const alphaLink = document.querySelector<HTMLAnchorElement>('#directory a[data-dir-section-id="alpha"]')!
    const archivedToggle = document.querySelector<HTMLButtonElement>('[data-toggle-archived-dir="true"]')!
    const archivedDirList = document.getElementById('dir-archived-list')!
    const orionDirLink = document.querySelector<HTMLAnchorElement>('#dir-archived-list [data-archived-directory-char-link="true"]')!
    const orionSection = document.getElementById('orion')!

    // 1. Clicking Archived toggle expands #dir-archived-list inline with zero scroll & zero focus steal.
    archivedToggle.focus()
    archivedToggle.click()
    expect(archivedToggle.getAttribute('aria-expanded')).toBe('true')
    expect(archivedDirList.hidden).toBe(false)
    expect(document.activeElement).toBe(archivedToggle)
    expect(showSpy).not.toHaveBeenCalled()

    // 2. Active search with 0 archived matches dims & disables the toggle in place (preventing row reflow)
    // while collapsing the inline list; clearing restores enabled & expanded state cleanly.
    setSearchProjection({
      matchedPublicIds: new Set(['p-alpha']),
      visibleSectionIds: new Set(['alpha']),
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 0,
    })
    expect(alphaLink.getAttribute('aria-disabled')).toBeNull()
    expect(archivedToggle.hidden).toBe(false)
    expect(archivedToggle.disabled).toBe(true)
    expect(archivedToggle.getAttribute('aria-disabled')).toBe('true')
    expect(archivedToggle.getAttribute('aria-expanded')).toBe('false')
    expect(archivedToggle.style.opacity).toBe('0.35')
    expect(archivedDirList.hidden).toBe(true)

    setSearchProjection({
      matchedPublicIds: new Set(['p-orion']),
      visibleSectionIds: new Set(['orion']),
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 1,
    })
    expect(alphaLink.getAttribute('aria-disabled')).toBe('true')
    expect(archivedToggle.hidden).toBe(false)
    expect(archivedToggle.disabled).toBe(false)
    expect(archivedToggle.getAttribute('aria-disabled')).toBeNull()
    expect(archivedToggle.getAttribute('aria-expanded')).toBe('true')
    expect(archivedDirList.hidden).toBe(false)
    expect(orionDirLink.getAttribute('aria-disabled')).toBeNull()

    setListHydrationStatus('failed')
    expect(alphaLink.getAttribute('aria-disabled')).toBeNull()
    expect(archivedToggle.hidden).toBe(false)
    expect(archivedToggle.disabled).toBe(false)
    setListHydrationStatus('ready')
    setSearchProjection({
      matchedPublicIds: null,
      visibleSectionIds: null,
      hasActiveSearch: false,
      hiddenArchivedMatchedCount: 0,
    })
    expect(archivedToggle.hidden).toBe(false)
    expect(archivedToggle.disabled).toBe(false)
    expect(archivedToggle.getAttribute('aria-expanded')).toBe('true')
    expect(archivedDirList.hidden).toBe(false)

    // 2b. Entering a new search query synchronously collapses #dir-archived-list inside the input tick
    // (avoiding a >500ms delayed collapse CLS when async search projection settles).
    setSearchQuery('alpha')
    expect(archivedToggle.getAttribute('aria-expanded')).toBe('false')
    expect(archivedDirList.hidden).toBe(true)
    setSearchQuery('')
    archivedToggle.click()
    expect(archivedToggle.getAttribute('aria-expanded')).toBe('true')
    expect(archivedDirList.hidden).toBe(false)

    // 3. Clicking an archived character link inside #index-dialog closes Index and expands+scrolls to #orion.
    const indexDialog = document.getElementById('index-dialog') as HTMLDialogElement
    document.getElementById('open-index-btn')!.click()
    expect(indexDialog.open).toBe(true)

    const indexArchivedToggle = document.getElementById('index-archived-toggle')!
    const indexArchivedList = document.getElementById('index-archived-list')!
    indexArchivedToggle.click()
    expect(indexArchivedToggle.getAttribute('aria-expanded')).toBe('true')
    expect(indexArchivedList.hidden).toBe(false)

    const indexOrionLink = indexArchivedList.querySelector<HTMLAnchorElement>('[data-archived-directory-char-link="true"]')!
    const archivedDetails = document.getElementById('archived-sec') as HTMLDetailsElement
    expect(archivedDetails.open).toBe(false)
    indexOrionLink.click()

    expect(indexDialog.open).toBe(false)
    expect(showSpy).toHaveBeenCalledOnce()
    expect(getHomeUiState().archivedVisible).toBe(true)
    expect(archivedDetails.open).toBe(true)
    expect(document.documentElement.dataset.homeCvBypass).toBe('true')
    expect(orionSection.scrollIntoView).toHaveBeenCalled()

    // 4. Reopening #index-dialog while viewing an archived section resets #index-archived-list to
    // collapsed (never auto-expands or syncs with #directory) and marks data-contains-current="true".
    const alphaSection = document.getElementById('alpha')!
    alphaSection.getBoundingClientRect = () => ({
      top: -500,
      bottom: -100,
      left: 0,
      right: 390,
      width: 390,
      height: 400,
      x: 0,
      y: -500,
      toJSON: () => ({}),
    })
    orionSection.getBoundingClientRect = () => ({
      top: 40,
      bottom: 440,
      left: 0,
      right: 390,
      width: 390,
      height: 400,
      x: 0,
      y: 40,
      toJSON: () => ({}),
    })
    document.getElementById('open-index-btn')!.click()
    expect(indexArchivedToggle.getAttribute('aria-expanded')).toBe('false')
    expect(indexArchivedList.hidden).toBe(true)
    expect(indexArchivedToggle.dataset.containsCurrent).toBe('true')
    expect(indexOrionLink.getAttribute('aria-current')).toBe('location')
    // Directory archived state remains independent.
    expect(archivedToggle.getAttribute('aria-expanded')).toBe('true')
    expect(archivedDirList.hidden).toBe(false)

    // 5. Clicking active chapter link inside #index-dialog closes Index and jumps via hash (never filters).
    const indexAlphaLink = indexDialog.querySelector<HTMLAnchorElement>('a[data-index-section-id="alpha"]')!
    indexAlphaLink.click()
    expect(indexDialog.open).toBe(false)
    expect(window.location.hash).toBe('#alpha')
    expect(getHomeUiState().hasActiveSearch).toBe(false)

    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    cleanup()
  })

  it('preserves active opening-plate slot in sessionStorage when a locale link degrades to native MPA navigation', () => {
    const listRoot = document.getElementById('--------Commissions--------')!
    listRoot.dataset.catalogVersion = 'v1-test'
    document.documentElement.dataset.leadSlot = '2'

    const cleanup = mountAfterlightChrome()
    const jaLink = document.querySelector<HTMLAnchorElement>('.desktop-corner-lang a[data-locale="ja"]')!

    // Catalog list is still unhydrated (`listHydrationStatus === 'idle'`), so in-place locale
    // switch is unavailable -> allow native navigation and persist `data-lead-slot` for handoff.
    const degradedClick = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      button: 0,
    })
    jaLink.dispatchEvent(degradedClick)
    expect(degradedClick.defaultPrevented).toBe(false)
    expect(sessionStorage.getItem(OPENING_PLATE_PRESERVE_SLOT_STORAGE_KEY)).toBe('2')

    // Once list hydration is ready, clicking a locale link switches in-place without writing preserve-slot.
    sessionStorage.removeItem(OPENING_PLATE_PRESERVE_SLOT_STORAGE_KEY)
    setListHydrationStatus('ready')
    const inPlaceClick = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      button: 0,
    })
    jaLink.dispatchEvent(inPlaceClick)
    expect(inPlaceClick.defaultPrevented).toBe(true)
    expect(sessionStorage.getItem(OPENING_PLATE_PRESERVE_SLOT_STORAGE_KEY)).toBeNull()

    cleanup()
  })

  it('marks pointer-restored focus on Index close with data-pointer-focus and preserves keyboard focus rings', () => {
    const cleanup = mountAfterlightChrome()
    const indexDialog = document.getElementById('index-dialog') as HTMLDialogElement
    const indexBtn = document.getElementById('open-index-btn')!
    const closeBtn = document.getElementById('close-index-btn')!

    // Pointer open + pointer close -> restores DOM focus with data-pointer-focus="true" (zero blue ring).
    indexBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    indexBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    expect(indexDialog.open).toBe(true)
    closeBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    closeBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    expect(indexDialog.open).toBe(false)
    expect(document.activeElement).toBe(indexBtn)
    expect(indexBtn.dataset.pointerFocus).toBe('true')

    // Pressing Tab clears data-pointer-focus immediately so keyboard focus rings resume.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    expect(indexBtn.dataset.pointerFocus).toBeUndefined()

    // Keyboard open + keyboard close -> restores focus WITHOUT data-pointer-focus.
    indexBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }))
    expect(indexDialog.open).toBe(true)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    closeBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }))
    expect(indexDialog.open).toBe(false)
    expect(document.activeElement).toBe(indexBtn)
    expect(indexBtn.dataset.pointerFocus).toBeUndefined()

    cleanup()
  })
})
