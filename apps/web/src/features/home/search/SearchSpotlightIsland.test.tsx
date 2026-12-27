// @vitest-environment jsdom
import type { ReactNode } from 'react'
import {
  ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT,
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { COMMISSION_VIEW_MODE_CHANGE_EVENT } from '@features/home/events'
import * as homeScrollRestore from '@features/home/homeScrollRestore'
import { getHomeLocaleMessages } from '@features/home/i18n/homeLocale'
import { COMMISSION_LIST_RETRY_EVENT } from '@features/home/listing/listingContracts'
import {
  getHomeUiState,
  homeUiStore,
  mountHomeUiStoreBridge,
  setAgeGateOpen,
  setHomeLocale,
  setListHydrationStatus,
  setMobileMenuOpen,
  setSearchOpen,
} from '@features/home/store/homeUiStore'
import { getHomeNavigationTransaction, resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { openCommissionSearchPanel } from '@lib/navigation/jumpToCommissionSearch'
import { act } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOAD_ARCHIVED_COMMAND_VALUE } from './commissionSearchConstants'
import { resetHomeSearchEntriesCache } from './commissionSearchDeferred'
import { SearchSpotlightIsland } from './SearchSpotlightIsland'

const PUBLIC_ID_1 = '00000000-0000-4000-8000-000000000001'
const PUBLIC_ID_2 = '00000000-0000-4000-8000-000000000002'
const PUBLIC_ID_3 = '00000000-0000-4000-8000-000000000003'

const fixtureEntriesPayload = [
  {
    publicId: PUBLIC_ID_1,
    domKey: 'k1',
    sectionId: 'alpha',
    status: 'active',
    yearKey: '2026',
    searchText: 'alpha summer artist',
    searchSuggest: 'Character\tAlpha\nKeyword\tSummer\nCreator\tArtist',
  },
  {
    publicId: PUBLIC_ID_2,
    domKey: 'k2',
    sectionId: 'alpha',
    status: 'active',
    yearKey: '2025',
    searchText: 'alpha snow',
    searchSuggest: 'Character\tAlpha\nKeyword\tSnow',
  },
  {
    publicId: PUBLIC_ID_3,
    domKey: 'k3',
    sectionId: 'beta',
    status: 'archived',
    yearKey: '2024',
    searchText: 'beta rain',
    searchSuggest: 'Character\tBeta\nKeyword\tRain',
  },
]

vi.mock('@lib/analytics/track', () => ({
  trackRybbitEvent: vi.fn(),
}))

function createDomHarness() {
  let container: HTMLDivElement | null = null
  let root: ReturnType<typeof createRoot> | null = null

  const ensureMounted = () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    if (!container) {
      container = document.createElement('div')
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
    async hydrate(html: string, node: ReactNode, beforeHydrate?: (el: HTMLDivElement) => void) {
      await this.unmount()
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
      container = document.createElement('div')
      container.innerHTML = html
      document.body.append(container)
      beforeHydrate?.(container)
      await act(async () => {
        root = hydrateRoot(container!, node)
      })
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

function mountCommissionsListingDom() {
  const listing = document.createElement('div')
  listing.id = '--------Commissions--------'
  listing.dataset.searchIndexVersion = 'v1'
  listing.innerHTML = `
    <div data-commission-view-panel="character" data-commission-view-active="true" data-archived-visibility="hidden">
      <div data-commission-section-wrapper="true">
        <section data-character-section="true" id="alpha">
          <h2 id="title-alpha">Alpha</h2>
          <article id="c1" data-commission-entry="true" data-character-section-id="alpha" data-commission-search-key="k1"></article>
          <article id="c2" data-commission-entry="true" data-character-section-id="alpha" data-commission-search-key="k2"></article>
        </section>
      </div>
      <div data-archived-divider="true" class="hidden"></div>
      <div data-archived-sections-container="true" class="hidden">
        <section data-character-section="true" data-character-status="archived" id="beta">
          <h2 id="title-beta">Beta</h2>
          <article id="c3" data-commission-entry="true" data-character-section-id="beta" data-commission-search-key="k3"></article>
        </section>
      </div>
      <div data-archived-sections-placeholder="true"></div>
    </div>
  `
  document.body.appendChild(listing)
  return listing
}

function mountMobileFloatingCapsuleDom() {
  const wrap = document.createElement('div')
  wrap.setAttribute('data-mobile-hamburger-toggle-wrap', 'true')
  wrap.innerHTML = `
    <button type="button" data-mobile-keyword-trigger="true">Search</button>
  `
  document.body.appendChild(wrap)
  return wrap
}

const DEFAULT_PROPS = {
  locale: 'en',
  featuredKeywords: ['Summer', 'Rain'],
  suggestionAliasGroups: [],
  keywordBrowseCharactersLabel: 'Characters',
  keywordBrowseSections: [
    {
      label: 'Active',
      groups: [
        {
          character: 'Alpha',
          coCharacters: ['Beta'],
          keywords: ['Summer', 'Snow'],
        },
        {
          character: 'Gamma',
          coCharacters: [],
          keywords: [],
        },
      ],
    },
  ],
  keywordBrowseArtists: {
    label: 'Artists',
    creators: ['Artist'],
  },
}

async function flushFrames() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(350)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(350)
  })
}

function setNativeInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  descriptor?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function getClassTokens(element: Element) {
  return element.className.split(/\s+/).filter(Boolean)
}

function dispatchBackdropClick(backdrop: Element) {
  backdrop.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
  backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
  backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }))
}

