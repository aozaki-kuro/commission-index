// @vitest-environment jsdom
import {
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { COMMISSION_VIEW_MODE_CHANGE_EVENT } from '@features/home/events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOAD_ARCHIVED_COMMAND_VALUE } from './commissionSearchConstants'
import { initSearchController } from './commissionSearchController'
import { getDropdownItemCount, renderDropdown } from './commissionSearchDropdownRenderer'

const fixtureExternalEntries = [
  {
    id: 0,
    domKey: 'k1',
    searchText: 'alpha summer artist',
    searchSuggest: 'Character\tAlpha\nKeyword\tSummer',
  },
  {
    id: 1,
    domKey: 'k2',
    searchText: 'alpha snow',
    searchSuggest: 'Character\tAlpha\nKeyword\tSnow',
  },
  {
    id: 2,
    domKey: 'k3',
    searchText: 'beta rain',
    searchSuggest: 'Character\tBeta\nKeyword\tRain',
  },
]

const searchEntriesMock = vi.hoisted(() => ({
  ensure: vi.fn(async () => [
    {
      id: 0,
      domKey: 'k1',
      searchText: 'alpha summer artist',
      searchSuggest: 'Character\tAlpha\nKeyword\tSummer',
    },
    {
      id: 1,
      domKey: 'k2',
      searchText: 'alpha snow',
      searchSuggest: 'Character\tAlpha\nKeyword\tSnow',
    },
    {
      id: 2,
      domKey: 'k3',
      searchText: 'beta rain',
      searchSuggest: 'Character\tBeta\nKeyword\tRain',
    },
  ]),
}))
const requestArchivedMock = vi.hoisted(() => vi.fn())
const archivedVisibleState = vi.hoisted(() => ({ value: false }))

vi.mock('@lib/analytics/track', () => ({
  trackRybbitEvent: vi.fn(),
}))

vi.mock('@features/home/commission/archivedCharactersState', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@features/home/commission/archivedCharactersState')>()
  return {
    ...actual,
    isArchivedCharactersVisible: () => archivedVisibleState.value,
    requestArchivedCharactersVisibility: (...args: Parameters<typeof actual.requestArchivedCharactersVisibility>) => {
      requestArchivedMock(...args)
    },
  }
})

vi.mock('@features/home/search/commissionSearchDeferred', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@features/home/search/commissionSearchDeferred')>()
  return {
    ...actual,
    buildPopularKeywordPoolFromEntries: () => [],
    buildSearchEntriesFromDom: () => [],
    ensureHomeSearchEntriesPromise: () => searchEntriesMock.ensure(),
    getCachedHomeSearchEntries: () => null,
  }
})

function mountControllerDom() {
  document.body.innerHTML = `
    <div id="commission-search" data-featured-keywords='["Summer","Rain"]' data-suggestion-alias-groups='[]'>
      <div id="search-popular-keywords">
        <button id="search-browse-trigger" type="button">Search &amp; Tags</button>
        <ul id="search-keyword-list"></ul>
      </div>
      <div id="search-active-bar" class="hidden">
        <button id="search-active-edit" type="button">
          <span id="search-active-query-text"></span>
          <span id="search-active-count"></span>
        </button>
        <button id="search-clear" type="button">Clear</button>
      </div>
      <span id="search-panel-count" class="hidden"></span>
      <input id="commission-search-input" role="combobox" aria-controls="search-suggestion-list" />
      <ul id="search-suggestion-list" role="listbox" class="hidden"></ul>
      <div id="search-live-region"></div>
    </div>
    <div id="--------Commissions--------">
      <div data-commission-view-panel="character" data-commission-view-active="true">
        <div data-commission-section-wrapper="true">
          <section data-character-section="true" id="alpha">
            <h2 id="title-alpha">Alpha</h2>
            <article id="c1" data-commission-entry="true" data-character-section-id="alpha" data-commission-search-key="k1" data-search-text="alpha summer artist" data-search-suggest="Character\tAlpha\nKeyword\tSummer"></article>
            <article id="c2" data-commission-entry="true" data-character-section-id="alpha" data-commission-search-key="k2" data-search-text="alpha snow" data-search-suggest="Character\tAlpha\nKeyword\tSnow"></article>
          </section>
        </div>
        <div data-archived-divider="true" class="hidden"></div>
        <div data-archived-sections-container="true" class="hidden">
          <section data-character-section="true" data-character-status="archived" id="beta">
            <h2 id="title-beta">Beta</h2>
            <article id="c3" data-commission-entry="true" data-character-section-id="beta" data-commission-search-key="k3" data-search-text="beta rain" data-search-suggest="Character\tBeta\nKeyword\tRain"></article>
          </section>
        </div>
        <div data-archived-sections-placeholder="true"></div>
      </div>
      <div data-commission-view-panel="timeline" data-commission-view-active="false">
        <div class="timeline-month-group">
          <article id="t1" data-commission-entry="true" data-commission-search-key="k1" data-search-text="alpha summer artist" data-search-suggest="Character\tAlpha\nKeyword\tSummer"></article>
        </div>
      </div>
    </div>
  `
  return document.getElementById('commission-search')!
}

