// @vitest-environment jsdom
import {
  ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT,
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { COMMISSION_VIEW_MODE_CHANGE_EVENT } from '@features/home/events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOAD_ARCHIVED_COMMAND_VALUE } from './commissionSearchConstants'
import { initSearchController } from './commissionSearchController'
import { resetHomeSearchEntriesCache } from './commissionSearchDeferred'

const PUBLIC_ID_1 = '00000000-0000-4000-8000-000000000001'
const PUBLIC_ID_2 = '00000000-0000-4000-8000-000000000002'
const PUBLIC_ID_3 = '00000000-0000-4000-8000-000000000003'

const fixtureEntriesPayload = [
  {
    publicId: PUBLIC_ID_1,
    domKey: 'k1',
    searchText: 'alpha summer artist',
    searchSuggest: 'Character\tAlpha\nKeyword\tSummer',
  },
  {
    publicId: PUBLIC_ID_2,
    domKey: 'k2',
    searchText: 'alpha snow',
    searchSuggest: 'Character\tAlpha\nKeyword\tSnow',
  },
  {
    publicId: PUBLIC_ID_3,
    domKey: 'k3',
    searchText: 'beta rain',
    searchSuggest: 'Character\tBeta\nKeyword\tRain',
  },
]

function makeEntriesResponse(entries = fixtureEntriesPayload) {
  return {
    ok: true,
    status: 200,
    json: async () => entries,
  }
}

vi.mock('@lib/analytics/track', () => ({
  trackRybbitEvent: vi.fn(),
}))

function mountControllerDom({
  withPopoverApi = false,
  initialOpen = false,
  dispatchToggle = false,
}: {
  withPopoverApi?: boolean
  initialOpen?: boolean
  dispatchToggle?: boolean
} = {}) {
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
      <div id="search-browse-popover">
        <span id="search-panel-count" class="hidden"></span>
        <input id="commission-search-input" role="combobox" aria-controls="search-suggestion-list" />
        <div data-search-panel-body="true">
          <ul id="search-suggestion-list" role="listbox" class="hidden"></ul>
          <div data-browse-sections="true">
            <button type="button" data-browse-term="Alpha">Alpha</button>
            <button type="button" data-browse-term="Summer">Summer</button>
            <button type="button" data-browse-term="Rain">Rain</button>
          </div>
        </div>
      </div>
      <div id="search-live-region"></div>
    </div>
    <div id="--------Commissions--------" data-search-index-version="v1">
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
      <div data-commission-view-panel="timeline" data-commission-view-active="false">
        <div class="timeline-month-group">
          <article id="t1" data-commission-entry="true" data-commission-search-key="k1"></article>
        </div>
      </div>
    </div>
  `
  const root = document.getElementById('commission-search')!
  const popover = document.getElementById('search-browse-popover')!
  const input = document.getElementById('commission-search-input') as HTMLInputElement
  const list = document.getElementById('search-suggestion-list')!
  const sections = popover.querySelector<HTMLElement>('[data-browse-sections="true"]')!
  const panelBody = popover.querySelector<HTMLElement>('[data-search-panel-body="true"]')!
  const panelCount = document.getElementById('search-panel-count')!

  let popoverOpen = initialOpen
  if (withPopoverApi) {
    Object.assign(popover, {
      showPopover: vi.fn(() => {
        popoverOpen = true
        if (dispatchToggle)
          popover.dispatchEvent(new Event('toggle'))
      }),
      hidePopover: vi.fn(() => {
        popoverOpen = false
        if (dispatchToggle)
          popover.dispatchEvent(new Event('toggle'))
      }),
      matches: vi.fn((selector: string) => selector === ':popover-open' && popoverOpen),
    })
  }

  return {
    root,
    popover,
    input,
    list,
    sections,
    panelBody,
    panelCount,
    isPopoverOpen: () => popoverOpen,
    setPopoverOpen: (next: boolean) => {
      popoverOpen = next
    },
  }
}

async function flushSearchFrames() {
  await vi.advanceTimersByTimeAsync(500)
  await vi.advanceTimersByTimeAsync(500)
}

describe('commissionSearchController', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  let showArchivedSpy: ReturnType<typeof vi.fn<EventListener>>

  beforeEach(() => {
    vi.useFakeTimers()
    resetHomeSearchEntriesCache()
    fetchMock = vi.fn(async () => makeEntriesResponse())
    vi.stubGlobal('fetch', fetchMock)
    showArchivedSpy = vi.fn<EventListener>()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showArchivedSpy)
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
    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showArchivedSpy)
    vi.useRealTimers()
    resetHomeSearchEntriesCache()
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
    document.body.innerHTML = ''
  })

  it('filters visible entries, swaps idle/active bars, syncs ?q=, and restores entries on Clear', async () => {
    const { root, input } = mountControllerDom()
    const cleanup = initSearchController(root)!
    const live = document.getElementById('search-live-region')!
    const popularRow = document.getElementById('search-popular-keywords')!
    const activeBar = document.getElementById('search-active-bar')!
    const activeQueryText = document.getElementById('search-active-query-text')!
    const activeCount = document.getElementById('search-active-count')!

    await flushSearchFrames()
    expect(popularRow.classList.contains('hidden')).toBe(false)
    expect(activeBar.classList.contains('hidden')).toBe(true)

    input.value = 'Summer'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    expect(document.getElementById('c1')?.classList.contains('hidden')).toBe(false)
    expect(document.getElementById('c2')?.classList.contains('hidden')).toBe(true)
    expect(live.textContent).toContain('1 of 2')
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Summer')
    expect(popularRow.classList.contains('hidden')).toBe(true)
    expect(activeBar.classList.contains('hidden')).toBe(false)
    expect(activeQueryText.textContent).toBe('Summer')
    expect(activeCount.textContent).toBe('1 match')

    document.getElementById('search-clear')!.click()
    await flushSearchFrames()

    expect(input.value).toBe('')
    expect(window.location.search).toBe('')
    expect(document.getElementById('c2')?.classList.contains('hidden')).toBe(false)
    expect(popularRow.classList.contains('hidden')).toBe(false)
    expect(activeBar.classList.contains('hidden')).toBe(true)
    expect(activeQueryText.textContent).toBe('')
    cleanup()
  })

  it('renders ARIA suggestion options, navigates with ArrowDown/Enter, and triggers load-archived command', async () => {
    const { root, input, list } = mountControllerDom()
    const cleanup = initSearchController(root)!
    input.focus()

    // Partial archived-only match renders the load-archived option in the listbox.
    input.value = 'Rai'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    const archivedOption = list.querySelector<HTMLElement>(`[data-value="${LOAD_ARCHIVED_COMMAND_VALUE}"]`)!
    expect(archivedOption.getAttribute('role')).toBe('option')
    archivedOption.click()
    expect(showArchivedSpy).toHaveBeenCalledOnce()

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

  it('supports Tab completion in place, modifier-click multi-tag stacking, active chip highlight, and end-cursor active bar edit', async () => {
    const { root, popover, input, sections, panelCount, isPopoverOpen } = mountControllerDom({ withPopoverApi: true })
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
    expect(isPopoverOpen()).toBe(true)
    expect(popover.hasAttribute('data-closing')).toBe(false)
    expect(panelCount.classList.contains('hidden')).toBe(false)
    expect(panelCount.textContent).toBe('1 match')

    // Close panel, then click #search-active-edit -> reopens showing chip wall with Summer active and cursor at end.
    popover.hidePopover()
    document.getElementById('search-active-edit')!.click()
    await flushSearchFrames()
    expect(isPopoverOpen()).toBe(true)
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
    expect(isPopoverOpen()).toBe(true)
    expect(input.value).toBe('Summer Alpha ')
    expect(summerChip.dataset.browseActive).toBe('true')
    expect(alphaChip.dataset.browseActive).toBe('true')

    // Shift+Click Alpha again removes it while keeping panel open.
    alphaChip.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    await flushSearchFrames()
    expect(isPopoverOpen()).toBe(true)
    expect(input.value).toBe('Summer ')

    // Normal click on sole active Summer chip clears it and closes the panel.
    summerChip.click()
    await vi.advanceTimersByTimeAsync(200)
    await flushSearchFrames()
    expect(input.value).toBe('')
    expect(isPopoverOpen()).toBe(false)
    cleanup()
  })

  it('auto-expands archived only for complete archived-only queries and never scrolls on typed input', async () => {
    const scrollToSpy = window.scrollTo as ReturnType<typeof vi.fn>
    const { root, input } = mountControllerDom()
    const cleanup = initSearchController(root)!

    // Partial archived-only query must NOT auto-expand archived or scroll the page
    input.value = 'Rai'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    expect(showArchivedSpy).not.toHaveBeenCalled()
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Rai')
    expect(scrollToSpy).not.toHaveBeenCalled()

    // Completing the exact archived-only query reveals archived, still without scrolling the page
    input.value = 'Rain'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    expect(showArchivedSpy).toHaveBeenCalledOnce()
    expect(scrollToSpy).not.toHaveBeenCalled()

    document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!.dataset.archivedVisibility = 'visible'
    window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
      detail: { visibility: 'visible' },
    }))
    await flushSearchFrames()
    expect(scrollToSpy).not.toHaveBeenCalled()
    cleanup()
  })

  it('auto-jumps once on initial ?q= load and preserves query across timeline switch', async () => {
    const scrollToSpy = window.scrollTo as ReturnType<typeof vi.fn>
    history.replaceState(null, '', '/?q=Summer')
    const { root, input } = mountControllerDom()
    const cleanup = initSearchController(root)!
    await flushSearchFrames()

    expect(scrollToSpy).toHaveBeenCalledTimes(1)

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
    const { root, input } = mountControllerDom()
    const cleanup = initSearchController(root, { pendingKeyword: 'Summer' })!
    await flushSearchFrames()

    expect(input.value).toBe('Summer ')
    expect(document.getElementById('c2')?.classList.contains('hidden')).toBe(true)
    cleanup()
  })

  it('detaches listeners, cancels pending frames, and ignores late index resolution after soft-nav cleanup', async () => {
    const { root, input } = mountControllerDom()
    const cleanup = initSearchController(root)!
    await flushSearchFrames()

    cleanup()
    input.value = 'Summer'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()
    expect(window.location.search).toBe('')

    resetHomeSearchEntriesCache()
    let resolvePendingIndex!: (value: ReturnType<typeof makeEntriesResponse>) => void
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => {
      resolvePendingIndex = resolve
    }))

    const raceDom = mountControllerDom()
    const raceCleanup = initSearchController(raceDom.root)!
    raceDom.input.value = 'Summer'
    raceDom.input.dispatchEvent(new Event('input', { bubbles: true }))

    raceCleanup()
    mountControllerDom()
    history.replaceState(null, '', '/')

    resolvePendingIndex(makeEntriesResponse())
    await flushSearchFrames()
    expect(window.location.search).toBe('')
    expect(document.getElementById('c2')?.classList.contains('hidden')).toBe(false)
  })

  it('marks commissions container search-active while filtering and never calls scrollIntoView on suggestion updates', async () => {
    const { root, input } = mountControllerDom()
    const cleanup = initSearchController(root)!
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

  it('defers search updates during IME composition and ignores Safari post-compositionend Enter/Escape', async () => {
    const { root, input } = mountControllerDom()
    const cleanup = initSearchController(root)!

    input.focus()
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    input.value = 'Sum\'m'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()

    expect(document.getElementById('c2')?.classList.contains('hidden')).toBe(false)
    expect(window.location.search).toBe('')
    expect(input.getAttribute('aria-expanded')).toBe('false')

    const composingEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    })
    input.dispatchEvent(composingEnter)
    expect(composingEnter.defaultPrevented).toBe(false)

    // IME commits text on compositionend
    input.value = 'Sum'
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'Sum' }))
    await flushSearchFrames()

    expect(document.getElementById('c2')?.classList.contains('hidden')).toBe(true)
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Sum')
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(input.getAttribute('aria-activedescendant')).toBe('search-suggestion-0')

    // Safari native IME: compositionend before keydown(Enter) with keyCode=229
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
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

    // Third-party IME: same-turn keyCode=13 right after compositionend
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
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
    await flushSearchFrames()

    // Composing Escape cancels IME without dismissing suggestions
    input.value = 'Sum'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()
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

    // Non-composing Enter selects the active suggestion cleanly
    const selectEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    input.dispatchEvent(selectEnter)
    await flushSearchFrames()
    expect(selectEnter.defaultPrevented).toBe(true)
    expect(input.value).toBe('Summer ')
    cleanup()
  })

  it('keeps the browse chip wall visible when reopened with an active filter until typing, and closes cleanly on custom Enter', async () => {
    const { root, popover, input, list, sections, isPopoverOpen, setPopoverOpen } = mountControllerDom({
      withPopoverApi: true,
      dispatchToggle: true,
    })

    const cleanup = initSearchController(root)!
    await flushSearchFrames()

    document.querySelector<HTMLElement>('[data-keyword="Summer"]')!.click()
    await flushSearchFrames()

    setPopoverOpen(true)
    expect(sections.classList.contains('hidden')).toBe(false)
    expect(list.classList.contains('hidden')).toBe(true)

    input.value = 'Sum'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()
    expect(sections.classList.contains('hidden')).toBe(true)
    expect(list.classList.contains('hidden')).toBe(false)

    input.value = 'nomatch'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(popover.hasAttribute('data-closing')).toBe(true)
    await vi.advanceTimersByTimeAsync(200)
    expect(isPopoverOpen()).toBe(false)
    cleanup()
  })

  it('freezes popover inner DOM while closing so the chip wall never flashes mid-fade', async () => {
    const { root, popover, input, list, sections, isPopoverOpen } = mountControllerDom({
      withPopoverApi: true,
      initialOpen: true,
    })
    const cleanup = initSearchController(root)!

    input.focus()
    input.value = 'Sum'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushSearchFrames()
    expect(sections.classList.contains('hidden')).toBe(true)
    expect(list.classList.contains('hidden')).toBe(false)

    list.querySelector<HTMLElement>('[role="option"]')!.click()
    await vi.advanceTimersByTimeAsync(50)
    expect(popover.hasAttribute('data-closing')).toBe(true)
    expect(sections.classList.contains('hidden')).toBe(true)
    expect(list.classList.contains('hidden')).toBe(false)

    await vi.advanceTimersByTimeAsync(200)
    expect(isPopoverOpen()).toBe(false)
    const beforeOpen = new Event('beforetoggle')
    Object.defineProperty(beforeOpen, 'newState', { value: 'open' })
    popover.dispatchEvent(beforeOpen)
    expect(sections.classList.contains('hidden')).toBe(false)
    expect(list.classList.contains('hidden')).toBe(true)
    cleanup()
  })

  it('scrolls [data-search-panel-body] to keep keyboard-selected suggestions visible and syncs aria-selected', async () => {
    const { root, input, list, panelBody } = mountControllerDom()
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
    const { root, popover, input } = mountControllerDom({ withPopoverApi: true, initialOpen: true })
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(min-width: 48rem)' })))

    input.value = 'Sum'
    input.focus()
    const selectSpy = vi.spyOn(input, 'select')

    const cleanup = initSearchController(root, {
      pendingOpen: { toggle: false },
    })!
    await flushSearchFrames()

    const delayedToggle = new Event('toggle')
    Object.defineProperty(delayedToggle, 'newState', { value: 'open' })
    popover.dispatchEvent(delayedToggle)
    await flushSearchFrames()

    expect(selectSpy).not.toHaveBeenCalled()
    expect(input.value).toBe('Sum')
    cleanup()
  })
})
