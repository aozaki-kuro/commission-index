// @vitest-environment jsdom
import {
  ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT,
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { COMMISSION_LIST_RETRY_EVENT } from '@features/home/listing/listingContracts'
import {
  getHomeUiState,
  homeUiStore,
  setListHydrationStatus,
} from '@features/home/store/homeUiStore'
import { createDomHarness } from '@features/home/testUtils'
import { resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { openCommissionSearchPanel } from '@lib/navigation/jumpToCommissionSearch'
import { act } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

function mountListingDom() {
  const listing = document.createElement('div')
  listing.id = '--------Commissions--------'
  listing.dataset.searchIndexVersion = 'v1'
  listing.innerHTML = `
    <div data-commission-view-panel="character" data-commission-view-active="true" data-archived-visibility="hidden">
      <section id="alpha"></section>
      <details class="archived-sec" id="archived-sec">
        <summary>Archived</summary>
        <div data-archived-sections-container="true" class="hidden">
          <section id="beta"></section>
        </div>
      </details>
    </div>
  `
  document.body.appendChild(listing)
  return listing
}

const DEFAULT_PROPS = {
  locale: 'en',
  suggestionAliasGroups: [],
  artistIndexItems: [
    { name: 'Artist', count: 1 },
  ],
  tagIndexItems: [
    { name: 'Summer', count: 1 },
    { name: 'Rain', count: 1 },
  ],
  characterIndexItems: [
    { name: 'Alpha', count: 2 },
    { name: 'Beta', count: 1 },
  ],
}

describe('searchSpotlightIsland (Afterlight full-paper Find workbench)', () => {
  const dom = createDomHarness()

  beforeEach(() => {
    installJsdomDialogPolyfill()
    resetHomeSearchEntriesCache()
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    window.history.replaceState(null, '', '/')
    document.body.innerHTML = ''
    mountListingDom()

    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => fixtureEntriesPayload,
    })))
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
  })

  afterEach(async () => {
    await dom.unmount()
    resetHomeSearchEntriesCache()
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    document.body.innerHTML = ''
    delete document.documentElement.dataset.searchPendingOpen
    delete document.documentElement.dataset.searchPendingKeyword
    vi.restoreAllMocks()
  })

  it('renders native <dialog closedby="any"> with Artists -> Tags -> collapsed Characters -> Search syntax and zero Popular duplication', () => {
    const html = renderToStaticMarkup(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    expect(html).toContain('<dialog')
    expect(html).toContain('class="paper-dialog"')
    expect(html).toContain('id="find-dialog"')
    expect(html).toContain('closedby="any"')
    expect(html).toContain('<h2 id="find-title">Find</h2>')
    expect(html).not.toContain('<h1')
    expect(html).toContain('type="search"')
    expect(html).toContain('class="underline-input"')
    expect(html).toContain('id="search-clear-btn"')
    expect(html).toContain('id="live-match-hint"')
    expect(html).not.toContain('id="s-featured"')
    expect(html).toContain('id="s-artists"')
    expect(html).toContain('id="s-tags"')
    expect(html).toContain('id="s-chars-details"')
    expect(html).toContain('id="s-chars"')
    expect(html).toContain('<details class="paper-syntax-details"')
    expect(html).toContain('class="disclosure-cue"')
    expect(html).not.toContain('⌄')
    expect(html).not.toContain('·')
    expect(html).not.toContain('･')
    // Order: Artists before Tags before Characters before Search syntax.
    expect(html.indexOf('id="s-artists"')).toBeLessThan(html.indexOf('id="s-tags"'))
    expect(html.indexOf('id="s-tags"')).toBeLessThan(html.indexOf('id="s-chars-details"'))
    expect(html.indexOf('id="s-chars-details"')).toBeLessThan(html.indexOf('id="s-syntax"'))
  })

  it('focuses underline search input on Find / Cmd+K and toggles cleanly', async () => {
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)

    const dialog = document.getElementById('find-dialog') as HTMLDialogElement
    const title = document.getElementById('find-title')!
    const input = document.getElementById('commission-search-input') as HTMLInputElement

    await act(async () => {
      openCommissionSearchPanel({ focusInput: true })
    })
    expect(dialog.open).toBe(true)
    expect(title.textContent).toBe('Find')
    expect(document.activeElement).toBe(input)
    expect(getHomeUiState().searchOpen).toBe(true)

    // Close via quiet Close button.
    await act(async () => {
      document.getElementById('close-find-btn')!.click()
    })
    expect(dialog.open).toBe(false)
    expect(getHomeUiState().searchOpen).toBe(false)

    // Cmd+K opens and toggles closed.
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'k',
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }))
    })
    expect(dialog.open).toBe(true)
    expect(document.activeElement).toBe(input)

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'k',
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }))
    })
    expect(dialog.open).toBe(false)
  })

  it('applies query filtering via Tags / Artists terms, shows Clear & filter-band, and reveals hidden archived matches', async () => {
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)

    const dialog = document.getElementById('find-dialog') as HTMLDialogElement
    const filterBand = document.getElementById('commission-search')!
    expect(filterBand.dataset.active).toBe('false')

    // Open Find and click "Summer" secondary tag.
    await act(async () => {
      openCommissionSearchPanel({ focusInput: true })
    })
    const summerBtn = document.querySelector<HTMLButtonElement>('#s-tags button[data-q="Summer"]')!
    await act(async () => {
      summerBtn.click()
    })

    await vi.waitFor(() => {
      expect(getHomeUiState().hasActiveSearch).toBe(true)
    })
    expect(dialog.open).toBe(false)
    expect(filterBand.dataset.active).toBe('true')
    expect(document.getElementById('filter-q')?.textContent).toBe('Summer')
    expect(getHomeUiState().matchedPublicIds?.has(PUBLIC_ID_1)).toBe(true)

    // Clear button resets filter cleanly.
    await act(async () => {
      document.getElementById('clear-q-btn')!.click()
    })
    expect(getHomeUiState().hasActiveSearch).toBe(false)
    expect(filterBand.dataset.active).toBe('false')

    // Query matching both active & archived ("alpha | beta") exposes hidden archived reveal button.
    const showSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    await act(async () => {
      openCommissionSearchPanel({ focusInput: true })
    })
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    await act(async () => {
      const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      nativeValueSetter.call(input, 'alpha | beta')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      document.getElementById('find-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })

    await vi.waitFor(() => {
      expect(document.getElementById('reveal-arch-btn')).not.toBeNull()
    })
    await act(async () => {
      document.getElementById('reveal-arch-btn')!.click()
    })
    expect(showSpy).toHaveBeenCalledOnce()
    expect((document.getElementById('archived-sec') as HTMLDetailsElement).open).toBe(true)

    await act(async () => {
      window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
        detail: { visibility: 'visible' },
      }))
    })
    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
  })

  it('shows recoverable retry action when list hydration fails', async () => {
    const retrySpy = vi.fn()
    window.addEventListener(COMMISSION_LIST_RETRY_EVENT, retrySpy)

    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    await act(async () => {
      setListHydrationStatus('failed')
    })

    const filterBand = document.getElementById('commission-search')!
    expect(filterBand.dataset.active).toBe('true')

    await act(async () => {
      openCommissionSearchPanel({ focusInput: true })
    })
    const retryBtn = document.querySelector<HTMLButtonElement>('[data-search-list-hydration-retry="true"]')!
    expect(retryBtn).not.toBeNull()
    retryBtn.click()
    expect(retrySpy).toHaveBeenCalledOnce()

    window.removeEventListener(COMMISSION_LIST_RETRY_EVENT, retrySpy)
  })

  it('preserves uncommitted search draft on hash-only popstate, defers CJK IME composition until compositionend, and restores WebKit triggerEl focus', async () => {
    const triggerBtn = document.createElement('button')
    triggerBtn.type = 'button'
    triggerBtn.textContent = 'Find'
    document.body.appendChild(triggerBtn)

    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)

    const dialog = document.getElementById('find-dialog') as HTMLDialogElement
    const input = document.getElementById('commission-search-input') as HTMLInputElement

    // 1. Explicit triggerEl restores focus even when WebKit leaves activeElement on document.body.
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    await act(async () => {
      openCommissionSearchPanel({
        focusInput: true,
        triggerEl: triggerBtn,
      })
    })
    expect(dialog.open).toBe(true)
    await act(async () => {
      document.getElementById('close-find-btn')!.click()
    })
    expect(dialog.open).toBe(false)
    expect(document.activeElement).toBe(triggerBtn)

    // 2. IME composition updates local input only; does NOT commit ?q= or filter until compositionend.
    await act(async () => {
      openCommissionSearchPanel({
        focusInput: true,
        triggerEl: triggerBtn,
      })
    })
    const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      nativeValueSetter.call(input, 'にほ')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(input.value).toBe('にほ')
    expect(getHomeUiState().searchQuery).toBe('')
    expect(window.location.search).toBe('')

    // Same-tick Enter/submit right after compositionend must NOT submit/close (Safari IME guard).
    await act(async () => {
      nativeValueSetter.call(input, 'Alpha')
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
      document.getElementById('find-form')!.dispatchEvent(new Event('submit', {
        bubbles: true,
        cancelable: true,
      }))
    })
    expect(getHomeUiState().searchQuery).toBe('Alpha')
    expect(dialog.open).toBe(true)

    // 3. Hash-only popstate before URL debounce commits preserves the typed draft.
    window.history.replaceState(null, '', '/#alpha')
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(input.value).toBe('Alpha')
    expect(getHomeUiState().searchQuery).toBe('Alpha')

    // After the compositionend guard tick clears, a real Enter/submit commits and closes the dialog.
    await act(async () => {
      await new Promise(resolve => window.setTimeout(resolve, 10))
      document.getElementById('find-form')!.dispatchEvent(new Event('submit', {
        bubbles: true,
        cancelable: true,
      }))
    })
    expect(dialog.open).toBe(false)
  })

  it('supports active term highlight, Shift-click multi-term stacking, sole-term clear, Tab completion, and Clear focus restore', async () => {
    const cornerFind = document.createElement('button')
    cornerFind.id = 'corner-find'
    cornerFind.textContent = 'Find'
    document.body.appendChild(cornerFind)

    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)

    const dialog = document.getElementById('find-dialog') as HTMLDialogElement
    const input = document.getElementById('commission-search-input') as HTMLInputElement

    await act(async () => {
      openCommissionSearchPanel({ focusInput: true, triggerEl: cornerFind })
    })

    // 1. Shift-click stacks AND terms while keeping Find open and marking both terms active.
    const summerBtn = document.querySelector<HTMLButtonElement>('#s-tags button[data-q="Summer"]')!
    const rainBtn = document.querySelector<HTMLButtonElement>('#s-tags button[data-q="Rain"]')!
    await act(async () => {
      summerBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    })
    expect(dialog.open).toBe(true)
    expect(getHomeUiState().searchQuery).toBe('Summer ')
    expect(summerBtn.getAttribute('aria-pressed')).toBe('true')
    expect(summerBtn.dataset.browseActive).toBe('true')

    await act(async () => {
      rainBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    })
    expect(dialog.open).toBe(true)
    expect(getHomeUiState().searchQuery).toBe('Summer Rain ')
    expect(rainBtn.getAttribute('aria-pressed')).toBe('true')

    // Shift-click again removes Rain while keeping Summer.
    await act(async () => {
      rainBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    })
    expect(getHomeUiState().searchQuery).toBe('Summer ')

    // Normal click on sole active term (Summer) clears and closes Find.
    await act(async () => {
      summerBtn.click()
    })
    expect(dialog.open).toBe(false)
    expect(getHomeUiState().searchQuery).toBe('')

    // 2. Typing shows live suggestions; Tab completes in place with trailing space & keeps Find open.
    await act(async () => {
      openCommissionSearchPanel({ focusInput: true, triggerEl: cornerFind })
    })
    const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      nativeValueSetter.call(input, 'sum')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await vi.waitFor(() => {
      expect(document.querySelector('#search-suggestion-list [data-suggestion-term]')).not.toBeNull()
    })
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
    })
    expect(dialog.open).toBe(true)
    expect(input.value).toBe('Summer ')

    // Submit closes Find; keyboard Clear on `#clear-q-btn` restores focus to `#corner-find`.
    await act(async () => {
      document.getElementById('find-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(dialog.open).toBe(false)
    const clearBtn = document.getElementById('clear-q-btn')!
    clearBtn.focus()
    expect(document.activeElement).toBe(clearBtn)
    await act(async () => {
      clearBtn.click()
    })
    expect(getHomeUiState().searchQuery).toBe('')
    expect(document.activeElement).toBe(cornerFind)
  })
})
