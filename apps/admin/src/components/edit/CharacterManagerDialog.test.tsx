// @vitest-environment jsdom
import type { CharacterRow } from '@commission-index/domain'
import { act, useRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  btn,
  clickButton,
  clickMenuItem,
  createDeferred,
  createDomHarness,
  getActiveModalDialog,
  setInputValue,
} from '../../test/domHarness'
import { makeCharacter } from '../../test/fixtures'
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
  makeCharacter(1, {
    name: 'First',
    status: 'active',
    sortOrder: 0,
    commissionCount: 3,
  }),
  makeCharacter(2, {
    name: 'Second',
    status: 'active',
    sortOrder: 1,
    commissionCount: 1,
  }),
  makeCharacter(3, {
    name: 'Archived Hero',
    status: 'archived',
    sortOrder: 2,
    commissionCount: 0,
  }),
]

function DialogHarness({
  autoFocusCreate = false,
  characters = initialCharacters,
  initialOpen = true,
  isDataStale = false,
  onDataChanged,
  onNavigate,
  onRetryRefresh,
}: {
  autoFocusCreate?: boolean
  characters?: CharacterRow[]
  initialOpen?: boolean
  isDataStale?: boolean
  onDataChanged?: () => void
  onNavigate?: (path: string) => void
  onRetryRefresh?: () => void
}) {
  const [open, setOpen] = useState(initialOpen)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  return (
    <FloatingNoticeProvider>
      <button ref={triggerRef} type="button" aria-label="Open character manager" onClick={() => setOpen(true)}>
        Manage characters
      </button>
      <CharacterManagerDialog
        autoFocusCreate={autoFocusCreate}
        characters={characters}
        isDataStale={isDataStale}
        onDataChanged={onDataChanged}
        onNavigate={onNavigate}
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

  it('auto-focuses create input, exposes archived markers/counts, locks dismissal while pending, and retains error draft', async () => {
    const createDeferredResult = createDeferred<{ status: 'success', message: string }>()
    actions.addCharacterAction.mockImplementationOnce(() => createDeferredResult.promise)

    await dom.render(<DialogHarness autoFocusCreate onDataChanged={onDataChanged} />)
    const dialog = getActiveModalDialog()!
    const nameInput = dialog.querySelector<HTMLInputElement>('#manage-character-name')!
    await vi.waitFor(() => expect(document.activeElement).toBe(nameInput))

    expect(dialog.querySelector('#admin-character-manage-1 [data-character-status-icon="true"]')).toBeNull()
    expect(dialog.querySelector('#admin-character-manage-3 [data-character-status-icon="true"]')).not.toBeNull()
    expect(dialog.querySelector('[data-stale-divider="true"]')?.textContent).toContain('Archived (1)')
    expect(dialog.querySelector('[data-slot="dialog-footer"]')?.textContent).toContain('2 active · 1 archived')

    await setInputValue(nameInput, 'Lucia')
    await act(async () => dialog.querySelector('form')!.requestSubmit())

    // Pending create locks close/Done buttons and Escape dismissal.
    expect(dialog.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.disabled).toBe(true)
    expect(btn(dialog, 'Done').disabled).toBe(true)
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(getActiveModalDialog()).toBe(dialog)

    await act(async () => createDeferredResult.resolve({ status: 'success', message: 'Lucia added.' }))
    expect(nameInput.value).toBe('')
    expect(onDataChanged).toHaveBeenCalledTimes(1)

    actions.addCharacterAction.mockResolvedValueOnce({ status: 'error', message: 'Duplicate character name' })
    await setInputValue(nameInput, 'First')
    await act(async () => dialog.querySelector('form')!.requestSubmit())
    expect(nameInput.value).toBe('First')
    expect(dialog.querySelector('[data-notice-viewport="dialog"]')?.textContent).toContain('Duplicate character name')
  })

  it('reorders across the archived divider with focus retention and status announcements', async () => {
    await dom.render(<DialogHarness characters={initialCharacters.slice(0, 2)} />)
    const dialog = getActiveModalDialog()!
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
    expect(actions.saveCharacterOrder).toHaveBeenLastCalledWith({
      active: [2],
      archived: [1],
    })

    await press('Move First up')
    expect(dialog.querySelector('#admin-character-manage-1')?.getAttribute('data-character-status')).toBe('active')
  })

  it('handles inline rename Escape cancel, Enter submit, cancel pointerdown guard, blur submit, and same-frame Done lock', async () => {
    await dom.render(<DialogHarness />)
    const dialog = getActiveModalDialog()!

    await clickMenuItem('[aria-label="More actions for First"]', 'Rename')
    const input = dialog.querySelector<HTMLInputElement>('[aria-label="Name for First"]')!
    expect(document.activeElement).toBe(input)
    await setInputValue(input, 'Draft to cancel')
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(getActiveModalDialog()).toBe(dialog)
    expect(actions.renameCharacter).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(dialog.querySelector('[aria-label="More actions for First"]'))

    await clickMenuItem('[aria-label="More actions for First"]', 'Rename')
    const inputEnter = dialog.querySelector<HTMLInputElement>('[aria-label="Name for First"]')!
    await setInputValue(inputEnter, 'First saved')
    await act(async () => {
      inputEnter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    })
    expect(actions.renameCharacter).toHaveBeenCalledWith({ id: 1, name: 'First saved', status: 'active' })
    expect(document.activeElement).toBe(dialog.querySelector('[aria-label="More actions for First saved"]'))

    // Cancel pointerdown prevents blur-commit; external focus blur submits without stealing focus.
    actions.renameCharacter.mockClear()
    await clickMenuItem('[aria-label="More actions for First saved"]', 'Rename')
    const cancel = dialog.querySelector<HTMLButtonElement>('[aria-label="Cancel renaming First saved"]')!
    const pointerDown = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })
    await act(async () => cancel.dispatchEvent(pointerDown))
    expect(pointerDown.defaultPrevented).toBe(true)
    await act(async () => cancel.click())
    expect(actions.renameCharacter).not.toHaveBeenCalled()

    await clickMenuItem('[aria-label="More actions for First saved"]', 'Rename')
    await setInputValue(dialog.querySelector<HTMLInputElement>('[aria-label="Name for First saved"]')!, 'First renamed')
    const secondMore = dialog.querySelector<HTMLButtonElement>('[aria-label="More actions for Second"]')!
    await act(async () => secondMore.focus())
    expect(actions.renameCharacter).toHaveBeenCalledExactlyOnceWith({ id: 1, name: 'First renamed', status: 'active' })
    expect(document.activeElement).toBe(secondMore)

    // Same-frame blur -> Done locks dismissal and retains draft on error.
    const failedRename = createDeferred<{ status: 'error', message: string }>()
    actions.renameCharacter.mockClear().mockImplementationOnce(() => failedRename.promise)
    await clickMenuItem('[aria-label="More actions for First renamed"]', 'Rename')
    await setInputValue(dialog.querySelector<HTMLInputElement>('[aria-label="Name for First renamed"]')!, 'Conflicting')
    await act(async () => {
      const done = btn(dialog, 'Done')
      done.focus()
      done.click()
    })
    expect(btn(dialog, 'Done').disabled).toBe(true)
    await act(async () => failedRename.resolve({ status: 'error', message: 'Character name already exists' }))
    expect(dialog.querySelector('[data-notice-viewport="dialog"]')?.textContent).toContain('Character name already exists')
    expect(dialog.querySelector<HTMLInputElement>('[aria-label="Name for First renamed"]')?.value).toBe('Conflicting')
  })

  it('confirms deletion in nested alert dialog, locks mutations when stale, and deletes on confirm', async () => {
    const onRetryRefresh = vi.fn()
    const deleteResult = createDeferred<{ status: 'success', message: string }>()
    actions.deleteCharacterAction.mockImplementationOnce(() => deleteResult.promise)

    await dom.render(<DialogHarness isDataStale onDataChanged={onDataChanged} onRetryRefresh={onRetryRefresh} />)
    const dialog = getActiveModalDialog()!
    expect(dialog.querySelector<HTMLInputElement>('#manage-character-name')!.disabled).toBe(true)
    expect(dialog.querySelector<HTMLButtonElement>('[aria-label="More actions for First"]')!.disabled).toBe(true)
    await clickButton(dialog.querySelector('[data-notice-viewport="dialog"]')!, 'Retry refresh')
    expect(onRetryRefresh).toHaveBeenCalledTimes(1)

    // Stale transition closes uncommitted delete alert dialog.
    await dom.render(<DialogHarness isDataStale={false} onDataChanged={onDataChanged} onRetryRefresh={onRetryRefresh} />)
    await clickMenuItem('[aria-label="More actions for First"]', 'Delete')
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull()
    await dom.render(<DialogHarness isDataStale onDataChanged={onDataChanged} onRetryRefresh={onRetryRefresh} />)
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
    await dom.render(<DialogHarness isDataStale={false} onDataChanged={onDataChanged} onRetryRefresh={onRetryRefresh} />)

    const moreButton = dialog.querySelector<HTMLButtonElement>('[aria-label="More actions for First"]')!
    await clickMenuItem('[aria-label="More actions for First"]', 'Delete')
    const alertDialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!
    expect(alertDialog.textContent).toContain('First has 3 entries.')
    await clickButton(alertDialog, 'Cancel')
    await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).toBeNull())
    await vi.waitFor(() => expect(document.activeElement).toBe(moreButton))

    await clickMenuItem('[aria-label="More actions for First"]', 'Delete')
    await clickButton(document.querySelector('[role="alertdialog"]')!, 'Delete')
    expect(actions.deleteCharacterAction).toHaveBeenCalledExactlyOnceWith(1)
    expect(dialog.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.disabled).toBe(true)

    await act(async () => deleteResult.resolve({ status: 'success', message: 'First deleted.' }))
    await vi.waitFor(() => expect(dialog.querySelector('#admin-character-manage-1')).toBeNull())
    await vi.waitFor(() => expect(document.activeElement).toBe(dialog.querySelector('#manage-character-name')))
    expect(onDataChanged).toHaveBeenCalledTimes(1)
  })

  it('restores focus to returnFocusRef on close, falls back when primary unmounts, and renders empty state', async () => {
    await dom.render(<DialogHarness characters={[]} />)
    const dialog = getActiveModalDialog()!
    expect(dialog.textContent).toContain('No characters yet.')
    await clickButton(dialog, 'Done')
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Open character manager'))

    function FallbackFocusHarness() {
      const [open, setOpen] = useState(true)
      const [showPrimary, setShowPrimary] = useState(true)
      const primaryRef = useRef<HTMLButtonElement | null>(null)
      const fallbackRef = useRef<HTMLButtonElement | null>(null)
      return (
        <FloatingNoticeProvider>
          {showPrimary && <button ref={primaryRef} type="button" aria-label="Primary trigger">Primary</button>}
          <button ref={fallbackRef} type="button" aria-label="Fallback trigger">Fallback</button>
          <button type="button" onClick={() => setShowPrimary(false)}>Unmount primary</button>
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
    await clickButton(document, 'Unmount primary')
    await clickButton(getActiveModalDialog()!, 'Done')
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Fallback trigger'))
  })

  it('reveals optional Japanese and Traditional Chinese inputs via More names, clears on submit, and navigates to /aliases', async () => {
    const onNavigate = vi.fn()
    await dom.render(<DialogHarness onDataChanged={onDataChanged} onNavigate={onNavigate} />)
    const dialog = getActiveModalDialog()!

    const nameInput = dialog.querySelector<HTMLInputElement>('#manage-character-name')!
    expect(nameInput.placeholder).toBe('English / default name')
    expect(dialog.querySelector('#manage-character-name-ja')).toBeNull()

    await clickButton(dialog, 'More names')
    const jaInput = dialog.querySelector<HTMLInputElement>('#manage-character-name-ja')!
    const zhTwInput = dialog.querySelector<HTMLInputElement>('#manage-character-name-zh-tw')!
    expect(jaInput).not.toBeNull()
    expect(zhTwInput).not.toBeNull()

    await setInputValue(nameInput, 'Hanabasami Kyo')
    await setInputValue(jaInput, '花鋏キョウ')
    await setInputValue(zhTwInput, '花鋏鏡')
    await act(async () => dialog.querySelector('form')!.requestSubmit())

    const submitted = actions.addCharacterAction.mock.calls[0]![1] as FormData
    expect(submitted.get('name')).toBe('Hanabasami Kyo')
    expect(submitted.get('nameJa')).toBe('花鋏キョウ')
    expect(submitted.get('nameZhTw')).toBe('花鋏鏡')
    expect(nameInput.value).toBe('')
    expect(jaInput.value).toBe('')
    expect(zhTwInput.value).toBe('')

    const aliasesLink = dialog.querySelector<HTMLAnchorElement>('a[href="/aliases"]')!
    expect(aliasesLink.textContent).toBe('Translations & aliases')
    await act(async () => aliasesLink.click())
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith('/aliases')
    await vi.waitFor(() => expect(getActiveModalDialog()).toBeNull())
  })
})
