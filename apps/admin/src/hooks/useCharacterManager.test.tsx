// @vitest-environment jsdom
import type { CharacterRow } from '@commission-index/domain'
import { act, createElement, StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FloatingNoticeProvider } from '../components/FloatingNotice'
import { createDomHarness } from '../test/domHarness'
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
  {
    id: 1,
    name: 'First',
    status: 'active',
    sortOrder: 0,
    commissionCount: 2,
  },
  {
    id: 2,
    name: 'Second',
    status: 'active',
    sortOrder: 1,
    commissionCount: 0,
  },
  {
    id: 3,
    name: 'Third',
    status: 'archived',
    sortOrder: 2,
    commissionCount: 1,
  },
]

describe('useCharacterManager request lifecycle', () => {
  const dom = createDomHarness()
  let manager: ReturnType<typeof useCharacterManager>

  function ManagerHarness({
    isDataStale = false,
    isOpen = true,
    rows = characters,
    onDataChanged,
  }: {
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

  const renderHarness = (props?: {
    isDataStale?: boolean
    isOpen?: boolean
    rows?: CharacterRow[]
    onDataChanged?: () => void
  }) =>
    dom.render(createElement(FloatingNoticeProvider, null, createElement(ManagerHarness, props)))

  const editName = async (character: CharacterRow, value: string) => {
    await act(async () => manager.startEditingName(character))
    await act(async () => manager.handleRenameChange(value))
  }

  beforeEach(() => {
    actions.addCharacterAction.mockReset().mockResolvedValue({ status: 'success', message: 'Character created.' })
    actions.saveCharacterOrder.mockReset().mockResolvedValue({ status: 'success' })
    actions.deleteCharacterAction.mockReset().mockResolvedValue({ status: 'success', message: 'Deleted.' })
    actions.renameCharacter.mockReset().mockResolvedValue({ status: 'success', message: 'Updated.' })
    signals.markPendingRebuild.mockReset()
    signals.notifyDataUpdate.mockReset()
  })

  afterEach(async () => {
    await dom.unmount()
  })

  it('tracks active/archived counts and updates them optimistically when moving across divider', async () => {
    await renderHarness()
    expect(manager.activeCount).toBe(2)
    expect(manager.archivedCount).toBe(1)
    expect(manager.orderedCharacters.map(c => c.id)).toEqual([1, 2, 3])

    // List is [1, 2, divider, 3]; moving index 1 -> 2 places 2 after the divider.
    await act(async () => manager.handleReorder(1, 2))
    expect(manager.activeCount).toBe(1)
    expect(manager.archivedCount).toBe(2)
    expect(actions.saveCharacterOrder).toHaveBeenCalledWith({
      active: [1],
      archived: [2, 3],
    })
  })

  it('creates characters on the shared write queue, dedupes concurrent submits, and reports toast/error state', async () => {
    let finishOrder!: (result: { status: 'success' }) => void
    let finishCreate!: (result: { status: 'success', message: string }) => void
    const onDataChanged = vi.fn()
    actions.saveCharacterOrder.mockImplementationOnce(() => new Promise((resolve) => {
      finishOrder = resolve
    }))
    actions.addCharacterAction.mockImplementationOnce(() => new Promise((resolve) => {
      finishCreate = resolve
    }))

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

    await act(async () => finishOrder({ status: 'success' }))
    expect(actions.addCharacterAction).toHaveBeenCalledTimes(1)
    const submittedFormData = actions.addCharacterAction.mock.calls[0]![1] as FormData
    expect(submittedFormData.get('name')).toBe('New Hero')
    expect(submittedFormData.get('status')).toBe('archived')

    let firstResult = false
    await act(async () => {
      finishCreate({ status: 'success', message: 'Hero added.' })
      firstResult = await firstPromise
    })
    expect(firstResult).toBe(true)
    expect(manager.isCreatePending).toBe(false)
    expect(manager.feedback).toBeNull()
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Hero added.')
    expect(signals.notifyDataUpdate).toHaveBeenCalledTimes(2)
    expect(signals.markPendingRebuild).toHaveBeenCalledTimes(2)
    expect(onDataChanged).toHaveBeenCalledTimes(2)

    // Error response sets feedback and returns false.
    actions.addCharacterAction.mockResolvedValueOnce({ status: 'error', message: 'Name already exists' })
    let failedResult = true
    await act(async () => {
      failedResult = await manager.createCharacter('First', 'active')
    })
    expect(failedResult).toBe(false)
    expect(manager.feedback).toEqual({ source: 'create', text: 'Name already exists', type: 'error' })

    // Blank name is ignored without sending a request.
    let blankResult = true
    await act(async () => {
      blankResult = await manager.createCharacter('   ', 'active')
    })
    expect(blankResult).toBe(false)
    expect(actions.addCharacterAction).toHaveBeenCalledTimes(2)
  })

  it('isolates rename edit sessions, deduplicates pending Enter+blur submits, and retains failed drafts for retry', async () => {
    let finish!: (result: { status: 'success', message: string }) => void
    actions.renameCharacter.mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve
    }))
    await renderHarness()

    await editName(characters[0]!, 'First renamed')
    await act(async () => manager.submitRename())
    await act(async () => manager.submitRename()) // blur after Enter while pending
    await editName(characters[1]!, 'Second draft')
    await act(async () => finish({ status: 'success', message: 'First saved' }))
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
    expect(manager.feedback).toBeNull()
  })

  it('serializes rename↔reorder on the shared queue in both directions and protects local order against stale bootstrap', async () => {
    const activeOnly = characters.slice(0, 2)
    let finishRename!: (result: { status: 'success' }) => void
    let finishOrder!: (result: { status: 'success' }) => void
    const renamedActive = activeOnly.map(c => (c.id === 1
      ? { ...c, name: 'Renamed' }
      : c))
    const oldRefresh = vi.fn()
    const latestRefresh = vi.fn()

    actions.renameCharacter.mockImplementationOnce(() => new Promise((resolve) => {
      finishRename = resolve
    }))
    actions.saveCharacterOrder.mockImplementationOnce(() => new Promise((resolve) => {
      finishOrder = resolve
    }))
    await renderHarness({ rows: activeOnly, onDataChanged: oldRefresh })

    await editName(activeOnly[0]!, 'Renamed')
    await act(async () => manager.submitRename())
    await act(async () => manager.handleReorder(0, 2))
    expect(actions.saveCharacterOrder).not.toHaveBeenCalled()

    await act(async () => finishRename({ status: 'success' }))
    expect(actions.saveCharacterOrder).toHaveBeenCalledWith({
      active: [2],
      archived: [1],
    })

    // Stale bootstrap updates metadata/additions without reverting local archive order.
    const staleRows: CharacterRow[] = [
      ...renamedActive.map(c => (c.id === 2
        ? { ...c, name: 'Second refreshed', commissionCount: 3 }
        : c)),
      {
        id: 4,
        name: 'Added elsewhere',
        status: 'active',
        sortOrder: 2,
        commissionCount: 0,
      },
    ]
    await renderHarness({ rows: staleRows, onDataChanged: latestRefresh })
    expect(manager.activeCount).toBe(2)
    expect(manager.archivedCount).toBe(1)
    expect(manager.orderedCharacters[0]).toMatchObject({ id: 2, name: 'Second refreshed', commissionCount: 3 })
    expect(manager.orderedCharacters[1]).toMatchObject({ id: 4, name: 'Added elsewhere' })
    expect(manager.orderedCharacters[2]).toMatchObject({ id: 1, name: 'Renamed' })

    await act(async () => finishOrder({ status: 'success' }))
    expect(oldRefresh).not.toHaveBeenCalled()
    expect(latestRefresh).toHaveBeenCalledTimes(1)

    // Reverse direction: reorder then rename sends fresh archived status.
    actions.renameCharacter.mockClear()
    actions.saveCharacterOrder.mockImplementationOnce(() => new Promise((resolve) => {
      finishOrder = resolve
    }))
    actions.renameCharacter.mockImplementationOnce(() => new Promise((resolve) => {
      finishRename = resolve
    }))
    await renderHarness({ rows: activeOnly })
    await act(async () => manager.handleReorder(0, 2))
    await editName(activeOnly[0]!, 'Renamed after archive')
    await act(async () => manager.submitRename())
    expect(actions.renameCharacter).not.toHaveBeenCalled()
    await act(async () => finishOrder({ status: 'success' }))
    expect(actions.renameCharacter).toHaveBeenCalledWith({
      id: 1,
      name: 'Renamed after archive',
      status: 'archived',
    })
    await act(async () => finishRename({ status: 'success' }))
  })

  it('refreshes via latest callback on order failure and marks pending rebuild for committed superseded orders', async () => {
    let finishFirst!: (result: { status: 'success' }) => void
    let finishSecond!: (result: { status: 'error', message: string }) => void
    const oldRefresh = vi.fn()
    const latestRefresh = vi.fn()
    actions.saveCharacterOrder
      .mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishSecond = resolve }))

    await renderHarness({ onDataChanged: oldRefresh })
    await act(async () => manager.handleReorder(0, 1))
    await act(async () => manager.handleReorder(0, 2))
    await renderHarness({ onDataChanged: latestRefresh })

    await act(async () => finishFirst({ status: 'success' }))
    expect(signals.markPendingRebuild).toHaveBeenCalledTimes(1)
    expect(signals.notifyDataUpdate).toHaveBeenCalledTimes(1)

    await act(async () => finishSecond({ status: 'error', message: 'Order was not saved' }))
    expect(oldRefresh).not.toHaveBeenCalled()
    expect(latestRefresh).toHaveBeenCalledTimes(1)
    expect(actions.saveCharacterOrder).toHaveBeenCalledTimes(2)
    expect(manager.feedback).toEqual({ source: 'order', text: 'Order was not saved', type: 'error' })
  })

  it('recreates order queue under StrictMode, dedupes double delete, and queues delete behind reorder', async () => {
    function Harness() {
      const m = useCharacterManager({ characters })
      return createElement(
        'div',
        null,
        createElement('button', {
          onClick: () => m.handleReorder(0, 1),
          type: 'button',
        }, 'Reorder'),
        createElement('button', {
          onClick: () => {
            m.performDeleteCharacter(characters[0]!)
            m.performDeleteCharacter(characters[0]!)
          },
          type: 'button',
        }, m.isDeletePending
          ? 'Deleting'
          : 'Delete twice'),
      )
    }

    await dom.render(createElement(StrictMode, null, createElement(FloatingNoticeProvider, null, createElement(Harness))))
    let finishOrder!: (result: { status: 'success' }) => void
    actions.saveCharacterOrder.mockImplementationOnce(() => new Promise((resolve) => {
      finishOrder = resolve
    }))
    actions.deleteCharacterAction.mockResolvedValueOnce({ status: 'success', message: 'Deleted.' })

    await act(async () => dom.container.querySelectorAll('button')[0]!.click())
    await act(async () => dom.container.querySelectorAll('button')[1]!.click())
    expect(actions.deleteCharacterAction).not.toHaveBeenCalled()

    await act(async () => finishOrder({ status: 'success' }))
    await vi.waitFor(() => expect(actions.deleteCharacterAction).toHaveBeenCalledExactlyOnceWith(1))
  })

  it('orders coalesced reorders strictly before a subsequent delete on the unified write queue', async () => {
    const callOrder: string[] = []
    let finishOrderA!: (result: { status: 'success' }) => void
    let finishOrderB!: (result: { status: 'success' }) => void
    let finishDelete!: (result: { status: 'success', message: string }) => void

    actions.saveCharacterOrder
      .mockImplementationOnce((payload) => {
        callOrder.push(`order:${payload.active.join(',')}|${payload.archived.join(',')}`)
        return new Promise((resolve) => {
          finishOrderA = resolve
        })
      })
      .mockImplementationOnce((payload) => {
        callOrder.push(`order:${payload.active.join(',')}|${payload.archived.join(',')}`)
        return new Promise((resolve) => {
          finishOrderB = resolve
        })
      })
    actions.deleteCharacterAction.mockImplementationOnce((id) => {
      callOrder.push(`delete:${id}`)
      return new Promise((resolve) => {
        finishDelete = resolve
      })
    })

    await renderHarness()

    // Reorder A (in flight): [2, 1, divider, 3]
    await act(async () => manager.handleReorder(0, 1))
    // Reorder B (queued) then B2 (coalesces into B): [2, divider, 1, 3] then [2, divider, 3, 1]
    await act(async () => manager.handleReorder(1, 2))
    await act(async () => manager.handleReorder(2, 3))
    // Delete C queued AFTER coalesced reorder B2
    await act(async () => manager.performDeleteCharacter(characters[2]!))

    expect(callOrder).toEqual(['order:2,1|3'])

    await act(async () => finishOrderA({ status: 'success' }))
    expect(callOrder).toEqual([
      'order:2,1|3',
      'order:2|3,1',
    ])
    expect(actions.deleteCharacterAction).not.toHaveBeenCalled()

    await act(async () => finishOrderB({ status: 'success' }))
    expect(callOrder).toEqual([
      'order:2,1|3',
      'order:2|3,1',
      'delete:3',
    ])

    await act(async () => finishDelete({ status: 'success', message: 'Deleted.' }))
    expect(manager.orderedCharacters.map(c => c.id)).toEqual([2, 1])
  })

  it('drains in-flight and queued reorders after unmount and fires global signals for every committed write', async () => {
    let finishOrderA!: (result: { status: 'success' }) => void
    let finishOrderB!: (result: { status: 'success' }) => void
    const onDataChanged = vi.fn()

    actions.saveCharacterOrder
      .mockImplementationOnce(() => new Promise((resolve) => { finishOrderA = resolve }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishOrderB = resolve }))

    await renderHarness({ onDataChanged })

    await act(async () => manager.handleReorder(0, 1))
    await act(async () => manager.handleReorder(1, 2))

    await dom.unmount()

    await act(async () => finishOrderA({ status: 'success' }))
    expect(signals.notifyDataUpdate).toHaveBeenCalledTimes(1)
    expect(signals.markPendingRebuild).toHaveBeenCalledTimes(1)
    expect(actions.saveCharacterOrder).toHaveBeenCalledTimes(2)

    await act(async () => finishOrderB({ status: 'success' }))
    expect(signals.notifyDataUpdate).toHaveBeenCalledTimes(2)
    expect(signals.markPendingRebuild).toHaveBeenCalledTimes(2)
    expect(onDataChanged).not.toHaveBeenCalled()
  })

  it('surfaces rename errors even after switching to another edit session and exposes synchronous hasPendingMutation', async () => {
    let finishRename!: (result: { status: 'error', message: string }) => void
    actions.renameCharacter.mockImplementationOnce(() => new Promise((resolve) => {
      finishRename = resolve
    }))

    await renderHarness()
    expect(manager.hasPendingMutation()).toBe(false)

    await editName(characters[0]!, 'First conflict')
    let pendingSync = false
    await act(async () => {
      manager.submitRename()
      pendingSync = manager.hasPendingMutation()
    })
    expect(pendingSync).toBe(true)
    expect(manager.isRenamePending).toBe(true)

    // User switches to editing another row before the first rename settles.
    await editName(characters[1]!, 'Second draft')
    await act(async () => finishRename({ status: 'error', message: 'First rename failed' }))

    expect(manager.editing).toEqual({ id: 2, value: 'Second draft' })
    expect(manager.feedback).toEqual({ source: 'rename', text: 'First rename failed', type: 'error' })
    expect(manager.hasPendingMutation()).toBe(false)
    expect(manager.isRenamePending).toBe(false)
  })

  it('persists error toasts past 2500ms when closed, clears them on retry success, and clears dialog feedback on reopen', async () => {
    vi.useFakeTimers()
    try {
      let finishOrder!: (result: { status: 'error', message: string }) => void
      actions.saveCharacterOrder
        .mockImplementationOnce(() => new Promise((resolve) => {
          finishOrder = resolve
        }))
        .mockResolvedValueOnce({ status: 'success' })

      await renderHarness({ isOpen: true })
      await act(async () => manager.handleReorder(0, 1))
      await renderHarness({ isOpen: false })

      await act(async () => finishOrder({ status: 'error', message: 'Reorder failed offline' }))
      expect(manager.feedback).toBeNull()
      expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Reorder failed offline')

      // Error toast must persist past the 2500ms default auto-dismiss duration.
      await act(async () => {
        vi.advanceTimersByTime(5000)
      })
      expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Reorder failed offline')

      // A subsequent successful reorder dismisses the error toast.
      await act(async () => manager.handleReorder(0, 1))
      expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).not.toContain('Reorder failed offline')

      // Reopening clears any prior dialog feedback cleanly.
      actions.addCharacterAction.mockResolvedValueOnce({ status: 'error', message: 'Old error' })
      await renderHarness({ isOpen: true })
      await act(async () => {
        await manager.createCharacter('First', 'active')
      })
      expect(manager.feedback).toEqual({ source: 'create', text: 'Old error', type: 'error' })
      await renderHarness({ isOpen: false })
      await renderHarness({ isOpen: true })
      expect(manager.feedback).toBeNull()
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('pushes an error toast if an in-flight reorder fails after SPA unmount while root FloatingNoticeProvider stays mounted', async () => {
    let finishOrder!: (result: { status: 'error', message: string }) => void
    const onDataChanged = vi.fn()
    actions.saveCharacterOrder.mockImplementationOnce(() => new Promise((resolve) => {
      finishOrder = resolve
    }))

    function RouteHarness({ mounted }: { mounted: boolean }) {
      return createElement(
        FloatingNoticeProvider,
        null,
        mounted
          ? createElement(ManagerHarness, { isOpen: false, onDataChanged })
          : createElement('div', null, 'Other route'),
      )
    }

    await dom.render(createElement(RouteHarness, { mounted: true }))
    await act(async () => manager.handleReorder(0, 1))
    await dom.render(createElement(RouteHarness, { mounted: false }))

    await act(async () => finishOrder({ status: 'error', message: 'Reorder failed after route switch' }))
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Reorder failed after route switch')
    expect(onDataChanged).not.toHaveBeenCalled()
  })

  it('blocks create, reorder, rename, and delete mutations while isDataStale is true', async () => {
    await renderHarness({ isDataStale: true })

    let created = true
    await act(async () => {
      created = await manager.createCharacter('Blocked', 'active')
    })
    expect(created).toBe(false)

    await act(async () => manager.handleReorder(0, 1))
    await editName(characters[0]!, 'Blocked rename')
    await act(async () => manager.submitRename())
    await act(async () => manager.handleRequestDelete(characters[0]!))
    await act(async () => manager.performDeleteCharacter(characters[0]!))

    expect(actions.addCharacterAction).not.toHaveBeenCalled()
    expect(actions.saveCharacterOrder).not.toHaveBeenCalled()
    expect(actions.renameCharacter).not.toHaveBeenCalled()
    expect(actions.deleteCharacterAction).not.toHaveBeenCalled()
    expect(manager.confirmingCharacter).toBeNull()
    expect(manager.orderedCharacters.map(c => c.id)).toEqual([1, 2, 3])
  })

  it('scopes error feedback clearing by operation source so an unrelated order success keeps rename error and draft', async () => {
    let finishRename!: (result: { status: 'error', message: string }) => void
    let finishOrder!: (result: { status: 'success' }) => void
    actions.renameCharacter.mockImplementationOnce(() => new Promise((resolve) => {
      finishRename = resolve
    }))
    actions.saveCharacterOrder.mockImplementationOnce(() => new Promise((resolve) => {
      finishOrder = resolve
    }))

    await renderHarness()

    await editName(characters[0]!, 'First conflict')
    await act(async () => manager.submitRename())
    await act(async () => manager.handleReorder(0, 1))

    await act(async () => finishRename({ status: 'error', message: 'Duplicate name' }))
    expect(manager.feedback).toEqual({ source: 'rename', text: 'Duplicate name', type: 'error' })
    expect(manager.editing).toEqual({ id: 1, value: 'First conflict' })

    await act(async () => finishOrder({ status: 'success' }))
    expect(manager.feedback).toEqual({ source: 'rename', text: 'Duplicate name', type: 'error' })
    expect(manager.editing).toEqual({ id: 1, value: 'First conflict' })
  })

  it('closes an uncommitted delete confirmation when isDataStale becomes true, but keeps an in-flight delete pending', async () => {
    await renderHarness({ isDataStale: false })

    await act(async () => manager.handleRequestDelete(characters[0]!))
    expect(manager.confirmingCharacter).toEqual(characters[0])

    // Cross-tab staleness dismisses the uncommitted confirmation and keeps it closed after refresh.
    await renderHarness({ isDataStale: true })
    expect(manager.confirmingCharacter).toBeNull()
    await renderHarness({ isDataStale: false })
    expect(manager.confirmingCharacter).toBeNull()

    // Once delete is already in flight, becoming stale must not clear confirmingCharacter prematurely.
    let finishDelete!: (result: { status: 'success', message: string }) => void
    actions.deleteCharacterAction.mockImplementationOnce(() => new Promise((resolve) => {
      finishDelete = resolve
    }))
    await act(async () => manager.handleRequestDelete(characters[0]!))
    await act(async () => manager.performDeleteCharacter(characters[0]!))
    expect(manager.isDeletePending).toBe(true)
    expect(manager.confirmingCharacter).toEqual(characters[0])

    await renderHarness({ isDataStale: true })
    expect(manager.isDeletePending).toBe(true)
    expect(manager.confirmingCharacter).toEqual(characters[0])

    await act(async () => finishDelete({ status: 'success', message: 'Deleted.' }))
    expect(manager.isDeletePending).toBe(false)
    expect(manager.confirmingCharacter).toBeNull()
  })
})
