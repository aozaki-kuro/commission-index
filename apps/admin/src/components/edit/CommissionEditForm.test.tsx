// @vitest-environment jsdom
import type { CharacterRow, CommissionRow } from '@commission-index/domain'
import type { ReactNode } from 'react'
import type { DiscardGuard } from './CommissionEditDrawer'
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tryDirectPassthroughSourceImage } from '../../lib/imageCrop'
import { FloatingNoticeProvider } from '../FloatingNotice'
import { CommissionEditDrawer } from './CommissionEditDrawer'
import { CommissionEditForm } from './CommissionEditForm'

const api = vi.hoisted(() => ({
  save: vi.fn(),
  remove: vi.fn(),
  upload: vi.fn(),
  saved: vi.fn(),
  deleted: vi.fn(),
  dirty: vi.fn(),
  closed: vi.fn(),
}))
vi.mock('../../lib/adminActions', () => ({
  updateCommissionAction: api.save,
  deleteCommissionAction: api.remove,
  replaceCommissionSourceImageAction: api.upload,
}))
vi.mock('../../lib/dataUpdateSignal', () => ({
  notifyDataUpdate: vi.fn(),
}))
vi.mock('../../lib/pendingRebuildSignal', () => ({
  markPendingRebuild: vi.fn(),
}))
vi.mock('../create/DuplicateCommissionNotice', () => ({
  DuplicateCommissionNotice: () => null,
}))
vi.mock('../create/CommissionSharedFields', () => ({
  CommissionSharedFields: (props: {
    selectedCharacterId: number | null
    creatorName: string
    onCreatorNameChange: (value: string) => void
    commissionDate: string
    workGroupId: string
    onWorkGroupIdChange: (value: string) => void
    partNumber: string
    onPartNumberChange: (value: string) => void
    visibilityControl: ReactNode
  }) => (
    <div>
      {props.visibilityControl}
      <input
        type="hidden"
        name="characterId"
        value={props.selectedCharacterId === null
          ? ''
          : String(props.selectedCharacterId)}
      />
      <input name="creatorName" value={props.creatorName} onChange={e => props.onCreatorNameChange(e.target.value)} />
      <input name="commissionDate" value={props.commissionDate} readOnly />
      <input name="workGroupId" value={props.workGroupId} readOnly />
      <input name="partNumber" value={props.partNumber} readOnly />
      <button
        type="button"
        onClick={() => {
          props.onWorkGroupIdChange('new')
          props.onPartNumberChange('1')
        }}
      >
        New part group
      </button>
      <button type="button" onClick={() => props.onPartNumberChange('01')}>Set padded part</button>
    </div>
  ),
}))
vi.mock('../image/ImageCropDialog', () => ({
  ImageCropDialog: ({ file, onConfirm }: { file: File, onConfirm: (file: File) => void }) => (
    <button type="button" onClick={() => onConfirm(file)}>Confirm crop</button>
  ),
}))
vi.mock('../../lib/imageCrop', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/imageCrop')>()
  return {
    ...actual,
    tryDirectPassthroughSourceImage: vi.fn(actual.tryDirectPassthroughSourceImage),
  }
})

const characters: CharacterRow[] = [
  {
    id: 1,
    name: 'Character',
    status: 'active',
    sortOrder: 0,
    commissionCount: 1,
  },
]
const commission: CommissionRow = {
  id: 1,
  publicId: '00000000-0000-4000-8000-000000000001',
  characterId: 1,
  characterName: 'Character',
  commissionDate: '2026-09-29',
  creatorName: 'Original',
  fileName: 'asset',
  workGroupId: null,
  partNumber: null,
  hidden: false,
  links: [],
}

