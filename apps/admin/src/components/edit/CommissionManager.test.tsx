// @vitest-environment jsdom
import type {
  AdminBootstrapData,
  AdminCommissionSearchRow,
  CharacterRow,
  CommissionRow,
} from '@commission-index/domain'
import type { RefObject } from 'react'
import { act, createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDomHarness, setInputValue } from '../../test/domHarness'
import { FloatingNoticeProvider } from '../FloatingNotice'
import { CommissionManager } from './CommissionManager'

const api = vi.hoisted(() => ({
  refresh: vi.fn(),
  hydrateSearch: vi.fn(),
  pendingSave: null as (() => void) | null,
  deferredDiscard: null as (() => void) | null,
}))

vi.mock('@commission-index/domain', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@commission-index/domain')>()
  api.hydrateSearch.mockImplementation(actual.hydrateSearchIndexFuse)
  return {
    ...actual,
    hydrateSearchIndexFuse: api.hydrateSearch,
  }
})

vi.mock('./CharacterManagerDialog', () => ({
  CharacterManagerDialog: ({
    autoFocusCreate,
    fallbackReturnFocusRef,
    isDataStale,
    onDataChanged,
    onOpenChange,
    onRetryRefresh,
    open,
    returnFocusRef,
  }: {
    autoFocusCreate?: boolean
    fallbackReturnFocusRef?: RefObject<HTMLElement | null>
    isDataStale?: boolean
    onDataChanged?: () => void
    onOpenChange: (open: boolean) => void
    onRetryRefresh?: () => void
    open: boolean
    returnFocusRef?: RefObject<HTMLElement | null>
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
          onClick: () => {
            onOpenChange(false)
            const target = returnFocusRef?.current?.isConnected
              ? returnFocusRef.current
              : fallbackReturnFocusRef?.current?.isConnected
                ? fallbackReturnFocusRef.current
                : null
            target?.focus()
          },
        }, 'Close characters'),
      )
    : null,
}))

vi.mock('./KeywordReplaceDialog', () => ({
  KeywordReplaceDialog: ({
    open,
    onComplete,
    onOpenChange,
  }: {
    open: boolean
    onComplete: () => void
    onOpenChange: (open: boolean) => void
  }) => open
    ? createElement('div', { 'role': 'dialog', 'aria-label': 'Replace keywords' }, createElement('button', {
        onClick: () => {
          onComplete()
          onOpenChange(false)
        },
      }, 'Complete replacement'))
    : null,
}))

