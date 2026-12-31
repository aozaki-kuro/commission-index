// @vitest-environment jsdom
import { ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT } from '@features/home/commission/archivedCharactersState'
import { COMMISSION_LIST_COMMITTED_EVENT } from '@features/home/listing/listingConstants'
import { resetTopLayerTransitionCache } from '@features/home/search/paperDialogTransition'
import {
  getHomeUiState,
  homeUiStore,
  setHomeViewMode,
  setListHydrationStatus,
  setSearchProjection,
  setSearchQuery,
} from '@features/home/store/homeUiStoreCore'
import { createDeferred, installJsdomDialogPolyfill, makeMockRect } from '@features/home/testUtils'
import { resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { OPEN_COMMISSION_SEARCH_PANEL_EVENT } from '@lib/navigation/jumpToCommissionSearch'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountAfterlightChrome } from './afterlightChromeClient'
import { AFTERLIGHT_THEME_STORAGE_KEY, DARK_THEME_COLOR, LIGHT_THEME_COLOR } from './afterlightTheme'

function setupChromeDom() {
  document.head.innerHTML = `<meta name="color-scheme" content="light dark"><meta name="theme-color" content="${LIGHT_THEME_COLOR}">`
  document.body.innerHTML = `
    <div class="corner-left" id="corner-left">
      <button type="button" id="open-index-btn" data-open-index="true" data-i18n-control="index">Index</button>
    </div>
    <nav class="mobile-top-lang" id="mobile-top-lang">
      <a href="/" data-locale="en" aria-current="page">EN</a>
      <a href="/ja/" data-locale="ja">日</a>
    </nav>
    <div class="corner-right" id="corner-right">
      <button type="button" id="corner-find" data-open-find="true">
        <span data-i18n-control="find">Find</span>
        <span class="corner-find-count num" id="corner-find-count" hidden></span>
      </button>
      <nav class="desktop-corner-lang">
        <a href="/" data-locale="en" aria-current="page">EN</a>
        <a href="/ja/" data-locale="ja">日</a>
      </nav>
      <button type="button" id="theme-corner-btn" data-theme-toggle="true">◐</button>
    </div>
    <aside id="home-controls" data-known-section-ids="alpha,orion,timeline-year-2026">
      <a href="#top" data-spine-top-link="true">crystallize.cc</a>
      <a href="/" id="spine-char" data-view-mode="character" data-sidebar-view-mode-toggle="true" aria-current="page">Characters</a>
      <a href="/timeline/" id="spine-date" data-view-mode="timeline" data-sidebar-view-mode-toggle="true">Chronology</a>
      <button type="button" id="spine-index" data-open-index="true" aria-expanded="false" aria-controls="index-dialog">
        <span data-i18n-control="index" data-spine-index-label="true" data-label-index="Index" data-label-close="Close">Index</span>
      </button>
    </aside>
    <main id="top">
      <section id="directory">
        <nav class="dir-modes">
          <a href="/" data-view-mode="character" aria-current="page">By character</a>
          <a href="/timeline/" data-view-mode="timeline">By date</a>
        </nav>
        <div class="dir-names-stage">
          <div id="dir-names-character" data-directory-names="character">
            <a href="#alpha" data-dir-section-id="alpha">Alpha</a>
            <button type="button" data-toggle-archived-dir="true" aria-expanded="false" aria-controls="dir-archived-list">Archived</button>
          </div>
          <div id="dir-names-timeline" data-directory-names="timeline" data-dir-strip-inactive="true" aria-hidden="true" inert>
            <a href="#timeline-year-2026" data-dir-section-id="timeline-year-2026">2026</a>
          </div>
        </div>
        <div id="dir-archived-list" hidden>
          <a href="#orion" data-archived-directory-char-link="true" data-section-id="orion">Orion</a>
        </div>
        <div class="dir-floor"></div>
      </section>
      <div id="--------Commissions--------">
        <div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true">
          <section id="alpha"><h2 id="title-alpha">Alpha</h2></section>
          <details id="archived-sec" data-archived-details="true">
            <summary>Archived (8)</summary>
            <div data-archived-sections-container="true" class="hidden">
              <section id="orion"><h2 id="title-orion">Orion</h2></section>
            </div>
          </details>
        </div>
      </div>
    </main>
    <dialog id="index-dialog" tabindex="-1" closedby="any">
      <button type="button" id="index-to-find-btn" data-index-to-find="true">Find</button>
      <button type="button" id="close-index-btn" data-close-index="true">Close</button>
      <a href="/" data-view-mode="character" aria-current="page">By character</a>
      <a href="/timeline/" data-view-mode="timeline">By date</a>
      <div id="index-sheet-filter" hidden>
        <button type="button" id="index-sheet-filter-q" data-index-edit-find="true"></button>
        <span id="index-sheet-filter-count" data-template-one="{n} work" data-template-other="{n} works"></span>
        <button type="button" id="index-sheet-clear-btn" data-index-clear-search="true">Clear</button>
      </div>
      <div id="index-names-character" data-directory-names="character">
        <a class="index-section-link" href="#alpha" data-index-section-id="alpha" data-dir-section-id="alpha">Alpha</a>
      </div>
      <div id="index-archived-annex" data-directory-names="character">
        <button type="button" id="index-archived-toggle" data-toggle-index-archived="true" aria-expanded="false">Archived</button>
        <div id="index-archived-list" hidden>
          <a class="index-section-link" href="#orion" data-archived-directory-char-link="true" data-section-id="orion">Orion</a>
        </div>
      </div>
      <div id="index-names-timeline" data-directory-names="timeline" hidden>
        <a class="index-section-link" href="#timeline-year-2026" data-index-section-id="timeline-year-2026" data-dir-section-id="timeline-year-2026">2026</a>
      </div>
      <a href="/" data-locale="en" aria-current="page">EN</a>
      <a href="/ja/" data-locale="ja">日本語</a>
    </dialog>
    <div id="index-sheet-scrim" data-index-sheet-scrim="true" aria-hidden="true"></div>
    <footer id="colophon"></footer>
  `
}

