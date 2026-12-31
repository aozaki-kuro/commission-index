// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clickButton, createDeferred, createDomHarness, setInputValue } from '../test/domHarness'
import { AdminAliasesDashboard } from './AdminAliasesDashboard'
import { FloatingNoticeProvider } from './FloatingNotice'

const api = vi.hoisted(() => ({
  character: vi.fn(),
  creator: vi.fn(),
  keyword: vi.fn(),
  mark: vi.fn(),
  notify: vi.fn(),
  saved: vi.fn(),
  suggest: vi.fn(),
}))
vi.mock('../lib/adminActions', () => ({ saveCharacterAliasesBatchAction: api.character, saveCreatorAliasesBatchAction: api.creator, saveKeywordAliasesBatchAction: api.keyword }))
vi.mock('../lib/adminApi', () => ({ suggestAdminAliases: api.suggest }))
vi.mock('../lib/dataUpdateSignal', () => ({ notifyDataUpdate: api.notify }))
vi.mock('../lib/pendingRebuildSignal', () => ({ markPendingRebuild: api.mark }))

const characters = [
  {
    characterName: 'Lucia',
    aliases: ['Luci'],
    commissionCount: 3,
  },
]
const creators = [
  {
    creatorName: '七市',
    aliases: ['Nanashi', 'Nana'],
    commissionCount: 2,
  },
]
const keywords = [
  {
    baseKeyword: 'Full body',
    aliases: ['Standing'],
    commissionCount: 2,
  },
]

function mockSuggest(
  kind: 'creator' | 'keyword',
  suggestions: Array<{ term: string, aliases: string[], source: string, reason: string }>,
  extra: Record<string, unknown> = {},
) {
  return {
    kind,
    mode: 'llm',
    webSearchFallback: false,
    notice: null,
    suggestions,
    ...extra,
  }
}

