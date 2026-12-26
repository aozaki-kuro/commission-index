// @vitest-environment jsdom
import type { CharacterRow } from '@commission-index/domain'
import { act, useRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDomHarness, setInputValue } from '../../test/domHarness'
import { FloatingNoticeProvider } from '../FloatingNotice'
import { CharacterManagerDialog } from './CharacterManagerDialog'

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

vi.mock('../../lib/adminActions', () => actions)
vi.mock('../../lib/pendingRebuildSignal', () => ({ markPendingRebuild: signals.markPendingRebuild }))
vi.mock('../../lib/dataUpdateSignal', () => ({ notifyDataUpdate: signals.notifyDataUpdate }))

const initialCharacters: CharacterRow[] = [
  {
    id: 1,
    name: 'First',
    status: 'active',
    sortOrder: 0,
    commissionCount: 3,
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
    name: 'Archived Hero',
    status: 'archived',
    sortOrder: 2,
    commissionCount: 0,
  },
]

function DialogHarness({
  autoFocusCreate = false,
  characters = initialCharacters,
  initialOpen = true,
  isDataStale = false,
  onDataChanged,
  onRetryRefresh,
}: {
  autoFocusCreate?: boolean
  characters?: CharacterRow[]
  initialOpen?: boolean
  isDataStale?: boolean
  onDataChanged?: () => void
  onRetryRefresh?: () => void
}) {
  const [open, setOpen] = useState(initialOpen)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  return (
    <FloatingNoticeProvider>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Open character manager"
        onClick={() => setOpen(true)}
      >
        Manage characters
      </button>
      <CharacterManagerDialog
        autoFocusCreate={autoFocusCreate}
        characters={characters}
        isDataStale={isDataStale}
        onDataChanged={onDataChanged}
        onOpenChange={setOpen}
        onRetryRefresh={onRetryRefresh}
        open={open}
        returnFocusRef={triggerRef}
      />
    </FloatingNoticeProvider>
  )
}

