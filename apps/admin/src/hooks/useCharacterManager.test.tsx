// @vitest-environment jsdom
import type { CharacterRow } from '@commission-index/domain'
import { act, createElement, StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FloatingNoticeProvider } from '../components/FloatingNotice'
import { createDeferred, createDomHarness } from '../test/domHarness'
import { makeCharacter } from '../test/fixtures'
import { useCharacterManager } from './useCharacterManager'

const actions = vi.hoisted(() => ({
  addCharacterAction: vi.fn(),
  deleteCharacterAction: vi.fn(),
  renameCharacter: vi.fn(),
  saveCharacterOrder: vi.fn(),
}))
const signals = vi.hoisted(() => ({
  markPendingRebuild: vi.fn(),
  notifyDataUpdate: vi.fn(),
}))

vi.mock('../lib/adminActions', () => actions)
vi.mock('../lib/pendingRebuildSignal', () => ({ markPendingRebuild: signals.markPendingRebuild }))
vi.mock('../lib/dataUpdateSignal', () => ({ notifyDataUpdate: signals.notifyDataUpdate }))

const characters: CharacterRow[] = [
  makeCharacter(1, {
    name: 'First',
    status: 'active',
    sortOrder: 0,
    commissionCount: 2,
  }),
  makeCharacter(2, {
    name: 'Second',
    status: 'active',
    sortOrder: 1,
    commissionCount: 0,
  }),
  makeCharacter(3, {
    name: 'Third',
    status: 'archived',
    sortOrder: 2,
    commissionCount: 1,
  }),
]