describe('commission edit form and drawer lifecycle', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    vi.clearAllMocks()
    api.save.mockResolvedValue({ status: 'success', message: 'Saved.' })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root.render(
      <FloatingNoticeProvider>
        <CommissionEditForm characters={characters} commission={commission} commissionSearchRows={[]} onSaveSuccess={api.saved} onDelete={api.deleted} onDirtyChange={api.dirty} />
      </FloatingNoticeProvider>,
    ))
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  const btn = (label: string) => [
    ...document.querySelectorAll('button'),
  ].find(el => el.textContent === label || el.getAttribute('aria-label') === label)!
  const submit = () => act(async () => document.querySelector('form')!.requestSubmit())
  const typeCreator = (value: string) => act(async () => {
    const input = document.querySelector<HTMLInputElement>('input[name="creatorName"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const unloadPrevented = () => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }

  it('preserves submitted snapshot during async save and reuses generated workGroupId UUID', async () => {
    let finish!: (value: { status: 'success', message: string }) => void
    api.save.mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve
    }))

    await typeCreator('Submitted')
    await submit()
    expect(btn('Delete').disabled).toBe(true)
    await typeCreator('Unsaved draft')
    await act(async () => finish({ status: 'success', message: 'Saved.' }))
    expect(api.saved).toHaveBeenLastCalledWith(expect.objectContaining({ creatorName: 'Submitted' }))

    await act(async () => btn('New part group').click())
    await submit()
    const firstGroupId = api.save.mock.calls[1]![1].get('workGroupId') as string
    expect(firstGroupId).toMatch(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/)
    await submit()
    expect(api.save.mock.calls[2]![1].get('workGroupId')).toBe(firstGroupId)
  })

  it('tracks dirtiness and beforeunload guard across edits, revert, padded parts, failed saves, and crop picks', async () => {
    expect(unloadPrevented()).toBe(false)
    expect(api.dirty).toHaveBeenLastCalledWith(false)

    await typeCreator('Changed')
    expect(unloadPrevented()).toBe(true)
    expect(api.dirty).toHaveBeenLastCalledWith(true)

    await typeCreator('Original')
    expect(unloadPrevented()).toBe(false)

    await act(async () => btn('Set padded part').click())
    expect(unloadPrevented()).toBe(true)
    await submit()
    expect(api.saved).toHaveBeenLastCalledWith(expect.objectContaining({ partNumber: 1 }))
    expect(unloadPrevented()).toBe(false)
    expect(api.dirty).toHaveBeenLastCalledWith(false)

    await typeCreator('Unsaved error')
    api.save.mockResolvedValueOnce({ status: 'error', message: 'Nope' })
    await submit()
    expect(api.dirty).toHaveBeenLastCalledWith(true)

    const input = container.querySelector('input[type="file"]')!
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [
        new File(['image'], 'art.png', { type: 'image/png' }),
      ],
    })
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
    expect(unloadPrevented()).toBe(true)
  })

  it('confirms delete with pending lock, retains error until dismissed, and shows toast on delete success', async () => {
    let finish!: (value: { status: 'error', message: string }) => void
    api.remove.mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve
    }))
    await act(async () => btn('Delete').click())
    const dialog = document.querySelector('[role="alertdialog"]')!
    expect(document.activeElement?.textContent).toBe('Cancel')
    await act(async () => [
      ...dialog.querySelectorAll('button'),
    ].find(el => el.textContent === 'Delete')!.click())
    expect(btn('Deleting…').disabled).toBe(true)
    expect(btn('Save changes').disabled).toBe(true)
    vi.useFakeTimers()
    await act(async () => finish({ status: 'error', message: 'Offline' }))
    await act(async () => vi.advanceTimersByTime(5000))
    expect(container.textContent).toContain('Offline')
    expect(api.deleted).not.toHaveBeenCalled()
    vi.useRealTimers()

    api.remove.mockResolvedValueOnce({ status: 'success' })
    await act(async () => btn('Delete').click())
    await act(async () => [
      ...document.querySelector('[role="alertdialog"]')!.querySelectorAll('button'),
    ].find(el => el.textContent === 'Delete')!.click())
    expect(api.deleted).toHaveBeenCalledOnce()
    expect(container.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Entry deleted.')
  })

  it('locks replacement upload while pending and skips cropper for compliant 1280×525 uploads', async () => {
    let finish!: (value: { status: 'success', message: string }) => void
    api.upload.mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve
    }))
    const input = container.querySelector('input[type="file"]')!
    let files = [
      new File(['image'], 'art.png', { type: 'image/png' }),
    ]
    Object.defineProperty(input, 'files', {
      configurable: true,
      get: () => files,
    })

    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
    await vi.waitFor(() => expect(btn('Confirm crop')).toBeTruthy())
    await act(async () => btn('Confirm crop').click())
    expect(btn('Save changes').disabled).toBe(true)
    expect(btn('Delete').disabled).toBe(true)
    expect(container.querySelector<HTMLButtonElement>('[aria-label^="Reupload"]')!.disabled).toBe(true)
    await act(async () => finish({ status: 'success', message: 'Saved.' }))
    expect(container.querySelector('img')!.src).toContain('?v=')

    const exact = new File(['exact-1280x525'], 'exact.jpg', { type: 'image/jpeg' })
    files = [exact]
    vi.mocked(tryDirectPassthroughSourceImage).mockResolvedValueOnce(exact)
    api.upload.mockResolvedValueOnce({ status: 'success', message: 'Replaced.' })
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
    await vi.waitFor(() => expect(api.upload).toHaveBeenCalledTimes(2))
    expect(document.body.textContent).not.toContain('Confirm crop')
    expect(container.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Replaced.')
  })

  it('guards Esc/Cancel/switch-record discard on CommissionEditDrawer with Keep editing default and closes clean immediately', async () => {
    let guardRef!: React.RefObject<DiscardGuard | null>
    function DrawerHarness() {
      guardRef = useRef<DiscardGuard | null>(null)
      return (
        <FloatingNoticeProvider>
          <CommissionEditDrawer open commission={commission} characters={characters} commissionSearchRows={[]} discardGuardRef={guardRef} onClose={api.closed} onDelete={vi.fn()} onSaveSuccess={vi.fn()} />
        </FloatingNoticeProvider>
      )
    }
    await act(async () => root.render(<DrawerHarness />))

    // Clean Esc closes immediately.
    await act(async () => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(api.closed).toHaveBeenCalledTimes(1)

    // Dirty Esc prompts with Keep editing focused.
    await typeCreator('Dirty')
    await act(async () => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('Discard unsaved changes?')
    expect(document.activeElement?.textContent).toBe('Keep editing')
    await act(async () => btn('Keep editing').click())
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()

    // discardGuardRef protects record switch until Discard is confirmed.
    const switchAction = vi.fn()
    await act(async () => guardRef.current!(switchAction))
    expect(switchAction).not.toHaveBeenCalled()
    await act(async () => btn('Discard').click())
    expect(switchAction).toHaveBeenCalledOnce()

    // Cancel after saving closes immediately without prompt.
    await typeCreator('Will save')
    await submit()
    await act(async () => btn('Close').click())
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
    expect(api.closed).toHaveBeenCalledTimes(2)
  })
})