describe('character manager dialog', () => {
  const dom = createDomHarness()
  const onDataChanged = vi.fn()

  beforeEach(() => {
    actions.addCharacterAction.mockReset().mockResolvedValue({ status: 'success', message: 'Character saved.' })
    actions.deleteCharacterAction.mockReset().mockResolvedValue({ status: 'success', message: 'Character deleted.' })
    actions.renameCharacter.mockReset().mockResolvedValue({ status: 'success', message: 'Character updated.' })
    actions.saveCharacterOrder.mockReset().mockResolvedValue({ status: 'success' })
    signals.markPendingRebuild.mockReset()
    signals.notifyDataUpdate.mockReset()
    onDataChanged.mockReset()
  })

  afterEach(async () => {
    await dom.unmount()
  })

  const getDialog = () => document.querySelector<HTMLElement>('[role="dialog"]:not([data-slot="toast-root"])')
  const clickMenuItem = async (triggerSelector: string, itemLabel: string) => {
    await act(async () => document.querySelector<HTMLButtonElement>(triggerSelector)!.click())
    await act(async () => [
      ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ].find(item => item.textContent?.trim() === itemLabel)!.click())
  }

  it('auto-focuses create input when requested, creates a character, locks dismissal while pending, and stays open', async () => {
    let finishCreate!: (result: { status: 'success', message: string }) => void
    actions.addCharacterAction.mockImplementationOnce(() => new Promise((resolve) => {
      finishCreate = resolve
    }))

    await dom.render(<DialogHarness autoFocusCreate onDataChanged={onDataChanged} />)

    const dialog = getDialog()!
    const nameInput = dialog.querySelector<HTMLInputElement>('#manage-character-name')!
    await vi.waitFor(() => expect(document.activeElement).toBe(nameInput))

    await setInputValue(nameInput, 'Lucia')
    const form = dialog.querySelector('form')!
    await act(async () => {
      form.requestSubmit()
    })

    // Pending create locks close button, Done button, and Escape dismissal.
    expect(dialog.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.disabled).toBe(true)
    expect([
      ...dialog.querySelectorAll<HTMLButtonElement>('button'),
    ].find(button => button.textContent === 'Done')!.disabled).toBe(true)
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(getDialog()).toBe(dialog)

    await act(async () => finishCreate({ status: 'success', message: 'Lucia added.' }))
    expect(getDialog()).toBe(dialog)
    expect(nameInput.value).toBe('')
    expect(onDataChanged).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Lucia added.')
  })

  it('renders create errors inside DialogNoticeSlot and keeps the typed draft for retry', async () => {
    actions.addCharacterAction.mockResolvedValueOnce({ status: 'error', message: 'Duplicate character name' })
    await dom.render(<DialogHarness />)

    const dialog = getDialog()!
    const nameInput = dialog.querySelector<HTMLInputElement>('#manage-character-name')!
    await setInputValue(nameInput, 'First')
    await act(async () => {
      dialog.querySelector('form')!.requestSubmit()
    })

    expect(nameInput.value).toBe('First')
    expect(dialog.querySelector('[data-notice-viewport="dialog"]')?.textContent).toContain('Duplicate character name')

    await act(async () => {
      dialog.querySelector<HTMLButtonElement>('[aria-label="Dismiss notification"]')!.click()
    })
    expect(dialog.querySelector('[data-notice-viewport="dialog"]')?.textContent).toBe('')
  })

  it('marks only archived rows, exposes sr-only status labels, and shows footer counts', async () => {
    await dom.render(<DialogHarness />)
    const dialog = getDialog()!

    const list = dialog.querySelector('[role="list"][aria-label="Characters"]')
    expect(list).not.toBeNull()

    const firstRow = dialog.querySelector('#admin-character-manage-1')!
    const archivedRow = dialog.querySelector('#admin-character-manage-3')!
    expect(firstRow.getAttribute('role')).toBe('listitem')
    expect(firstRow.getAttribute('aria-label')).toBe('First')
    expect(firstRow.getAttribute('aria-describedby')).toBe('admin-character-manage-1-status')
    expect(firstRow.getAttribute('data-character-manage-id')).toBe('1')
    expect(firstRow.getAttribute('data-character-status')).toBe('active')
    expect(firstRow.querySelector('[data-character-status-icon="true"]')).toBeNull()
    expect(firstRow.querySelector('[data-character-status-label="true"]')?.textContent).toBe('Active')

    expect(archivedRow.getAttribute('role')).toBe('listitem')
    expect(archivedRow.getAttribute('aria-describedby')).toBe('admin-character-manage-3-status')
    expect(archivedRow.getAttribute('data-character-status')).toBe('archived')
    expect(archivedRow.querySelector('[data-character-status-icon="true"]')).not.toBeNull()
    expect(archivedRow.querySelector('[data-character-status-label="true"]')?.textContent).toBe('Archived')

    expect(dialog.querySelector('[data-stale-divider="true"]')?.parentElement?.getAttribute('aria-hidden')).toBe('true')
    expect(dialog.querySelector('[data-stale-divider="true"]')?.textContent).toContain('Archived (1)')
    expect(dialog.querySelector('[data-slot="dialog-footer"]')?.textContent).toContain('2 active · 1 archived')
  })

  it('reorders across the divider with focus retention and polite announcements', async () => {
    await dom.render(<DialogHarness characters={initialCharacters.slice(0, 2)} />)
    const dialog = getDialog()!
    const control = (label: string) => dialog.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!
    const announcement = () => dialog.querySelector('[role="status"]')?.textContent
    const press = async (label: string) => {
      control(label).focus()
      await act(async () => control(label).click())
    }

    await press('Move First down')
    expect(document.activeElement).toBe(control('Move First down'))
    expect(announcement()).toBe('First moved to position 2 of 2')

    await press('Move First down')
    expect(dialog.querySelector('#admin-character-manage-1')?.getAttribute('data-character-status')).toBe('archived')
    expect(control('Move First down').disabled).toBe(true)
    expect(document.activeElement).toBe(control('Move First up'))
    expect(announcement()).toBe('First moved to position 2 of 2, archived')
    expect(dialog.querySelector('[data-slot="dialog-footer"]')?.textContent).toContain('1 active · 1 archived')
    expect(actions.saveCharacterOrder).toHaveBeenLastCalledWith({
      active: [2],
      archived: [1],
    })

    await press('Move First up')
    expect(dialog.querySelector('#admin-character-manage-1')?.getAttribute('data-character-status')).toBe('active')
    expect(announcement()).toBe('First moved to position 2 of 2, active')
  })

  it('handles inline rename via action menu, Escape cancellation without closing dialog, cancel pointerdown, and blur submit', async () => {
    await dom.render(<DialogHarness />)
    const dialog = getDialog()!

    await clickMenuItem('[aria-label="More actions for First"]', 'Rename')
    const input = dialog.querySelector<HTMLInputElement>('[aria-label="Name for First"]')!
    expect(document.activeElement).toBe(input)
    expect(input.getAttribute('aria-describedby')).toBe('admin-character-manage-1-status')

    // Escape cancels rename while keeping the manager dialog open and restores focus to row actions.
    await setInputValue(input, 'Draft to cancel')
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(getDialog()).toBe(dialog)
    expect(dialog.querySelector('[aria-label="Name for First"]')).toBeNull()
    expect(actions.renameCharacter).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(dialog.querySelector('[aria-label="More actions for First"]'))

    // Enter saves rename and restores focus to row actions once settled.
    await clickMenuItem('[aria-label="More actions for First"]', 'Rename')
    const inputEnter = dialog.querySelector<HTMLInputElement>('[aria-label="Name for First"]')!
    await setInputValue(inputEnter, 'First saved')
    await act(async () => {
      inputEnter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    })
    expect(actions.renameCharacter).toHaveBeenCalledWith({
      id: 1,
      name: 'First saved',
      status: 'active',
    })
    expect(document.activeElement).toBe(dialog.querySelector('[aria-label="More actions for First saved"]'))

    // Cancel button pointerdown prevents blur-commit.
    actions.renameCharacter.mockClear()
    await clickMenuItem('[aria-label="More actions for First saved"]', 'Rename')
    const input2 = dialog.querySelector<HTMLInputElement>('[aria-label="Name for First saved"]')!
    await setInputValue(input2, 'Draft 2')
    const cancel = dialog.querySelector<HTMLButtonElement>('[aria-label="Cancel renaming First saved"]')!
    const pointerDown = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })
    await act(async () => {
      cancel.dispatchEvent(pointerDown)
    })
    expect(pointerDown.defaultPrevented).toBe(true)
    await act(async () => cancel.click())
    expect(actions.renameCharacter).not.toHaveBeenCalled()

    // External blur submits rename PATCH without stealing focus back to the renamed row.
    await clickMenuItem('[aria-label="More actions for First saved"]', 'Rename')
    const input3 = dialog.querySelector<HTMLInputElement>('[aria-label="Name for First saved"]')!
    await setInputValue(input3, 'First renamed')
    const secondMore = dialog.querySelector<HTMLButtonElement>('[aria-label="More actions for Second"]')!
    await act(async () => {
      secondMore.focus()
    })
    expect(actions.renameCharacter).toHaveBeenCalledExactlyOnceWith({
      id: 1,
      name: 'First renamed',
      status: 'active',
    })
    expect(document.activeElement).toBe(secondMore)

    // Keyboard-submitted Save that settles after focus moved elsewhere must not steal focus back.
    let finishSlowRename!: (result: { status: 'success', message: string }) => void
    actions.renameCharacter.mockImplementationOnce(() => new Promise((resolve) => {
      finishSlowRename = resolve
    }))
    await clickMenuItem('[aria-label="More actions for First renamed"]', 'Rename')
    const input4 = dialog.querySelector<HTMLInputElement>('[aria-label="Name for First renamed"]')!
    await setInputValue(input4, 'First final')
    const saveButton = dialog.querySelector<HTMLButtonElement>('[aria-label="Save name for First renamed"]')!
    await act(async () => {
      saveButton.focus()
      saveButton.click()
    })
    const createInput = dialog.querySelector<HTMLInputElement>('#manage-character-name')!
    await act(async () => {
      createInput.focus()
    })
    expect(document.activeElement).toBe(createInput)
    await act(async () => finishSlowRename({ status: 'success', message: 'Saved.' }))
    expect(document.activeElement).toBe(createInput)
  })

  it('confirms deletion in nested alert dialog, restores focus on cancel, and deletes on confirm', async () => {
    let finishDelete!: (result: { status: 'success', message: string }) => void
    actions.deleteCharacterAction.mockImplementationOnce(() => new Promise((resolve) => {
      finishDelete = resolve
    }))

    await dom.render(<DialogHarness onDataChanged={onDataChanged} />)
    const dialog = getDialog()!
    const moreButton = dialog.querySelector<HTMLButtonElement>('[aria-label="More actions for First"]')!

    await clickMenuItem('[aria-label="More actions for First"]', 'Delete')
    const alertDialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!
    expect(alertDialog.textContent).toContain('Delete character?')
    expect(alertDialog.textContent).toContain('First has 3 entries.')

    // Cancelling delete keeps manager dialog open and returns focus to the row's action button.
    await act(async () => [
      ...alertDialog.querySelectorAll<HTMLButtonElement>('button'),
    ].find(button => button.textContent === 'Cancel')!.click())
    await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).toBeNull())
    expect(getDialog()).toBe(dialog)
    await vi.waitFor(() => expect(document.activeElement).toBe(moreButton))

    // Confirming delete calls action and removes row on success.
    await clickMenuItem('[aria-label="More actions for First"]', 'Delete')
    const alertDialog2 = document.querySelector<HTMLElement>('[role="alertdialog"]')!
    await act(async () => [
      ...alertDialog2.querySelectorAll<HTMLButtonElement>('button'),
    ].find(button => button.textContent === 'Delete')!.click())
    expect(actions.deleteCharacterAction).toHaveBeenCalledExactlyOnceWith(1)
    expect(dialog.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.disabled).toBe(true)

    await act(async () => finishDelete({ status: 'success', message: 'First deleted.' }))
    await vi.waitFor(() => expect(dialog.querySelector('#admin-character-manage-1')).toBeNull())
    expect(dialog.querySelector('[data-slot="dialog-footer"]')?.textContent).toContain('1 active · 1 archived')
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('First deleted.')
    await vi.waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true)
      expect(document.activeElement).toBe(dialog.querySelector('#manage-character-name'))
    })
    expect(onDataChanged).toHaveBeenCalledTimes(1)
  })

  it('locks dismissal synchronously on same-frame blur -> Done click and preserves draft + error on rename failure', async () => {
    let finishRename!: (result: { status: 'error', message: string }) => void
    actions.renameCharacter.mockImplementationOnce(() => new Promise((resolve) => {
      finishRename = resolve
    }))

    await dom.render(<DialogHarness />)
    const dialog = getDialog()!
    const doneButton = () => [
      ...dialog.querySelectorAll<HTMLButtonElement>('button'),
    ].find(button => button.textContent === 'Done')!

    await clickMenuItem('[aria-label="More actions for First"]', 'Rename')
    const input = dialog.querySelector<HTMLInputElement>('[aria-label="Name for First"]')!
    await setInputValue(input, 'Conflicting Name')

    // Same-frame blur -> click Done before React re-renders disabled must still lock dismissal.
    await act(async () => {
      const done = doneButton()
      done.focus()
      done.click()
    })
    expect(actions.renameCharacter).toHaveBeenCalledExactlyOnceWith({
      id: 1,
      name: 'Conflicting Name',
      status: 'active',
    })
    expect(getDialog()).toBe(dialog)
    expect(doneButton().disabled).toBe(true)
    expect(dialog.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.disabled).toBe(true)

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(getDialog()).toBe(dialog)

    await act(async () => finishRename({ status: 'error', message: 'Character name already exists' }))
    expect(getDialog()).toBe(dialog)
    expect(dialog.querySelector('[data-notice-viewport="dialog"]')?.textContent).toContain('Character name already exists')
    expect(dialog.querySelector<HTMLInputElement>('[aria-label="Name for First"]')?.value).toBe('Conflicting Name')
    expect(doneButton().disabled).toBe(false)
  })

  it('surfaces reorder errors via toast when dialog closes before failure and does not leak stale error on reopen', async () => {
    let finishOrder!: (result: { status: 'error', message: string }) => void
    actions.saveCharacterOrder.mockImplementationOnce(() => new Promise((resolve) => {
      finishOrder = resolve
    }))

    await dom.render(<DialogHarness />)
    const dialog = getDialog()!
    await act(async () => {
      dialog.querySelector<HTMLButtonElement>('[aria-label="Move First down"]')!.click()
    })
    await act(async () => [
      ...dialog.querySelectorAll<HTMLButtonElement>('button'),
    ].find(button => button.textContent === 'Done')!.click())
    expect(getDialog()).toBeNull()

    await act(async () => finishOrder({ status: 'error', message: 'Order sync failed' }))
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Order sync failed')

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[aria-label="Open character manager"]')!.click()
    })
    const reopened = getDialog()!
    expect(reopened.querySelector('[data-notice-viewport="dialog"]')?.textContent).toBe('')
  })

  it('locks all character mutations when isDataStale is true and surfaces a retryable notice in DialogNoticeSlot', async () => {
    const onRetryRefresh = vi.fn()
    await dom.render(<DialogHarness isDataStale onRetryRefresh={onRetryRefresh} />)
    const dialog = getDialog()!

    expect(dialog.querySelector<HTMLInputElement>('#manage-character-name')!.disabled).toBe(true)
    expect(dialog.querySelector<HTMLButtonElement>('[aria-label="Move First down"]')!.disabled).toBe(true)
    expect(dialog.querySelector<HTMLButtonElement>('[aria-label="Move Second up"]')!.disabled).toBe(true)
    expect(dialog.querySelector<HTMLButtonElement>('[aria-label="More actions for First"]')!.disabled).toBe(true)
    expect(dialog.querySelector<HTMLButtonElement>('[aria-label="Drag First"]')!.disabled).toBe(true)

    const notice = dialog.querySelector('[data-notice-viewport="dialog"]')!
    expect(notice.textContent).toContain('Character list is out of date. Refresh before making changes.')

    const retryButton = [
      ...notice.querySelectorAll<HTMLButtonElement>('button'),
    ].find(button => button.textContent === 'Retry refresh')!
    await act(async () => retryButton.click())
    expect(onRetryRefresh).toHaveBeenCalledTimes(1)

    // Opening delete confirmation and then becoming stale closes the uncommitted alert dialog immediately.
    await dom.render(<DialogHarness isDataStale={false} onRetryRefresh={onRetryRefresh} />)
    await clickMenuItem('[aria-label="More actions for First"]', 'Delete')
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull()

    await dom.render(<DialogHarness isDataStale onRetryRefresh={onRetryRefresh} />)
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()

    await dom.render(<DialogHarness isDataStale={false} onRetryRefresh={onRetryRefresh} />)
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
  })

  it('restores focus to returnFocusRef on close, falls back when primary trigger unmounts, and handles empty list', async () => {
    await dom.render(<DialogHarness characters={[]} />)
    const dialog = getDialog()!
    expect(dialog.textContent).toContain('No characters yet.')
    expect(dialog.querySelector('[data-slot="dialog-footer"]')?.textContent).toContain('0 active · 0 archived')

    await act(async () => [
      ...dialog.querySelectorAll<HTMLButtonElement>('button'),
    ].find(button => button.textContent === 'Done')!.click())
    await vi.waitFor(() => expect(getDialog()).toBeNull())
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Open character manager'))

    // When primary returnFocusRef unmounts before close, focus falls back to fallbackReturnFocusRef.
    function FallbackFocusHarness() {
      const [open, setOpen] = useState(true)
      const [showPrimary, setShowPrimary] = useState(true)
      const primaryRef = useRef<HTMLButtonElement | null>(null)
      const fallbackRef = useRef<HTMLButtonElement | null>(null)

      return (
        <FloatingNoticeProvider>
          {showPrimary && (
            <button ref={primaryRef} type="button" aria-label="Primary trigger">
              Primary
            </button>
          )}
          <button ref={fallbackRef} type="button" aria-label="Fallback trigger">
            Fallback
          </button>
          <button type="button" onClick={() => setShowPrimary(false)}>
            Unmount primary
          </button>
          <CharacterManagerDialog
            characters={initialCharacters}
            fallbackReturnFocusRef={fallbackRef}
            onOpenChange={setOpen}
            open={open}
            returnFocusRef={primaryRef}
          />
        </FloatingNoticeProvider>
      )
    }

    await dom.render(<FallbackFocusHarness />)
    await act(async () => [
      ...document.querySelectorAll<HTMLButtonElement>('button'),
    ].find(button => button.textContent === 'Unmount primary')!.click())
    await act(async () => [
      ...getDialog()!.querySelectorAll<HTMLButtonElement>('button'),
    ].find(button => button.textContent === 'Done')!.click())
    await vi.waitFor(() => expect(getDialog()).toBeNull())
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Fallback trigger'))
  })
})
