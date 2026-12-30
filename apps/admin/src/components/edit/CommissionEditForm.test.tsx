// @vitest-environment jsdom
import type { CharacterRow, CommissionRow } from '@commission-index/domain'
import type { DiscardGuard } from './CommissionSheetDrawer'
import { act, useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildHomeOpeningPlateAdminData } from '../../lib/openingPlate'
import { markPendingRebuild } from '../../lib/pendingRebuildSignal'
import { tryDirectPassthroughSourceImage } from '../../lib/sourceImagePassthrough'
import { createDomHarness, setInputValue } from '../../test/domHarness'
import { FloatingNoticeProvider } from '../FloatingNotice'
import { CommissionEditDrawer } from './CommissionEditDrawer'
import { CommissionEditForm } from './CommissionEditForm'

const api = vi.hoisted(() => ({
  save: vi.fn(),
  remove: vi.fn(),
  upload: vi.fn(),
  saveOpeningPlate: vi.fn(),
  saved: vi.fn(),
  deleted: vi.fn(),
  dirty: vi.fn(),
  closed: vi.fn(),
  openingPlateChanged: vi.fn(),
}))
vi.mock('../../lib/adminActions', () => ({
  updateCommissionAction: api.save,
  deleteCommissionAction: api.remove,
  replaceCommissionSourceImageAction: api.upload,
  saveHomeOpeningPlate: api.saveOpeningPlate,
}))
vi.mock('../../lib/dataUpdateSignal', () => ({
  notifyDataUpdate: vi.fn(),
}))
vi.mock('../../lib/pendingRebuildSignal', () => ({
  markPendingRebuild: vi.fn(),
}))
vi.mock('../image/ImageCropDialog', () => ({
  ImageCropDialog: ({ file, onConfirm }: { file: File, onConfirm: (file: File) => void }) => (
    <button type="button" onClick={() => onConfirm(file)}>Confirm crop</button>
  ),
}))
vi.mock('../../lib/sourceImagePassthrough', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/sourceImagePassthrough')>()
  return {
    ...actual,
    tryDirectPassthroughSourceImage: vi.fn(actual.tryDirectPassthroughSourceImage),
  }
})

