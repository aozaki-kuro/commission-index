// @vitest-environment jsdom
import type { CharacterRow } from '@commission-index/domain'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { notifyDataUpdate } from '../../lib/dataUpdateSignal'
import { tryDirectPassthroughSourceImage } from '../../lib/imageCrop'
import { markPendingRebuild } from '../../lib/pendingRebuildSignal'
import { FloatingNoticeProvider } from '../FloatingNotice'
import { CommissionCreateDrawer } from './CommissionCreateDrawer'

const api = vi.hoisted(() => ({
  addCommission: vi.fn(),
  onClose: vi.fn(),
  onCreated: vi.fn(),
}))

vi.mock('../../lib/adminActions', () => ({ addCommissionAction: api.addCommission }))
vi.mock('../../lib/dataUpdateSignal', () => ({
  notifyDataUpdate: vi.fn(),
}))
vi.mock('../../lib/pendingRebuildSignal', () => ({
  markPendingRebuild: vi.fn(),
}))
vi.mock('../image/LazyImageCropDialog', () => ({
  LazyImageCropDialog: ({ file, onConfirm }: { file: File, onConfirm: (file: File, editorState: null) => void }) => (
    <div role="dialog" aria-label="Mock cropper">
      <button type="button" onClick={() => onConfirm(file, null)}>Confirm crop</button>
    </div>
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
    name: 'Aster',
    status: 'active',
    sortOrder: 0,
    commissionCount: 1,
  },
  {
    id: 2,
    name: 'Briar',
    status: 'active',
    sortOrder: 1,
    commissionCount: 0,
  },
]

describe('commission create drawer and form lifecycle', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    vi.clearAllMocks()
    vi.stubGlobal('DataTransfer', class {
      private list: File[] = []
      items = {
        add: (file: File) => { this.list.push(file) },
      }

      get files() { return this.list as unknown as FileList }
    })
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:preview'),
      revokeObjectURL: vi.fn(),
    })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
  })

  const renderDrawer = (initialCharacterId: number | null = 1, sessionId = 1) => act(async () => root.render(
    <FloatingNoticeProvider>
      <CommissionCreateDrawer
        open
        bootstrapState="ready"
        characters={characters}
        commissionSearchRows={[]}
        creatorAliases={[]}
        initialCharacterId={initialCharacterId}
        sessionId={sessionId}
        onClose={api.onClose}
        onCreated={api.onCreated}
      />
    </FloatingNoticeProvider>,
  ))

  const pickImage = (file: File) => {
    const input = document.querySelector<HTMLInputElement>('input[name="sourceImage"]')!
    let files = [file] as unknown as FileList
    Object.defineProperty(input, 'files', {
      configurable: true,
      get: () => files,
      set: (value: FileList) => { files = value },
    })
    return act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }

  it('pre-selects character cleanly, skips cropper for 1280×525 passthrough, and shows dismissible mismatch warning', async () => {
    await renderDrawer(1, 1)
    expect(document.querySelector('[role="combobox"][aria-label="Character"]')?.textContent).toContain('Aster')

    const exactFile = new File(['exact'], 'Briar_Kumo_20260701.png', { type: 'image/png' })
    vi.mocked(tryDirectPassthroughSourceImage).mockResolvedValueOnce(exactFile)
    await pickImage(exactFile)
    await vi.waitFor(() => expect(document.querySelector('[aria-label="Edit image"]')).not.toBeNull())

    expect(document.querySelector('[aria-label="Replace image"]')).not.toBeNull()
    expect(document.querySelector('[aria-label="Mock cropper"]')).toBeNull()
    expect(document.querySelector('[role="combobox"][aria-label="Character"]')?.textContent).toContain('Aster')
    expect(document.querySelector<HTMLInputElement>('input[name="commissionDate"]')?.value).toBe('2026-07-01')
    expect(document.querySelector<HTMLInputElement>('input[name="creatorName"]')?.value).toBe('Kumo')
    expect(document.body.textContent).toContain('File name matched Briar; kept Aster.')

    await act(async () => document.querySelector<HTMLButtonElement>('[data-notice-viewport="dialog"] [aria-label="Dismiss notification"]')!.click())
    expect(document.body.textContent).not.toContain('File name matched Briar')
  })

  it('retains draft on failure and triggers scoped refresh, data update, rebuild mark, and toast on success', async () => {
    await renderDrawer(2, 7)
    const exactFile = new File(['exact'], '20260701_Kumo.png', { type: 'image/png' })
    vi.mocked(tryDirectPassthroughSourceImage).mockResolvedValueOnce(exactFile)
    await pickImage(exactFile)
    await vi.waitFor(() => expect(document.querySelector('[aria-label="Edit image"]')).not.toBeNull())

    const form = document.querySelector('form')!
    expect(document.querySelector<HTMLInputElement>('input[name="sourceImage"]')?.files?.[0]).toBe(exactFile)
    form.noValidate = true

    api.addCommission.mockResolvedValueOnce({ status: 'error', message: 'Upload rejected' })
    await act(async () => form.requestSubmit())
    await vi.waitFor(() => expect(document.body.textContent).toContain('Upload rejected'))
    expect(api.onCreated).not.toHaveBeenCalled()
    expect(document.querySelector<HTMLInputElement>('input[name="creatorName"]')?.value).toBe('Kumo')

    api.addCommission.mockResolvedValueOnce({ status: 'success', message: 'Commission saved.' })
    await act(async () => form.requestSubmit())
    await vi.waitFor(() => expect(api.onCreated).toHaveBeenCalledExactlyOnceWith(2, 7))
    expect(notifyDataUpdate).toHaveBeenCalledExactlyOnceWith({
      characterIds: [2],
    })
    expect(markPendingRebuild).toHaveBeenCalledOnce()
    expect(container.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Commission saved.')
  })
})