vi.mock('../create/CommissionCreateDrawer', () => ({
  CommissionCreateDrawer: ({
    open,
    initialCharacterId,
    sessionId,
    onClose,
    onCreated,
  }: {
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
  CommissionEditDrawer: ({
    commission,
    discardGuardRef,
    onSaveSuccess,
    onDelete,
    onClose,
  }: {
    commission: CommissionRow | null
    discardGuardRef?: { current: ((action: () => void) => void) | null }
    onSaveSuccess: (row: CommissionRow) => void
    onDelete: () => void
    onClose: () => void
  }) => commission
    ? createElement(
        'div',
        {
          'role': 'dialog',
          'aria-label': 'Edit commission',
          'data-keyword': commission.keyword ?? '',
          'data-links-count': String(commission.links.length),
        },
        `Editing ${commission.id}`,
        createElement('button', {
          onClick: () => {
            discardGuardRef!.current = (action) => {
              api.deferredDiscard = action
            }
          },
        }, 'Make dirty'),
        createElement('button', {
          onClick: () => onSaveSuccess({
            ...commission,
            creatorName: 'Changed creator',
            keyword: 'Fresh keyword',
          }),
        }, 'Save edit'),
        createElement('button', { onClick: onDelete }, 'Delete entry'),
        createElement('button', { onClick: onClose }, 'Close editor'),
        createElement('button', {
          onClick: () => {
            api.pendingSave = () => onSaveSuccess({
              ...commission,
              creatorName: 'Late edit',
            })
          },
        }, 'Start delayed save'),
      )
    : null,
}))

const characters: CharacterRow[] = [
  {
    id: 1,
    name: 'First',
    status: 'active',
    sortOrder: 0,
    commissionCount: 1,
  },
  {
    id: 2,
    name: 'Second',
    status: 'active',
    sortOrder: 1,
    commissionCount: 1,
  },
  {
    id: 3,
    name: 'Third Archived',
    status: 'archived',
    sortOrder: 2,
    commissionCount: 1,
  },
]

const rows: AdminCommissionSearchRow[] = [
  {
    id: 1,
    publicId: 'public-1',
    characterId: 1,
    characterName: 'First',
    commissionDate: '2026-09-29',
    creatorName: 'Creator One',
    workGroupId: null,
    partNumber: null,
    fileName: 'internal-1',
    links: '["https://example.com/1"]',
    keyword: 'alpha',
    hidden: false,
  },
  {
    id: 2,
    publicId: 'public-2',
    characterId: 2,
    characterName: 'Second',
    commissionDate: '2026-09-28',
    creatorName: 'Creator Two',
    workGroupId: null,
    partNumber: null,
    fileName: 'internal-2',
    links: '[]',
    keyword: 'beta',
    hidden: false,
  },
  {
    id: 3,
    publicId: 'public-3',
    characterId: 3,
    characterName: 'Third Archived',
    commissionDate: '2026-09-27',
    creatorName: 'Creator Three',
    workGroupId: null,
    partNumber: null,
    fileName: 'internal-3',
    links: '',
    keyword: 'gamma',
    hidden: false,
  },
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
    api.deferredDiscard = null
  })

  afterEach(async () => {
    await dom.unmount()
  })

  const render = (props?: Partial<Parameters<typeof CommissionManager>[0]>) => dom.render(
    <FloatingNoticeProvider>
      <CommissionManager
        characters={characters}
        commissionSearchRows={rows}
        creatorAliases={[]}
        onRefresh={api.refresh}
        {...props}
      />
    </FloatingNoticeProvider>,
  )

  const search = (value: string) =>
    setInputValue(dom.container.querySelector<HTMLInputElement>('input[aria-label="Search commissions"]')!, value)

  const selectCharacterFilter = async (optionPrefix: string) => {
    const trigger = dom.container.querySelector<HTMLButtonElement>('[role="combobox"][aria-label="Filter by character"]')!
    await act(async () => trigger.click())
    const option = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find(item => item.textContent?.trim().startsWith(optionPrefix))
    expect(option).toBeDefined()
    await act(async () => {
      option!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
      option!.click()
    })
  }

  const clickMenuItem = async (triggerSelector: string, itemLabel: string) => {
    await act(async () => dom.container.querySelector<HTMLButtonElement>(triggerSelector)!.click())
    await act(async () => [
      ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ].find(item => item.textContent?.trim() === itemLabel)!.click())
  }

  const triggerKeywordReplace = async () => {
    await clickMenuItem('[aria-label="More actions"]', 'Replace keywords')
    await act(async () => [
      ...document.querySelectorAll<HTMLButtonElement>('button'),
    ].find(b => b.textContent === 'Complete replacement')!.click())
  }

  it('renders borderless active/archived sections with zero collapse, filters by character, and falls back to all if filtered character is deleted', async () => {
    await render()

    const sections = () => [
      ...dom.container.querySelectorAll<HTMLElement>('[data-character-section="true"]'),
    ]
    expect(sections().map(section => section.dataset.characterId)).toEqual(['1', '2', '3'])
    expect(dom.container.querySelector('[data-character-section="true"] [aria-expanded]')).toBeNull()
    expect(dom.container.querySelector('[data-stale-divider="true"]')?.textContent).toContain('Archived (1)')
    expect(dom.container.querySelector('#admin-character-3 [data-character-status-icon="true"]')).not.toBeNull()
    expect(dom.container.querySelector('#admin-character-3 [data-character-status-label="true"]')?.textContent).toBe('Archived')
    expect(dom.container.querySelector('#admin-character-1 [data-character-status-icon="true"]')).toBeNull()
    expect(dom.container.querySelector('#admin-character-1 [data-character-status-label="true"]')?.textContent).toBe('Active')

    await selectCharacterFilter('Active only')
    expect(sections().map(section => section.dataset.characterId)).toEqual(['1', '2'])
    expect(dom.container.querySelector('[data-stale-divider="true"]')).toBeNull()

    await selectCharacterFilter('Archived only')
    expect(sections().map(section => section.dataset.characterId)).toEqual(['3'])
    expect(dom.container.querySelector('[data-stale-divider="true"]')).toBeNull()

    await selectCharacterFilter('Second')
    expect(sections().map(section => section.dataset.characterId)).toEqual(['2'])

    // Deleting the selected character gracefully falls back to All characters.
    await render({
      characters: characters.filter(character => character.id !== 2),
      commissionSearchRows: rows.filter(row => row.characterId !== 2),
    })
    expect(sections().map(section => section.dataset.characterId)).toEqual(['1', '3'])
    expect(dom.container.querySelector('[role="combobox"][aria-label="Filter by character"]')?.textContent).toContain('All characters')

    // Falling back from Archived only when no archived characters remain must not resurrect Archived only later.
    await selectCharacterFilter('Archived only')
    expect(sections().map(section => section.dataset.characterId)).toEqual(['3'])
    await render({
      characters: characters.filter(character => character.status === 'active'),
      commissionSearchRows: rows.filter(row => row.characterId !== 3),
    })
    expect(sections().map(section => section.dataset.characterId)).toEqual(['1', '2'])
    await render({
      characters,
      commissionSearchRows: rows,
    })
    expect(sections().map(section => section.dataset.characterId)).toEqual(['1', '2', '3'])
    expect(dom.container.querySelector('[role="combobox"][aria-label="Filter by character"]')?.textContent).toContain('All characters')
  })

  it('filters gallery orthogonally with search + character dropdown and offers Show all characters on scoped zero matches', async () => {
    await render()
    await selectCharacterFilter('Second')
    await search('First')

    expect(dom.container.textContent).toContain('No commissions match the current query.')
    const showAllButton = [
      ...dom.container.querySelectorAll<HTMLButtonElement>('button'),
    ].find(button => button.textContent === 'Show all characters')!
    expect(showAllButton).toBeDefined()

    await act(async () => showAllButton.click())
    const visibleSectionIds = [
      ...dom.container.querySelectorAll<HTMLElement>('[data-character-section="true"]'),
    ].map(section => section.dataset.characterId)
    expect(visibleSectionIds).toEqual(['1'])
    expect(dom.container.querySelector('[data-commission-id="1"]')).not.toBeNull()
    expect(dom.container.querySelector('[data-commission-id="2"]')).toBeNull()
  })

  it('pre-selects character on create from section +, toolbar New entry with active filter, and falls back focus to More actions when empty-state button unmounts', async () => {
    await render()

    await act(async () => dom.container.querySelector<HTMLButtonElement>('[aria-label="Add entry for Second"]')!.click())
    const sectionDrawer = document.querySelector('[role="dialog"][aria-label="New commission"]')!
    expect(sectionDrawer.getAttribute('data-initial-character-id')).toBe('2')
    await act(async () => [
      ...sectionDrawer.querySelectorAll('button'),
    ].find(b => b.textContent === 'Save created')!.click())
    expect(api.refresh).toHaveBeenCalledOnce()

    api.refresh.mockClear()
    await act(async () => [
      ...dom.container.querySelectorAll('button'),
    ].find(b => b.textContent?.includes('New entry'))!.click())
    expect(document.querySelector('[role="dialog"][aria-label="New commission"]')?.getAttribute('data-initial-character-id')).toBe('')
    await act(async () => [
      ...document.querySelectorAll('button'),
    ].find(b => b.textContent === 'Close creator')!.click())
    expect(api.refresh).not.toHaveBeenCalled()

    await selectCharacterFilter('Second')
    await act(async () => [
      ...dom.container.querySelectorAll('button'),
    ].find(b => b.textContent?.includes('New entry'))!.click())
    expect(document.querySelector('[role="dialog"][aria-label="New commission"]')?.getAttribute('data-initial-character-id')).toBe('2')
    await act(async () => [
      ...document.querySelectorAll('button'),
    ].find(b => b.textContent === 'Close creator')!.click())

    await clickMenuItem('[aria-label="More actions"]', 'Characters')
    const managerDialog = document.querySelector('[role="dialog"][aria-label="Manage characters"]')!
    expect(managerDialog.getAttribute('data-auto-focus-create')).toBe('false')
    await act(async () => [
      ...managerDialog.querySelectorAll('button'),
    ].find(b => b.textContent === 'Close characters')!.click())

    // Opening from empty state, creating the first character (unmounting the empty-state button), and closing
    // restores focus to More actions via fallbackReturnFocusRef.
    await render({ characters: [], commissionSearchRows: [] })
    await act(async () => [
      ...dom.container.querySelectorAll('button'),
    ].find(b => b.textContent?.includes('New character'))!.click())
    const emptyManagerDialog = document.querySelector('[role="dialog"][aria-label="Manage characters"]')!
    expect(emptyManagerDialog.getAttribute('data-auto-focus-create')).toBe('true')
    await render({
      characters: [characters[0]!],
      commissionSearchRows: [rows[0]!],
    })
    await act(async () => [
      ...document.querySelectorAll('button'),
    ].find(b => b.textContent === 'Close characters')!.click())
    expect(document.activeElement).toBe(dom.container.querySelector('[aria-label="More actions"]'))
  })

  it('opens edit drawer synchronously from bootstrap rows, updates local save/delete overlay across refreshes, and guards dirty switches and late saves', async () => {
    await render()

    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    const editDialog = dom.container.querySelector('[role="dialog"][aria-label="Edit commission"]')!
    expect(editDialog.textContent).toContain('Editing 1')
    expect(editDialog.getAttribute('data-links-count')).toBe('1')

    // Dirty draft blocks switching until discard guard confirms.
    await act(async () => [
      ...dom.container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Make dirty')!.click())
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="2"]')!.click())
    expect(dom.container.querySelector('[role="dialog"][aria-label="Edit commission"]')?.textContent).toContain('Editing 1')
    await act(async () => api.deferredDiscard?.())
    expect(dom.container.querySelector('[role="dialog"][aria-label="Edit commission"]')?.textContent).toContain('Editing 2')

    // Save updates visible gallery & search overlay immediately.
    await act(async () => [
      ...dom.container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Save edit')!.click())
    expect(api.refresh).toHaveBeenCalledOnce()
    await search('Fresh keyword')
    expect(dom.container.querySelector('[data-commission-id="2"]')?.textContent).toContain('Changed creator')

    // Delete removes immediately from visible gallery & search overlay.
    await act(async () => [
      ...dom.container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Delete entry')!.click())
    expect(dom.container.querySelector('[role="dialog"][aria-label="Edit commission"]')).toBeNull()
    expect(dom.container.textContent).toContain('No commissions match the current query.')

    // Late save after closing does not reopen the drawer.
    await search('')
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    await act(async () => [
      ...dom.container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Start delayed save')!.click())
    await act(async () => [
      ...dom.container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Close editor')!.click())
    await act(async () => api.pendingSave?.())
    expect(dom.container.querySelector('[role="dialog"][aria-label="Edit commission"]')).toBeNull()
  })

  it('waits for fresh bootstrap after keyword replacement or failed cross-tab refresh, never opening stale records', async () => {
    let resolveRefresh!: (value: AdminBootstrapData | null) => void
    let inFlight: Promise<AdminBootstrapData | null> | null = null
    let isStale = false
    const startRefresh = () => {
      isStale = true
      inFlight = new Promise<AdminBootstrapData | null>((resolve) => {
        resolveRefresh = (value) => {
          inFlight = null
          if (value) {
            isStale = false
          }
          resolve(value)
        }
      })
      return inFlight
    }
    const ensureFreshBootstrap = vi.fn((force = false) => {
      if (inFlight) {
        return inFlight
      }
      if (force || isStale) {
        return startRefresh()
      }
      return null
    })
    api.refresh.mockImplementation(() => {
      startRefresh()
    })

    await render({ ensureFreshBootstrap })
    await search('First')
    await triggerKeywordReplace()
    expect(api.refresh).toHaveBeenCalledOnce()
    expect((dom.container.querySelector('input[aria-label="Search commissions"]') as HTMLInputElement).value).toBe('First')

    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    expect(dom.container.textContent).toContain('Loading commission…')
    expect(dom.container.querySelector('[role="dialog"][aria-label="Edit commission"]')).toBeNull()

    // Failed refresh surfaces a retryable error notice and keeps bootstrap stale.
    await act(async () => resolveRefresh(null))
    expect(dom.container.querySelector('[role="dialog"][aria-label="Edit commission"]')).toBeNull()
    expect(dom.container.textContent).toContain('Retry opening commission')

    // Clicking the thumbnail directly while stale (e.g. after a failed cross-tab refresh) retries instead of opening stale data.
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    expect(dom.container.textContent).toContain('Loading commission…')
    expect(dom.container.querySelector('[role="dialog"][aria-label="Edit commission"]')).toBeNull()

    await act(async () => resolveRefresh({
      characters,
      commissionSearchRows: [
        { ...rows[0]!, keyword: 'After replacement' },
        rows[1]!,
        rows[2]!,
      ],
      creatorAliases: [],
    }))
    expect(dom.container.querySelector('[role="dialog"][aria-label="Edit commission"]')?.getAttribute('data-keyword')).toBe('After replacement')

    // Opening Characters or Replace keywords while a thumbnail awaits bootstrap cancels the pending edit drawer open.
    await act(async () => [
      ...dom.container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Close editor')!.click())
    startRefresh()
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    expect(dom.container.textContent).toContain('Loading commission…')
    await clickMenuItem('[aria-label="More actions"]', 'Characters')
    expect(document.querySelector('[role="dialog"][aria-label="Manage characters"]')).not.toBeNull()
    await act(async () => resolveRefresh({
      characters,
      commissionSearchRows: rows,
      creatorAliases: [],
    }))
    expect(dom.container.querySelector('[role="dialog"][aria-label="Edit commission"]')).toBeNull()

    // Monotonic sequence guard: clicking A (refresh #1) -> B -> A (refresh #2) ignores stale refresh #1.
    await act(async () => [
      ...document.querySelectorAll('button'),
    ].find(b => b.textContent === 'Close characters')!.click())
    await search('')
    let resolveFirst!: (value: AdminBootstrapData | null) => void
    let resolveSecond!: (value: AdminBootstrapData | null) => void
    ensureFreshBootstrap
      .mockReset()
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveFirst = resolve
      }))
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveSecond = resolve
      }))
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveSecond = resolve
      }))
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="2"]')!.click())
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    await act(async () => resolveFirst({
      characters,
      commissionSearchRows: [
        { ...rows[0]!, keyword: 'Stale refresh 1' },
        rows[1]!,
        rows[2]!,
      ],
      creatorAliases: [],
    }))
    expect(dom.container.querySelector('[role="dialog"][aria-label="Edit commission"]')).toBeNull()
    await act(async () => resolveSecond({
      characters,
      commissionSearchRows: [
        { ...rows[0]!, keyword: 'Fresh refresh 2' },
        rows[1]!,
        rows[2]!,
      ],
      creatorAliases: [],
    }))
    expect(dom.container.querySelector('[role="dialog"][aria-label="Edit commission"]')?.getAttribute('data-keyword')).toBe('Fresh refresh 2')
  })

  it('passes stale character state to CharacterManagerDialog, triggers recovery refresh on open, and forwards explicit retry', async () => {
    const ensureFreshBootstrap = vi.fn(() => Promise.resolve(null))
    await render({
      ensureFreshBootstrap,
      isCharacterDataStale: true,
    })

    await clickMenuItem('[aria-label="More actions"]', 'Characters')
    const dialog = document.querySelector('[role="dialog"][aria-label="Manage characters"]')!
    expect(dialog.getAttribute('data-is-stale')).toBe('true')
    expect(ensureFreshBootstrap).toHaveBeenCalledExactlyOnceWith()

    await act(async () => [
      ...dialog.querySelectorAll('button'),
    ].find(b => b.textContent === 'Retry character refresh')!.click())
    expect(ensureFreshBootstrap).toHaveBeenLastCalledWith(true)

    await render({
      ensureFreshBootstrap,
      isCharacterDataStale: false,
    })
    expect(document.querySelector('[role="dialog"][aria-label="Manage characters"]')?.getAttribute('data-is-stale')).toBe('false')
  })

  it('defers search indexing and fuse.js hydration until search is focused or receives a query', async () => {
    await render()
    expect(api.hydrateSearch).not.toHaveBeenCalled()

    const input = dom.container.querySelector<HTMLInputElement>('input[aria-label="Search commissions"]')!
    await act(async () => {
      input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      input.dispatchEvent(new Event('focus'))
    })
    await vi.waitFor(() => expect(api.hydrateSearch).toHaveBeenCalledOnce())

    await search('Second')
    expect(dom.container.querySelector('[data-commission-id="2"]')).not.toBeNull()
    expect(dom.container.querySelector('[data-commission-id="1"]')).toBeNull()
  })
})