describe('searchSpotlightIsland', () => {
  const dom = createDomHarness()
  let showArchivedSpy: ReturnType<typeof vi.fn<EventListener>>

  beforeEach(() => {
    vi.useFakeTimers()
    resetHomeSearchEntriesCache()
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    history.replaceState(null, '', '/')
    delete document.documentElement.dataset.ageGateOpen
    delete document.documentElement.dataset.searchPanelOpen

    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => fixtureEntriesPayload,
    })))
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(cb, 16, 0) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query === '(min-width: 48rem)',
    })))
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})

    showArchivedSpy = vi.fn<EventListener>()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showArchivedSpy)
  })

  afterEach(async () => {
    await dom.unmount()
    vi.unstubAllGlobals()
    if (typeof window !== 'undefined') {
      window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showArchivedSpy)
    }
    if (typeof document !== 'undefined') {
      document.body.innerHTML = ''
      delete document.documentElement.dataset.ageGateOpen
      delete document.documentElement.dataset.searchPanelOpen
    }
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    resetHomeSearchEntriesCache()
    Reflect.deleteProperty(HTMLElement.prototype, 'animate')
    vi.useRealTimers()
  })

  it('renders first-screen trigger, featured chips, and active bar safely during SSR without browser globals', async () => {
    vi.resetModules()
    vi.stubGlobal('window', undefined)
    vi.stubGlobal('document', undefined)

    try {
      const { SearchSpotlightIsland: SsrSearchSpotlightIsland } = await import('./SearchSpotlightIsland')
      const html = renderToStaticMarkup(<SsrSearchSpotlightIsland {...DEFAULT_PROPS} />)

      expect(html).toContain('id="commission-search"')
      expect(html).toContain('data-search-island="true"')
      expect(html).toContain('id="search-browse-trigger"')
      expect(html).toContain('data-keyword="Summer"')
      expect(html).toContain('data-keyword="Rain"')
      expect(html).toContain('id="search-active-bar"')
      expect(html).toContain('id="search-live-region"')
    }
    finally {
      vi.unstubAllGlobals()
    }
  })

  it('filters entries, swaps idle/active strips, syncs homeUiStore & ?q=, and clears cleanly', async () => {
    mountCommissionsListingDom()
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    const popularRow = document.getElementById('search-popular-keywords')!
    const activeBar = document.getElementById('search-active-bar')!
    expect(popularRow.classList.contains('hidden')).toBe(false)
    expect(activeBar.classList.contains('hidden')).toBe(true)

    const chip = document.querySelector<HTMLButtonElement>('[data-keyword="Summer"]')!
    await act(async () => {
      chip.click()
    })
    await flushFrames()

    expect(popularRow.classList.contains('hidden')).toBe(true)
    expect(activeBar.classList.contains('hidden')).toBe(false)
    expect(document.getElementById('search-active-query-text')?.textContent).toBe('Summer')
    expect(document.getElementById('search-active-count')?.textContent).toBe('1 match')
    expect(getHomeUiState().hasActiveSearch).toBe(true)
    expect(getHomeUiState().matchedPublicIds?.has(PUBLIC_ID_1)).toBe(true)
    expect(getHomeUiState().matchedPublicIds?.has(PUBLIC_ID_2)).toBe(false)
    expect(getHomeUiState().visibleSectionIds?.has('alpha')).toBe(true)
    expect(getHomeUiState().searchQuery).toBe('Summer ')
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Summer ')

    // Clicking active bar opens Spotlight with cursor at end (appending mode)
    await act(async () => {
      document.getElementById('search-active-edit')!.click()
    })
    await flushFrames()
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    expect(document.activeElement).toBe(input)
    expect(input.selectionStart).toBe(input.value.length)
    expect(input.selectionEnd).toBe(input.value.length)

    // Close Spotlight then clear from first-screen active bar
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    await flushFrames()

    await act(async () => {
      document.getElementById('search-clear')!.click()
    })
    await flushFrames()

    expect(popularRow.classList.contains('hidden')).toBe(false)
    expect(activeBar.classList.contains('hidden')).toBe(true)
    expect(getHomeUiState().hasActiveSearch).toBe(false)
    expect(getHomeUiState().matchedPublicIds).toBeNull()
    expect(getHomeUiState().searchQuery).toBe('')
    expect(window.location.search).toBe('')
  })

  it('opens Desktop Spotlight via trigger, Cmd/Ctrl+K, and /, and closes via Escape and backdrop click', async () => {
    mountCommissionsListingDom()
    const outsideInput = document.createElement('input')
    outsideInput.type = 'text'
    document.body.appendChild(outsideInput)

    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    const trigger = document.getElementById('search-browse-trigger') as HTMLButtonElement
    const panel = document.getElementById('search-browse-popover')!
    const backdrop = document.querySelector<HTMLElement>('[data-search-backdrop="true"]')!
    const input = document.getElementById('commission-search-input') as HTMLInputElement

    // 1. Trigger click opens and focuses input
    await act(async () => {
      trigger.focus()
      trigger.click()
    })
    await flushFrames()
    expect(panel.hidden).toBe(false)
    expect(document.activeElement).toBe(input)
    expect(getHomeUiState().searchOpen).toBe(true)

    // Escape closes and restores focus to trigger
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    await flushFrames()
    expect(panel.hidden).toBe(true)
    expect(getHomeUiState().searchOpen).toBe(false)

    // 2. Cmd+K toggles open, Ctrl+K toggles closed
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'k',
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }))
    })
    await flushFrames()
    expect(panel.hidden).toBe(false)

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'k',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }))
    })
    await flushFrames()
    expect(panel.hidden).toBe(true)

    // 3. `/` is ignored inside an editable input, but opens Spotlight outside editable elements
    await act(async () => {
      outsideInput.focus()
      outsideInput.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }))
    })
    await flushFrames()
    expect(panel.hidden).toBe(true)

    await act(async () => {
      outsideInput.blur()
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }))
    })
    await flushFrames()
    expect(panel.hidden).toBe(false)

    // 4. Backdrop outside-press dismisses Spotlight
    await act(async () => {
      dispatchBackdropClick(backdrop)
    })
    await flushFrames()
    expect(panel.hidden).toBe(true)
    expect(getHomeUiState().searchOpen).toBe(false)
  })

  it('freezes inner DOM with data-closing during GPU exit and reverses cleanly on mid-flight reopen', async () => {
    mountCommissionsListingDom()
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    const panel = document.getElementById('search-browse-popover')!
    const backdrop = document.querySelector<HTMLElement>('[data-search-backdrop="true"]')!
    const input = document.getElementById('commission-search-input') as HTMLInputElement

    let finishOpen!: () => void
    let finishReopen!: () => void
    let finishFinalClose!: () => void

    const openAnim = {
      finished: new Promise<void>(r => (finishOpen = r)),
      cancel: vi.fn(),
    } as unknown as Animation
    const closeAnim = {
      finished: new Promise<void>(() => {}),
      cancel: vi.fn(),
    } as unknown as Animation
    const reopenAnim = {
      finished: new Promise<void>(r => (finishReopen = r)),
      cancel: vi.fn(),
    } as unknown as Animation
    const finalCloseAnim = {
      finished: new Promise<void>(r => (finishFinalClose = r)),
      cancel: vi.fn(),
    } as unknown as Animation

    const popupAnimate = vi
      .fn()
      .mockReturnValueOnce(openAnim)
      .mockReturnValueOnce(closeAnim)
      .mockReturnValueOnce(reopenAnim)
      .mockReturnValueOnce(finalCloseAnim)
    const backdropAnimate = vi.fn(() => ({
      finished: Promise.resolve(),
      cancel: vi.fn(),
    }) as unknown as Animation)
    Object.assign(panel, { animate: popupAnimate })
    Object.assign(backdrop, { animate: backdropAnimate })

    // Open Spotlight
    await act(async () => {
      document.getElementById('search-browse-trigger')!.click()
    })
    expect(panel.hidden).toBe(false)
    expect(panel.getAttribute('data-gpu-anim')).toBe('open')

    await act(async () => {
      finishOpen()
      await Promise.resolve()
    })
    expect(panel.hasAttribute('data-gpu-anim')).toBe(false)

    // Initiate close via Escape -> enters data-closing freeze window before animation completes
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(panel.hasAttribute('data-closing')).toBe(true)
    expect(backdrop.hasAttribute('data-closing')).toBe(true)
    expect(panel.inert).toBe(true)
    expect(panel.hidden).toBe(false)
    expect(document.documentElement.dataset.searchPanelOpen).toBe('true')

    // Mid-flight reopen cancels the exit animation and reverses smoothly
    await act(async () => {
      openCommissionSearchPanel({ toggle: true })
    })
    expect(closeAnim.cancel).toHaveBeenCalledTimes(1)
    expect(panel.hasAttribute('data-closing')).toBe(false)
    expect(backdrop.hasAttribute('data-closing')).toBe(false)
    expect(panel.inert).toBe(false)
    expect(panel.hidden).toBe(false)
    expect(panel.getAttribute('data-gpu-anim')).toBe('open')
    expect(getHomeUiState().searchOpen).toBe(true)

    await act(async () => {
      finishReopen()
      await Promise.resolve()
    })

    // Close again and let exit animation resolve completely
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(panel.hasAttribute('data-closing')).toBe(true)

    await act(async () => {
      finishFinalClose()
      await Promise.resolve()
    })
    await flushFrames()
    expect(panel.hidden).toBe(true)
    expect(panel.hasAttribute('data-closing')).toBe(false)
    expect(document.documentElement.dataset.searchPanelOpen).toBeUndefined()
  })

  it('opens mobile (< 48rem) sheet without auto-focusing input, keeps hamburger hidden through close, and morphs close button', async () => {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query === '(width < 48rem)' || query === '(pointer: coarse)',
    })))
    mountCommissionsListingDom()
    const capsuleWrap = mountMobileFloatingCapsuleDom()
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    const panel = document.getElementById('search-browse-popover')!
    const surface = panel.querySelector<HTMLElement>('[data-browse-surface="true"]')!
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    const closeBtn = panel.querySelector<HTMLButtonElement>('[data-browse-close="true"]')!
    const closeIcon = panel.querySelector<SVGElement>('[data-browse-close-icon="true"]')!
    const capsuleSearchBtn = capsuleWrap.querySelector<HTMLButtonElement>('[data-mobile-keyword-trigger="true"]')!

    expect(closeBtn).not.toBeNull()
    expect(closeIcon).not.toBeNull()

    // Age gate blocks opening
    await act(async () => {
      setAgeGateOpen(true)
      document.documentElement.dataset.ageGateOpen = 'true'
    })
    await act(async () => {
      document.getElementById('search-browse-trigger')!.click()
    })
    expect(panel.hidden).toBe(true)
    await act(async () => {
      setAgeGateOpen(false)
      delete document.documentElement.dataset.ageGateOpen
    })

    // 1. Open via mobile Tags button -> no input auto-focus; closes any open mobile menu
    await act(async () => {
      setMobileMenuOpen(true)
    })
    await act(async () => {
      document.getElementById('search-browse-trigger')!.click()
    })
    await flushFrames()
    expect(panel.hidden).toBe(false)
    expect(document.activeElement).not.toBe(input)
    expect(getHomeUiState().mobileMenuOpen).toBe(false)
    expect(document.documentElement.dataset.searchPanelOpen).toBe('true')

    // Click mobile close button -> data-closing stays active and html[data-search-panel-open] keeps
    // [data-mobile-hamburger-toggle-wrap] hidden until [data-browse-surface] opacity transitionend fires
    await act(async () => {
      closeBtn.click()
    })
    expect(panel.hasAttribute('data-closing')).toBe(true)
    expect(document.documentElement.dataset.searchPanelOpen).toBe('true')

    const transitionEnd = new Event('transitionend', { bubbles: true })
    Object.defineProperty(transitionEnd, 'propertyName', { value: 'opacity' })
    await act(async () => {
      surface.dispatchEvent(transitionEnd)
    })
    await flushFrames()
    expect(panel.hidden).toBe(true)
    expect(panel.hasAttribute('data-closing')).toBe(false)
    expect(document.documentElement.dataset.searchPanelOpen).toBeUndefined()

    // 2. Open via mobile floating capsule left Search slot -> no input auto-focus
    await act(async () => {
      capsuleSearchBtn.click()
    })
    await flushFrames()
    expect(panel.hidden).toBe(false)
    expect(document.activeElement).not.toBe(input)
    expect(document.documentElement.dataset.searchPanelOpen).toBe('true')

    // Select a chip to activate the active bar, then reopen via active bar -> still no auto-focus on mobile
    const summerChip = panel.querySelector<HTMLButtonElement>('[data-browse-term="Summer"]')!
    await act(async () => {
      summerChip.click()
    })
    await flushFrames()
    expect(panel.hidden).toBe(true)

    await act(async () => {
      document.getElementById('search-active-edit')!.click()
    })
    await flushFrames()
    expect(panel.hidden).toBe(false)
    expect(document.activeElement).not.toBe(input)
  })

  it('supports character/artist/co-character chips, Shift/Cmd/Ctrl AND stacking, Tab completion, and homeUiStore sync', async () => {
    mountCommissionsListingDom()
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    const panel = document.getElementById('search-browse-popover')!
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    const sections = panel.querySelector<HTMLElement>('[data-browse-sections="true"]')!
    const list = document.getElementById('search-suggestion-list')!

    // Open via homeUiStore
    await act(async () => {
      setSearchOpen(true)
    })
    await flushFrames()
    expect(panel.hidden).toBe(false)

    // Shift+Click character chip + Cmd+Click keyword chip + Ctrl+Click artist chip stack AND terms
    const alphaChip = panel.querySelector<HTMLButtonElement>('[data-browse-name="true"][data-browse-term="Alpha"]')!
    const summerChip = panel.querySelector<HTMLButtonElement>('[data-browse-term="Summer"]')!
    const artistChip = panel.querySelector<HTMLButtonElement>('[data-browse-artists="true"] [data-browse-term="Artist"]')!

    await act(async () => {
      alphaChip.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    })
    await flushFrames()
    expect(panel.hidden).toBe(false)
    expect(input.value).toBe('Alpha ')
    expect(alphaChip.dataset.browseActive).toBe('true')
    expect(alphaChip.getAttribute('aria-pressed')).toBe('true')
    expect(getHomeUiState().searchQuery).toBe('Alpha ')

    await act(async () => {
      summerChip.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }))
    })
    await flushFrames()
    expect(input.value).toBe('Alpha Summer ')

    await act(async () => {
      artistChip.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    })
    await flushFrames()
    expect(input.value).toBe('Alpha Summer Artist ')
    expect(artistChip.dataset.browseActive).toBe('true')

    // Ctrl+Click active artist chip toggles it back off
    await act(async () => {
      artistChip.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    })
    await flushFrames()
    expect(input.value).toBe('Alpha Summer ')
    expect(artistChip.dataset.browseActive).toBeUndefined()

    // Panel clear button clears query while keeping panel open
    await act(async () => {
      document.getElementById('search-panel-clear')!.click()
    })
    await flushFrames()
    expect(panel.hidden).toBe(false)
    expect(input.value).toBe('')
    expect(getHomeUiState().searchQuery).toBe('')

    // Clicking artist chip normally replaces query and closes panel
    await act(async () => {
      artistChip.click()
    })
    await flushFrames()
    expect(panel.hidden).toBe(true)
    expect(getHomeUiState().searchQuery).toBe('Artist ')

    // Single-clicking the sole active chip clears the query and closes panel
    await act(async () => {
      setSearchOpen(true)
    })
    await flushFrames()
    await act(async () => {
      artistChip.click()
    })
    await flushFrames()
    expect(panel.hidden).toBe(true)
    expect(getHomeUiState().searchQuery).toBe('')

    // Co-appearance chip applies scoped pair (`Alpha Beta `) and closes
    await act(async () => {
      setSearchOpen(true)
    })
    await flushFrames()
    const coChip = panel.querySelector<HTMLButtonElement>('[data-browse-term="Beta"][data-browse-scope="Alpha"]')!
    await act(async () => {
      coChip.click()
    })
    await flushFrames()
    expect(panel.hidden).toBe(true)
    expect(getHomeUiState().searchQuery).toBe('Alpha Beta ')

    // Typing switches to live Combobox suggestions; Tab completes in place keeping panel open
    await act(async () => {
      setSearchOpen(true)
    })
    await flushFrames()
    await act(async () => {
      setNativeInputValue(input, 'Sum')
    })
    await flushFrames()
    expect(sections.classList.contains('hidden')).toBe(true)
    expect(list.classList.contains('hidden')).toBe(false)
    expect(list.querySelector('[data-value="Summer"]')).not.toBeNull()

    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
    })
    await flushFrames()
    expect(input.value).toBe('Summer ')
    expect(panel.hidden).toBe(false)

    // Partial archived-only query renders load-archived command and dispatches event on click
    await act(async () => {
      setNativeInputValue(input, 'Rai')
    })
    await flushFrames()
    const archivedOption = list.querySelector<HTMLElement>(`[data-value="${LOAD_ARCHIVED_COMMAND_VALUE}"]`)!
    expect(archivedOption).not.toBeNull()
    await act(async () => {
      archivedOption.click()
    })
    expect(showArchivedSpy).toHaveBeenCalledTimes(1)

    // External store setSearchOpen(false) closes Spotlight cleanly
    await act(async () => {
      setSearchOpen(false)
    })
    await flushFrames()
    expect(panel.hidden).toBe(true)
  })

  it('replays pre-hydration data-pending-keyword & data-pending-open and cleans up on unmount', async () => {
    mountCommissionsListingDom()
    const unbindBridge = mountHomeUiStoreBridge()

    // 1. Replay pre-hydration chip tap (`data-pending-keyword`) during hydration
    const ssrHtml = renderToString(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await dom.hydrate(ssrHtml, <SearchSpotlightIsland {...DEFAULT_PROPS} />, (container) => {
      const list = container.querySelector<HTMLUListElement>('#search-keyword-list')!
      list.dataset.pendingKeyword = 'Summer'
    })
    await flushFrames()

    const keywordList = document.getElementById('search-keyword-list')!
    expect(keywordList.dataset.pendingKeyword).toBeUndefined()
    expect(getHomeUiState().searchQuery).toBe('Summer ')
    expect(document.getElementById('search-active-query-text')?.textContent).toBe('Summer')

    // 2. Replay BOTH pre-hydration chip tap (`data-pending-keyword`) AND open (`data-pending-open`) in sequence
    homeUiStore.reset()
    history.replaceState(null, '', '/')
    const ssrHtml2 = renderToString(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await dom.hydrate(ssrHtml2, <SearchSpotlightIsland {...DEFAULT_PROPS} />, (container) => {
      const list = container.querySelector<HTMLUListElement>('#search-keyword-list')!
      const rootEl = container.querySelector<HTMLElement>('#commission-search')!
      list.dataset.pendingKeyword = 'Rain'
      rootEl.dataset.pendingOpen = JSON.stringify({ toggle: false })
    })
    await flushFrames()

    const root = document.getElementById('commission-search')!
    const keywordList2 = document.getElementById('search-keyword-list')!
    const panel = document.getElementById('search-browse-popover')!
    expect(keywordList2.dataset.pendingKeyword).toBeUndefined()
    expect(root.dataset.pendingOpen).toBeUndefined()
    expect(root.dataset.searchHydrated).toBe('true')
    expect(getHomeUiState().searchQuery).toBe('Rain ')
    expect(document.getElementById('search-active-query-text')?.textContent).toBe('Rain')
    expect(panel.hidden).toBe(false)
    expect(getHomeUiState().searchOpen).toBe(true)
    expect(document.documentElement.dataset.searchPanelOpen).toBe('true')

    // 3. Unmounting cleans up timers and html scroll-lock attribute without leaking `?q=`
    history.replaceState(null, '', '/')
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    await act(async () => {
      setNativeInputValue(input, 'Snow')
    })
    await dom.unmount()

    expect(document.documentElement.dataset.searchPanelOpen).toBeUndefined()

    // Advancing timers after unmount must not leak `?q=`
    await flushFrames()
    expect(window.location.search).toBe('')

    unbindBridge()
  })

  it('enforces accessible focus outlines (no outline-none or focus-visible:ring-*), 44px touch targets, and ARIA contracts', async () => {
    mountCommissionsListingDom()
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    const trigger = document.getElementById('search-browse-trigger')!
    const featuredChips = Array.from(document.querySelectorAll<HTMLButtonElement>('#search-keyword-list [data-keyword]'))
    const activePill = document.querySelector<HTMLElement>('[data-search-active-pill="true"]')!
    const activeEdit = document.getElementById('search-active-edit')!
    const searchClear = document.getElementById('search-clear')!

    // Touch targets on coarse pointers
    expect(getClassTokens(trigger)).toContain('pointer-coarse:min-h-11')
    expect(getClassTokens(activePill)).toContain('pointer-coarse:min-h-11')
    expect(getClassTokens(searchClear)).toContain('pointer-coarse:size-11')
    for (const chip of featuredChips) {
      const tokens = getClassTokens(chip)
      expect(chip.dataset.slot).toBe('badge')
      expect(tokens).toContain('pointer-coarse:min-h-11')
      expect(tokens).toContain('dark:bg-white/2')
      expect(tokens).not.toContain('dark:bg-black/40')
    }

    // Active bar ARIA attributes
    expect(activeEdit.getAttribute('aria-label')).toBeTruthy()
    expect(activeEdit.getAttribute('aria-describedby')).toBe('search-active-query-text search-active-count')

    // Open Spotlight to inspect dialog, combobox, and chip wall accessibility
    await act(async () => {
      trigger.click()
    })
    await flushFrames()

    const panel = document.getElementById('search-browse-popover')!
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    const list = document.getElementById('search-suggestion-list')!
    const panelClear = document.getElementById('search-panel-clear')!
    const closeBtn = panel.querySelector<HTMLButtonElement>('[data-browse-close="true"]')!
    const liveRegion = document.getElementById('search-live-region')!
    const browseButtons = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-browse-term]'))
    const coChip = panel.querySelector<HTMLButtonElement>('[data-browse-term="Beta"][data-browse-scope="Alpha"]')!

    // ARIA roles & labels
    expect(panel.getAttribute('role')).toBe('dialog')
    expect(panel.getAttribute('aria-label')).toBeTruthy()
    expect(input.getAttribute('role')).toBe('combobox')
    expect(input.getAttribute('aria-controls')).toBe('search-suggestion-list')
    expect(input.getAttribute('aria-autocomplete')).toBe('list')
    expect(input.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('label[for="commission-search-input"]')).not.toBeNull()
    expect(list.getAttribute('role')).toBe('listbox')
    expect(coChip.getAttribute('aria-label')).toBe('Alpha Beta')
    expect(liveRegion.getAttribute('aria-live')).toBe('polite')
    expect(closeBtn.getAttribute('aria-label')).toBeTruthy()
    expect(getClassTokens(panelClear)).toContain('pointer-coarse:size-11')
    expect(getClassTokens(input)).toContain('pointer-coarse:min-h-11')
    expect(getClassTokens(input)).not.toContain('pointer-coarse:min-h-0')

    // Focus outline contract: focus-visible:outline-2 present; zero outline-none or focus-visible:ring-*
    const interactiveButtons = [
      trigger,
      searchClear,
      panelClear,
      closeBtn,
      ...featuredChips,
      ...browseButtons,
    ]
    for (const button of interactiveButtons) {
      const tokens = getClassTokens(button)
      expect(tokens).toContain('focus-visible:outline-2')
      expect(tokens).not.toContain('outline-none')
      expect(tokens.some(token => token.startsWith('focus-visible:ring'))).toBe(false)
    }

    // Typing updates aria-expanded="true" and renders role="option" children in listbox
    await act(async () => {
      setNativeInputValue(input, 'Sum')
    })
    await flushFrames()
    expect(input.getAttribute('aria-expanded')).toBe('true')
    const options = Array.from(list.querySelectorAll<HTMLElement>('[role="option"]'))
    expect(options.length).toBeGreaterThan(0)
  })

  it('defers 400-card DOM filtering by one animation frame when strip expansion is queued on featured chip click', async () => {
    mountCommissionsListingDom()
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    const trigger = document.getElementById('search-browse-trigger')!
    const activePill = document.querySelector<HTMLElement>('[data-search-active-pill="true"]')!
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 150,
      height: 32,
      right: 150,
      bottom: 32,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    vi.spyOn(activePill, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 672,
      height: 32,
      right: 672,
      bottom: 32,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    const expandAnim = {
      finished: new Promise<void>(() => {}),
      cancel: vi.fn(),
    } as unknown as Animation
    Object.assign(activePill, {
      animate: vi.fn(() => expandAnim),
    })

    // Prime search entries cache first so the chip click does not wait on fetch
    const summerChip = document.querySelector<HTMLButtonElement>('[data-keyword="Summer"]')!
    await act(async () => {
      summerChip.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    })
    await flushFrames()

    // Click featured chip -> strip expand queued (pendingStripAnimRef), so frame 1 must NOT filter yet
    await act(async () => {
      summerChip.click()
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16)
    })
    expect(getHomeUiState().hasActiveSearch).toBe(false)

    // Frame 2 commits search projection cleanly after frame 0 of the strip expansion
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20)
    })
    expect(getHomeUiState().hasActiveSearch).toBe(true)
    expect(getHomeUiState().matchedPublicIds?.has(PUBLIC_ID_2)).toBe(false)
  })

  it('auto-expands archived only for complete archived-only queries, toggles data-search-active, and preserves ?q= across timeline switches', async () => {
    const listing = mountCommissionsListingDom()
    const timelinePanel = document.createElement('div')
    timelinePanel.setAttribute('data-commission-view-panel', 'timeline')
    timelinePanel.setAttribute('data-commission-view-active', 'false')
    timelinePanel.innerHTML = `
      <div class="timeline-month-group">
        <article id="t1" data-commission-entry="true" data-commission-search-key="k1"></article>
      </div>
    `
    listing.appendChild(timelinePanel)

    const scrollToSpy = window.scrollTo as ReturnType<typeof vi.fn>
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    expect(getHomeUiState().hasActiveSearch).toBe(false)

    // Open Spotlight and type partial archived-only query -> must NOT auto-expand archived or scroll page
    await act(async () => {
      document.getElementById('search-browse-trigger')!.click()
    })
    await flushFrames()
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    await act(async () => {
      setNativeInputValue(input, 'Rai')
    })
    await flushFrames()

    expect(showArchivedSpy).not.toHaveBeenCalled()
    expect(scrollToSpy).not.toHaveBeenCalled()
    expect(getHomeUiState().hasActiveSearch).toBe(true)
    expect(getHomeUiState().hiddenArchivedMatchedCount).toBe(1)

    // Complete exact archived-only query reveals archived without scrolling the page
    await act(async () => {
      setNativeInputValue(input, 'Rain')
    })
    await flushFrames()

    expect(showArchivedSpy).toHaveBeenCalledOnce()
    expect(scrollToSpy).not.toHaveBeenCalled()

    document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!.dataset.archivedVisibility = 'visible'
    await act(async () => {
      window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
        detail: { visibility: 'visible' },
      }))
    })
    await flushFrames()
    expect(scrollToSpy).not.toHaveBeenCalled()

    // Clearing removes active search state
    await act(async () => {
      document.getElementById('search-panel-clear')!.click()
    })
    await flushFrames()
    expect(getHomeUiState().hasActiveSearch).toBe(false)

    // Fresh mount with initial ?q=Summer delegates scroll focus to homeScrollRestore coordinator (P1-3)
    // and preserves query across timeline view switch.
    await dom.unmount()
    const notifySpy = vi.spyOn(homeScrollRestore, 'notifyInitialSearchQueryReady').mockReturnValue(true)
    history.replaceState(null, '', '/?q=Summer')
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    expect(notifySpy).toHaveBeenCalledTimes(1)
    expect(notifySpy).toHaveBeenCalledWith(expect.objectContaining({ query: 'Summer' }))
    expect(document.getElementById('search-active-query-text')?.textContent).toBe('Summer')
    notifySpy.mockRestore()

    history.replaceState(null, '', '/timeline/?q=Summer')
    await act(async () => {
      window.dispatchEvent(new Event(COMMISSION_VIEW_MODE_CHANGE_EVENT))
    })
    await flushFrames()
    expect(getHomeUiState().matchedPublicIds?.has(PUBLIC_ID_1)).toBe(true)
    expect(getHomeUiState().visibleSectionIds?.has('timeline-year-2026')).toBe(true)
    expect(getHomeUiState().searchQuery).toBe('Summer')
  })

  it('defers search updates during IME composition and ignores Safari post-compositionend Enter/Escape', async () => {
    mountCommissionsListingDom()
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    await act(async () => {
      document.getElementById('search-browse-trigger')!.click()
    })
    await flushFrames()

    const panel = document.getElementById('search-browse-popover')!
    const input = document.getElementById('commission-search-input') as HTMLInputElement

    // Mid-composition input must not filter entries or sync ?q=
    await act(async () => {
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      setNativeInputValue(input, 'Sum\'m')
    })
    await flushFrames()
    expect(getHomeUiState().hasActiveSearch).toBe(false)
    expect(window.location.search).toBe('')

    // Composing Enter & Escape must not submit or close Spotlight
    const composingEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    })
    input.dispatchEvent(composingEnter)
    expect(composingEnter.defaultPrevented).toBe(false)
    expect(panel.hidden).toBe(false)

    const composingEscape = new KeyboardEvent('keydown', {
      key: 'Escape',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    })
    input.dispatchEvent(composingEscape)
    expect(composingEscape.defaultPrevented).toBe(false)
    expect(panel.hidden).toBe(false)

    // Committing composition updates search immediately
    await act(async () => {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
      descriptor?.set?.call(input, 'Sum')
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'Sum' }))
    })
    await flushFrames()
    expect(getHomeUiState().hasActiveSearch).toBe(true)
    expect(getHomeUiState().matchedPublicIds?.has(PUBLIC_ID_2)).toBe(false)
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Sum')

    // Safari keyCode 229 & same-turn Enter right after compositionend must not submit
    await act(async () => {
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'Sum' }))
      const safari229Enter = new KeyboardEvent('keydown', {
        key: 'Enter',
        keyCode: 229,
        isComposing: false,
        bubbles: true,
        cancelable: true,
      })
      input.dispatchEvent(safari229Enter)
      expect(safari229Enter.defaultPrevented).toBe(false)
    })
    expect(panel.hidden).toBe(false)

    await act(async () => {
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'Sum' }))
      const sameTurnEnter = new KeyboardEvent('keydown', {
        key: 'Enter',
        keyCode: 13,
        isComposing: false,
        bubbles: true,
        cancelable: true,
      })
      input.dispatchEvent(sameTurnEnter)
      expect(sameTurnEnter.defaultPrevented).toBe(false)
    })
    await flushFrames()
    expect(panel.hidden).toBe(false)
  })

  it('re-localizes search status when popstate and locale switch happen in the same frame with ?q=', async () => {
    mountCommissionsListingDom()
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    // Simulate popstate onto /ja/?q=Summer queueing a rAF recompute right before homeUiStore switches to ja.
    window.history.replaceState(null, '', '/ja/?q=Summer')
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'))
      setHomeLocale('ja', getHomeLocaleMessages('ja'))
    })
    await flushFrames()

    expect(document.getElementById('commission-search')?.dataset.locale).toBe('ja')
    expect(document.getElementById('search-active-count')?.textContent).toBe('1件')
    expect(document.getElementById('search-live-region')?.textContent).toContain('検索結果')
  })

  it('keeps the full list visible and offers a retry button when the search index fails to load', async () => {
    mountCommissionsListingDom()
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503 })
    vi.stubGlobal('fetch', fetchMock)

    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    await act(async () => {
      document.getElementById('search-browse-trigger')!.click()
    })
    await flushFrames()

    expect(getHomeUiState().searchIndexStatus).toBe('error')
    expect(getHomeUiState().hasActiveSearch).toBe(false)
    expect(getHomeUiState().matchedPublicIds).toBeNull()
    const retryBtn = document.querySelector<HTMLButtonElement>('[data-search-index-retry="true"]')
    expect(retryBtn).not.toBeNull()

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => fixtureEntriesPayload,
    })

    await act(async () => {
      retryBtn!.click()
    })
    await flushFrames()

    expect(getHomeUiState().searchIndexStatus).toBe('ready')
    expect(document.querySelector('[data-search-index-error="true"]')).toBeNull()
  })

  it('preserves uncommitted input on hash-only popstate after debounced ?q= sync and tracks archived collapse accurately', async () => {
    mountCommissionsListingDom()
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    await act(async () => {
      document.getElementById('search-browse-trigger')!.click()
    })
    await flushFrames()

    const input = document.getElementById('commission-search-input') as HTMLInputElement
    // 1. Type 'Sum' and wait for debounced ?q=Sum to commit to URL.
    await act(async () => {
      setNativeInputValue(input, 'Sum')
    })
    await flushFrames()
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Sum')

    // 2. Type uncommitted 'Summer' (before debounce commits to URL), then receive a hash-only popstate.
    await act(async () => {
      setNativeInputValue(input, 'Summer')
    })
    window.history.replaceState(null, '', '/?q=Sum#alpha')
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await flushFrames()
    // Uncommitted 'Summer' must survive the hash-only popstate instead of reverting to 'Sum'.
    expect(input.value).toBe('Summer')

    // 3. Collapsing archived via event updates panelState even before store updates.
    document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!.dataset.archivedVisibility = 'hidden'
    await act(async () => {
      setNativeInputValue(input, 'Rai')
      window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
        detail: { visibility: 'hidden' },
      }))
    })
    await flushFrames()
    expect(getHomeUiState().hiddenArchivedMatchedCount).toBe(1)
  })

  it('cancels debounced ?q= on 300ms bounce back to original query and flushes edits made while search index is loading (P1-4)', async () => {
    mountCommissionsListingDom()
    history.replaceState(null, '', '/?q=Summer')
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    await act(async () => {
      document.getElementById('search-active-edit')!.click()
    })
    await flushFrames()

    const input = document.getElementById('commission-search-input') as HTMLInputElement
    // Bounce: `?q=Summer` -> type `Rain` -> revert to `Summer` within 300ms.
    await act(async () => {
      setNativeInputValue(input, 'Rain')
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120)
    })
    await act(async () => {
      setNativeInputValue(input, 'Summer')
    })
    // Cancels pending timer cleanly instead of scheduling another write.
    expect(getHomeNavigationTransaction().hasPendingSearchQuery()).toBe(false)
    await flushFrames()
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Summer')

    // Unmount cancels any pending debounced query timer without overwriting subsequent URL changes.
    await act(async () => {
      setNativeInputValue(input, 'Rain')
    })
    expect(getHomeNavigationTransaction().hasPendingSearchQuery()).toBe(true)
    await dom.unmount()
    expect(getHomeNavigationTransaction().hasPendingSearchQuery()).toBe(false)
    window.history.replaceState(null, '', '/?q=External')
    await flushFrames()
    expect(new URLSearchParams(window.location.search).get('q')).toBe('External')

    // Mid-load edit flush: start with unresolved search index fetch, type a query, then switch view.
    await dom.unmount()
    resetHomeSearchEntriesCache()
    resetHomeNavigationTransaction()
    homeUiStore.reset()
    history.replaceState(null, '', '/')

    let resolveFetch!: (value: unknown) => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise((res) => {
      resolveFetch = res
    })))

    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()
    await act(async () => {
      document.getElementById('search-browse-trigger')!.click()
    })
    await flushFrames()

    const input2 = document.getElementById('commission-search-input') as HTMLInputElement
    await act(async () => {
      setNativeInputValue(input2, 'Snow')
    })
    // Even while search index fetch is still pending, nav transaction knows about the pending query and flushes it on view switch.
    expect(getHomeNavigationTransaction().hasPendingSearchQuery()).toBe(true)
    getHomeNavigationTransaction().commitViewSwitch('timeline')
    expect(window.location.pathname).toBe('/timeline/')
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Snow')

    resolveFetch({
      ok: true,
      status: 200,
      json: async () => fixtureEntriesPayload,
    })
    await flushFrames()
  })

  it('keeps archived collapsed after manual collapse on archived-only query (P1-6) and shows degraded notice when list hydration fails (P1-5)', async () => {
    mountCommissionsListingDom()
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    // P1-6: Search 'Rain' (archived-only) -> auto-expands archived once -> manual collapse stays collapsed.
    await act(async () => {
      document.getElementById('search-browse-trigger')!.click()
    })
    await flushFrames()
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    await act(async () => {
      setNativeInputValue(input, 'Rain')
    })
    await flushFrames()
    expect(showArchivedSpy).toHaveBeenCalledTimes(1)

    // Simulate archived expanded then manually collapsed by user.
    const charPanel = document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!
    charPanel.dataset.archivedVisibility = 'visible'
    await act(async () => {
      window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
        detail: { visibility: 'visible' },
      }))
    })
    await flushFrames()

    showArchivedSpy.mockClear()
    charPanel.dataset.archivedVisibility = 'hidden'
    await act(async () => {
      window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
        detail: { visibility: 'hidden' },
      }))
    })
    await flushFrames()
    // Must NOT immediately re-expand archived on manual collapse!
    expect(showArchivedSpy).not.toHaveBeenCalled()

    // P1-5: When listHydrationStatus === 'failed', clear search projection so nav links stay enabled,
    // keep typed query intact, suppress BOTH bar & panel match counts, dispatch retry event, and
    // automatically re-run filtering once Retry succeeds (listHydrationStatus -> 'ready').
    await act(async () => {
      setListHydrationStatus('failed')
    })
    await flushFrames()
    expect(getHomeUiState().hasActiveSearch).toBe(false)
    expect(getHomeUiState().visibleSectionIds).toBeNull()
    expect(getHomeUiState().matchedPublicIds).toBeNull()
    expect(getHomeUiState().searchQuery).toBe('Rain')
    expect(input.value).toBe('Rain')
    expect(document.querySelector('[data-search-list-hydration-error="true"]')).not.toBeNull()
    expect(document.getElementById('search-active-count')?.textContent).toBe('')
    expect(document.getElementById('search-panel-count')?.classList.contains('hidden')).toBe(true)

    const retryEventSpy = vi.fn()
    window.addEventListener(COMMISSION_LIST_RETRY_EVENT, retryEventSpy)
    const retryBtn = document.querySelector<HTMLButtonElement>('[data-search-list-hydration-retry="true"]')!
    expect(retryBtn).not.toBeNull()
    await act(async () => {
      retryBtn.click()
    })
    expect(retryEventSpy).toHaveBeenCalledOnce()
    window.removeEventListener(COMMISSION_LIST_RETRY_EVENT, retryEventSpy)

    // Once list hydration succeeds ('ready'), filtering re-runs automatically with the preserved query.
    charPanel.dataset.archivedVisibility = 'visible'
    await act(async () => {
      window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
        detail: { visibility: 'visible' },
      }))
      setListHydrationStatus('ready')
    })
    await flushFrames()
    expect(getHomeUiState().hasActiveSearch).toBe(true)
    expect(getHomeUiState().matchedPublicIds?.has(PUBLIC_ID_3)).toBe(true)
    expect(document.getElementById('search-active-count')?.textContent).toBe('1 match')
  })

  it('unconditionally reverts uncommitted input on cross-view popstate even when target ?q= matches lastAddressQuery (R2 P1-3)', async () => {
    mountCommissionsListingDom()
    history.replaceState(null, '', '/?q=Summer')
    const unmountNavTx = getHomeNavigationTransaction().mount()

    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    // Switch view to /timeline/?q=Summer (same ?q=Summer, different route).
    await act(async () => {
      getHomeNavigationTransaction().commitViewSwitch('timeline')
    })
    await flushFrames()
    expect(window.location.pathname).toBe('/timeline/')
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Summer')

    // Open Spotlight and type uncommitted 'Rain' within the 300ms debounce window.
    await act(async () => {
      document.getElementById('search-active-edit')!.click()
    })
    await flushFrames()
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    await act(async () => {
      setNativeInputValue(input, 'Rain')
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(getHomeNavigationTransaction().hasPendingSearchQuery()).toBe(true)
    expect(input.value).toBe('Rain')

    // Navigate Back to /?q=Summer within 300ms: even though target ?q= ('Summer') equals lastAddressQueryRef,
    // uncommitted 'Rain' MUST revert cleanly to 'Summer' and cancel the pending search timer.
    window.history.replaceState(null, '', '/?q=Summer')
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await flushFrames()

    expect(getHomeNavigationTransaction().hasPendingSearchQuery()).toBe(false)
    expect(input.value).toBe('Summer')
    expect(document.getElementById('search-active-query-text')?.textContent).toBe('Summer')
    expect(getHomeUiState().searchQuery).toBe('Summer')
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Summer')

    unmountNavTx()
  })

  it('holds unverified 404 fallback while catalog is loading and surfaces mismatch error on listHydrationStatus ready (R2 P1-2)', async () => {
    const listing = mountCommissionsListingDom()
    listing.dataset.catalogVersion = 'v1'
    setListHydrationStatus('loading')

    // Versioned search index v1 returns 404, version pointer advertises v2, and v2 returns entries
    // whose public IDs do not match the hydrated catalog.
    const CATALOG_PUBLIC_ID = '00000000-0000-4000-8000-000000000099'
    let retryReturnsMatchingEntries = false
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url
      if (url.includes('home-search-entries.v1.json')) {
        return { ok: false, status: 404 }
      }
      if (url.includes('home-search-version.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ v: 'v2' }),
        }
      }
      if (url.includes('home-search-entries.v2.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => retryReturnsMatchingEntries
            ? [
                {
                  ...fixtureEntriesPayload[0],
                  publicId: CATALOG_PUBLIC_ID,
                },
              ]
            : fixtureEntriesPayload,
        }
      }
      return { ok: false, status: 404 }
    })
    vi.stubGlobal('fetch', fetchMock)

    const mountMod = await import('@features/home/listing/mountCommissionListHydration')
    const catalogIdsSpy = vi.spyOn(
      mountMod,
      'getActiveCatalogPublicIds',
    ).mockReturnValue(new Set([CATALOG_PUBLIC_ID]))
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    history.replaceState(null, '', '/?q=Summer')
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await flushFrames()

    // While catalog is still loading, unverified 404 fallback MUST NOT be applied.
    expect(getHomeUiState().searchIndexStatus).toBe('loading')
    expect(getHomeUiState().hasActiveSearch).toBe(false)

    // Once catalog finishes hydrating ('ready'), revalidation detects mismatch, clears projection, and shows Retry.
    await act(async () => {
      setListHydrationStatus('ready')
    })
    await flushFrames()

    expect(getHomeUiState().searchIndexStatus).toBe('error')
    expect(getHomeUiState().hasActiveSearch).toBe(false)
    expect(getHomeUiState().matchedPublicIds).toBeNull()

    await act(async () => {
      document.getElementById('search-active-edit')!.click()
    })
    await flushFrames()
    expect(document.querySelector('[data-search-index-error="true"]')).not.toBeNull()
    const retryBtn = document.querySelector<HTMLButtonElement>('[data-search-index-retry="true"]')
    expect(retryBtn).not.toBeNull()

    // Clicking Retry clears cache and succeeds once fetched entries match the active catalog public IDs.
    retryReturnsMatchingEntries = true
    await act(async () => {
      retryBtn!.click()
    })
    await flushFrames()
    expect(getHomeUiState().searchIndexStatus).toBe('ready')
    expect(getHomeUiState().hasActiveSearch).toBe(true)
    expect(getHomeUiState().matchedPublicIds?.has(CATALOG_PUBLIC_ID)).toBe(true)

    catalogIdsSpy.mockRestore()
    consoleErrorSpy.mockRestore()
  })
})
