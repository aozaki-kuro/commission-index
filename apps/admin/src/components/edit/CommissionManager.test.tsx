// @vitest-environment jsdom
import type { AdminBootstrapData } from '@commission-index/domain'
import { act, createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  btn,
  clickButton,
  clickMenuItem,
  createDeferred,
  createDomHarness,
  setInputValue,
} from '../../test/domHarness'
import {
  createMockCommissionEditDrawer,
  makeBootstrapPayload,
  makeCharacter,
  makeSearchRow,
} from '../../test/fixtures'
import { FloatingNoticeProvider } from '../FloatingNotice'
import { CommissionManager } from './CommissionManager'

const api = vi.hoisted(() => ({
  refresh: vi.fn(),
  hydrateSearch: vi.fn(),
  pendingSave: null as (() => void) | null,
  pendingDelete: null as (() => void) | null,
  deferredDiscard: null as (() => void) | null,
}))

vi.mock('@commission-index/domain', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@commission-index/domain')>()
  api.hydrateSearch.mockImplementation(actual.hydrateSearchIndexFuse)
  return { ...actual, hydrateSearchIndexFuse: api.hydrateSearch }
})

vi.mock('./CharacterManagerDialog', () => ({
  CharacterManagerDialog: ({ autoFocusCreate, isDataStale, onDataChanged, onOpenChange, onRetryRefresh, open }: {
    autoFocusCreate?: boolean
    isDataStale?: boolean
    onDataChanged?: () => void
    onOpenChange: (open: boolean) => void
    onRetryRefresh?: () => void
    open: boolean
  }) => open
    ? createElement(
        'div',
        {
          'role': 'dialog',
          'aria-label': 'Manage characters',
          'data-auto-focus-create': String(Boolean(autoFocusCreate)),
          'data-is-stale': String(Boolean(isDataStale)),
        },
        createElement('button', {
          onClick: () => onDataChanged?.(),
        }, 'Trigger character change'),
        createElement('button', {
          onClick: () => onRetryRefresh?.(),
        }, 'Retry character refresh'),
        createElement('button', {
          onClick: () => onOpenChange(false),
        }, 'Close characters'),
      )
    : null,
}))

vi.mock('./KeywordReplaceDialog', () => ({
  KeywordReplaceDialog: ({ open, onComplete, onOpenChange }: { open: boolean, onComplete: () => void, onOpenChange: (open: boolean) => void }) => open
    ? createElement('div', { 'role': 'dialog', 'aria-label': 'Replace keywords' }, createElement('button', {
        onClick: () => {
          onComplete()
          onOpenChange(false)
        },
      }, 'Complete replacement'))
    : null,
}))

vi.mock('../create/CommissionCreateDrawer', () => ({
  CommissionCreateDrawer: ({ open, initialCharacterId, sessionId, onClose, onCreated }: {
    open: boolean
    initialCharacterId: number | null
    sessionId: number
    onClose: () => void
    onCreated: (characterId: number, sessionId: number) => void
  }) => open
    ? createElement(
        'div',
        {
          'role': 'dialog',
          'aria-label': 'New commission',
          'data-initial-character-id': initialCharacterId === null
            ? ''
            : String(initialCharacterId),
        },
        createElement('button', {
          onClick: () => onCreated(initialCharacterId ?? 1, sessionId),
        }, 'Save created'),
        createElement('button', { onClick: onClose }, 'Close creator'),
      )
    : null,
}))

vi.mock('./CommissionEditDrawer', () => ({
  CommissionEditDrawer: createMockCommissionEditDrawer(api, {
    ariaLabel: 'Edit commission',
    savePatch: { creatorName: 'Changed creator', keyword: 'Fresh keyword' },
    lateSavePatch: { creatorName: 'Late edit' },
  }),
}))

const characters = [
  makeCharacter(1, {
    name: 'First',
    status: 'active',
    sortOrder: 0,
    commissionCount: 1,
  }),
  makeCharacter(2, {
    name: 'Second',
    status: 'active',
    sortOrder: 1,
    commissionCount: 1,
  }),
  makeCharacter(3, {
    name: 'Third Archived',
    status: 'archived',
    sortOrder: 2,
    commissionCount: 1,
  }),
]

