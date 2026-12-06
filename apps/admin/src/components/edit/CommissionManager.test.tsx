// @vitest-environment jsdom
import type { AdminCommissionSearchRow, CharacterRow, CommissionRow } from '@commission-index/domain'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { consumeCommissionEditRequest, requestCommissionEdit } from '../../lib/editIntent'
import { FloatingNoticeProvider } from '../FloatingNotice'
import { CommissionManager } from './CommissionManager'

const api = vi.hoisted(() => ({
  load: vi.fn(),
  refresh: vi.fn(),
  rename: vi.fn(),
  saveOrder: vi.fn(),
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
vi.mock('../../lib/adminActions', () => ({
  fetchCharacterCommissionsAction: api.load,
  deleteCharacterAction: vi.fn(),
  renameCharacter: api.rename,
  saveCharacterOrder: api.saveOrder,
}))
vi.mock('./KeywordReplacePopover', () => ({
  KeywordReplacePopover: ({ open, onComplete, onOpenChange }: { open: boolean, onComplete: () => void, onOpenChange: (open: boolean) => void }) => open
    ? createElement('div', { 'role': 'dialog', 'aria-label': 'Replace keywords' }, createElement('button', {
        onClick: () => {
          onComplete()
          onOpenChange(false)
        },
      }, 'Complete replacement'))
    : null,
}))
vi.mock('../create/CommissionCreateDrawer', () => ({
  CommissionCreateDrawer: ({ open, initialCharacterId, sessionId, onClose, onCreated }: { open: boolean, initialCharacterId: number | null, sessionId: number, onClose: () => void, onCreated: (characterId: number, sessionId: number) => void }) => open
    ? createElement('div', {
        'role': 'dialog',
        'aria-label': 'New commission',
        'data-initial-character-id': initialCharacterId === null
          ? ''
          : String(initialCharacterId),
      }, createElement('button', {
        onClick: () => onCreated(initialCharacterId ?? 1, sessionId),
      }, 'Save created'), createElement('button', { onClick: onClose }, 'Close creator'))
    : null,
}))
vi.mock('../create/CharacterCreateDialog', () => ({
  CharacterCreateDialog: () => null,
}))
vi.mock('./CommissionEditDrawer', () => ({
  CommissionEditDrawer: ({ commission, discardGuardRef, onSaveSuccess, onDelete, onClose }: { commission: CommissionRow | null, discardGuardRef?: { current: ((action: () => void) => void) | null }, onSaveSuccess: (row: CommissionRow) => void, onDelete: () => void, onClose: () => void }) => commission
    ? createElement('div', { 'role': 'dialog', 'data-keyword': commission.keyword }, `Editing ${commission.id}`, createElement('button', {
        onClick: () => {
          discardGuardRef!.current = (action) => {
            api.deferredDiscard = action
          }
        },
      }, 'Make dirty'), createElement('button', {
        onClick: () => onSaveSuccess({ ...commission, creatorName: 'Changed creator', keyword: 'Fresh keyword' }),
      }, 'Save edit'), createElement('button', { onClick: onDelete }, 'Delete entry'), createElement('button', { onClick: onClose }, 'Close editor'), createElement('button', {
        onClick: () => { api.pendingSave = () => onSaveSuccess({ ...commission, creatorName: 'Late edit' }) },
      }, 'Start delayed save'))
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
]
const rows: AdminCommissionSearchRow[] = characters.map(c => ({
  id: c.id,
  publicId: `public-${c.id}`,
  characterId: c.id,
  characterName: c.name,
  commissionDate: '2026-09-29',
  creatorName: 'Creator',
  workGroupId: null,
  partNumber: null,
  fileName: `internal-${c.id}`,
  links: '',
  hidden: false,
}))
const commissions = rows.map(r => ({ ...r, links: [] }))

describe('commission manager search and disclosure lifecycle', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    window.localStorage.clear()
    api.load.mockReset().mockImplementation(async (id: number) => commissions.filter(r => r.characterId === id))
    api.refresh.mockReset()
    api.rename.mockReset().mockResolvedValue({ status: 'success' })
    api.saveOrder.mockReset().mockResolvedValue({ status: 'success' })
    api.hydrateSearch.mockClear()
    api.pendingSave = null
    api.deferredDiscard = null
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
  })

  const render = (searchRows = rows, refreshScope?: ReadonlySet<number> | null) => act(async () => root.render(
    <FloatingNoticeProvider>
      <CommissionManager characters={characters} commissionSearchRows={searchRows} creatorAliases={[]} onRefresh={api.refresh} refreshScope={refreshScope} />
    </FloatingNoticeProvider>,
  ))
  const search = (value: string) => act(async () => {
    const input = container.querySelector('input[aria-label="Search commissions"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const clickMenuItem = async (triggerSelector: string, itemLabel: string) => {
    await act(async () => container.querySelector<HTMLButtonElement>(triggerSelector)!.click())
    await act(async () => [
      ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ].find(b => b.textContent?.trim() === itemLabel)!.click())
  }
  const triggerKeywordReplace = async () => {
    await clickMenuItem('[aria-label="More actions"]', 'Replace keywords')
    await act(async () => [
      ...document.querySelectorAll<HTMLButtonElement>('button'),
    ].find(b => b.textContent === 'Complete replacement')!.click())
  }

  it('reorders across empty archived divider with focus retention and polite status announcements', async () => {
    await render()
    await clickMenuItem('[aria-label="More actions"]', 'Reorder characters')
    const control = (label: string) => container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!
    const announcement = () => container.querySelector('[role="status"]')?.textContent
    const press = async (label: string) => {
      control(label).focus()
      await act(async () => control(label).click())
    }

    await press('Move First down')
    expect(document.activeElement).toBe(control('Move First down'))
    expect(announcement()).toBe('First moved to position 2 of 2')

    await press('Move First down')
    expect(container.querySelector('#admin-character-1')?.getAttribute('data-character-status')).toBe('archived')
    expect(control('Move First down').disabled).toBe(true)
    expect(document.activeElement).toBe(control('Move First up'))
    expect(announcement()).toBe('First moved to position 2 of 2, archived')
    expect(api.saveOrder).toHaveBeenLastCalledWith({
      active: [2],
      archived: [1],
    })

    await press('Move First up')
    expect(container.querySelector('#admin-character-1')?.getAttribute('data-character-status')).toBe('active')
    expect(announcement()).toBe('First moved to position 2 of 2, active')
  })

  it('keeps inline rename outside buttons, saves on external blur, and cancels pointerdown without blur-commit', async () => {
    await render()
    await clickMenuItem('[aria-label="More actions for First"]', 'Rename')
    const input = container.querySelector<HTMLInputElement>('[aria-label="Name for First"]')!
    expect(document.activeElement).toBe(input)
    expect(input.closest('button')).toBeNull()

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Draft')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const cancel = container.querySelector<HTMLButtonElement>('[aria-label="Cancel renaming First"]')!
    const pointerDown = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })
    await act(async () => {
      cancel.dispatchEvent(pointerDown)
    })
    expect(pointerDown.defaultPrevented).toBe(true)
    await act(async () => cancel.click())
    expect(api.rename).not.toHaveBeenCalled()

    await clickMenuItem('[aria-label="More actions for First"]', 'Rename')
    const input2 = container.querySelector<HTMLInputElement>('[aria-label="Name for First"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input2, 'Changed name')
      input2.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="More actions for Second"]')!.focus())
    expect(api.rename).toHaveBeenCalledExactlyOnceWith({ id: 1, name: 'Changed name', status: 'active' })
  })

  it('opens create drawer pre-selected from + vs unselected from New entry and refreshes scoped on save', async () => {
    await render()
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Add entry for Second"]')!.click())
    const drawer = document.querySelector('[role="dialog"][aria-label="New commission"]')!
    expect(drawer.getAttribute('data-initial-character-id')).toBe('2')
    await act(async () => [
      ...drawer.querySelectorAll('button'),
    ].find(b => b.textContent === 'Save created')!.click())
    expect(api.refresh).toHaveBeenCalledExactlyOnceWith({
      characterIds: [2],
    })

    api.refresh.mockClear()
    await act(async () => [
      ...container.querySelectorAll('button'),
    ].find(b => b.textContent?.includes('New entry'))!.click())
    const globalDrawer = document.querySelector('[role="dialog"][aria-label="New commission"]')!
    expect(globalDrawer.getAttribute('data-initial-character-id')).toBe('')
    await act(async () => [
      ...globalDrawer.querySelectorAll('button'),
    ].find(b => b.textContent === 'Close creator')!.click())
    expect(api.refresh).not.toHaveBeenCalled()
  })

  it('searches bootstrap rows without fetching, updates local save/delete overlay even across refresh, and handles editIntent', async () => {
    requestCommissionEdit({ commissionId: 2, characterId: 2 })
    await render()
    await vi.waitFor(() => expect(container.querySelector('[role="dialog"]')?.textContent).toContain('Editing 2'))
    expect(consumeCommissionEditRequest()).toBeNull()
    await act(async () => [
      ...container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Close editor')!.click())
    api.load.mockClear()

    expect(api.load).not.toHaveBeenCalled()
    await search('Second')
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Search results"] button')!.click())
    await act(async () => [
      ...container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Start delayed save')!.click())
    await render([...rows])
    await act(async () => api.pendingSave?.())
    await search('Late edit')
    expect(container.querySelector('[aria-label="Search results"]')?.textContent).toContain('Second')

    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Search results"] button')!.click())
    await act(async () => [
      ...container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Save edit')!.click())
    await search('Fresh keyword')
    expect(container.querySelector('[aria-label="Search results"]')?.textContent).toContain('Changed creator')
    await act(async () => [
      ...container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Delete entry')!.click())
    expect(container.querySelector('[aria-label="Search results"]')?.textContent).toContain('No commissions match')
  })

  it('guards query-change load races, dirty result switches, and closed-editor late saves', async () => {
    let finish!: (value: CommissionRow[]) => void
    api.load.mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve
    }))
    await render()
    await search('Second')
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Search results"] button')!.click())
    await search('First')
    await act(async () => finish([commissions[1]!]))
    expect(container.querySelector('[role="dialog"]')).toBeNull()

    await search('Creator')
    const results = () => container.querySelectorAll<HTMLButtonElement>('[aria-label="Search results"] button')
    await act(async () => results()[0]!.click())
    await act(async () => [
      ...container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Make dirty')!.click())
    await act(async () => results()[1]!.click())
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain('Editing 1')
    await act(async () => api.deferredDiscard?.())
    await vi.waitFor(() => expect(container.querySelector('[role="dialog"]')?.textContent).toContain('Editing 2'))

    await act(async () => [
      ...container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Start delayed save')!.click())
    await act(async () => [
      ...container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Close editor')!.click())
    await act(async () => api.pendingSave?.())
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })

  it('preserves old grid/focus on scoped refresh failure and scopes reloads by characterIds', async () => {
    window.localStorage.setItem('admin-existing-open', JSON.stringify({
      ids: [1, 2],
      timestamp: Date.now(),
    }))
    await render()
    await vi.waitFor(() => expect(api.load).toHaveBeenCalledTimes(2))

    api.load.mockClear()
    await render([...rows], new Set([2]))
    await vi.waitFor(() => expect(api.load).toHaveBeenCalledExactlyOnceWith(2))

    const thumb = container.querySelector('[data-commission-id="1"]')
    const input = container.querySelector('input[aria-label="Search commissions"]') as HTMLInputElement
    input.focus()
    let reject!: (error: Error) => void
    api.load.mockImplementationOnce(() => new Promise((_, fail) => {
      reject = fail
    }))
    await render([...rows], new Set([1]))
    expect(container.querySelector('[data-commission-id="1"]')).toBe(thumb)
    expect(document.activeElement).toBe(input)
    expect(container.querySelector('#admin-character-1-panel')?.getAttribute('aria-busy')).toBe('true')
    await act(async () => reject(new Error('Refresh offline')))
    expect(container.textContent).toContain('Refresh offline')
    await act(async () => [
      ...container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Try again')!.click())
    expect(container.textContent).not.toContain('Refresh offline')
  })

  it('waits for fresh details after keyword replacement, retains query, and rejects pre-replacement detail response', async () => {
    window.localStorage.setItem('admin-existing-open', JSON.stringify({
      ids: [1],
      timestamp: Date.now(),
    }))
    await render()
    let finishOld!: (value: CommissionRow[]) => void
    api.load.mockImplementationOnce(() => new Promise((resolve) => {
      finishOld = resolve
    }))
    await render([...rows])
    await search('First')
    await triggerKeywordReplace()
    expect(api.refresh).toHaveBeenCalledOnce()
    expect((container.querySelector('input[aria-label="Search commissions"]') as HTMLInputElement).value).toBe('First')
    await search('')

    await act(async () => container.querySelector<HTMLButtonElement>('[data-commission-id="1"]')!.click())
    await act(async () => finishOld([
      { ...commissions[0]!, keyword: 'Before replacement' },
    ]))
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(container.textContent).toContain('Retry opening commission')

    api.load.mockResolvedValueOnce([
      { ...commissions[0]!, keyword: 'After replacement' },
    ])
    await act(async () => [
      ...container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Retry opening commission')!.click())
    expect(container.querySelector('[role="dialog"]')?.getAttribute('data-keyword')).toBe('After replacement')
  })

  it('defers search indexing and fuse.js hydration until search is focused or receives a query', async () => {
    await render()
    expect(api.hydrateSearch).not.toHaveBeenCalled()

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Search commissions"]')!
    await act(async () => {
      input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      input.dispatchEvent(new Event('focus'))
    })
    await vi.waitFor(() => expect(api.hydrateSearch).toHaveBeenCalledOnce())

    await search('Second')
    expect(container.querySelector('[aria-label="Search results"]')?.textContent).toContain('Second')
  })
})