async function flushAnimationFrames() {
  await act(async () => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  })
}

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
  const dom = createDomHarness()

  beforeEach(async () => {
    vi.clearAllMocks()
    window.sessionStorage.clear()
    api.save.mockResolvedValue({ status: 'success', message: 'Saved.' })
    await dom.render(
      <FloatingNoticeProvider>
        <CommissionEditForm characters={characters} commission={commission} commissionSearchRows={[]} onSaveSuccess={api.saved} onDelete={api.deleted} onDirtyChange={api.dirty} />
      </FloatingNoticeProvider>,
    )
  })

  afterEach(async () => {
    await dom.unmount()
    vi.useRealTimers()
  })

  const btn = (label: string) => [
    ...document.querySelectorAll('button'),
  ].find(el => el.textContent === label || el.getAttribute('aria-label') === label)!
  const submit = () => act(async () => document.querySelector('form')!.requestSubmit())
  const typeCreator = (value: string) =>
    setInputValue(document.querySelector<HTMLInputElement>('input[name="creatorName"]')!, value)
  const toggleMultiPart = () =>
    act(async () => document.querySelector<HTMLElement>('[role="checkbox"][aria-controls="commission-parting-fields"]')!.click())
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

    await toggleMultiPart()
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

    await toggleMultiPart()
    await setInputValue(document.querySelector<HTMLInputElement>('input[name="partNumber"]')!, '01')
    expect(unloadPrevented()).toBe(true)
    await submit()
    expect(api.saved).toHaveBeenLastCalledWith(expect.objectContaining({ partNumber: 1 }))
    expect(unloadPrevented()).toBe(false)
    expect(api.dirty).toHaveBeenLastCalledWith(false)

    await typeCreator('Unsaved error')
    api.save.mockResolvedValueOnce({ status: 'error', message: 'Nope' })
    await submit()
    expect(api.dirty).toHaveBeenLastCalledWith(true)

    const input = dom.container.querySelector('input[type="file"]')!
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [
        new File(['image'], 'art.png', { type: 'image/png' }),
      ],
    })
    vi.mocked(tryDirectPassthroughSourceImage).mockResolvedValueOnce(null)
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
    })
    expect(unloadPrevented()).toBe(true)
  })

  it('confirms delete with pending lock, retains error until dismissed, and shows toast on delete success', async () => {
    let finish!: (value: { status: 'error', message: string }) => void
    api.remove.mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve
    }))
    await act(async () => btn('Delete').click())
    await flushAnimationFrames()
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
    expect(dom.container.textContent).toContain('Offline')
    expect(api.deleted).not.toHaveBeenCalled()
    vi.useRealTimers()

    api.remove.mockResolvedValueOnce({ status: 'success' })
    await act(async () => btn('Delete').click())
    await act(async () => [
      ...document.querySelector('[role="alertdialog"]')!.querySelectorAll('button'),
    ].find(el => el.textContent === 'Delete')!.click())
    expect(api.deleted).toHaveBeenCalledOnce()
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Entry deleted.')
  })

  it('locks replacement upload while pending and skips cropper for compliant 1280×525 uploads', async () => {
    let finish!: (value: { status: 'success', message: string }) => void
    api.upload.mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve
    }))
    const input = dom.container.querySelector('input[type="file"]')!
    let files = [
      new File(['image'], 'art.png', { type: 'image/png' }),
    ]
    Object.defineProperty(input, 'files', {
      configurable: true,
      get: () => files,
    })

    vi.mocked(tryDirectPassthroughSourceImage).mockResolvedValueOnce(null)
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(btn('Confirm crop')).toBeTruthy())
    await act(async () => btn('Confirm crop').click())
    expect(btn('Save changes').disabled).toBe(true)
    expect(btn('Delete').disabled).toBe(true)
    expect(dom.container.querySelector<HTMLButtonElement>('[aria-label^="Reupload"]')!.disabled).toBe(true)
    await act(async () => finish({ status: 'success', message: 'Saved.' }))
    expect(dom.container.querySelector('img')!.src).toContain('?v=')

    const exact = new File(['exact-1280x525'], 'exact.jpg', { type: 'image/jpeg' })
    files = [exact]
    vi.mocked(tryDirectPassthroughSourceImage).mockResolvedValueOnce(exact)
    api.upload.mockResolvedValueOnce({ status: 'success', message: 'Replaced.' })
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(api.upload).toHaveBeenCalledTimes(2))
    expect(document.body.textContent).not.toContain('Confirm crop')
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Replaced.')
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
    await dom.render(<DrawerHarness />)

    // Clean Esc closes immediately.
    await act(async () => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(api.closed).toHaveBeenCalledTimes(1)

    // Dirty Esc prompts with Keep editing focused.
    await typeCreator('Dirty')
    await act(async () => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    await flushAnimationFrames()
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

  it('mounts a fresh CommissionEditForm when closing and immediately reopening the same commission while keeping the instance on in-place save', async () => {
    const renderDrawer = (open: boolean, currentCommission = commission) => dom.render(
      <FloatingNoticeProvider>
        <CommissionEditDrawer
          open={open}
          commission={currentCommission}
          characters={characters}
          commissionSearchRows={[]}
          onClose={api.closed}
          onDelete={vi.fn()}
          onSaveSuccess={vi.fn()}
        />
      </FloatingNoticeProvider>,
    )

    await renderDrawer(true, commission)
    const initialInput = document.querySelector<HTMLInputElement>('input[name="creatorName"]')!
    expect(initialInput.value).toBe('Original')

    // Updating the commission prop while open (e.g. after in-place save) keeps the same form instance.
    await renderDrawer(true, {
      ...commission,
      creatorName: 'Saved Artist',
    })
    expect(document.querySelector<HTMLInputElement>('input[name="creatorName"]')).toBe(initialInput)

    // Typing a dirty draft, closing, and immediately reopening the same ID mounts a fresh clean form.
    await typeCreator('Discarded draft')
    expect(initialInput.value).toBe('Discarded draft')
    await renderDrawer(false, commission)
    await renderDrawer(true, commission)

    const reopenedInput = document.querySelector<HTMLInputElement>('input[name="creatorName"]')!
    expect(reopenedInput).not.toBe(initialInput)
    expect(reopenedInput.value).toBe('Original')
  })

  it('recovers from unreadable image rejection, ignores stale rejections, and drops passthrough after isActive=false', async () => {
    const input = dom.container.querySelector<HTMLInputElement>('input[type="file"]')!
    let files = [
      new File(['bad'], 'broken.jpg', { type: 'image/jpeg' }),
    ]
    Object.defineProperty(input, 'files', {
      configurable: true,
      get: () => files,
    })

    // 1. Read rejection unlocks the form and reports a clear error.
    vi.mocked(tryDirectPassthroughSourceImage).mockRejectedValueOnce(new Error('File unreadable'))
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(dom.container.textContent).toContain('Could not read the selected image.'))
    expect(btn('Save changes').disabled).toBe(false)
    expect(unloadPrevented()).toBe(false)

    // 2. Stale-sequence rejection does not clobber a newer pick.
    let rejectStale!: (reason: Error) => void
    vi.mocked(tryDirectPassthroughSourceImage).mockImplementationOnce(() => new Promise((_, reject) => {
      rejectStale = reject
    }))
    files = [
      new File(['stale'], 'stale.jpg', { type: 'image/jpeg' }),
    ]
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
    expect(btn('Save changes').disabled).toBe(true)

    const fresh = new File(['fresh'], 'fresh.jpg', { type: 'image/jpeg' })
    files = [fresh]
    vi.mocked(tryDirectPassthroughSourceImage).mockResolvedValueOnce(fresh)
    api.upload.mockResolvedValueOnce({ status: 'success', message: 'Fresh uploaded.' })
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(api.upload).toHaveBeenCalledTimes(1))

    await act(async () => {
      rejectStale(new Error('Stale failure'))
      await Promise.resolve()
    })
    expect(dom.container.textContent).not.toContain('Could not read the selected image.')

    // 3. Delayed passthrough resolving after isActive becomes false (drawer exit) must not trigger upload.
    let resolveLate!: (file: File | null) => void
    vi.mocked(tryDirectPassthroughSourceImage).mockImplementationOnce(() => new Promise((resolve) => {
      resolveLate = resolve
    }))
    const lateFile = new File(['late'], 'late.jpg', { type: 'image/jpeg' })
    files = [lateFile]
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
    expect(btn('Save changes').disabled).toBe(true)

    await dom.render(
      <FloatingNoticeProvider>
        <CommissionEditForm
          characters={characters}
          commission={commission}
          commissionSearchRows={[]}
          isActive={false}
          onSaveSuccess={api.saved}
          onDelete={api.deleted}
          onDirtyChange={api.dirty}
        />
      </FloatingNoticeProvider>,
    )
    await act(async () => {
      resolveLate(lateFile)
      await Promise.resolve()
    })
    expect(api.upload).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).not.toContain('Confirm crop')
  })

  it('supports pool-aware opening plate quick action for eligible works and warns when hiding a curated work', async () => {
    const eligibleCommission: CommissionRow = {
      ...commission,
      sourceImageHash: 'sha256-valid',
    }

    // Ineligible (no sourceImageHash) hides the quick opening-plate strip.
    expect(dom.container.querySelector('[data-opening-plate-control]')).toBeNull()

    // Empty pool shows "Set as opening plate" and sends [id].
    api.saveOpeningPlate.mockResolvedValueOnce({
      status: 'success',
      message: 'Home opening plate saved.',
      homeOpeningPlate: buildHomeOpeningPlateAdminData([eligibleCommission.id], '2026-10-02T00:00:00.000Z'),
    })
    await dom.render(
      <FloatingNoticeProvider>
        <CommissionEditForm
          characters={characters}
          commission={eligibleCommission}
          commissionSearchRows={[]}
          openingPlateCommissionIds={[]}
          onOpeningPlateChange={api.openingPlateChanged}
          onSaveSuccess={api.saved}
          onDelete={api.deleted}
          onDirtyChange={api.dirty}
        />
      </FloatingNoticeProvider>,
    )

    expect(btn('Set as opening plate')).toBeTruthy()
    await act(async () => btn('Set as opening plate').click())
    await vi.waitFor(() => expect(api.saveOpeningPlate).toHaveBeenCalledWith(
      [eligibleCommission.id],
      { expectedCommissionIds: [] },
    ))
    expect(api.openingPlateChanged).toHaveBeenCalledWith([eligibleCommission.id])
    expect(dom.container.textContent).toContain('Curated as the home opening plate.')
    expect(dom.container.querySelector('[data-opening-plate-hidden-warning]')).toBeNull()

    // Toggling Hidden ON for the sole curated opening plate shows the reset-to-Auto warning.
    const hiddenSwitch = dom.container.querySelector<HTMLElement>('[role="switch"][aria-label="Hide commission from public list"]')!
    await act(async () => hiddenSwitch.click())
    const warning = dom.container.querySelector('[data-opening-plate-hidden-warning]')
    expect(warning?.textContent).toContain('Opening plate will reset to Auto')
    expect(warning?.textContent).toContain('automatically reset the opening plate to Auto')

    // Saving as Hidden clears curated opening-plate state.
    await submit()
    await vi.waitFor(() => expect(api.openingPlateChanged).toHaveBeenLastCalledWith([]))
    expect(dom.container.querySelector('[data-opening-plate-hidden-warning]')).toBeNull()

    // Non-empty pool (< 5) offers "Add to opening plate pool" without clobbering existing entries.
    api.saveOpeningPlate.mockResolvedValueOnce({
      status: 'success',
      message: 'Home opening plate saved.',
      homeOpeningPlate: buildHomeOpeningPlateAdminData([9, eligibleCommission.id], '2026-10-03T00:00:00.000Z'),
    })
    await dom.render(
      <FloatingNoticeProvider>
        <CommissionEditForm
          key="pool-add"
          characters={characters}
          commission={eligibleCommission}
          commissionSearchRows={[]}
          openingPlateCommissionIds={[9]}
          onOpeningPlateChange={api.openingPlateChanged}
          onSaveSuccess={api.saved}
          onDelete={api.deleted}
          onDirtyChange={api.dirty}
        />
      </FloatingNoticeProvider>,
    )

    expect(btn('Add to opening plate pool')).toBeTruthy()
    await act(async () => btn('Add to opening plate pool').click())
    await vi.waitFor(() => expect(api.saveOpeningPlate).toHaveBeenLastCalledWith(
      [9, eligibleCommission.id],
      {
        expectedCommissionIds: [9],
      },
    ))
    expect(dom.container.textContent).toContain('In opening plate pool (slot 2 of 2).')

    // Toggling Hidden ON for a multi-item pool warns about pool removal and retains the remaining entry.
    const poolHiddenSwitch = dom.container.querySelector<HTMLElement>('[role="switch"][aria-label="Hide commission from public list"]')!
    await act(async () => poolHiddenSwitch.click())
    expect(dom.container.querySelector('[data-opening-plate-hidden-warning]')?.textContent)
      .toContain('automatically remove it from the pool')
    await submit()
    await vi.waitFor(() => expect(api.openingPlateChanged).toHaveBeenLastCalledWith([9]))

    // Full 5-item pool does not offer an overwrite button.
    await dom.render(
      <FloatingNoticeProvider>
        <CommissionEditForm
          key="pool-full"
          characters={characters}
          commission={eligibleCommission}
          commissionSearchRows={[]}
          openingPlateCommissionIds={[10, 11, 12, 13, 14]}
          onOpeningPlateChange={api.openingPlateChanged}
          onSaveSuccess={api.saved}
          onDelete={api.deleted}
          onDirtyChange={api.dirty}
        />
      </FloatingNoticeProvider>,
    )
    expect(dom.container.textContent).toContain('Opening plate pool is full (5 / 5).')
    expect(btn('Add to opening plate pool')).toBeUndefined()

    // 409 conflict refreshes local pool state from the authoritative response without marking rebuild.
    vi.mocked(markPendingRebuild).mockClear()
    api.saveOpeningPlate.mockResolvedValueOnce({
      status: 'error',
      conflict: true,
      message: 'Opening plate pool was updated elsewhere. Loaded the latest pool.',
      homeOpeningPlate: buildHomeOpeningPlateAdminData(
        [10, 11, 12, 13, 14],
        '2026-10-04T00:00:00.000Z',
      ),
    })
    await dom.render(
      <FloatingNoticeProvider>
        <CommissionEditForm
          key="pool-conflict"
          characters={characters}
          commission={eligibleCommission}
          commissionSearchRows={[]}
          openingPlateCommissionIds={[9]}
          onOpeningPlateChange={api.openingPlateChanged}
          onSaveSuccess={api.saved}
          onDelete={api.deleted}
          onDirtyChange={api.dirty}
        />
      </FloatingNoticeProvider>,
    )
    await act(async () => btn('Add to opening plate pool').click())
    await vi.waitFor(() => {
      expect(dom.container.textContent).toContain('Opening plate pool was updated elsewhere. Loaded the latest pool.')
    })
    expect(dom.container.textContent).toContain('Opening plate pool is full (5 / 5).')
    expect(api.openingPlateChanged).toHaveBeenLastCalledWith([10, 11, 12, 13, 14])
    expect(markPendingRebuild).not.toHaveBeenCalled()
  })
})