describe('useCharacterManager request lifecycle', () => {
  const dom = createDomHarness()
  let manager: ReturnType<typeof useCharacterManager>

  function ManagerHarness({ isDataStale = false, isOpen = true, rows = characters, onDataChanged }: {
    isDataStale?: boolean
    isOpen?: boolean
    rows?: CharacterRow[]
    onDataChanged?: () => void
  }) {
    manager = useCharacterManager({
      characters: rows,
      isDataStale,
      isOpen,
      onDataChanged,
    })
    return createElement('output', null, `${manager.activeCount}:${manager.archivedCount}:${manager.feedback?.text ?? ''}`)
  }

  const renderHarness = (props?: Parameters<typeof ManagerHarness>[0]) =>
    dom.render(createElement(FloatingNoticeProvider, null, createElement(ManagerHarness, props)))

  const editName = async (character: CharacterRow, value: string) => {
    await act(async () => manager.startEditingName(character))
    await act(async () => manager.handleRenameChange(value))
  }

  const deferAction = <T,>(mockFn: ReturnType<typeof vi.fn>) => {
    const deferred = createDeferred<T>()
    mockFn.mockImplementationOnce(() => deferred.promise)
    return deferred
  }

  beforeEach(() => {
    actions.addCharacterAction.mockReset().mockResolvedValue({ status: 'success', message: 'Character created.' })
    actions.saveCharacterOrder.mockReset().mockResolvedValue({ status: 'success' })
    actions.deleteCharacterAction.mockReset().mockResolvedValue({ status: 'success', message: 'Deleted.' })
    actions.renameCharacter.mockReset().mockResolvedValue({ status: 'success', message: 'Updated.' })
    signals.markPendingRebuild.mockReset()
    signals.notifyDataUpdate.mockReset()
  })

  function RouteHarness({ mounted, onDataChanged }: { mounted: boolean, onDataChanged: () => void }) {
    return createElement(
      FloatingNoticeProvider,
      null,
      mounted
        ? createElement(ManagerHarness, { isOpen: false, onDataChanged })
        : createElement('div', null, 'Other route'),
    )
  }

  afterEach(async () => {
    await dom.unmount()
    vi.useRealTimers()
  })

  it('creates characters on the shared write queue, dedupes concurrent submits, and reports toast/error state', async () => {
    const order = deferAction<{ status: 'success' }>(actions.saveCharacterOrder)
    const create = deferAction<{ status: 'success', message: string }>(actions.addCharacterAction)
    const onDataChanged = vi.fn()

    await renderHarness({ onDataChanged })
    await act(async () => manager.handleReorder(0, 1))
    let firstPromise!: Promise<boolean>
    let duplicateResult!: boolean
    await act(async () => {
      firstPromise = manager.createCharacter('  New Hero  ', 'archived')
      duplicateResult = await manager.createCharacter('Duplicate', 'active')
    })
    expect(duplicateResult).toBe(false)
    expect(manager.isCreatePending).toBe(true)
    expect(actions.addCharacterAction).not.toHaveBeenCalled()

    await act(async () => order.resolve({ status: 'success' }))
    const submitted = actions.addCharacterAction.mock.calls[0]![1] as FormData
    expect(submitted.get('name')).toBe('New Hero')
    expect(submitted.get('status')).toBe('archived')

    let firstResult = false
    await act(async () => {
      create.resolve({ status: 'success', message: 'Hero added.' })
      firstResult = await firstPromise
    })
    expect(firstResult).toBe(true)
    expect(manager.isCreatePending).toBe(false)
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Hero added.')
    expect(signals.notifyDataUpdate).toHaveBeenCalledTimes(2)
    expect(signals.markPendingRebuild).toHaveBeenCalledTimes(2)
    expect(onDataChanged).toHaveBeenCalledTimes(2)

    actions.addCharacterAction.mockResolvedValueOnce({ status: 'error', message: 'Name already exists' })
    let failedResult = true
    await act(async () => {
      failedResult = await manager.createCharacter('First', 'active')
    })
    expect(failedResult).toBe(false)
    expect(manager.feedback).toEqual({ source: 'create', text: 'Name already exists', type: 'error' })

    let blankResult = true
    await act(async () => {
      blankResult = await manager.createCharacter('   ', 'active')
    })
    expect(blankResult).toBe(false)
    expect(actions.addCharacterAction).toHaveBeenCalledTimes(2)

    actions.addCharacterAction.mockResolvedValueOnce({ status: 'success', message: 'Localized added.' })
    let localizedResult = false
    await act(async () => {
      localizedResult = await manager.createCharacter('Hanabasami Kyo', 'active', {
        nameJa: '  花鋏キョウ  ',
        nameZhTw: '   ',
      })
    })
    expect(localizedResult).toBe(true)
    const localizedSubmitted = actions.addCharacterAction.mock.calls[2]![1] as FormData
    expect(localizedSubmitted.get('name')).toBe('Hanabasami Kyo')
    expect(localizedSubmitted.get('nameJa')).toBe('花鋏キョウ')
    expect(localizedSubmitted.get('nameZhTw')).toBeNull()
  })

  it('isolates rename edit sessions, dedupes pending Enter+blur submits, and retains failed drafts for retry', async () => {
    const rename = deferAction<{ status: 'success', message: string }>(actions.renameCharacter)
    await renderHarness()

    await editName(characters[0]!, 'First renamed')
    await act(async () => manager.submitRename())
    await act(async () => manager.submitRename())
    await editName(characters[1]!, 'Second draft')
    await act(async () => rename.resolve({ status: 'success', message: 'First saved' }))
    expect(actions.renameCharacter).toHaveBeenCalledTimes(1)
    expect(manager.editing).toEqual({ id: 2, value: 'Second draft' })
    expect(manager.orderedCharacters.find(c => c.id === 1)?.name).toBe('First renamed')

    actions.renameCharacter
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce({ status: 'success', message: 'Second saved' })
    await act(async () => manager.submitRename())
    expect(manager.editing).toEqual({ id: 2, value: 'Second draft' })
    expect(manager.feedback?.type).toBe('error')
    await act(async () => manager.submitRename())
    expect(manager.orderedCharacters.find(c => c.id === 2)?.name).toBe('Second draft')
    expect(manager.editing).toBeNull()
  })

  it('serializes rename↔reorder on the shared queue in both directions and protects local order against stale bootstrap', async () => {
    const activeOnly = characters.slice(0, 2)
    const rename1 = deferAction<{ status: 'success' }>(actions.renameCharacter)
    const order1 = deferAction<{ status: 'success' }>(actions.saveCharacterOrder)
    const oldRefresh = vi.fn()
    const latestRefresh = vi.fn()

    await renderHarness({ rows: activeOnly, onDataChanged: oldRefresh })
    await editName(activeOnly[0]!, 'Renamed')
    await act(async () => manager.submitRename())
    await act(async () => manager.handleReorder(0, 2))
    expect(actions.saveCharacterOrder).not.toHaveBeenCalled()

    await act(async () => rename1.resolve({ status: 'success' }))
    expect(actions.saveCharacterOrder).toHaveBeenCalledWith({
      active: [2],
      archived: [1],
    })

    const staleRows: CharacterRow[] = [
      { ...activeOnly[0]!, name: 'Renamed' },
      { ...activeOnly[1]!, name: 'Second refreshed', commissionCount: 3 },
      makeCharacter(4, { name: 'Added elsewhere', sortOrder: 2, commissionCount: 0 }),
    ]
    await renderHarness({ rows: staleRows, onDataChanged: latestRefresh })
    expect(manager.orderedCharacters.map(c => c.id)).toEqual([2, 4, 1])

    await act(async () => order1.resolve({ status: 'success' }))
    expect(oldRefresh).not.toHaveBeenCalled()
    expect(latestRefresh).toHaveBeenCalledTimes(1)

    // Reverse direction: reorder then rename sends fresh archived status.
    actions.renameCharacter.mockClear()
    const order2 = deferAction<{ status: 'success' }>(actions.saveCharacterOrder)
    const rename2 = deferAction<{ status: 'success' }>(actions.renameCharacter)
    await renderHarness({ rows: activeOnly })
    await act(async () => manager.handleReorder(0, 2))
    await editName(activeOnly[0]!, 'Renamed after archive')
    await act(async () => manager.submitRename())
    expect(actions.renameCharacter).not.toHaveBeenCalled()
    await act(async () => order2.resolve({ status: 'success' }))
    expect(actions.renameCharacter).toHaveBeenCalledWith({ id: 1, name: 'Renamed after archive', status: 'archived' })
    await act(async () => rename2.resolve({ status: 'success' }))
  })

  it('refreshes via latest callback on order failure and marks pending rebuild for committed superseded orders', async () => {
    const first = deferAction<{ status: 'success' }>(actions.saveCharacterOrder)
    const second = deferAction<{ status: 'error', message: string }>(actions.saveCharacterOrder)
    const oldRefresh = vi.fn()
    const latestRefresh = vi.fn()

    await renderHarness({ onDataChanged: oldRefresh })
    await act(async () => manager.handleReorder(0, 1))
    await act(async () => manager.handleReorder(0, 2))
    await renderHarness({ onDataChanged: latestRefresh })

    await act(async () => first.resolve({ status: 'success' }))
    expect(signals.markPendingRebuild).toHaveBeenCalledTimes(1)
    expect(signals.notifyDataUpdate).toHaveBeenCalledTimes(1)

    await act(async () => second.resolve({ status: 'error', message: 'Order was not saved' }))
    expect(oldRefresh).not.toHaveBeenCalled()
    expect(latestRefresh).toHaveBeenCalledTimes(1)
    expect(manager.feedback).toEqual({ source: 'order', text: 'Order was not saved', type: 'error' })
  })

  it('recreates order queue under StrictMode, dedupes double delete, and queues delete behind reorder', async () => {
    function Harness() {
      const m = useCharacterManager({ characters })
      return createElement('div', null, createElement('button', {
        onClick: () => m.handleReorder(0, 1),
        type: 'button',
      }, 'Reorder'), createElement('button', {
        onClick: () => {
          m.performDeleteCharacter(characters[0]!)
          m.performDeleteCharacter(characters[0]!)
        },
        type: 'button',
      }, m.isDeletePending ? 'Deleting' : 'Delete twice'))
    }

    await dom.render(createElement(StrictMode, null, createElement(FloatingNoticeProvider, null, createElement(Harness))))
    const order = deferAction<{ status: 'success' }>(actions.saveCharacterOrder)
    actions.deleteCharacterAction.mockResolvedValueOnce({ status: 'success', message: 'Deleted.' })

    await act(async () => dom.container.querySelectorAll('button')[0]!.click())
    await act(async () => dom.container.querySelectorAll('button')[1]!.click())
    expect(actions.deleteCharacterAction).not.toHaveBeenCalled()

    await act(async () => order.resolve({ status: 'success' }))
    await vi.waitFor(() => expect(actions.deleteCharacterAction).toHaveBeenCalledExactlyOnceWith(1))
  })

  it('orders coalesced reorders strictly before a subsequent delete on the unified write queue', async () => {
    const callOrder: string[] = []
    const orderA = createDeferred<{ status: 'success' }>()
    const orderB = createDeferred<{ status: 'success' }>()
    const del = createDeferred<{ status: 'success', message: string }>()

    actions.saveCharacterOrder
      .mockImplementationOnce((p) => {
        callOrder.push(`order:${p.active.join(',')}|${p.archived.join(',')}`)
        return orderA.promise
      })
      .mockImplementationOnce((p) => {
        callOrder.push(`order:${p.active.join(',')}|${p.archived.join(',')}`)
        return orderB.promise
      })
    actions.deleteCharacterAction.mockImplementationOnce((id) => {
      callOrder.push(`delete:${id}`)
      return del.promise
    })

    await renderHarness()
    await act(async () => manager.handleReorder(0, 1))
    await act(async () => manager.handleReorder(1, 2))
    await act(async () => manager.handleReorder(2, 3))
    await act(async () => manager.performDeleteCharacter(characters[2]!))
    expect(callOrder).toEqual(['order:2,1|3'])

    await act(async () => orderA.resolve({ status: 'success' }))
    expect(callOrder).toEqual(['order:2,1|3', 'order:2|3,1'])
    expect(actions.deleteCharacterAction).not.toHaveBeenCalled()

    await act(async () => orderB.resolve({ status: 'success' }))
    expect(callOrder).toEqual(['order:2,1|3', 'order:2|3,1', 'delete:3'])

    await act(async () => del.resolve({ status: 'success', message: 'Deleted.' }))
    expect(manager.orderedCharacters.map(c => c.id)).toEqual([2, 1])
  })

  it('drains in-flight and queued reorders after unmount and fires global signals for every committed write', async () => {
    const orderA = deferAction<{ status: 'success' }>(actions.saveCharacterOrder)
    const orderB = deferAction<{ status: 'success' }>(actions.saveCharacterOrder)
    const onDataChanged = vi.fn()

    await renderHarness({ onDataChanged })
    await act(async () => manager.handleReorder(0, 1))
    await act(async () => manager.handleReorder(1, 2))
    await dom.unmount()

    await act(async () => orderA.resolve({ status: 'success' }))
    await act(async () => orderB.resolve({ status: 'success' }))
    expect(signals.notifyDataUpdate).toHaveBeenCalledTimes(2)
    expect(signals.markPendingRebuild).toHaveBeenCalledTimes(2)
    expect(onDataChanged).not.toHaveBeenCalled()
  })

  it('surfaces rename errors after switching sessions, scopes feedback clearing by source, and exposes synchronous hasPendingMutation', async () => {
    const rename = deferAction<{ status: 'error', message: string }>(actions.renameCharacter)
    const order = deferAction<{ status: 'success' }>(actions.saveCharacterOrder)

    await renderHarness()
    expect(manager.hasPendingMutation()).toBe(false)

    await editName(characters[0]!, 'First conflict')
    let pendingSync = false
    await act(async () => {
      manager.submitRename()
      pendingSync = manager.hasPendingMutation()
    })
    expect(pendingSync).toBe(true)
    await act(async () => manager.handleReorder(0, 1))
    await editName(characters[1]!, 'Second draft')

    await act(async () => rename.resolve({ status: 'error', message: 'First rename failed' }))
    expect(manager.editing).toEqual({ id: 2, value: 'Second draft' })
    expect(manager.feedback).toEqual({ source: 'rename', text: 'First rename failed', type: 'error' })

    // Unrelated order success must keep rename error and active edit session intact.
    await act(async () => order.resolve({ status: 'success' }))
    expect(manager.feedback).toEqual({ source: 'rename', text: 'First rename failed', type: 'error' })
    expect(manager.editing).toEqual({ id: 2, value: 'Second draft' })
    expect(manager.hasPendingMutation()).toBe(false)
  })

  it('persists error toasts when closed or unmounted, clears on retry success, and clears dialog feedback on reopen', async () => {
    vi.useFakeTimers()
    const orderClosed = deferAction<{ status: 'error', message: string }>(actions.saveCharacterOrder)
    actions.saveCharacterOrder.mockResolvedValueOnce({ status: 'success' })

    await renderHarness({ isOpen: true })
    await act(async () => manager.handleReorder(0, 1))
    await renderHarness({ isOpen: false })
    await act(async () => orderClosed.resolve({ status: 'error', message: 'Reorder failed offline' }))
    expect(manager.feedback).toBeNull()
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Reorder failed offline')

    await act(async () => vi.advanceTimersByTime(5000))
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Reorder failed offline')

    await act(async () => manager.handleReorder(0, 1))
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).not.toContain('Reorder failed offline')

    // Reopening clears prior dialog feedback; SPA unmount while FloatingNoticeProvider stays mounted still pushes error toast.
    actions.addCharacterAction.mockResolvedValueOnce({ status: 'error', message: 'Old error' })
    await renderHarness({ isOpen: true })
    await act(async () => {
      await manager.createCharacter('First', 'active')
    })
    expect(manager.feedback?.text).toBe('Old error')
    await renderHarness({ isOpen: false })
    await renderHarness({ isOpen: true })
    expect(manager.feedback).toBeNull()

    const orderUnmounted = deferAction<{ status: 'error', message: string }>(actions.saveCharacterOrder)
    const onDataChanged = vi.fn()
    await dom.render(createElement(RouteHarness, { mounted: true, onDataChanged }))
    await act(async () => manager.handleReorder(0, 1))
    await dom.render(createElement(RouteHarness, { mounted: false, onDataChanged }))
    await act(async () => orderUnmounted.resolve({ status: 'error', message: 'Failed after route switch' }))
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Failed after route switch')
    expect(onDataChanged).not.toHaveBeenCalled()
  })

  it('closes uncommitted delete confirmation when stale, but preserves an in-flight delete', async () => {
    await renderHarness({ isDataStale: false })
    await act(async () => manager.handleRequestDelete(characters[0]!))
    expect(manager.confirmingCharacter).toEqual(characters[0])

    await renderHarness({ isDataStale: true })
    expect(manager.confirmingCharacter).toBeNull()
    await renderHarness({ isDataStale: false })
    expect(manager.confirmingCharacter).toBeNull()

    const del = deferAction<{ status: 'success', message: string }>(actions.deleteCharacterAction)
    await act(async () => manager.handleRequestDelete(characters[0]!))
    await act(async () => manager.performDeleteCharacter(characters[0]!))
    await renderHarness({ isDataStale: true })
    expect(manager.isDeletePending).toBe(true)
    expect(manager.confirmingCharacter).toEqual(characters[0])

    await act(async () => del.resolve({ status: 'success', message: 'Deleted.' }))
    expect(manager.isDeletePending).toBe(false)
    expect(manager.confirmingCharacter).toBeNull()
  })
})
