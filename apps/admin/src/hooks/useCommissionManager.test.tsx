// @vitest-environment jsdom
import type { CharacterRow } from '@commission-index/domain'
import { act, createElement, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCommissionManager } from './useCommissionManager'

const actions = vi.hoisted(() => ({
  deleteCharacterAction: vi.fn(),
  renameCharacter: vi.fn(),
  saveCharacterOrder: vi.fn(),
}))
const storage = vi.hoisted(() => ({
  safeStorageSet: vi.fn(),
}))
const signals = vi.hoisted(() => ({
  markPendingRebuild: vi.fn(),
  notifyDataUpdate: vi.fn(),
}))

vi.mock('../lib/adminActions', () => actions)
vi.mock('../lib/storageHelper', () => storage)
vi.mock('../lib/pendingRebuildSignal', () => ({ markPendingRebuild: signals.markPendingRebuild }))
vi.mock('../lib/dataUpdateSignal', () => ({ notifyDataUpdate: signals.notifyDataUpdate }))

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
    commissionCount: 0,
  },
]
const commissions: [] = []

describe('useCommissionManager request lifecycle', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  let manager: ReturnType<typeof useCommissionManager>

  function RenameHarness({ rows = characters, onDataChanged }: { rows?: CharacterRow[], onDataChanged?: () => void }) {
    manager = useCommissionManager({ characters: rows, commissions, onDataChanged })
    return createElement('output', null, manager.feedback?.text)
  }

  const editName = async (character: CharacterRow, value: string) => {
    await act(async () => manager.startEditingName(character))
    await act(async () => manager.handleRenameChange(value))
  }

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    actions.saveCharacterOrder.mockReset().mockResolvedValue({ status: 'success' })
    actions.deleteCharacterAction.mockReset()
    actions.renameCharacter.mockReset()
    storage.safeStorageSet.mockReset().mockReturnValue(true)
    signals.markPendingRebuild.mockReset()
    signals.notifyDataUpdate.mockReset()
    window.localStorage.clear()
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
  })

  it('preserves stored disclosures until bootstrap data is ready', async () => {
    window.localStorage.setItem('admin-existing-open', JSON.stringify({
      ids: [1],
      timestamp: Date.now(),
    }))
    function BootstrapHarness({ ready }: { ready: boolean }) {
      const m = useCommissionManager({
        characters: ready
          ? characters
          : [],
        commissions,
        isDataReady: ready,
      })
      return createElement('output', null, [...m.openIds].join(','))
    }
    await act(async () => root.render(createElement(BootstrapHarness, { ready: false })))
    expect(container.textContent).toBe('1')
    expect(JSON.parse(window.localStorage.getItem('admin-existing-open')!).ids).toEqual([1])
    await act(async () => root.render(createElement(BootstrapHarness, { ready: true })))
    expect(container.textContent).toBe('1')
  })

  it('isolates rename edit sessions, deduplicates pending Enter+blur submits, and retains failed drafts for retry', async () => {
    let finish!: (result: { status: 'success', message: string }) => void
    actions.renameCharacter.mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve
    }))
    await act(async () => root.render(createElement(RenameHarness)))

    await editName(characters[0]!, 'First renamed')
    await act(async () => manager.submitRename())
    await act(async () => manager.submitRename()) // blur after Enter while pending
    await editName(characters[1]!, 'Second draft')
    await act(async () => finish({ status: 'success', message: 'First saved' }))
    expect(actions.renameCharacter).toHaveBeenCalledTimes(1)
    expect(manager.editing).toEqual({ id: 2, value: 'Second draft' })
    expect(manager.orderedCharacters.find(c => c.id === 1)?.name).toBe('First renamed')

    actions.renameCharacter.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({ status: 'success' })
    await act(async () => manager.submitRename())
    expect(manager.editing).toEqual({ id: 2, value: 'Second draft' })
    expect(manager.feedback?.type).toBe('error')
    await act(async () => manager.submitRename())
    expect(manager.orderedCharacters.find(c => c.id === 2)?.name).toBe('Second draft')
    expect(manager.editing).toBeNull()
  })

  it('serializes rename↔reorder on the shared queue in both directions and protects local order against stale bootstrap', async () => {
    let finishRename!: (result: { status: 'success' }) => void
    let finishOrder!: (result: { status: 'success' }) => void
    const renamedActive = characters.map(c => (c.id === 1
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
    await act(async () => root.render(createElement(RenameHarness, { onDataChanged: oldRefresh })))

    await editName(characters[0]!, 'Renamed')
    await act(async () => manager.submitRename())
    await act(async () => manager.handleReorder(0, 2))
    expect(actions.saveCharacterOrder).not.toHaveBeenCalled()

    await act(async () => finishRename({ status: 'success' }))
    expect(actions.saveCharacterOrder).toHaveBeenCalledWith({
      active: [2],
      archived: [1],
    })
    // Stale bootstrap from another tab updates names/counts without reverting local archive order.
    const staleRows = renamedActive.map(c => (c.id === 2
      ? { ...c, name: 'Second refreshed', commissionCount: 3 }
      : c))
    await act(async () => root.render(createElement(RenameHarness, { rows: staleRows, onDataChanged: latestRefresh })))
    expect(manager.activeCount).toBe(1)
    expect(manager.orderedCharacters[0]).toMatchObject({ id: 2, name: 'Second refreshed', commissionCount: 3 })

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
    await act(async () => root.render(createElement(RenameHarness)))
    await act(async () => manager.handleReorder(0, 2))
    await editName(characters[0]!, 'Renamed after archive')
    await act(async () => manager.submitRename())
    expect(actions.renameCharacter).not.toHaveBeenCalled()
    await act(async () => finishOrder({ status: 'success' }))
    expect(actions.renameCharacter).toHaveBeenCalledWith({ id: 1, name: 'Renamed after archive', status: 'archived' })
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

    await act(async () => root.render(createElement(RenameHarness, { onDataChanged: oldRefresh })))
    await act(async () => manager.handleReorder(0, 1))
    await act(async () => manager.handleReorder(0, 2))
    await act(async () => root.render(createElement(RenameHarness, { onDataChanged: latestRefresh })))

    await act(async () => finishFirst({ status: 'success' }))
    expect(signals.markPendingRebuild).toHaveBeenCalledTimes(1)
    expect(signals.notifyDataUpdate).toHaveBeenCalledTimes(1)

    await act(async () => finishSecond({ status: 'error', message: 'Order was not saved' }))
    expect(oldRefresh).not.toHaveBeenCalled()
    expect(latestRefresh).toHaveBeenCalledTimes(1)
    expect(actions.saveCharacterOrder).toHaveBeenCalledTimes(2)
    expect(manager.feedback).toEqual({ text: 'Order was not saved', type: 'error' })
  })

  it('recreates order queue under StrictMode, dedupes double delete, and queues delete behind reorder', async () => {
    function Harness() {
      const m = useCommissionManager({ characters, commissions })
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

    await act(async () => root.render(createElement(StrictMode, null, createElement(Harness))))
    let finishOrder!: (result: { status: 'success' }) => void
    actions.saveCharacterOrder.mockImplementationOnce(() => new Promise((resolve) => {
      finishOrder = resolve
    }))
    actions.deleteCharacterAction.mockResolvedValueOnce({ status: 'success', message: 'Deleted.' })

    await act(async () => container.querySelectorAll('button')[0]!.click())
    await act(async () => container.querySelectorAll('button')[1]!.click())
    expect(actions.deleteCharacterAction).not.toHaveBeenCalled()

    await act(async () => finishOrder({ status: 'success' }))
    await vi.waitFor(() => expect(actions.deleteCharacterAction).toHaveBeenCalledExactlyOnceWith(1))
  })
})