describe('alias draft and batch editing', () => {
  const dom = createDomHarness()

  beforeEach(() => {
    vi.clearAllMocks()
    for (const action of [api.character, api.creator, api.keyword]) {
      action.mockReset().mockResolvedValue({ status: 'success', message: 'Saved' })
    }
    api.suggest.mockReset()
  })

  afterEach(async () => {
    await dom.unmount()
  })

  const render = (props: Partial<Parameters<typeof AdminAliasesDashboard>[0]> = {}) => dom.render(
    <FloatingNoticeProvider>
      <AdminAliasesDashboard characters={characters} creators={creators} keywords={keywords} onSaved={api.saved} {...props} />
    </FloatingNoticeProvider>,
  )
  const panel = (type: string) => dom.container.querySelector<HTMLElement>(`#aliases-panel-${type}`)!
  const input = (type: string) => panel(type).querySelector<HTMLInputElement>('input[type="text"]')!
  const tab = (type: string) => act(async () => dom.container.querySelector<HTMLButtonElement>(`#aliases-tab-${type}`)!.click())
  const submit = (type: string) => act(async () => panel(type).querySelector('form')!.requestSubmit())
  const payload = (type: string) => JSON.parse(panel(type).querySelector<HTMLInputElement>('input[name="rowsJson"]')!.value)

  it('keeps shell mounted during loading, preserves drafts across tabs/refreshes, and submits all creator aliases', async () => {
    await render({
      characters: [],
      creators: [],
      keywords: [],
      isLoading: true,
    })
    const form = panel('keyword').querySelector('form')
    expect(dom.container.textContent).not.toContain('No characters available')
    await render()
    expect(panel('keyword').querySelector('form')).toBe(form)

    await setInputValue(input('character'), 'Lucy, Lu')
    await tab('keyword')
    await setInputValue(input('keyword'), 'Local draft')
    const keywordTab = dom.container.querySelector<HTMLButtonElement>('#aliases-tab-keyword')!
    await act(async () => keywordTab.focus())
    await act(async () => keywordTab.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Home' })))
    expect(dom.container.querySelector('#aliases-tab-character')?.getAttribute('aria-selected')).toBe('true')
    expect(input('character').value).toBe('Lucy, Lu')

    await render({
      keywords: [
        ...keywords,
        {
          baseKeyword: 'Portrait',
          aliases: ['Bust'],
          commissionCount: 1,
        },
      ],
    })
    await tab('keyword')
    expect([
      ...panel('keyword').querySelectorAll<HTMLInputElement>('input[type="text"]'),
    ].map(f => f.value)).toEqual(['Local draft', 'Bust'])
    expect(payload('keyword')).toEqual([
      { baseKeyword: 'Full body', aliases: 'Local draft' },
    ])

    await tab('creator')
    await setInputValue(input('creator'), 'Nanashi, Nana, Nanachi')
    await submit('creator')
    expect(JSON.parse(api.creator.mock.calls[0]![1].get('rowsJson'))).toEqual([
      { creatorName: '七市', aliases: 'Nanashi, Nana, Nanachi' },
    ])
  })

  it('preserves filter focus on explicit delete, keeps failed drafts, and retries cleanly', async () => {
    await render()
    await tab('keyword')
    await setInputValue(panel('keyword').querySelector<HTMLInputElement>('input[type="search"]')!, 'Standing')
    const field = input('keyword')
    field.focus()
    await setInputValue(field, '')
    expect(document.activeElement).toBe(field)
    expect(payload('keyword')).toEqual([
      { baseKeyword: 'Full body', aliases: '' },
    ])
    await submit('keyword')

    await setInputValue(panel('keyword').querySelector<HTMLInputElement>('input[type="search"]')!, '')
    await setInputValue(input('keyword'), 'Retained draft')
    api.keyword.mockRejectedValueOnce(new Error('Offline'))
    await submit('keyword')
    expect(input('keyword').value).toBe('Retained draft')
    expect(dom.container.textContent).toContain('Offline')
    expect(api.mark).toHaveBeenCalledTimes(1)

    await submit('keyword')
    expect(api.mark).toHaveBeenCalledTimes(2)
    expect(payload('keyword')).toEqual([])
  })

  it('keeps Character manual, uses zero-CLS Popover for single-row suggestions, dedupes, and surfaces errors out-of-flow', async () => {
    await render({
      creators: [
        {
          creatorName: '七市',
          aliases: ['Nanashi'],
          commissionCount: 2,
        },
        { creatorName: '温野りょく', aliases: [], commissionCount: 1 },
      ],
      keywords: [
        {
          baseKeyword: 'Hoshimachi Suisei',
          aliases: ['Suisei'],
          commissionCount: 3,
        },
        {
          baseKeyword: 'Tokino Sora',
          aliases: ['ときのそら'],
          commissionCount: 5,
        },
        { baseKeyword: 'isj', aliases: [], commissionCount: 4 },
      ],
    })

    expect(panel('character').querySelector('button[aria-label^="Suggest alias"]')).toBeNull()
    expect(panel('character').textContent).not.toContain('Suggest missing')

    await tab('creator')
    const missingToggle = () => [
      ...panel('creator').querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Filter entries"] button'),
    ]
      .find(b => b.textContent?.includes('Missing ('))!
    await act(async () => missingToggle().click())
    await act(async () => missingToggle().click())
    expect(missingToggle().getAttribute('aria-pressed')).toBe('true')

    const suggestDeferred = createDeferred<ReturnType<typeof mockSuggest>>()
    api.suggest.mockImplementationOnce(() => suggestDeferred.promise)
    const getSuggestButton = () => panel('creator').querySelector<HTMLButtonElement>('button[aria-label="Suggest alias for 温野りょく"]')!
    await act(async () => getSuggestButton().click())
    const mountedTrigger = getSuggestButton()
    expect(mountedTrigger.disabled).toBe(true)
    expect(mountedTrigger.getAttribute('aria-busy')).toBe('true')

    await act(async () => {
      suggestDeferred.resolve(mockSuggest('creator', [
        {
          term: '温野りょく',
          aliases: ['UnoRyoku'],
          source: 'web_search',
          reason: 'Pixiv profile spelling',
        },
      ], { mode: 'llm_web_search' }))
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(document.body.textContent).toContain('UnoRyoku'))
    // Popover trigger stays the exact same mounted button from loading through open and after Accept.
    expect(getSuggestButton()).toBe(mountedTrigger)
    expect(panel('creator').textContent).not.toContain('Pixiv profile spelling')
    await clickButton(document.body, 'Accept')
    expect(getSuggestButton()).toBe(mountedTrigger)
    expect(panel('creator').querySelectorAll<HTMLInputElement>('input[type="text"]')[0]!.value).toBe('UnoRyoku')

    await tab('keyword')
    api.suggest.mockResolvedValueOnce(mockSuggest('keyword', [
      {
        term: 'Hoshimachi Suisei',
        aliases: ['suisei', '星街すいせい'],
        source: 'llm',
        reason: 'Japanese name',
      },
    ], { webSearchFallback: true, notice: 'Web search was unavailable.' }))
    await act(async () => {
      panel('keyword').querySelector<HTMLButtonElement>('button[aria-label="Suggest alias for Hoshimachi Suisei"]')!.click()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(document.body.textContent).toContain('Japanese name'))
    await clickButton(document.body, 'Accept')
    expect(panel('keyword').querySelectorAll<HTMLInputElement>('input[type="text"]')[0]!.value).toBe('Suisei, 星街すいせい')

    api.suggest.mockResolvedValueOnce(mockSuggest('keyword', [
      {
        term: 'Tokino Sora',
        aliases: ['ときのそら'],
        source: 'llm',
        reason: 'Dup',
      },
    ]))
    await act(async () => {
      panel('keyword').querySelector<HTMLButtonElement>('button[aria-label="Suggest alias for Tokino Sora"]')!.click()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(document.body.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Tokino Sora'))

    api.suggest.mockRejectedValueOnce(new Error('Rate limited'))
    await act(async () => {
      panel('keyword').querySelector<HTMLButtonElement>('button[aria-label="Suggest alias for isj"]')!.click()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(dom.container.querySelector('[data-notice-viewport="page"]')?.textContent).toContain('Rate limited'))
    // First-request failure keeps trigger reusable and retries cleanly.
    const isjTrigger = () => panel('keyword').querySelector<HTMLButtonElement>('button[aria-label="Suggest alias for isj"]')!
    expect(isjTrigger().disabled).toBe(false)
    expect(document.body.querySelector('[data-slot="popover-content"]')).toBeNull()

    api.suggest.mockResolvedValueOnce(mockSuggest('keyword', [
      {
        term: 'isj',
        aliases: ['ISJ-1'],
        source: 'llm',
        reason: 'First try',
      },
    ]))
    await act(async () => {
      isjTrigger().click()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(document.body.textContent).toContain('ISJ-1'))

    // Dismiss while regenerate is in-flight prevents late resolve from reopening the popover.
    const regenDeferred = createDeferred<ReturnType<typeof mockSuggest>>()
    api.suggest.mockImplementationOnce(() => regenDeferred.promise)
    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('button[aria-label="Regenerate suggestion for isj"]')!.click()
    })
    await clickButton(document.body, 'Dismiss')
    await act(async () => {
      regenDeferred.resolve(mockSuggest('keyword', [
        {
          term: 'isj',
          aliases: ['STALE-LATE'],
          source: 'llm',
          reason: 'Arrived after dismiss',
        },
      ]))
      await Promise.resolve()
    })
    expect(document.body.querySelector('[data-slot="popover-content"]')).toBeNull()
    expect(document.body.textContent).not.toContain('STALE-LATE')

    // Re-request after Dismiss opens again; regenerate returning empty closes cleanly with toast.
    api.suggest.mockResolvedValueOnce(mockSuggest('keyword', [
      {
        term: 'isj',
        aliases: ['ISJ-2'],
        source: 'llm',
        reason: 'Re-requested',
      },
    ]))
    await act(async () => {
      isjTrigger().click()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(document.body.textContent).toContain('ISJ-2'))

    api.suggest.mockResolvedValueOnce(mockSuggest('keyword', [
      {
        term: 'isj',
        aliases: [],
        source: 'none',
        reason: 'No better match',
      },
    ]))
    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('button[aria-label="Regenerate suggestion for isj"]')!.click()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(document.body.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('No alias suggested'))
    expect(document.body.querySelector('[data-slot="popover-content"]')).toBeNull()
  })

  it('chunks Suggest missing by 5 inside Dialog with partial retry and selective apply', async () => {
    const manyCreators = Array.from({ length: 7 }, (_, i) => ({ creatorName: `絵師${i + 1}`, aliases: [], commissionCount: 1 }))
    await render({ creators: manyCreators, keywords: [] })
    await tab('creator')

    const makeChunk = (nums: number[], hits: number[]) => nums.map(n => ({
      term: `絵師${n}`,
      aliases: hits.includes(n)
        ? [`Eshi${n}`]
        : [],
      source: hits.includes(n)
        ? 'link_handle'
        : 'none',
      reason: `R${n}`,
    }))
    api.suggest
      .mockResolvedValueOnce(mockSuggest('creator', makeChunk([1, 2, 3, 4, 5], [1, 3]), { mode: 'deterministic_only' }))
      .mockRejectedValueOnce(new Error('Upstream timeout'))
      .mockResolvedValueOnce(mockSuggest('creator', makeChunk([6, 7], [6]), { mode: 'deterministic_only' }))

    await clickButton(panel('creator'), /Suggest missing \(7\)/)
    await vi.waitFor(async () => {
      await act(async () => {})
      expect(document.body.querySelector('[data-slot="dialog-content"] [data-notice-viewport="dialog"]')?.textContent).toContain('Upstream timeout')
    }, { timeout: 5000 })
    expect(document.body.querySelector('[data-slot="dialog-content"]')?.textContent).toContain('Eshi1')
    expect(api.suggest.mock.calls.map(c => c[1])).toEqual([
      ['絵師1', '絵師2', '絵師3', '絵師4', '絵師5'],
      ['絵師6', '絵師7'],
    ])

    await clickButton(document.body, 'Retry remaining')
    await vi.waitFor(async () => {
      await act(async () => {})
      expect(document.body.querySelector('[data-slot="dialog-content"]')?.textContent).toContain('Eshi6')
    })

    const checkboxes = [
      ...document.body.querySelectorAll<HTMLElement>('[data-slot="dialog-content"] [role="checkbox"]'),
    ]
    expect(checkboxes).toHaveLength(3)
    await act(async () => checkboxes[1]!.click())
    await clickButton(document.body, 'Apply 2 suggestions')
    await vi.waitFor(async () => {
      await act(async () => {})
      expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull()
    })

    const inputs = [
      ...panel('creator').querySelectorAll<HTMLInputElement>('input[type="text"]'),
    ]
    expect([inputs[0]!.value, inputs[2]!.value, inputs[5]!.value]).toEqual(['Eshi1', '', 'Eshi6'])
    expect(document.body.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('2')
  })
})