async function flushSearchFrames() {
  await vi.advanceTimersByTimeAsync(500)
  await vi.advanceTimersByTimeAsync(500)
}

describe('commissionSearchController', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    archivedVisibleState.value = false
    requestArchivedMock.mockReset()
    searchEntriesMock.ensure.mockResolvedValue(fixtureExternalEntries)
    history.replaceState(null, '', '/')
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    })
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(cb, 16, 0) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
  })

  afterEach(() => {
    vi.useRealTimers()
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
    document.body.innerHTML = ''
  })

  it('filters visible entries, updates live region status, and syncs ?q= in address bar', async () => {
    const cleanup = initSearchController(mountControllerDom())!
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    const live = document.getElementById('search-live-region')!

    input.value = 'Summer'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    expect(document.getElementById('c1')?.classList.contains('hidden')).toBe(false)
    expect(document.getElementById('c2')?.classList.contains('hidden')).toBe(true)
    expect(live.textContent).toContain('1 of 2')
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Summer')
    cleanup()
  })

  it('renders ARIA suggestion options, navigates with ArrowDown/Enter, and supports load-archived command', async () => {
    const container = document.createElement('ul')
    const onSelect = vi.fn()
    const onLoadArchived = vi.fn()
    renderDropdown({
      container,
      suggestionViewModels: [
        {
          term: 'Summer',
          matchCountLabel: '1 match',
          sourcesLabel: 'keyword',
          relatedTerms: ['Sun'],
        },
      ],
      suggestionIsExclusion: false,
      suggestionOperator: 'and',
      sourcePrefix: 'in',
      shouldShowHiddenArchivedNotice: true,
      hiddenArchivedNoticeMessage: '1 archived match hidden.',
      visibleStatusMessage: 'Showing 0 of 2.',
      loadArchivedCharactersLabel: 'Load',
      onSelectSuggestion: onSelect,
      onLoadArchivedCharacters: onLoadArchived,
    })

    expect(getDropdownItemCount(container)).toBe(2)
    const archivedOption = container.querySelector<HTMLElement>(`[data-value="${LOAD_ARCHIVED_COMMAND_VALUE}"]`)!
    expect(archivedOption.getAttribute('role')).toBe('option')
    archivedOption.click()
    expect(onLoadArchived).toHaveBeenCalledOnce()

    const cleanup = initSearchController(mountControllerDom())!
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    input.focus()
    input.value = 'Sum'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    expect(input.getAttribute('aria-activedescendant')).toBe('search-suggestion-0')

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await flushSearchFrames()
    expect(input.value).toContain('Summer')
    cleanup()
  })

  it('clears query, URL parameter, and restored entries when Clear is clicked', async () => {
    history.replaceState(null, '', '/?q=Summer')
    const cleanup = initSearchController(mountControllerDom())!
    await flushSearchFrames()

    expect(document.getElementById('c2')?.classList.contains('hidden')).toBe(true)
    document.getElementById('search-clear')!.click()
    await flushSearchFrames()

    expect((document.getElementById('commission-search-input') as HTMLInputElement).value).toBe('')
    expect(window.location.search).toBe('')
    expect(document.getElementById('c2')?.classList.contains('hidden')).toBe(false)
    cleanup()
  })

  it('supports Tab completion in place, modifier-click multi-tag stacking, active chip highlight, and end-cursor active bar edit', async () => {
    const root = mountControllerDom()
    const popover = document.createElement('div')
    popover.id = 'search-browse-popover'
    const sections = document.createElement('div')
    sections.dataset.browseSections = 'true'
    sections.innerHTML = `
      <button type="button" data-browse-term="Alpha">Alpha</button>
      <button type="button" data-browse-term="Summer">Summer</button>
    `
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    const list = document.getElementById('search-suggestion-list')!
    const panelCount = document.getElementById('search-panel-count')!
    popover.appendChild(panelCount)
    popover.appendChild(input)
    popover.appendChild(list)
    popover.appendChild(sections)
    root.appendChild(popover)

    let popoverOpen = false
    Object.assign(popover, {
      showPopover: vi.fn(() => {
        popoverOpen = true
      }),
      hidePopover: vi.fn(() => {
        popoverOpen = false
      }),
      matches: vi.fn((selector: string) => selector === ':popover-open' && popoverOpen),
    })
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(min-width: 48rem)' })))

    const cleanup = initSearchController(root)!
    await flushSearchFrames()

    // Open panel and type "Sum", then press Tab -> completes "Summer " and keeps panel open.
    popover.showPopover()
    input.focus()
    input.value = 'Sum'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    const tabEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    input.dispatchEvent(tabEvent)
    expect(tabEvent.defaultPrevented).toBe(true)
    await flushSearchFrames()
    expect(input.value).toBe('Summer ')
    expect(popoverOpen).toBe(true)
    expect(popover.hasAttribute('data-closing')).toBe(false)
    expect(panelCount.classList.contains('hidden')).toBe(false)
    expect(panelCount.textContent).toBe('1 match')

    // Close panel, then click #search-active-edit -> reopens showing chip wall with Summer active and cursor at end.
    popover.hidePopover()
    document.getElementById('search-active-edit')!.click()
    await flushSearchFrames()
    expect(popoverOpen).toBe(true)
    expect(input.selectionStart).toBe(input.value.length)
    expect(input.selectionEnd).toBe(input.value.length)
    const summerChip = sections.querySelector<HTMLElement>('[data-browse-term="Summer"]')!
    const alphaChip = sections.querySelector<HTMLElement>('[data-browse-term="Alpha"]')!
    expect(summerChip.dataset.browseActive).toBe('true')
    expect(summerChip.getAttribute('aria-pressed')).toBe('true')
    expect(alphaChip.dataset.browseActive).toBeUndefined()

    // Shift+Click Alpha stacks AND term while keeping the panel open.
    alphaChip.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    await flushSearchFrames()
    expect(popoverOpen).toBe(true)
    expect(input.value).toBe('Summer Alpha ')
    expect(summerChip.dataset.browseActive).toBe('true')
    expect(alphaChip.dataset.browseActive).toBe('true')

    // Shift+Click Alpha again removes it while keeping panel open.
    alphaChip.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    await flushSearchFrames()
    expect(popoverOpen).toBe(true)
    expect(input.value).toBe('Summer ')

    // Normal click on sole active Summer chip clears it and closes the panel.
    summerChip.click()
    await vi.advanceTimersByTimeAsync(200)
    await flushSearchFrames()
    expect(input.value).toBe('')
    expect(popoverOpen).toBe(false)
    cleanup()
  })

  it('auto-expands archived only for complete archived-only queries and never scrolls on typed input', async () => {
    const scrollToSpy = window.scrollTo as ReturnType<typeof vi.fn>
    const cleanup = initSearchController(mountControllerDom())!
    const input = document.getElementById('commission-search-input') as HTMLInputElement

    // Partial archived-only query must NOT auto-expand archived or scroll the page
    input.value = 'Rai'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    expect(requestArchivedMock).not.toHaveBeenCalled()
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Rai')
    expect(scrollToSpy).not.toHaveBeenCalled()

    // Completing the exact archived-only query reveals archived, still without scrolling the page
    input.value = 'Rain'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    expect(requestArchivedMock).toHaveBeenCalledWith(window, 'visible')
    expect(scrollToSpy).not.toHaveBeenCalled()

    archivedVisibleState.value = true
    window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
      detail: { visibility: 'visible' },
    }))
    await flushSearchFrames()
    expect(scrollToSpy).not.toHaveBeenCalled()
    cleanup()
  })

  it('auto-jumps once when landing on a page with an initial ?q= URL parameter', async () => {
    const scrollToSpy = window.scrollTo as ReturnType<typeof vi.fn>
    history.replaceState(null, '', '/?q=Summer')
    const cleanup = initSearchController(mountControllerDom())!
    await flushSearchFrames()

    expect(scrollToSpy).toHaveBeenCalledTimes(1)
    cleanup()
  })

  it('preserves the query and recomputes when view mode switches to timeline', async () => {
    const cleanup = initSearchController(mountControllerDom())!
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    input.value = 'Summer'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    history.replaceState(null, '', '/?view=timeline&q=Summer')
    document.querySelector('[data-commission-view-panel="character"]')?.setAttribute('data-commission-view-active', 'false')
    document.querySelector('[data-commission-view-panel="timeline"]')?.setAttribute('data-commission-view-active', 'true')
    window.dispatchEvent(new Event(COMMISSION_VIEW_MODE_CHANGE_EVENT))
    await flushSearchFrames()

    expect(input.value).toBe('Summer')
    expect(document.getElementById('t1')?.classList.contains('hidden')).toBe(false)
    cleanup()
  })

  it('applies pendingKeyword passed from island hydration handoff immediately', async () => {
    const cleanup = initSearchController(mountControllerDom(), { pendingKeyword: 'Summer' })!
    await flushSearchFrames()

    expect((document.getElementById('commission-search-input') as HTMLInputElement).value).toBe('Summer ')
    expect(document.getElementById('c2')?.classList.contains('hidden')).toBe(true)
    cleanup()
  })

  it('detaches listeners, cancels pending frames, and ignores late index resolution after soft-nav cleanup', async () => {
    const root = mountControllerDom()
    const cleanup = initSearchController(root)!
    await flushSearchFrames()

    cleanup()
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    input.value = 'Summer'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()
    expect(window.location.search).toBe('')

    let resolvePendingIndex!: (value: typeof fixtureExternalEntries) => void
    searchEntriesMock.ensure.mockImplementationOnce(() => new Promise((resolve) => {
      resolvePendingIndex = resolve
    }))

    const raceCleanup = initSearchController(mountControllerDom())!
    const raceInput = document.getElementById('commission-search-input') as HTMLInputElement
    raceInput.value = 'Summer'
    raceInput.dispatchEvent(new Event('input', { bubbles: true }))

    raceCleanup()
    mountControllerDom()
    history.replaceState(null, '', '/')

    resolvePendingIndex(fixtureExternalEntries)
    await flushSearchFrames()
    expect(window.location.search).toBe('')
    expect(document.getElementById('c2')?.classList.contains('hidden')).toBe(false)
  })

  it('marks commissions container search-active while filtering and never calls scrollIntoView on suggestion updates', async () => {
    const cleanup = initSearchController(mountControllerDom())!
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    const commissions = document.getElementById('--------Commissions--------')!
    const scrollIntoViewSpy = HTMLElement.prototype.scrollIntoView as ReturnType<typeof vi.fn>

    await flushSearchFrames()
    expect(commissions.dataset.searchActive).toBeUndefined()

    input.focus()
    input.value = 'Sum'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    expect(commissions.dataset.searchActive).toBe('true')
    expect(scrollIntoViewSpy).not.toHaveBeenCalled()

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    expect(scrollIntoViewSpy).not.toHaveBeenCalled()

    input.value = ''
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    expect(commissions.dataset.searchActive).toBeUndefined()
    cleanup()
  })

  it('defers search updates during IME composition and searches once committed on compositionend', async () => {
    const cleanup = initSearchController(mountControllerDom())!
    const input = document.getElementById('commission-search-input') as HTMLInputElement

    input.focus()
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    input.value = 'Sum\'m'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    // Composing text must not filter results, sync ?q=, or open suggestions
    expect(document.getElementById('c2')?.classList.contains('hidden')).toBe(false)
    expect(window.location.search).toBe('')
    expect(input.getAttribute('aria-expanded')).toBe('false')

    // Confirming Enter while composing is passed through to the IME
    const composingEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    })
    input.dispatchEvent(composingEnter)
    expect(composingEnter.defaultPrevented).toBe(false)

    // IME commits the text on compositionend
    input.value = 'Sum'
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'Sum' }))
    await flushSearchFrames()

    expect(document.getElementById('c2')?.classList.contains('hidden')).toBe(true)
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Sum')
    expect(input.getAttribute('aria-expanded')).toBe('true')

    // A subsequent non-composing Enter selects the active suggestion cleanly
    const selectEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    })
    input.dispatchEvent(selectEnter)
    await flushSearchFrames()

    expect(selectEnter.defaultPrevented).toBe(true)
    expect(input.value).toBe('Summer ')
    cleanup()
  })

  it('ignores Safari post-compositionend Enter (keyCode 229 and same-turn keyCode 13) and composing Escape', async () => {
    const cleanup = initSearchController(mountControllerDom())!
    const input = document.getElementById('commission-search-input') as HTMLInputElement

    // Open suggestion dropdown with an existing query so an active option is already highlighted
    input.focus()
    input.value = 'Sum'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(input.getAttribute('aria-activedescendant')).toBe('search-suggestion-0')

    // Safari native IME: compositionend fires BEFORE keydown(Enter) with isComposing=false, keyCode=229
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    input.value = 'Sum a\'l'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.value = 'Sum al'
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'al' }))

    const safari229Enter = new KeyboardEvent('keydown', {
      key: 'Enter',
      keyCode: 229,
      isComposing: false,
      bubbles: true,
      cancelable: true,
    })
    input.dispatchEvent(safari229Enter)
    expect(safari229Enter.defaultPrevented).toBe(false)
    expect(input.value).toBe('Sum al')
    await flushSearchFrames()

    // Third-party IME on Safari: compositionend followed synchronously by Enter with keyCode=13
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    input.value = 'Sum al'
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'al' }))

    const sameTurnEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      keyCode: 13,
      isComposing: false,
      bubbles: true,
      cancelable: true,
    })
    input.dispatchEvent(sameTurnEnter)
    expect(sameTurnEnter.defaultPrevented).toBe(false)
    expect(input.value).toBe('Sum al')
    await flushSearchFrames()

    // Escape while composing cancels IME without dismissing the suggestion dropdown
    input.value = 'Sum'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()
    expect(input.getAttribute('aria-expanded')).toBe('true')

    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    const composingEscape = new KeyboardEvent('keydown', {
      key: 'Escape',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    })
    input.dispatchEvent(composingEscape)
    expect(composingEscape.defaultPrevented).toBe(false)
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }))
    await flushSearchFrames()
    expect(input.getAttribute('aria-expanded')).toBe('true')

    cleanup()
  })

  it('swaps idle discovery row with active filter bar and restores idle row on clear', async () => {
    const cleanup = initSearchController(mountControllerDom())!
    await flushSearchFrames()

    const popularRow = document.getElementById('search-popular-keywords')!
    const activeBar = document.getElementById('search-active-bar')!
    const activeQueryText = document.getElementById('search-active-query-text')!
    const activeCount = document.getElementById('search-active-count')!

    expect(popularRow.classList.contains('hidden')).toBe(false)
    expect(activeBar.classList.contains('hidden')).toBe(true)

    document.querySelector<HTMLElement>('[data-keyword="Summer"]')!.click()
    await flushSearchFrames()

    expect(popularRow.classList.contains('hidden')).toBe(true)
    expect(activeBar.classList.contains('hidden')).toBe(false)
    expect(activeQueryText.textContent).toBe('Summer')
    expect(activeCount.textContent).toBe('1 match')

    document.getElementById('search-clear')!.click()
    await flushSearchFrames()

    expect(popularRow.classList.contains('hidden')).toBe(false)
    expect(activeBar.classList.contains('hidden')).toBe(true)
    expect(activeQueryText.textContent).toBe('')
    cleanup()
  })

  it('keeps the browse chip wall visible when reopened with an active filter until the user types', async () => {
    const root = mountControllerDom()
    const popover = document.createElement('div')
    popover.id = 'search-browse-popover'
    popover.innerHTML = `
      <div data-browse-sections="true">
        <button type="button" data-browse-term="Rain">Rain</button>
      </div>
    `
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    const list = document.getElementById('search-suggestion-list')!
    popover.prepend(list)
    popover.prepend(input)
    root.appendChild(popover)

    let popoverOpen = false
    Object.assign(popover, {
      showPopover: vi.fn(() => {
        popoverOpen = true
        popover.dispatchEvent(new Event('toggle'))
      }),
      hidePopover: vi.fn(() => {
        popoverOpen = false
        popover.dispatchEvent(new Event('toggle'))
      }),
      matches: vi.fn((selector: string) => selector === ':popover-open' && popoverOpen),
    })

    const cleanup = initSearchController(root)!
    await flushSearchFrames()

    // Click a featured chip first so a query is active.
    document.querySelector<HTMLElement>('[data-keyword="Summer"]')!.click()
    await flushSearchFrames()

    const sections = popover.querySelector<HTMLElement>('[data-browse-sections="true"]')!
    // Opening the panel with an active query keeps the chip wall immediately clickable.
    popoverOpen = true
    expect(sections.classList.contains('hidden')).toBe(false)
    expect(list.classList.contains('hidden')).toBe(true)

    // Typing inside the panel switches from chip wall to live suggestions.
    input.value = 'Sum'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    expect(sections.classList.contains('hidden')).toBe(true)
    expect(list.classList.contains('hidden')).toBe(false)

    // Submitting a non-matching custom query with Enter closes the panel cleanly.
    input.value = 'nomatch'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(popover.hasAttribute('data-closing')).toBe(true)
    await vi.advanceTimersByTimeAsync(200)
    expect(popoverOpen).toBe(false)

    cleanup()
  })

  it('freezes popover inner DOM while closing so the chip wall never flashes mid-fade', async () => {
    const root = mountControllerDom()
    const popover = document.createElement('div')
    popover.id = 'search-browse-popover'
    popover.innerHTML = `<div data-browse-sections="true"><button type="button" data-browse-term="Rain">Rain</button></div>`
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    const list = document.getElementById('search-suggestion-list')!
    popover.prepend(list)
    popover.prepend(input)
    root.appendChild(popover)

    let popoverOpen = true
    Object.assign(popover, {
      showPopover: vi.fn(() => {
        popoverOpen = true
      }),
      hidePopover: vi.fn(() => {
        popoverOpen = false
      }),
      matches: vi.fn((selector: string) => selector === ':popover-open' && popoverOpen),
    })

    const cleanup = initSearchController(root)!
    const sections = popover.querySelector<HTMLElement>('[data-browse-sections="true"]')!

    input.focus()
    input.value = 'Sum'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()
    expect(sections.classList.contains('hidden')).toBe(true)
    expect(list.classList.contains('hidden')).toBe(false)

    // Clicking a suggestion starts data-closing and MUST keep sections hidden while fading out.
    list.querySelector<HTMLElement>('[role="option"]')!.click()
    await vi.advanceTimersByTimeAsync(50)
    expect(popover.hasAttribute('data-closing')).toBe(true)
    expect(sections.classList.contains('hidden')).toBe(true)
    expect(list.classList.contains('hidden')).toBe(false)

    // After exit finishes, reopening via native beforetoggle restores the fresh chip wall before paint.
    await vi.advanceTimersByTimeAsync(200)
    expect(popoverOpen).toBe(false)
    const beforeOpen = new Event('beforetoggle')
    Object.defineProperty(beforeOpen, 'newState', { value: 'open' })
    popover.dispatchEvent(beforeOpen)
    expect(sections.classList.contains('hidden')).toBe(false)
    expect(list.classList.contains('hidden')).toBe(true)

    cleanup()
  })

  it('scrolls [data-search-panel-body] to keep keyboard-selected suggestions visible and syncs aria-selected', async () => {
    const root = mountControllerDom()
    const popover = document.createElement('div')
    popover.id = 'search-browse-popover'
    const panelBody = document.createElement('div')
    panelBody.dataset.searchPanelBody = 'true'
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    const list = document.getElementById('search-suggestion-list')!
    panelBody.appendChild(list)
    popover.appendChild(input)
    popover.appendChild(panelBody)
    root.appendChild(popover)

    Object.defineProperty(panelBody, 'scrollHeight', { configurable: true, value: 300 })
    Object.defineProperty(panelBody, 'clientHeight', { configurable: true, value: 100 })
    panelBody.scrollTop = 0
    vi.spyOn(panelBody, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 100,
      left: 0,
      right: 300,
      width: 300,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })

    const cleanup = initSearchController(root)!
    input.focus()
    input.value = 's'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    const options = list.querySelectorAll<HTMLElement>('[role="option"]')
    expect(options.length).toBeGreaterThanOrEqual(2)
    expect(options[0].getAttribute('aria-selected')).toBe('true')
    expect(options[1].getAttribute('aria-selected')).toBe('false')

    vi.spyOn(options[1], 'getBoundingClientRect').mockReturnValue({
      top: 120,
      bottom: 160,
      left: 0,
      right: 300,
      width: 300,
      height: 40,
      x: 0,
      y: 120,
      toJSON: () => ({}),
    })

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    expect(options[0].getAttribute('aria-selected')).toBe('false')
    expect(options[1].getAttribute('aria-selected')).toBe('true')
    expect(panelBody.scrollTop).toBe(60)

    cleanup()
  })

  it('does not select-all already typed text during lazy-load pendingOpen handoff', async () => {
    const root = mountControllerDom()
    const popover = document.createElement('div')
    popover.id = 'search-browse-popover'
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    popover.appendChild(input)
    root.appendChild(popover)

    Object.assign(popover, {
      showPopover: vi.fn(),
      hidePopover: vi.fn(),
      matches: vi.fn((selector: string) => selector === ':popover-open'),
    })
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(min-width: 48rem)' })))

    input.value = 'Sum'
    input.focus()
    const selectSpy = vi.spyOn(input, 'select')

    const cleanup = initSearchController(root, {
      pendingOpen: { toggle: false },
    })!
    await flushSearchFrames()

    // A delayed native `toggle` event arriving after controller handoff must also skip select-all.
    const delayedToggle = new Event('toggle')
    Object.defineProperty(delayedToggle, 'newState', { value: 'open' })
    popover.dispatchEvent(delayedToggle)
    await flushSearchFrames()

    expect(selectSpy).not.toHaveBeenCalled()
    expect(input.value).toBe('Sum')
    cleanup()
  })
})
