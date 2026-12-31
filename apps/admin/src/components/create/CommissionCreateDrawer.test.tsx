// @vitest-environment jsdom
import type { CharacterRow } from '@commission-index/domain'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { notifyDataUpdate } from '../../lib/dataUpdateSignal'
import { markPendingRebuild } from '../../lib/pendingRebuildSignal'
import { tryDirectPassthroughSourceImage } from '../../lib/sourceImagePassthrough'
import { createDomHarness } from '../../test/domHarness'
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
vi.mock('../../lib/sourceImagePassthrough', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/sourceImagePassthrough')>()
  return {
    ...actual,
    tryDirectPassthroughSourceImage: vi.fn(actual.tryDirectPassthroughSourceImage),
  }
})

const characters: CharacterRow[] = [
  {
    id: 1,
    name: 'Aster',
    nameJa: null,
    nameZhTw: null,
    searchAliases: [],
    status: 'active',
    sortOrder: 0,
    commissionCount: 1,
  },
  {
    id: 2,
    name: 'Briar',
    nameJa: null,
    nameZhTw: null,
    searchAliases: [],
    status: 'active',
    sortOrder: 1,
    commissionCount: 0,
  },
]

describe('commission create drawer and form lifecycle', () => {
  const dom = createDomHarness()

  beforeEach(() => {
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
  })

  afterEach(async () => {
    await dom.unmount()
  })

  const renderDrawer = (initialCharacterId: number | null = 1, sessionId = 1) => dom.render(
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
  )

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
    expect(notifyDataUpdate).toHaveBeenCalledOnce()
    expect(markPendingRebuild).toHaveBeenCalledOnce()
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Commission saved.')
  })
})
