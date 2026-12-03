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

vi.mock('../../lib/adminActions', () => ({
  addCommissionAction: api.addCommission,
}))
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
        add: (file: File) => {
          this.list.push(file)
        },
      }

      get files() {
        return this.list as unknown as FileList
      }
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

  const pressEscape = () => act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })

  const typeInput = (selector: string, value: string) => act(async () => {
    const input = document.querySelector<HTMLInputElement>(selector)!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })

  const pickImage = (file: File) => {
    const input = document.querySelector<HTMLInputElement>('input[name="sourceImage"]')!
    let files = [file] as unknown as FileList
    Object.defineProperty(input, 'files', {
      configurable: true,
      get: () => files,
      set: (value: FileList) => {
        files = value
      },
    })
    return act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }

  it('treats pre-selected character as clean and guards dirty drafts before discarding', async () => {
    await renderDrawer(2, 1)
    expect(document.querySelector('[role="combobox"][aria-label="Character"]')?.textContent).toContain('Briar')

    await pressEscape()
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
    expect(api.onClose).toHaveBeenCalledTimes(1)

    await typeInput('input[name="creatorName"]', 'Nanashi')
    await pressEscape()
    const alert = document.querySelector('[role="alertdialog"]')!
    expect(alert.textContent).toContain('Discard unsaved changes?')
    expect(document.activeElement?.textContent).toBe('Keep editing')
    await act(async () => [
      ...alert.querySelectorAll('button'),
    ].find(button => button.textContent === 'Discard')!.click())
    expect(api.onClose).toHaveBeenCalledTimes(2)
  })

  it('skips cropper for compliant 1280×525 uploads, keeps Edit image and Replace image, and warns on character mismatch', async () => {
    await renderDrawer(1, 1)
    const input = document.querySelector<HTMLInputElement>('input[name="sourceImage"]')!
    const clickSpy = vi.spyOn(input, 'click').mockImplementation(() => {})
    const dropzone = [
      ...document.querySelectorAll('button'),
    ].find(button => button.textContent?.includes('Click or drop artwork here'))!
    await act(async () => dropzone.click())
    expect(clickSpy).toHaveBeenCalledOnce()

    const exactFile = new File(['exact'], 'Briar_Kumo_20260701.png', { type: 'image/png' })
    vi.mocked(tryDirectPassthroughSourceImage).mockResolvedValueOnce(exactFile)

    await pickImage(exactFile)
    await vi.waitFor(() => {
      expect(document.querySelector('[aria-label="Edit image"]')).not.toBeNull()
    })
    expect(document.querySelector('[aria-label="Replace image"]')).not.toBeNull()

    expect(document.querySelector('[aria-label="Mock cropper"]')).toBeNull()
    expect(document.querySelector('[role="combobox"][aria-label="Character"]')?.textContent).toContain('Aster')
    expect(document.querySelector<HTMLInputElement>('input[name="commissionDate"]')?.value).toBe('2026-07-01')
    expect(document.querySelector<HTMLInputElement>('input[name="creatorName"]')?.value).toBe('Kumo')
    expect(document.body.textContent).toContain('File name matched Briar; kept Aster.')

    // Dismissing the warning or changing character removes it cleanly.
    await act(async () => document.querySelector<HTMLButtonElement>('[data-notice-viewport="dialog"] [aria-label="Dismiss notification"]')!.click())
    expect(document.body.textContent).not.toContain('File name matched Briar')
  })

  it('keeps draft on failure and notifies/refreshes scoped character on success', async () => {
    await renderDrawer(2, 7)
    const exactFile = new File(['exact'], '20260701_Kumo.png', { type: 'image/png' })
    vi.mocked(tryDirectPassthroughSourceImage).mockResolvedValueOnce(exactFile)
    await pickImage(exactFile)
    await vi.waitFor(() => expect(document.querySelector('[aria-label="Edit image"]')).not.toBeNull())

    // jsdom's native `required` check on file inputs ignores stubbed `input.files` getters; disable native
    // validation after asserting the file is attached so React's formAction runs (Playwright covers browser submit).
    const form = document.querySelector('form')!
    expect(document.querySelector<HTMLInputElement>('input[name="sourceImage"]')?.files?.[0]).toBe(exactFile)
    form.noValidate = true

    api.addCommission.mockResolvedValueOnce({ status: 'error', message: 'Upload rejected' })
    await act(async () => form.requestSubmit())
    await vi.waitFor(() => expect(document.body.textContent).toContain('Upload rejected'))
    expect(api.onCreated).not.toHaveBeenCalled()
    expect(document.querySelector<HTMLInputElement>('input[name="creatorName"]')?.value).toBe('Kumo')
    expect(document.querySelector<HTMLInputElement>('input[name="sourceImage"]')?.files?.[0]).toBe(exactFile)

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
