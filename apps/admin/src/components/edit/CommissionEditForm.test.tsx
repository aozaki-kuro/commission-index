// @vitest-environment jsdom
import type { AdminBootstrapData, CommissionRow } from '@commission-index/domain'
import type { DiscardGuard } from './CommissionSheetDrawer'
import { act, useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readCachedAdminJson, writeCachedAdminJson } from '../../lib/adminApi'
import { buildHomeOpeningPlateAdminData } from '../../lib/openingPlate'
import { markPendingRebuild } from '../../lib/pendingRebuildSignal'
import { tryDirectPassthroughSourceImage } from '../../lib/sourceImagePassthrough'
import { btn, clickButton, createDeferred, createDomHarness, setInputValue } from '../../test/domHarness'
import { makeBootstrapPayload, makeCharacter, makeCommission } from '../../test/fixtures'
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

function flushFrames() {
  return act(async () => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  })
}

const characters = [
  makeCharacter(1, { name: 'Character', sortOrder: 0, commissionCount: 1 }),
]
const commission: CommissionRow = makeCommission(1, {
  characterName: 'Character',
  commissionDate: '2026-09-29',
  creatorName: 'Original',
  fileName: 'asset',
})

describe('commission edit form and drawer lifecycle', () => {
  const dom = createDomHarness()

  const renderForm = (overrides: Partial<Parameters<typeof CommissionEditForm>[0]> = {}, key?: string) => dom.render(
    <FloatingNoticeProvider>
      <CommissionEditForm
        key={key}
        characters={characters}
        commission={commission}
        commissionSearchRows={[]}
        onSaveSuccess={api.saved}
        onDelete={api.deleted}
        onDirtyChange={api.dirty}
        onOpeningPlateChange={api.openingPlateChanged}
        {...overrides}
      />
    </FloatingNoticeProvider>,
  )

  beforeEach(async () => {
    vi.clearAllMocks()
    window.sessionStorage.clear()
    api.save.mockResolvedValue({ status: 'success', message: 'Saved.' })
    await renderForm()
  })

  afterEach(async () => {
    await dom.unmount()
    vi.useRealTimers()
  })

  const submit = () => act(async () => document.querySelector('form')!.requestSubmit())
  const typeCreator = (value: string) => setInputValue(document.querySelector<HTMLInputElement>('input[name="creatorName"]')!, value)
  const toggleMultiPart = () => act(async () => document.querySelector<HTMLElement>('[role="checkbox"][aria-controls="commission-parting-fields"]')!.click())
  const unloadPrevented = () => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }
  const dispatchFile = async (input: Element, files: File[]) => {
    Object.defineProperty(input, 'files', { configurable: true, value: files })
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
    })
  }

  it('preserves submitted snapshot during async save and reuses generated workGroupId UUID', async () => {
    const pending = createDeferred<{ status: 'success', message: string }>()
    api.save.mockImplementationOnce(() => pending.promise)

    await typeCreator('Submitted')
    await submit()
    expect(btn(document, 'Delete').disabled).toBe(true)
    await typeCreator('Unsaved draft')
    await act(async () => pending.resolve({ status: 'success', message: 'Saved.' }))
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
    await typeCreator('Changed')
    expect(unloadPrevented()).toBe(true)
    expect(api.dirty).toHaveBeenLastCalledWith(true)

    await typeCreator('Original')
    expect(unloadPrevented()).toBe(false)

    await toggleMultiPart()
    await setInputValue(document.querySelector<HTMLInputElement>('input[name="partNumber"]')!, '01')
    await submit()
    expect(api.saved).toHaveBeenLastCalledWith(expect.objectContaining({ partNumber: 1 }))
    expect(unloadPrevented()).toBe(false)

    await typeCreator('Unsaved error')
    api.save.mockResolvedValueOnce({ status: 'error', message: 'Nope' })
    await submit()
    expect(api.dirty).toHaveBeenLastCalledWith(true)

    vi.mocked(tryDirectPassthroughSourceImage).mockResolvedValueOnce(null)
    await dispatchFile(dom.container.querySelector('input[type="file"]')!, [
      new File(['image'], 'art.png', { type: 'image/png' }),
    ])
    expect(unloadPrevented()).toBe(true)
  })

  it('confirms delete with pending lock, retains error, shows toast on success, and patches cached opening plate', async () => {
    const delFail = createDeferred<{ status: 'error', message: string }>()
    api.remove.mockImplementationOnce(() => delFail.promise)

    await clickButton(document, 'Delete')
    await flushFrames()
    const dialog = document.querySelector('[role="alertdialog"]')!
    expect(document.activeElement?.textContent).toBe('Cancel')
    await clickButton(dialog, 'Delete')
    expect(btn(document, 'Deleting…').disabled).toBe(true)
    expect(btn(document, 'Save changes').disabled).toBe(true)

    vi.useFakeTimers()
    await act(async () => delFail.resolve({ status: 'error', message: 'Offline' }))
    await act(async () => vi.advanceTimersByTime(5000))
    expect(dom.container.textContent).toContain('Offline')
    expect(api.deleted).not.toHaveBeenCalled()
    vi.useRealTimers()

    // Empty bootstrap cache still syncs local form state and notifies parent on delete.
    await renderForm({
      commission: { ...commission, sourceImageHash: 'sha256-ok' },
      openingPlateCommissionIds: [commission.id, 9],
    }, 'del-empty-cache')
    api.remove.mockResolvedValueOnce({ status: 'success' })
    await clickButton(document, 'Delete')
    await clickButton(document.querySelector('[role="alertdialog"]')!, 'Delete')
    expect(api.openingPlateChanged).toHaveBeenLastCalledWith([9])
    expect(readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')).toBeNull()

    // Cached bootstrap already excluding commission.id (or empty pool) still syncs local form state.
    writeCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap', makeBootstrapPayload({
      homeOpeningPlate: buildHomeOpeningPlateAdminData([9, 42], '2026-10-01T00:00:00.000Z'),
    }))
    await renderForm({
      commission: { ...commission, sourceImageHash: 'sha256-ok' },
      openingPlateCommissionIds: [commission.id, 9],
    }, 'del-already-removed')
    api.remove.mockResolvedValueOnce({ status: 'success' })
    await clickButton(document, 'Delete')
    await clickButton(document.querySelector('[role="alertdialog"]')!, 'Delete')
    expect(api.openingPlateChanged).toHaveBeenLastCalledWith([9, 42])
    expect(readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')?.homeOpeningPlate?.commissionIds).toEqual([9, 42])

    writeCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap', makeBootstrapPayload({
      homeOpeningPlate: buildHomeOpeningPlateAdminData([], null),
    }))
    await renderForm({
      commission: { ...commission, sourceImageHash: 'sha256-ok' },
      openingPlateCommissionIds: [commission.id],
    }, 'del-empty-pool')
    api.remove.mockResolvedValueOnce({ status: 'success' })
    await clickButton(document, 'Delete')
    await clickButton(document.querySelector('[role="alertdialog"]')!, 'Delete')
    expect(api.openingPlateChanged).toHaveBeenLastCalledWith([])

    // Deleting a curated opening plate computes remaining IDs from the LATEST cached snapshot (not stale props).
    writeCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap', makeBootstrapPayload({
      homeOpeningPlate: buildHomeOpeningPlateAdminData([commission.id, 9], '2026-10-01T00:00:00.000Z'),
    }))
    await renderForm({
      commission: { ...commission, sourceImageHash: 'sha256-ok' },
      openingPlateCommissionIds: [commission.id, 9],
    }, 'del-plate')
    const deleteDeferred = createDeferred<{ status: 'success' }>()
    api.remove.mockImplementationOnce(() => deleteDeferred.promise)
    await clickButton(document, 'Delete')
    await clickButton(document.querySelector('[role="alertdialog"]')!, 'Delete')
    // Simulate another slot (42) landing in cached bootstrap while DELETE is in flight.
    writeCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap', makeBootstrapPayload({
      homeOpeningPlate: buildHomeOpeningPlateAdminData([commission.id, 9, 42], '2026-10-02T00:00:00.000Z'),
    }))
    await act(async () => {
      deleteDeferred.resolve({ status: 'success' })
      await Promise.resolve()
    })
    expect(api.deleted).toHaveBeenCalledTimes(4)
    expect(api.openingPlateChanged).toHaveBeenLastCalledWith([9, 42])
    expect(readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')?.homeOpeningPlate?.commissionIds).toEqual([9, 42])
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Entry deleted.')
  })

  it('locks replacement upload while pending and skips cropper for compliant 1280×525 uploads', async () => {
    const upload = createDeferred<{ status: 'success', message: string }>()
    api.upload.mockImplementationOnce(() => upload.promise)
    const input = dom.container.querySelector('input[type="file"]')!

    vi.mocked(tryDirectPassthroughSourceImage).mockResolvedValueOnce(null)
    await dispatchFile(input, [
      new File(['image'], 'art.png', { type: 'image/png' }),
    ])
    await vi.waitFor(() => expect(btn(document, 'Confirm crop')).toBeTruthy())
    await clickButton(document, 'Confirm crop')
    expect(btn(document, 'Save changes').disabled).toBe(true)
    expect(btn(document, 'Delete').disabled).toBe(true)
    expect(dom.container.querySelector<HTMLButtonElement>('[aria-label^="Reupload"]')!.disabled).toBe(true)
    await act(async () => upload.resolve({ status: 'success', message: 'Saved.' }))
    expect(dom.container.querySelector('img')!.src).toContain('?v=')

    const exact = new File(['exact-1280x525'], 'exact.jpg', { type: 'image/jpeg' })
    vi.mocked(tryDirectPassthroughSourceImage).mockResolvedValueOnce(exact)
    api.upload.mockResolvedValueOnce({ status: 'success', message: 'Replaced.' })
    await dispatchFile(input, [exact])
    await vi.waitFor(() => expect(api.upload).toHaveBeenCalledTimes(2))
    expect(document.body.textContent).not.toContain('Confirm crop')
    expect(document.querySelector('[data-notice-viewport="toast"]')?.textContent).toContain('Replaced.')
  })

  it('guards Esc/Cancel/switch-record discard on CommissionEditDrawer and remounts cleanly on close/reopen', async () => {
    let guardRef!: React.RefObject<DiscardGuard | null>
    function DrawerHarness({ open = true, current = commission }: { open?: boolean, current?: CommissionRow }) {
      guardRef = useRef<DiscardGuard | null>(null)
      return (
        <FloatingNoticeProvider>
          <CommissionEditDrawer open={open} commission={current} characters={characters} commissionSearchRows={[]} discardGuardRef={guardRef} onClose={api.closed} onDelete={vi.fn()} onSaveSuccess={vi.fn()} />
        </FloatingNoticeProvider>
      )
    }
    await dom.render(<DrawerHarness />)
    const initialInput = document.querySelector<HTMLInputElement>('input[name="creatorName"]')!

    // Clean Esc closes immediately; in-place prop update keeps form instance.
    await act(async () => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(api.closed).toHaveBeenCalledTimes(1)
    await dom.render(<DrawerHarness current={{ ...commission, creatorName: 'Saved Artist' }} />)
    expect(document.querySelector<HTMLInputElement>('input[name="creatorName"]')).toBe(initialInput)

    // Dirty Esc prompts with Keep editing focused; discardGuardRef protects switch until Discard.
    await typeCreator('Dirty')
    await act(async () => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    await flushFrames()
    expect(document.activeElement?.textContent).toBe('Keep editing')
    await clickButton(document, 'Keep editing')
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()

    const switchAction = vi.fn()
    await act(async () => guardRef.current!(switchAction))
    expect(switchAction).not.toHaveBeenCalled()
    await clickButton(document, 'Discard')
    expect(switchAction).toHaveBeenCalledOnce()

    // Save -> Close closes without prompt; close + reopen mounts a fresh clean form.
    await typeCreator('Will save')
    await submit()
    await clickButton(document, 'Close')
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()

    await typeCreator('Discarded draft')
    await dom.render(<DrawerHarness open={false} />)
    await dom.render(<DrawerHarness open />)
    const reopened = document.querySelector<HTMLInputElement>('input[name="creatorName"]')!
    expect(reopened).not.toBe(initialInput)
    expect(reopened.value).toBe('Original')
  })

  it('recovers from unreadable image rejection, ignores stale rejections, and drops passthrough after isActive=false', async () => {
    const input = dom.container.querySelector<HTMLInputElement>('input[type="file"]')!
    vi.mocked(tryDirectPassthroughSourceImage).mockRejectedValueOnce(new Error('File unreadable'))
    await dispatchFile(input, [
      new File(['bad'], 'broken.jpg', { type: 'image/jpeg' }),
    ])
    await vi.waitFor(() => expect(dom.container.textContent).toContain('Could not read the selected image.'))
    expect(btn(document, 'Save changes').disabled).toBe(false)

    // Stale rejection does not clobber a newer pick.
    const stale = createDeferred<File | null>()
    vi.mocked(tryDirectPassthroughSourceImage).mockImplementationOnce(() => stale.promise)
    await dispatchFile(input, [
      new File(['stale'], 'stale.jpg', { type: 'image/jpeg' }),
    ])
    expect(btn(document, 'Save changes').disabled).toBe(true)

    const fresh = new File(['fresh'], 'fresh.jpg', { type: 'image/jpeg' })
    vi.mocked(tryDirectPassthroughSourceImage).mockResolvedValueOnce(fresh)
    api.upload.mockResolvedValueOnce({ status: 'success', message: 'Fresh uploaded.' })
    await dispatchFile(input, [fresh])
    await vi.waitFor(() => expect(api.upload).toHaveBeenCalledTimes(1))
    await act(async () => {
      stale.reject(new Error('Stale failure'))
      await Promise.resolve()
    })
    expect(dom.container.textContent).not.toContain('Could not read the selected image.')

    // Delayed passthrough resolving after isActive=false must not upload.
    const late = createDeferred<File | null>()
    vi.mocked(tryDirectPassthroughSourceImage).mockImplementationOnce(() => late.promise)
    const lateFile = new File(['late'], 'late.jpg', { type: 'image/jpeg' })
    await dispatchFile(input, [lateFile])
    await renderForm({ isActive: false })
    await act(async () => {
      late.resolve(lateFile)
      await Promise.resolve()
    })
    expect(api.upload).toHaveBeenCalledTimes(1)
  })

  it('supports pool-aware opening plate quick action, hidden warnings, full-pool lock, and 409 refresh', async () => {
    const eligible: CommissionRow = { ...commission, sourceImageHash: 'sha256-valid' }
    expect(dom.container.querySelector('[data-opening-plate-control]')).toBeNull()

    for (const { key, initialIds, actionLabel, expectedNextIds, remainingAfterHide } of [
      {
        key: 'empty',
        initialIds: [] as number[],
        actionLabel: 'Set as opening plate',
        expectedNextIds: [eligible.id],
        remainingAfterHide: [] as number[],
      },
      {
        key: 'append',
        initialIds: [9],
        actionLabel: 'Add to opening plate pool',
        expectedNextIds: [9, eligible.id],
        remainingAfterHide: [9],
      },
    ]) {
      api.saveOpeningPlate.mockResolvedValueOnce({
        status: 'success',
        message: 'Saved.',
        homeOpeningPlate: buildHomeOpeningPlateAdminData(expectedNextIds, '2026-10-02T00:00:00.000Z'),
      })
      await renderForm({ commission: eligible, openingPlateCommissionIds: initialIds }, key)
      await clickButton(document, actionLabel)
      await vi.waitFor(() => expect(api.saveOpeningPlate).toHaveBeenLastCalledWith(expectedNextIds, { expectedCommissionIds: initialIds }))
      expect(api.openingPlateChanged).toHaveBeenLastCalledWith(expectedNextIds)

      await act(async () => dom.container.querySelector<HTMLElement>('[role="switch"][aria-label="Hide commission from public list"]')!.click())
      expect(dom.container.querySelector('[data-opening-plate-hidden-warning]')).not.toBeNull()
      await submit()
      await vi.waitFor(() => expect(api.openingPlateChanged).toHaveBeenLastCalledWith(remainingAfterHide))
      expect(dom.container.querySelector('[data-opening-plate-hidden-warning]')).toBeNull()
    }

    // Full 5-item pool hides add button; 409 conflict syncs authoritative pool without pending rebuild.
    await renderForm({
      commission: eligible,
      openingPlateCommissionIds: [10, 11, 12, 13, 14],
    }, 'full')
    expect(dom.container.textContent).toContain('5 / 5')
    expect([
      ...document.querySelectorAll('button'),
    ].find(b => b.textContent === 'Add to opening plate pool')).toBeUndefined()

    vi.mocked(markPendingRebuild).mockClear()
    api.saveOpeningPlate.mockResolvedValueOnce({
      status: 'error',
      conflict: true,
      message: 'Opening plate pool was updated elsewhere. Loaded the latest pool.',
      homeOpeningPlate: buildHomeOpeningPlateAdminData([10, 11, 12, 13, 14], '2026-10-04T00:00:00.000Z'),
    })
    await renderForm({
      commission: eligible,
      openingPlateCommissionIds: [9],
    }, 'conflict')
    await clickButton(document, 'Add to opening plate pool')
    await vi.waitFor(() => expect(api.openingPlateChanged).toHaveBeenLastCalledWith([10, 11, 12, 13, 14]))
    expect(markPendingRebuild).not.toHaveBeenCalled()
  })
})