describe('afterlightChromeClient', () => {
  beforeEach(() => {
    installJsdomDialogPolyfill()
    resetTopLayerTransitionCache()
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    localStorage.clear()
    sessionStorage.clear()
    delete document.documentElement.dataset.theme
    delete document.documentElement.dataset.homeCvBypass
    delete document.documentElement.dataset.afterlightChromeReady
    delete document.documentElement.dataset.afterlightDirBound
    window.history.replaceState(null, '', '/')
    setupChromeDom()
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
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('skips cold-start display-transition probe and omits inline styles on desktop-corner-lang', () => {
    const appendSpy = vi.spyOn(document.body, 'appendChild')
    const cleanup = mountAfterlightChrome()
    expect(appendSpy).not.toHaveBeenCalled()
    for (const link of document.querySelectorAll<HTMLAnchorElement>('.desktop-corner-lang a')) {
      expect(link.getAttribute('style')).toBeNull()
    }
    cleanup()
  })

  it('opens pure-SSR #index-dialog without waking search, hands off to Find without stacking, and toggles theme', () => {
    const openEvents: Array<{ focusInput?: boolean, triggerEl?: HTMLElement | null }> = []
    const onOpen = (e: Event) => openEvents.push((e as CustomEvent).detail ?? {})
    window.addEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, onOpen)

    const cleanup = mountAfterlightChrome()
    const indexDialog = document.getElementById('index-dialog') as HTMLDialogElement
    const indexBtn = document.getElementById('open-index-btn')!
    const spineIndex = document.getElementById('spine-index')!
    const findBtn = document.getElementById('corner-find')!

    indexBtn.click()
    expect(indexDialog.open).toBe(true)
    expect(document.activeElement).toBe(indexDialog)
    expect(openEvents).toHaveLength(0)

    document.getElementById('close-index-btn')!.click()
    expect(indexDialog.open).toBe(false)
    expect(document.activeElement).toBe(indexBtn)

    // Find handoff from Index (click + `/` shortcut) and reverse close when #find-dialog is open.
    spineIndex.click()
    document.getElementById('index-to-find-btn')!.click()
    expect(indexDialog.open).toBe(false)
    expect(openEvents[0]).toMatchObject({ focusInput: true, triggerEl: spineIndex })

    indexBtn.click()
    indexDialog.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }))
    expect(indexDialog.open).toBe(false)
    expect(openEvents[1]).toMatchObject({ focusInput: true, triggerEl: indexBtn })

    const mockFindDialog = document.createElement('dialog')
    mockFindDialog.id = 'find-dialog'
    document.body.appendChild(mockFindDialog)
    mockFindDialog.showModal()
    indexBtn.click()
    expect(mockFindDialog.open).toBe(false)
    expect(indexDialog.open).toBe(true)
    document.getElementById('close-index-btn')!.click()
    mockFindDialog.remove()

    findBtn.click()
    expect(openEvents[2]).toMatchObject({ focusInput: true, triggerEl: findBtn })

    const themeBtn = document.getElementById('theme-corner-btn')!
    themeBtn.click()
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem(AFTERLIGHT_THEME_STORAGE_KEY)).toBe('dark')
    expect(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content).toBe(DARK_THEME_COLOR)

    themeBtn.click()
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content).toBe(LIGHT_THEME_COLOR)

    window.removeEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, onOpen)
    cleanup()
    expect(document.documentElement.dataset.afterlightChromeReady).toBeUndefined()
  })

  it('syncs Find corner count badge, Index filter row with keyboard Clear, and post-commit location highlight', () => {
    const cleanup = mountAfterlightChrome()
    const cornerCount = document.getElementById('corner-find-count')!
    const indexFilter = document.getElementById('index-sheet-filter')!
    const indexDialog = document.getElementById('index-dialog') as HTMLDialogElement

    setSearchQuery('七市')
    setSearchProjection({
      matchedPublicIds: new Set(['p1', 'p2', 'p3', 'p4', 'p5']),
      visibleSectionIds: new Set(['alpha']),
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 2,
    })
    expect(cornerCount.hidden).toBe(false)
    expect(cornerCount.textContent).toBe('3')
    expect(indexFilter.hidden).toBe(false)
    expect(document.getElementById('index-sheet-filter-q')!.textContent).toBe('七市')
    expect(document.getElementById('index-sheet-filter-count')!.textContent).toBe('3 works')

    document.getElementById('open-index-btn')!.click()
    const clearBtn = document.getElementById('index-sheet-clear-btn')!
    clearBtn.focus()
    clearBtn.click()
    expect(getHomeUiState().searchQuery).toBe('')
    expect(cornerCount.hidden).toBe(true)
    expect(indexFilter.hidden).toBe(true)
    expect(document.activeElement).toBe(document.getElementById('close-index-btn'))

    document.getElementById('alpha')!.getBoundingClientRect = () => makeMockRect(40, 360)
    window.dispatchEvent(new CustomEvent(COMMISSION_LIST_COMMITTED_EVENT))
    expect(indexDialog.querySelector('a[data-index-section-id="alpha"]')?.getAttribute('aria-current')).toBe('location')
    cleanup()
  })

  it('switches view mode in place, leaves Cmd+click native, and swaps inline + Index directory strips', () => {
    const cleanup = mountAfterlightChrome()
    const spineDate = document.getElementById('spine-date') as HTMLAnchorElement
    const charStrip = document.getElementById('dir-names-character')!
    const timelineStrip = document.getElementById('dir-names-timeline')!

    const cmdClick = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      metaKey: true,
      button: 0,
    })
    spineDate.dispatchEvent(cmdClick)
    expect(cmdClick.defaultPrevented).toBe(false)

    spineDate.click()
    expect(getHomeUiState().viewMode).toBe('date')
    expect(charStrip.dataset.dirStripInactive).toBe('true')
    expect(charStrip.hasAttribute('inert')).toBe(true)
    expect(timelineStrip.dataset.dirStripInactive).toBeUndefined()
    expect(document.getElementById('index-names-character')!.hidden).toBe(true)
    expect(document.getElementById('index-names-timeline')!.hidden).toBe(false)

    document.querySelector<HTMLAnchorElement>('.dir-modes a[data-view-mode="character"]')!.click()
    expect(getHomeUiState().viewMode).toBe('character')
    expect(charStrip.dataset.dirStripInactive).toBeUndefined()
    expect(timelineStrip.dataset.dirStripInactive).toBe('true')
    cleanup()
  })

  it('toggles Archived inline (buffering while FLIP loads), disables when 0 archived matches, collapses on query change, and expands+scrolls from Index', async () => {
    const showSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    const cleanup = mountAfterlightChrome()

    const alphaLink = document.querySelector<HTMLAnchorElement>('#directory a[data-dir-section-id="alpha"]')!
    const archivedToggle = document.querySelector<HTMLButtonElement>('[data-toggle-archived-dir="true"]')!
    const archivedDirList = document.getElementById('dir-archived-list')!
    const orionSection = document.getElementById('orion')!

    archivedToggle.focus()
    archivedToggle.click()
    expect(archivedToggle.getAttribute('aria-expanded')).toBe('true')
    await vi.waitFor(() => expect(archivedDirList.hidden).toBe(false))
    expect(document.activeElement).toBe(archivedToggle)
    expect(showSpy).not.toHaveBeenCalled()

    setSearchProjection({
      matchedPublicIds: new Set(['p-alpha']),
      visibleSectionIds: new Set(['alpha']),
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 0,
    })
    expect(archivedToggle.disabled).toBe(true)
    expect(archivedDirList.hidden).toBe(true)

    setSearchProjection({
      matchedPublicIds: new Set(['p-orion']),
      visibleSectionIds: new Set(['orion']),
      hasActiveSearch: true,
      hiddenArchivedMatchedCount: 1,
    })
    expect(alphaLink.getAttribute('aria-disabled')).toBe('true')
    expect(archivedToggle.disabled).toBe(false)
    expect(archivedDirList.hidden).toBe(false)

    // Failed hydration clears filter disabling; entering a new query synchronously collapses #dir-archived-list.
    setListHydrationStatus('failed')
    expect(alphaLink.getAttribute('aria-disabled')).toBeNull()
    setListHydrationStatus('ready')
    setSearchProjection({
      matchedPublicIds: null,
      visibleSectionIds: null,
      hasActiveSearch: false,
      hiddenArchivedMatchedCount: 0,
    })
    setSearchQuery('alpha')
    expect(archivedDirList.hidden).toBe(true)
    setSearchQuery('')

    const indexDialog = document.getElementById('index-dialog') as HTMLDialogElement
    document.getElementById('open-index-btn')!.click()
    document.getElementById('index-archived-toggle')!.click()
    await vi.waitFor(() => expect(document.getElementById('index-archived-list')!.hidden).toBe(false))

    // Collapsing while focus is inside #index-archived-list evacuates focus back to #index-archived-toggle.
    const indexArchivedLink = document.querySelector<HTMLAnchorElement>('#index-archived-list [data-archived-directory-char-link="true"]')!
    indexArchivedLink.focus()
    document.getElementById('index-archived-toggle')!.click()
    expect(document.activeElement).toBe(document.getElementById('index-archived-toggle'))
    expect(document.getElementById('index-archived-list')!.hidden).toBe(true)

    document.getElementById('index-archived-toggle')!.click()
    expect(document.getElementById('index-archived-list')!.hidden).toBe(false)
    indexArchivedLink.click()
    expect(indexDialog.open).toBe(false)
    expect(showSpy).toHaveBeenCalledOnce()
    expect(getHomeUiState().archivedVisible).toBe(true)
    expect((document.getElementById('archived-sec') as HTMLDetailsElement).open).toBe(true)
    expect(document.documentElement.dataset.homeCvBypass).toBe('true')
    expect(orionSection.scrollIntoView).toHaveBeenCalled()

    // Reopening Index while on an archived section keeps #index-archived-list collapsed + marks data-contains-current.
    document.getElementById('alpha')!.getBoundingClientRect = () => makeMockRect(-500, 400)
    orionSection.getBoundingClientRect = () => makeMockRect(40, 400)
    document.getElementById('open-index-btn')!.click()
    expect(document.getElementById('index-archived-list')!.hidden).toBe(true)
    expect(document.getElementById('index-archived-toggle')!.dataset.containsCurrent).toBe('true')

    indexDialog.querySelector<HTMLAnchorElement>('a[data-index-section-id="alpha"]')!.click()
    expect(indexDialog.open).toBe(false)
    expect(window.location.hash).toBe('#alpha')

    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    cleanup()
  })

  it('marks pointer-restored focus on Index close with data-pointer-focus and preserves keyboard focus rings', () => {
    const cleanup = mountAfterlightChrome()
    const indexBtn = document.getElementById('open-index-btn')!
    const closeBtn = document.getElementById('close-index-btn')!

    indexBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    indexBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    closeBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    closeBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    expect(document.activeElement).toBe(indexBtn)
    expect(indexBtn.dataset.pointerFocus).toBe('true')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    expect(indexBtn.dataset.pointerFocus).toBeUndefined()

    indexBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    closeBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }))
    expect(document.activeElement).toBe(indexBtn)
    expect(indexBtn.dataset.pointerFocus).toBeUndefined()
    cleanup()
  })

  it('cancels pending async FLIP intents on view switch, search query, and dialog close, and evacuates focus on import rejection', async () => {
    type FlipModule = typeof import('@features/home/motion/afterlightFlipMotion')
    const toggleDirSpy = vi.fn()
    const toggleIndexSpy = vi.fn()
    const fakeModule: FlipModule = {
      createArchivedDirectoryFlipController: () => ({
        toggle: toggleDirSpy,
        cancel: vi.fn(),
      }),
      createIndexArchivedFlipController: () => ({
        toggle: toggleIndexSpy,
        cancel: vi.fn(),
      }),
    } as unknown as FlipModule

    // 1. Delayed load cancelled by view switch while list is still hidden (`shouldHide === list.hidden`).
    const d1 = createDeferred<FlipModule>()
    const cleanup1 = mountAfterlightChrome({
      loadFlipMotion: () => d1.promise,
    })
    const dirToggle = document.querySelector<HTMLButtonElement>('[data-toggle-archived-dir="true"]')!
    const dirList = document.getElementById('dir-archived-list')!
    expect(dirList.hidden).toBe(true)

    dirToggle.click()
    expect(dirList.hidden).toBe(true)
    setHomeViewMode('date')
    d1.resolve(fakeModule)
    await Promise.resolve()
    await Promise.resolve()
    expect(toggleDirSpy).not.toHaveBeenCalled()
    expect(dirList.hidden).toBe(true)
    cleanup1()

    // 2. Delayed load cancelled by active search query transition & Index dialog close.
    homeUiStore.reset()
    setupChromeDom()
    const d2 = createDeferred<FlipModule>()
    const cleanup2 = mountAfterlightChrome({
      loadFlipMotion: () => d2.promise,
    })
    const dirToggle2 = document.querySelector<HTMLButtonElement>('[data-toggle-archived-dir="true"]')!
    const dirList2 = document.getElementById('dir-archived-list')!
    dirToggle2.click()
    setSearchQuery('alpha')
    expect(dirToggle2.getAttribute('aria-expanded')).toBe('false')

    document.getElementById('open-index-btn')!.click()
    document.getElementById('index-archived-toggle')!.click()
    document.getElementById('close-index-btn')!.click()
    d2.resolve(fakeModule)
    await Promise.resolve()
    await Promise.resolve()
    expect(toggleDirSpy).not.toHaveBeenCalled()
    expect(toggleIndexSpy).not.toHaveBeenCalled()
    expect(dirList2.hidden).toBe(true)
    expect(document.getElementById('index-archived-list')!.hidden).toBe(true)
    cleanup2()

    // 3. Dynamic-import rejection falls back cleanly and evacuates focus on collapse.
    homeUiStore.reset()
    setupChromeDom()
    const cleanup3 = mountAfterlightChrome({
      loadFlipMotion: () => Promise.reject(new Error('network chunk error')),
    })
    document.getElementById('open-index-btn')!.click()
    const indexToggle = document.getElementById('index-archived-toggle')!
    const indexList = document.getElementById('index-archived-list')!
    indexToggle.click()
    await vi.waitFor(() => expect(indexList.hidden).toBe(false))

    const archivedLink = indexList.querySelector<HTMLAnchorElement>('a')!
    archivedLink.focus()
    expect(document.activeElement).toBe(archivedLink)
    indexToggle.click()
    await vi.waitFor(() => expect(indexList.hidden).toBe(true))
    expect(document.activeElement).toBe(indexToggle)
    cleanup3()
  })

  it('opens non-modal desktop Index beside live spine, toggles Index/Close in place, scopes inert, and handles scrim/Escape/resize', () => {
    let desktopMatches = true
    const mqlListeners = new Set<(event: MediaQueryListEvent) => void>()
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      get matches() {
        return query === '(min-width: 64rem)'
          ? desktopMatches
          : false
      },
      addEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => {
        if (query === '(min-width: 64rem)')
          mqlListeners.add(cb)
      },
      removeEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => {
        if (query === '(min-width: 64rem)')
          mqlListeners.delete(cb)
      },
    })))

    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const indexDialog = document.getElementById('index-dialog') as HTMLDialogElement
    const showSpy = vi.spyOn(indexDialog, 'show')
    const showModalSpy = vi.spyOn(indexDialog, 'showModal')
    const spineIndex = document.getElementById('spine-index') as HTMLButtonElement
    const spineLabel = spineIndex.querySelector<HTMLElement>('[data-spine-index-label="true"]')!
    const spineDate = document.getElementById('spine-date') as HTMLAnchorElement
    const spineTop = document.querySelector<HTMLAnchorElement>('a[data-spine-top-link="true"]')!
    const mainEl = document.querySelector<HTMLElement>('main')!
    const cornerRight = document.getElementById('corner-right')!
    const colophon = document.getElementById('colophon')!
    const spineAside = document.getElementById('home-controls')!
    const scrim = document.getElementById('index-sheet-scrim')!

    const cleanup = mountAfterlightChrome()

    // 1. Opens non-modal `dialog.show()` on desktop, flips spine label to Close, and scopes `inert`.
    spineIndex.click()
    expect(showSpy).toHaveBeenCalledOnce()
    expect(showModalSpy).not.toHaveBeenCalled()
    expect(indexDialog.open).toBe(true)
    expect(spineIndex.getAttribute('aria-expanded')).toBe('true')
    expect(spineLabel.textContent).toBe('Close')
    expect(mainEl.hasAttribute('inert')).toBe(true)
    expect(cornerRight.hasAttribute('inert')).toBe(true)
    expect(colophon.hasAttribute('inert')).toBe(true)
    expect(spineAside.hasAttribute('inert')).toBe(false)
    expect(indexDialog.hasAttribute('inert')).toBe(false)

    // 2. Clicking spine view-mode link switches view live while keeping desktop Index open.
    spineDate.click()
    expect(indexDialog.open).toBe(true)
    expect(getHomeUiState().viewMode).toBe('date')
    expect(document.getElementById('index-names-timeline')!.hidden).toBe(false)
    expect(document.getElementById('index-names-character')!.hidden).toBe(true)

    // 3. Re-clicking spine Index/Close toggles closed cleanly and releases `inert`.
    spineIndex.click()
    expect(indexDialog.open).toBe(false)
    expect(spineIndex.getAttribute('aria-expanded')).toBe('false')
    expect(spineLabel.textContent).toBe('Index')
    expect(mainEl.inert).toBe(false)
    expect(cornerRight.inert).toBe(false)
    expect(colophon.inert).toBe(false)

    // 4. Pressing Escape while focus is on the live spine still closes desktop Index and restores focus.
    spineIndex.click()
    spineDate.focus()
    expect(document.activeElement).toBe(spineDate)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(indexDialog.open).toBe(false)
    expect(document.activeElement).toBe(spineIndex)
    expect(mainEl.inert).toBe(false)

    // 5. Clicking canvas scrim (`pointerdown` + `pointerup`) dismisses desktop Index.
    spineIndex.click()
    scrim.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    scrim.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }))
    expect(indexDialog.open).toBe(false)
    expect(mainEl.inert).toBe(false)

    // 6. Clicking spine domain (`crystallize.cc`) closes Index and scrolls to top.
    spineIndex.click()
    spineTop.click()
    expect(indexDialog.open).toBe(false)
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })

    // 7. Crossing desktop -> mobile breakpoint closes open Index and releases `inert`.
    spineIndex.click()
    expect(document.documentElement.dataset.mobileMenuOpen).toBe('true')
    expect(mainEl.hasAttribute('inert')).toBe(true)
    desktopMatches = false
    for (const listener of mqlListeners)
      listener({ matches: false } as MediaQueryListEvent)
    expect(indexDialog.open).toBe(false)
    expect(mainEl.hasAttribute('inert')).toBe(false)
    expect(document.documentElement.dataset.mobileMenuOpen).toBeUndefined()
    expect(spineLabel.textContent).toBe('Index')

    // 8. Unmounting while open closes Index, clears `inert` & `mobileMenuOpen`, and allows clean remount.
    desktopMatches = true
    spineIndex.click()
    expect(indexDialog.open).toBe(true)
    expect(getHomeUiState().mobileMenuOpen).toBe(true)
    cleanup()
    expect(indexDialog.open).toBe(false)
    expect(mainEl.hasAttribute('inert')).toBe(false)
    expect(getHomeUiState().mobileMenuOpen).toBe(false)
    expect(document.documentElement.dataset.mobileMenuOpen).toBeUndefined()
    expect(spineLabel.textContent).toBe('Index')

    const cleanupRemount = mountAfterlightChrome()
    spineIndex.click()
    expect(indexDialog.open).toBe(true)
    expect(spineLabel.textContent).toBe('Close')
    cleanupRemount()
  })
})
