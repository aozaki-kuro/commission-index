// @vitest-environment jsdom
import {
  ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT,
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { getHomeLocaleMessages } from '@features/home/i18n/homeLocale'
import { COMMISSION_LIST_RETRY_EVENT } from '@features/home/listing/listingContracts'
import {
  getHomeUiState,
  homeUiStore,
  setListHydrationStatus,
} from '@features/home/store/homeUiStore'
import { createDomHarness, createFakeAnimation, installJsdomDialogPolyfill } from '@features/home/testUtils'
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
    sectionId: 'alpha',
    status: 'active',
    yearKey: '2026',
    searchText: 'alpha summer artist',
    searchSuggest: 'Character\tAlpha\nKeyword\tSummer\nCreator\tArtist',
  },
  {
    publicId: PUBLIC_ID_2,
    sectionId: 'alpha',
    status: 'active',
    yearKey: '2025',
    searchText: 'alpha snow',
    searchSuggest: 'Character\tAlpha\nKeyword\tSnow',
  },
  {
    publicId: PUBLIC_ID_3,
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

function setNativeInput(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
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
    {
      id: 1,
      sectionId: 'alpha',
      name: 'Alpha',
      nameJa: 'アルファ',
      nameZhTw: '阿爾法',
      count: 2,
    },
    {
      id: 2,
      sectionId: 'beta',
      name: 'Beta',
      nameJa: 'ベータ',
      nameZhTw: null,
      count: 1,
    },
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
    document.body.innerHTML = `
      <div id="--------Commissions--------" data-search-index-version="v1">
        <div data-commission-view-panel="character" data-commission-view-active="true" data-archived-visibility="hidden">
          <section id="alpha"></section>
          <details class="archived-sec" id="archived-sec"><summary>Archived</summary>
            <div data-archived-sections-container="true" class="hidden"><section id="beta"></section></div>
          </details>
        </div>
      </div>
    `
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

  it('renders native <dialog closedby="any"> with Artists -> Tags -> Characters -> Syntax order and zero middle dots or h1', () => {
    const html = renderToStaticMarkup(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    expect(html).toContain('<dialog')
    expect(html).toContain('id="find-dialog"')
    expect(html).toContain('closedby="any"')
    expect(html).toContain('<h2 id="find-title">Find</h2>')
    expect(html).not.toContain('<h1')
    expect(html).not.toContain('id="s-featured"')
    expect(html).not.toMatch(/[·･・⌄]/)
    expect(html.indexOf('id="s-artists"')).toBeLessThan(html.indexOf('id="s-tags"'))
    expect(html.indexOf('id="s-tags"')).toBeLessThan(html.indexOf('id="s-chars-details"'))
    expect(html.indexOf('id="s-chars-details"')).toBeLessThan(html.indexOf('id="s-syntax"'))
  })

  it('focuses search input on Find / Cmd+K toggle, filters via tags, clears, and reveals hidden archived matches', async () => {
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    const dialog = document.getElementById('find-dialog') as HTMLDialogElement
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    const filterBand = document.getElementById('commission-search')!

    // Cmd+K opens & toggles closed.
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
    expect(getHomeUiState().searchOpen).toBe(true)

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'k',
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }))
    })
    expect(dialog.open).toBe(false)

    // Pick tag -> closes dialog, activates filter-band, updates store projection.
    await act(async () => {
      openCommissionSearchPanel({ focusInput: true })
    })
    await act(async () => {
      document.querySelector<HTMLButtonElement>('#s-tags button[data-q="Summer"]')!.click()
    })
    await vi.waitFor(() => expect(getHomeUiState().hasActiveSearch).toBe(true))
    expect(dialog.open).toBe(false)
    expect(filterBand.dataset.active).toBe('true')
    expect(getHomeUiState().matchedPublicIds?.has(PUBLIC_ID_1)).toBe(true)

    await act(async () => {
      document.getElementById('clear-q-btn')!.click()
    })
    expect(getHomeUiState().hasActiveSearch).toBe(false)
    expect(filterBand.dataset.active).toBe('false')

    // Archived match exposes reveal button.
    const showSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    await act(async () => {
      openCommissionSearchPanel({ focusInput: true })
    })
    await act(async () => {
      setNativeInput(input, 'alpha | beta')
    })
    await act(async () => {
      document.getElementById('find-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await vi.waitFor(() => expect(document.getElementById('reveal-arch-btn')).not.toBeNull())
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
    expect(document.getElementById('commission-search')!.dataset.active).toBe('true')

    await act(async () => {
      openCommissionSearchPanel({ focusInput: true })
    })
    document.querySelector<HTMLButtonElement>('[data-search-list-hydration-retry="true"]')!.click()
    expect(retrySpy).toHaveBeenCalledOnce()
    window.removeEventListener(COMMISSION_LIST_RETRY_EVENT, retrySpy)
  })

  it('defers IME composition, preserves draft on hash-only popstate, completes via Tab, and restores opener focus', async () => {
    const cornerFind = document.createElement('button')
    cornerFind.id = 'corner-find'
    document.body.appendChild(cornerFind)
    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)

    const dialog = document.getElementById('find-dialog') as HTMLDialogElement
    const input = document.getElementById('commission-search-input') as HTMLInputElement

    // TriggerEl focus restoration.
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    await act(async () => {
      openCommissionSearchPanel({ focusInput: true, triggerEl: cornerFind })
    })
    await act(async () => {
      document.getElementById('close-find-btn')!.click()
    })
    expect(document.activeElement).toBe(cornerFind)

    // IME composition stays local until compositionend; same-tick submit does not close dialog (Safari IME guard).
    await act(async () => {
      openCommissionSearchPanel({ focusInput: true, triggerEl: cornerFind })
    })
    await act(async () => {
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      setNativeInput(input, 'にほ')
    })
    expect(getHomeUiState().searchQuery).toBe('')

    await act(async () => {
      setNativeInput(input, 'Alpha')
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
      document.getElementById('find-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(getHomeUiState().searchQuery).toBe('Alpha')
    expect(dialog.open).toBe(true)

    // Hash-only popstate preserves draft.
    window.history.replaceState(null, '', '/#alpha')
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(input.value).toBe('Alpha')

    // Shift-click stacks terms & keeps Find open; Tab completes suggestion in place; Clear restores cornerFind focus.
    await act(async () => {
      setNativeInput(input, '')
    })
    const summerBtn = document.querySelector<HTMLButtonElement>('#s-tags button[data-q="Summer"]')!
    await act(async () => {
      summerBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    })
    expect(dialog.open).toBe(true)
    expect(summerBtn.getAttribute('aria-pressed')).toBe('true')

    await act(async () => {
      setNativeInput(input, 'sum')
      await Promise.resolve()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(document.querySelector('#search-suggestion-list [data-suggestion-term]')).not.toBeNull())
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
    })
    expect(dialog.open).toBe(true)
    expect(input.value).toBe('Summer ')

    await act(async () => {
      await new Promise(resolve => window.setTimeout(resolve, 10))
      document.getElementById('find-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(dialog.open).toBe(false)

    const clearBtn = document.getElementById('clear-q-btn')!
    clearBtn.focus()
    await act(async () => {
      clearBtn.click()
    })
    expect(getHomeUiState().searchQuery).toBe('')
    expect(document.activeElement).toBe(cornerFind)
  })

  it('tracks wrapped filter-band height via ResizeObserver so clearing a long query uses the updated exit offset', async () => {
    let resizeCallback: ResizeObserverCallback | null = null
    const disconnectSpy = vi.fn()
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb
      }

      observe() {}
      unobserve() {}
      disconnect() {
        disconnectSpy()
      }
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver)

    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    const filterBand = document.getElementById('commission-search')!
    const exitAnim = createFakeAnimation()
    filterBand.getAnimations = vi.fn(() => [exitAnim.anim])

    let currentHeight = 44
    vi.spyOn(filterBand, 'getBoundingClientRect').mockImplementation(() => ({
      top: 0,
      bottom: currentHeight,
      left: 0,
      right: 320,
      width: 320,
      height: currentHeight,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }))

    await act(async () => {
      openCommissionSearchPanel({ focusInput: true })
    })
    const input = document.getElementById('commission-search-input') as HTMLInputElement
    await act(async () => {
      setNativeInput(input, 'Summer')
      document.getElementById('find-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await vi.waitFor(() => expect(filterBand.dataset.active).toBe('true'))
    expect(resizeCallback).not.toBeNull()

    // Narrow-screen query wraps to a second line (44px -> 92px) while filter band stays visible.
    currentHeight = 92
    resizeCallback!([], {} as ResizeObserver)

    await act(async () => {
      document.getElementById('clear-q-btn')!.click()
    })
    expect(filterBand.style.getPropertyValue('--filter-band-exit-offset')).toBe('-92px')
    expect(disconnectSpy).toHaveBeenCalled()

    await act(async () => {
      exitAnim.finish()
      await Promise.resolve()
    })
    expect(filterBand.style.getPropertyValue('--filter-band-exit-offset')).toBe('')
  })

  it('renders strictly monolingual #s-chars and dropdown suggestions with silent cross-language recall', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        entries: [
          {
            publicId: PUBLIC_ID_1,
            sectionId: 'alpha',
            characterId: 1,
            status: 'active',
            yearKey: '2026',
            searchText: 'alpha アルファ 阿爾法 summer artist',
            searchSuggest: 'Keyword\tSummer\nCreator\tArtist',
          },
          {
            publicId: PUBLIC_ID_2,
            sectionId: 'alpha',
            characterId: 1,
            status: 'active',
            yearKey: '2025',
            searchText: 'alpha アルファ 阿爾法 snow',
            searchSuggest: 'Keyword\tSnow',
          },
          {
            publicId: PUBLIC_ID_3,
            sectionId: 'beta',
            characterId: 2,
            status: 'archived',
            yearKey: '2024',
            searchText: 'beta ベータ rain',
            searchSuggest: 'Keyword\tRain',
          },
        ],
        characters: [
          {
            id: 1,
            sectionId: 'alpha',
            name: 'Alpha',
            nameJa: 'アルファ',
            nameZhTw: '阿爾法',
            searchAliases: ['アル'],
          },
          {
            id: 2,
            sectionId: 'beta',
            name: 'Beta',
            nameJa: 'ベータ',
            nameZhTw: null,
            searchAliases: [],
          },
        ],
      }),
    })))

    await dom.render(<SearchSpotlightIsland {...DEFAULT_PROPS} />)
    const input = document.getElementById('commission-search-input') as HTMLInputElement

    // Collapsed #s-chars shows strictly English names on /en/.
    const charButtonsEn = Array.from(document.querySelectorAll('#s-chars button')).map(b => b.getAttribute('data-q'))
    expect(charButtonsEn).toEqual(['Alpha', 'Beta'])

    // Typing hiragana `あるふぁ` on English page filters live and suggests ONLY `Alpha` with zero parentheses.
    await act(async () => {
      openCommissionSearchPanel({ focusInput: true })
    })
    await act(async () => {
      setNativeInput(input, 'あるふぁ')
      await Promise.resolve()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(document.querySelector('#search-suggestion-list [data-suggestion-term]')).not.toBeNull())
    const suggestionButtons = Array.from(document.querySelectorAll('#search-suggestion-list [data-suggestion-term]'))
    expect(suggestionButtons.map(b => b.getAttribute('data-suggestion-term'))).toEqual(['Alpha'])
    expect(suggestionButtons[0]?.textContent).not.toContain('(')
    expect(suggestionButtons[0]?.textContent).not.toContain('アルファ')

    // In-place locale switch to zh-tw updates #s-chars monolingually (Beta falls back to English with lang="en", never ja).
    await act(async () => {
      homeUiStore.setLocale('zh-tw', getHomeLocaleMessages('zh-tw'))
    })
    const charButtonsZh = Array.from(document.querySelectorAll('#s-chars button'))
    expect(charButtonsZh.map(b => b.getAttribute('data-q'))).toEqual(['阿爾法', 'Beta'])
    expect(charButtonsZh[0]?.querySelector('span')?.hasAttribute('lang')).toBe(false)
    expect(charButtonsZh[1]?.querySelector('span')?.getAttribute('lang')).toBe('en')
  })

  it('aggregates duplicate localized character names in #s-chars so counts match clicked results', () => {
    const html = renderToStaticMarkup(
      <SearchSpotlightIsland
        locale="ja"
        suggestionAliasGroups={[]}
        artistIndexItems={[]}
        tagIndexItems={[]}
        characterIndexItems={[
          {
            id: 1,
            sectionId: 'alice-a',
            name: 'Alice A',
            nameJa: 'アリス',
            nameZhTw: null,
            count: 2,
          },
          {
            id: 2,
            sectionId: 'alice-b',
            name: 'Alice B',
            nameJa: 'アリス',
            nameZhTw: null,
            count: 3,
          },
        ]}
      />,
    )
    const host = document.createElement('div')
    host.innerHTML = html
    const buttons = Array.from(host.querySelectorAll('#s-chars button'))
    expect(buttons).toHaveLength(1)
    expect(buttons[0]?.getAttribute('data-q')).toBe('アリス')
    expect(buttons[0]?.querySelector('.num')?.textContent).toBe('5')
  })
})
