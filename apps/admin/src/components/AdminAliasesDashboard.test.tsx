// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

describe('alias draft and batch editing', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    vi.clearAllMocks()
    for (const action of [api.character, api.creator, api.keyword])
      action.mockReset().mockResolvedValue({ status: 'success', message: 'Saved' })
    api.suggest.mockReset()
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
  })
  const render = (nextKeywords = keywords, isLoading = false) => act(async () => root.render(
    <FloatingNoticeProvider>
      <AdminAliasesDashboard
        characters={isLoading
          ? []
          : characters}
        creators={isLoading
          ? []
          : creators}
        keywords={isLoading
          ? []
          : nextKeywords}
        isLoading={isLoading}
        onSaved={api.saved}
      />
    </FloatingNoticeProvider>,
  ))
  const panel = (type: string) => container.querySelector<HTMLElement>(`#aliases-panel-${type}`)!
  const input = (type: string) => panel(type).querySelector<HTMLInputElement>('input[type="text"]')!
  const edit = (element: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const tab = (type: string) => act(async () => container.querySelector<HTMLButtonElement>(`#aliases-tab-${type}`)!.click())
  const submit = (type: string) => act(async () => panel(type).querySelector('form')!.requestSubmit())
  const payload = (type: string) => JSON.parse(panel(type).querySelector<HTMLInputElement>('input[name="rowsJson"]')!.value)

  it('keeps drafts across mouse and keyboard tab changes and preserves every creator alias', async () => {
    await render()
    await edit(input('character'), 'Lucy, Lu')
    await tab('keyword')
    await edit(input('keyword'), 'Standing, fullbody')
    await act(async () => container.querySelector('[role="tablist"]')!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Home' })))
    expect(input('character').value).toBe('Lucy, Lu')
    expect(panel('character').hidden).toBe(false)
    await tab('keyword')
    expect(input('keyword').value).toBe('Standing, fullbody')
    await tab('creator')
    expect(input('creator').value).toBe('Nanashi, Nana')
    await edit(input('creator'), 'Nanashi, Nana, Nanachi')
    await submit('creator')
    expect(JSON.parse(api.creator.mock.calls[0]![1].get('rowsJson'))).toEqual([
      { creatorName: '七市', aliases: 'Nanashi, Nana, Nanachi' },
    ])
  })

  it('keeps the shell during loading and merges new baseline rows without deleting their aliases', async () => {
    await render([], true)
    const form = panel('keyword').querySelector('form')
    expect(container.textContent).not.toContain('No characters available')
    await render()
    expect(panel('keyword').querySelector('form')).toBe(form)
    await tab('keyword')
    await edit(input('keyword'), 'Local draft')
    await render([
      ...keywords,
      {
        baseKeyword: 'Portrait',
        aliases: ['Bust'],
        commissionCount: 1,
      },
    ])
    expect([
      ...panel('keyword').querySelectorAll<HTMLInputElement>('input[type="text"]'),
    ].map(field => field.value)).toEqual(['Local draft', 'Bust'])
    expect(payload('keyword')).toEqual([
      { baseKeyword: 'Full body', aliases: 'Local draft' },
    ])
  })

  it('filters without losing editing focus, submits explicit deletions and marks every save', async () => {
    await render()
    await tab('keyword')
    await edit(panel('keyword').querySelector<HTMLInputElement>('input[type="search"]')!, 'Standing')
    const field = input('keyword')
    field.focus()
    await edit(field, '')
    expect(document.activeElement).toBe(field)
    expect(payload('keyword')).toEqual([
      { baseKeyword: 'Full body', aliases: '' },
    ])
    await submit('keyword')
    await edit(panel('keyword').querySelector<HTMLInputElement>('input[type="search"]')!, '')
    await edit(input('keyword'), 'New alias')
    await submit('keyword')
    expect(api.keyword).toHaveBeenCalledTimes(2)
    expect(api.mark).toHaveBeenCalledTimes(2)
    expect(api.notify).toHaveBeenCalledTimes(2)
    expect(api.saved).toHaveBeenCalledTimes(2)
    expect(input('keyword').value).toBe('New alias')
    expect(payload('keyword')).toEqual([])
  })

  it('keeps failed drafts and enables retry after a rejected network request', async () => {
    await render()
    await tab('keyword')
    await edit(input('keyword'), 'Retained draft')
    api.keyword.mockRejectedValueOnce(new Error('Offline'))
    await submit('keyword')
    expect(input('keyword').value).toBe('Retained draft')
    expect(container.textContent).toContain('Offline')
    expect(api.mark).not.toHaveBeenCalled()
    await submit('keyword')
    expect(api.mark).toHaveBeenCalledOnce()
    expect(payload('keyword')).toEqual([])
  })

  it('keeps Character manual, uses floating Popover for single-row suggestions, deduplicates existing values, and surfaces errors out-of-flow', async () => {
    await act(async () => root.render(
      <FloatingNoticeProvider>
        <AdminAliasesDashboard
          characters={characters}
          creators={[
            {
              creatorName: '七市',
              aliases: ['Nanashi'],
              commissionCount: 2,
            },
            { creatorName: '温野りょく', aliases: [], commissionCount: 1 },
          ]}
          keywords={[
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
          ]}
          onSaved={api.saved}
        />
      </FloatingNoticeProvider>,
    ))

    expect(panel('character').querySelector('button[aria-label^="Suggest alias"]')).toBeNull()
    expect(panel('character').textContent).not.toContain('Suggest missing')

    await tab('creator')
    const missingToggle = [
      ...panel('creator').querySelectorAll('button'),
    ].find(button => button.textContent?.includes('Missing ('))!
    await act(async () => missingToggle.click())
    expect([
      ...panel('creator').querySelectorAll<HTMLInputElement>('input[type="text"]'),
    ]).toHaveLength(1)

    api.suggest.mockResolvedValueOnce({
      kind: 'creator',
      mode: 'llm_web_search',
      webSearchFallback: false,
      notice: null,
      suggestions: [
        {
          term: '温野りょく',
          aliases: ['UnoRyoku'],
          source: 'web_search',
          reason: 'Pixiv profile spelling',
        },
      ],
    })

    const suggestRowBtn = panel('creator').querySelector<HTMLButtonElement>('button[aria-label="Suggest alias for 温野りょく"]')!
    await act(async () => suggestRowBtn.click())
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('UnoRyoku')
      expect(document.body.textContent).toContain('Web search · Pixiv profile spelling')
    })
    // Floating Popover renders outside the grid panel so rows never shift.
    expect(panel('creator').textContent).not.toContain('Pixiv profile spelling')

    const acceptBtn = [
      ...document.body.querySelectorAll('button'),
    ].find(button => button.textContent === 'Accept')!
    await act(async () => acceptBtn.click())

    // Row stays visible and focused under Missing because filtering reads baseline, not draft.
    const creatorInputs = [
      ...panel('creator').querySelectorAll<HTMLInputElement>('input[type="text"]'),
    ]
    expect(creatorInputs).toHaveLength(1)
    expect(creatorInputs[0]!.value).toBe('UnoRyoku')
    expect(document.body.textContent).not.toContain('Pixiv profile spelling')

    await submit('creator')
    expect(JSON.parse(api.creator.mock.calls[0]![1].get('rowsJson'))).toEqual([
      { creatorName: '温野りょく', aliases: 'UnoRyoku' },
    ])

    // Keyword accept merges without duplicating existing case variants.
    await tab('keyword')
    api.suggest.mockResolvedValueOnce({
      kind: 'keyword',
      mode: 'llm',
      webSearchFallback: true,
      notice: 'Web search was unavailable on the upstream model; suggestions were generated without web search.',
      suggestions: [
        {
          term: 'Hoshimachi Suisei',
          aliases: ['suisei', '星街すいせい'],
          source: 'llm',
          reason: 'Japanese name',
        },
      ],
    })
    await act(async () => panel('keyword').querySelector<HTMLButtonElement>('button[aria-label="Suggest alias for Hoshimachi Suisei"]')!.click())
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('Web search was unavailable on the upstream model')
      expect(document.body.textContent).toContain('Model (no web search) · Japanese name')
    })
    const acceptKeyword = [
      ...document.body.querySelectorAll('button'),
    ].find(button => button.textContent === 'Accept')!
    await act(async () => acceptKeyword.click())
    expect(panel('keyword').querySelectorAll<HTMLInputElement>('input[type="text"]')[0]!.value).toBe('Suisei, 星街すいせい')

    // Redundant suggestion matching existing input shows a toast without opening a Popover.
    api.suggest.mockResolvedValueOnce({
      kind: 'keyword',
      mode: 'llm',
      webSearchFallback: false,
      notice: null,
      suggestions: [
        {
          term: 'Tokino Sora',
          aliases: ['ときのそら'],
          source: 'llm',
          reason: 'Japanese name',
        },
      ],
    })
    await act(async () => panel('keyword').querySelector<HTMLButtonElement>('button[aria-label="Suggest alias for Tokino Sora"]')!.click())
    await vi.waitFor(() => {
      expect(container.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Tokino Sora already includes ときのそら.')
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    // Single-row error renders in page FloatingNotice instead of shifting the grid.
    api.suggest.mockRejectedValueOnce(new Error('Rate limited'))
    await act(async () => panel('keyword').querySelector<HTMLButtonElement>('button[aria-label="Suggest alias for isj"]')!.click())
    await vi.waitFor(() => {
      expect(container.querySelector('[data-notice-viewport="page"]')?.textContent).toContain('Rate limited')
    })
  })

  it('reviews Suggest missing inside a Dialog with chunking by 5, partial retry, and selective apply', async () => {
    const manyCreators = Array.from({ length: 7 }, (_, index) => ({
      creatorName: `絵師${index + 1}`,
      aliases: [],
      commissionCount: 1,
    }))
    await act(async () => root.render(
      <FloatingNoticeProvider>
        <AdminAliasesDashboard
          characters={characters}
          creators={manyCreators}
          keywords={[]}
          onSaved={api.saved}
        />
      </FloatingNoticeProvider>,
    ))

    await tab('creator')
    api.suggest
      .mockResolvedValueOnce({
        kind: 'creator',
        mode: 'deterministic_only',
        webSearchFallback: false,
        notice: 'ALIAS_LLM_API_KEY is not configured. Showing local link and kana hints only.',
        suggestions: [
          {
            term: '絵師1',
            aliases: ['Eshi1'],
            source: 'link_handle',
            reason: 'From Twitter @eshi1',
          },
          {
            term: '絵師2',
            aliases: [],
            source: 'none',
            reason: 'No local link handle or kana hint found',
          },
          {
            term: '絵師3',
            aliases: ['Eshi3'],
            source: 'kana',
            reason: 'From kana reading',
          },
          {
            term: '絵師4',
            aliases: [],
            source: 'none',
            reason: 'No local link handle or kana hint found',
          },
          {
            term: '絵師5',
            aliases: [],
            source: 'none',
            reason: 'No local link handle or kana hint found',
          },
        ],
      })
      .mockRejectedValueOnce(new Error('Upstream timeout'))
      .mockResolvedValueOnce({
        kind: 'creator',
        mode: 'deterministic_only',
        webSearchFallback: false,
        notice: 'ALIAS_LLM_API_KEY is not configured. Showing local link and kana hints only.',
        suggestions: [
          {
            term: '絵師6',
            aliases: ['Eshi6'],
            source: 'link_handle',
            reason: 'From Twitter @eshi6',
          },
          {
            term: '絵師7',
            aliases: [],
            source: 'none',
            reason: 'No local link handle or kana hint found',
          },
        ],
      })

    const suggestMissingBtn = [
      ...panel('creator').querySelectorAll('button'),
    ].find(button => button.textContent?.includes('Suggest missing (7)'))!
    await act(async () => suggestMissingBtn.click())

    await vi.waitFor(() => {
      const dialog = document.body.querySelector('[role="dialog"]')
      expect(dialog).not.toBeNull()
      expect(api.suggest).toHaveBeenCalledTimes(2)
      expect(dialog?.querySelector('[data-notice-viewport="dialog"]')?.textContent).toContain('Stopped after partial suggestions: Upstream timeout')
      expect(dialog?.textContent).toContain('Eshi1')
      expect(dialog?.textContent).toContain('Eshi3')
    })

    expect(api.suggest.mock.calls[0]).toEqual([
      'creator',
      ['絵師1', '絵師2', '絵師3', '絵師4', '絵師5'],
      expect.any(AbortSignal),
    ])
    expect(api.suggest.mock.calls[1]).toEqual([
      'creator',
      ['絵師6', '絵師7'],
      expect.any(AbortSignal),
    ])

    const retryBtn = [
      ...document.body.querySelectorAll('button'),
    ].find(button => button.textContent === 'Retry remaining')!
    await act(async () => retryBtn.click())

    await vi.waitFor(() => {
      expect(api.suggest).toHaveBeenCalledTimes(3)
      expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain('Eshi6')
    })

    // Deselect one item before applying.
    const checkboxes = [
      ...document.body.querySelectorAll<HTMLInputElement>('[role="dialog"] input[type="checkbox"]'),
    ]
    expect(checkboxes).toHaveLength(3)
    await act(async () => checkboxes[1]!.click())

    const applyBtn = [
      ...document.body.querySelectorAll('button'),
    ].find(button => button.textContent === 'Apply 2 suggestions')!
    await act(async () => applyBtn.click())

    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    const inputs = [
      ...panel('creator').querySelectorAll<HTMLInputElement>('input[type="text"]'),
    ]
    expect(inputs[0]!.value).toBe('Eshi1')
    expect(inputs[2]!.value).toBe('')
    expect(inputs[5]!.value).toBe('Eshi6')
    expect(container.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Applied 2 suggestions to drafts.')
  })
})