const rows = [
  makeSearchRow(1, {
    publicId: 'public-1',
    characterId: 1,
    characterName: 'First',
    commissionDate: '2026-09-29',
    creatorName: 'Creator One',
    fileName: 'internal-1',
    links: ['https://example.com/1'],
    keyword: 'alpha',
  }),
  makeSearchRow(2, {
    publicId: 'public-2',
    characterId: 2,
    characterName: 'Second',
    commissionDate: '2026-09-28',
    creatorName: 'Creator Two',
    fileName: 'internal-2',
    links: [],
    keyword: 'beta',
  }),
  makeSearchRow(3, {
    publicId: 'public-3',
    characterId: 3,
    characterName: 'Third Archived',
    commissionDate: '2026-09-27',
    creatorName: 'Creator Three',
    fileName: 'internal-3',
    links: '',
    keyword: 'gamma',
  }),
]

describe('commission manager flattened gallery, filter, search, and refresh safety', () => {
  const dom = createDomHarness()

  beforeEach(() => {
    if (!HTMLElement.prototype.scrollIntoView) {
      HTMLElement.prototype.scrollIntoView = () => {}
    }
    api.refresh.mockReset()
    api.hydrateSearch.mockClear()
    api.pendingSave = null
    api.pendingDelete = null
    api.deferredDiscard = null
  })

  afterEach(async () => {
    await dom.unmount()
  })

  const render = (props?: Partial<Parameters<typeof CommissionManager>[0]>) => dom.render(
    <FloatingNoticeProvider>
      <CommissionManager characters={characters} commissionSearchRows={rows} creatorAliases={[]} onRefresh={api.refresh} {...props} />
    </FloatingNoticeProvider>,
  )

  const search = (value: string) =>
    setInputValue(dom.container.querySelector<HTMLInputElement>('input[aria-label="Search commissions"]')!, value)

  const selectCharacterFilter = async (optionPrefix: string) => {
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[role="combobox"][aria-label="Filter by character"]')!.click())
    const option = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find(item => item.textContent?.trim().startsWith(optionPrefix))!
    expect(option).toBeDefined()
    await act(async () => {
      option.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
      option.click()
    })
  }

  const sectionIds = () =>
    [
      ...dom.container.querySelectorAll<HTMLElement>('[data-character-section="true"]'),
    ].map(el => el.dataset.characterId)

  it('renders borderless active/archived sections with zero collapse, filters by character, and resets safely on deletion', async () => {
    await render()
    expect(sectionIds()).toEqual(['1', '2', '3'])
    expect(dom.container.querySelector('[data-character-section="true"] [aria-expanded]')).toBeNull()
    expect(dom.container.querySelector('[data-stale-divider="true"]')?.textContent).toContain('Archived (1)')
    expect(dom.container.querySelector('#admin-character-3 [data-character-status-icon="true"]')).not.toBeNull()
    expect(dom.container.querySelector('#admin-character-1 [data-character-status-icon="true"]')).toBeNull()

    for (const [filter, expected] of [
      [
        'Active only',
        ['1', '2'],
      ],
      [
        'Archived only',
        ['3'],
      ],
      [
        'Second',
        ['2'],
      ],
    ] as const) {
      await selectCharacterFilter(filter)
      expect(sectionIds()).toEqual([...expected])
    }

    // Deleting selected character falls back to All; emptying Archived only does not resurrect it later.
    await render({
      characters: characters.filter(c => c.id !== 2),
      commissionSearchRows: rows.filter(r => r.characterId !== 2),
    })
    expect(sectionIds()).toEqual(['1', '3'])

    await selectCharacterFilter('Archived only')
    await render({
      characters: characters.filter(c => c.status === 'active'),
      commissionSearchRows: rows.filter(r => r.characterId !== 3),
    })
    expect(sectionIds()).toEqual(['1', '2'])
    await render({ characters, commissionSearchRows: rows })
    expect(sectionIds()).toEqual(['1', '2', '3'])
  })

  it('filters gallery orthogonally with search + character dropdown and offers Show all characters on scoped zero matches', async () => {
    await render()
    await selectCharacterFilter('Second')
    await search('First')
    expect(dom.container.textContent).toContain('No commissions match the current query.')

    await clickButton(dom.container, 'Show all characters')
    expect(sectionIds()).toEqual(['1'])
    expect(dom.container.querySelector('[data-commission-id="1"]')).not.toBeNull()
    expect(dom.container.querySelector('[data-commission-id="2"]')).toBeNull()
  })

  it('pre-selects character on create from section + and toolbar New entry with active filter', async () => {
    await render()
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[aria-label="Add entry for Second"]')!.click())
    const drawer = document.querySelector('[role="dialog"][aria-label="New commission"]')!
    expect(drawer.getAttribute('data-initial-character-id')).toBe('2')
    await clickButton(drawer, 'Save created')
    expect(api.refresh).toHaveBeenCalledOnce()

    api.refresh.mockClear()
    await clickButton(dom.container, /New entry/)
    expect(document.querySelector('[role="dialog"][aria-label="New commission"]')?.getAttribute('data-initial-character-id')).toBe('')
    await clickButton(document, 'Close creator')
    expect(api.refresh).not.toHaveBeenCalled()

    await selectCharacterFilter('Second')
    await clickButton(dom.container, /New entry/)
    expect(document.querySelector('[role="dialog"][aria-label="New commission"]')?.getAttribute('data-initial-character-id')).toBe('2')
    await clickButton(document, 'Close creator')

    await clickMenuItem('[aria-label="More actions"]', 'Characters')
    expect(document.querySelector('[role="dialog"][aria-label="Manage characters"]')?.getAttribute('data-auto-focus-create')).toBe('false')
    await clickButton(document, 'Close characters')
  })

  it('opens edit drawer synchronously from bootstrap rows, updates local save/delete overlay, and guards dirty switches and late saves', async () => {
    await render()
    const editDialog = () => dom.container.querySelector('[role="dialog"][aria-label="Edit commission"]')

    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    expect(editDialog()?.textContent).toContain('Editing 1')
    expect(editDialog()?.getAttribute('data-links-count')).toBe('1')

    await clickButton(dom.container, 'Make dirty')
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="2"]')!.click())
    expect(editDialog()?.textContent).toContain('Editing 1')
    await act(async () => api.deferredDiscard?.())
    expect(editDialog()?.textContent).toContain('Editing 2')

    await clickButton(dom.container, 'Save edit')
    expect(api.refresh).toHaveBeenCalledOnce()
    await search('Fresh keyword')
    expect(dom.container.querySelector('[data-commission-id="2"]')?.textContent).toContain('Changed creator')

    await clickButton(dom.container, 'Delete entry')
    expect(editDialog()).toBeNull()
    expect(dom.container.textContent).toContain('No commissions match the current query.')

    // Late save after closing does not reopen the drawer.
    await search('')
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    await clickButton(dom.container, 'Start delayed save')
    await clickButton(dom.container, 'Close editor')
    await act(async () => api.pendingSave?.())
    expect(editDialog()).toBeNull()
  })

  it('waits for fresh bootstrap after keyword replacement or stale refresh and ignores superseded responses', async () => {
    let inFlight: ReturnType<typeof createDeferred<AdminBootstrapData | null>> | null = null
    let isStale = false
    const startRefresh = () => {
      isStale = true
      inFlight = createDeferred<AdminBootstrapData | null>()
      const pending = inFlight
      pending.promise.then((value) => {
        if (inFlight === pending)
          inFlight = null
        if (value)
          isStale = false
      })
      return pending.promise
    }
    const ensureFreshBootstrap = vi.fn((force = false) => inFlight?.promise ?? (force || isStale
      ? startRefresh()
      : null))
    api.refresh.mockImplementation(() => {
      void startRefresh()
    })

    await render({ ensureFreshBootstrap })
    await search('First')
    await clickMenuItem('[aria-label="More actions"]', 'Replace keywords')
    await clickButton(document, 'Complete replacement')
    expect(api.refresh).toHaveBeenCalledOnce()
    expect(dom.container.querySelector<HTMLInputElement>('input[aria-label="Search commissions"]')!.value).toBe('First')

    const editDialog = () => dom.container.querySelector('[role="dialog"][aria-label="Edit commission"]')
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    expect(dom.container.textContent).toContain('Loading commission…')
    expect(editDialog()).toBeNull()

    // Failed refresh surfaces retry notice; clicking thumbnail retries instead of opening stale data.
    await act(async () => inFlight!.resolve(null))
    expect(dom.container.textContent).toContain('Retry opening commission')
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    await act(async () => inFlight!.resolve(makeBootstrapPayload({
      characters,
      commissionSearchRows: [
        { ...rows[0]!, keyword: 'After replacement' },
        rows[1]!,
        rows[2]!,
      ],
    })))
    expect(editDialog()?.getAttribute('data-keyword')).toBe('After replacement')

    // Opening Characters while awaiting bootstrap cancels pending edit open.
    await clickButton(dom.container, 'Close editor')
    void startRefresh()
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    await clickMenuItem('[aria-label="More actions"]', 'Characters')
    await act(async () => inFlight!.resolve(makeBootstrapPayload({ characters, commissionSearchRows: rows })))
    expect(editDialog()).toBeNull()

    // Monotonic sequence guard: A (#1) -> B -> A (#2) ignores stale refresh #1.
    await clickButton(document, 'Close characters')
    await search('')
    const first = createDeferred<AdminBootstrapData | null>()
    const second = createDeferred<AdminBootstrapData | null>()
    ensureFreshBootstrap.mockReset()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise)
      .mockImplementationOnce(() => second.promise)
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="2"]')!.click())
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    await act(async () => first.resolve(makeBootstrapPayload({
      characters,
      commissionSearchRows: [
        { ...rows[0]!, keyword: 'Stale refresh 1' },
        rows[1]!,
        rows[2]!,
      ],
    })))
    expect(editDialog()).toBeNull()
    await act(async () => second.resolve(makeBootstrapPayload({
      characters,
      commissionSearchRows: [
        { ...rows[0]!, keyword: 'Fresh refresh 2' },
        rows[1]!,
        rows[2]!,
      ],
    })))
    expect(editDialog()?.getAttribute('data-keyword')).toBe('Fresh refresh 2')
  })

  it('passes stale character state to CharacterManagerDialog, triggers recovery refresh on open, and defers fuse.js until search focus', async () => {
    const ensureFreshBootstrap = vi.fn(() => Promise.resolve(null))
    await render({ ensureFreshBootstrap, isCharacterDataStale: true })
    expect(api.hydrateSearch).not.toHaveBeenCalled()

    await clickMenuItem('[aria-label="More actions"]', 'Characters')
    const dialog = document.querySelector('[role="dialog"][aria-label="Manage characters"]')!
    expect(dialog.getAttribute('data-is-stale')).toBe('true')
    expect(ensureFreshBootstrap).toHaveBeenCalledExactlyOnceWith()
    await clickButton(dialog, 'Retry character refresh')
    expect(ensureFreshBootstrap).toHaveBeenLastCalledWith(true)
    await clickButton(dialog, 'Close characters')

    const input = dom.container.querySelector<HTMLInputElement>('input[aria-label="Search commissions"]')!
    await act(async () => {
      input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      input.dispatchEvent(new Event('focus'))
    })
    await vi.waitFor(() => expect(api.hydrateSearch).toHaveBeenCalledOnce())
    await search('Second')
    expect(dom.container.querySelector('[data-commission-id="2"]')).not.toBeNull()
    expect(dom.container.querySelector('[data-commission-id="1"]')).toBeNull()
    expect(btn(dom.container, /New entry/)).toBeDefined()
  })
})
