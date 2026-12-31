// @vitest-environment jsdom
import type { AdminBootstrapData, AdminCommissionSearchRow } from '@commission-index/domain'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveHomeOpeningPlate } from '../../lib/adminActions'
import { readCachedAdminJson, writeCachedAdminJson } from '../../lib/adminApi'
import { notifyDataUpdate } from '../../lib/dataUpdateSignal'
import { buildHomeOpeningPlateAdminData } from '../../lib/openingPlate'
import { markPendingRebuild } from '../../lib/pendingRebuildSignal'
import { btn, clickButton, createDomHarness, setInputValue } from '../../test/domHarness'
import { makeBootstrapPayload, makeCharacter, makeSearchRow } from '../../test/fixtures'
import { FloatingNoticeProvider } from '../FloatingNotice'
import { OpeningPlateDashboard } from './OpeningPlateDashboard'

vi.mock('../../lib/adminActions', () => ({
  saveHomeOpeningPlate: vi.fn(),
}))
vi.mock('../../lib/dataUpdateSignal', () => ({
  notifyDataUpdate: vi.fn(),
}))
vi.mock('../../lib/pendingRebuildSignal', () => ({
  markPendingRebuild: vi.fn(),
}))

const characters = [
  makeCharacter(1, {
    name: 'Aster',
    status: 'active',
    sortOrder: 1,
    commissionCount: 6,
  }),
  makeCharacter(2, {
    name: 'Briar',
    status: 'archived',
    sortOrder: 2,
    commissionCount: 2,
  }),
]

const rows: AdminCommissionSearchRow[] = [
  makeSearchRow(1, {
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-09-29',
    creatorName: 'Nanashi',
    sourceImageHash: 'hash-1',
  }),
  makeSearchRow(2, {
    characterId: 2,
    characterName: 'Briar',
    commissionDate: '2026-07-01',
    creatorName: 'Kumo',
    sourceImageHash: 'hash-2',
  }),
  makeSearchRow(3, {
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-10-10',
    creatorName: 'HiddenArtist',
    hidden: true,
    sourceImageHash: 'hash-3',
  }),
  makeSearchRow(4, {
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-10-12',
    creatorName: 'NoImageArtist',
    sourceImageHash: null,
  }),
  makeSearchRow(5, {
    characterId: 2,
    characterName: 'Briar',
    commissionDate: '2026-08-20',
    creatorName: 'Sora',
    sourceImageHash: 'hash-5',
  }),
  makeSearchRow(6, {
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-06-15',
    creatorName: 'Mina',
    sourceImageHash: 'hash-6',
  }),
  makeSearchRow(7, {
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-05-10',
    creatorName: 'Ren',
    sourceImageHash: 'hash-7',
  }),
  makeSearchRow(8, {
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-04-01',
    creatorName: 'Yuki',
    sourceImageHash: 'hash-8',
  }),
]

describe('opening plate dashboard', () => {
  const dom = createDomHarness()

  beforeEach(() => {
    vi.clearAllMocks()
    writeCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap', makeBootstrapPayload({
      characters,
      commissionSearchRows: rows,
    }))
  })

  afterEach(async () => {
    await dom.unmount()
  })

  const renderDashboard = (
    commissionIds: number[] = [],
    onSaved = vi.fn(),
    overrideRows: AdminCommissionSearchRow[] = rows,
  ) => dom.render(
    <FloatingNoticeProvider>
      <OpeningPlateDashboard
        characters={characters}
        commissionSearchRows={overrideRows}
        creatorAliases={[]}
        homeOpeningPlate={buildHomeOpeningPlateAdminData(
          commissionIds,
          commissionIds.length > 0
            ? '2026-10-01T00:00:00.000Z'
            : null,
        )}
        isReady
        isLoading={false}
        onSaved={onSaved}
      />
    </FloatingNoticeProvider>,
  )

  const poolItemIds = () =>
    [
      ...dom.container.querySelectorAll<HTMLElement>('[data-opening-plate-pool-item]'),
    ].map(el => el.dataset.openingPlatePoolItem)

  it('excludes hidden and image-less rows, displays auto fallback, and toggles viewport and 18+ veil preview', async () => {
    await renderDashboard([])
    expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Auto')
    expect(dom.container.querySelector('[data-opening-plate-pool-count]')?.textContent).toBe('0 / 5')

    const candidateIds = [
      ...dom.container.querySelectorAll<HTMLButtonElement>('[data-opening-plate-candidate]'),
    ]
      .map(el => el.dataset.openingPlateCandidate)
    expect(candidateIds).toEqual(['1', '5', '2', '6', '7', '8'])

    const preview = dom.container.querySelector<HTMLElement>('[data-opening-plate-preview]')!
    expect(preview.dataset.previewViewport).toBe('desktop')
    expect(preview.dataset.previewVisibility).toBe('unlocked')

    await act(async () => dom.container.querySelector<HTMLButtonElement>('button[aria-label="Mobile preview (390 by 160)"]')!.click())
    expect(preview.dataset.previewViewport).toBe('mobile')

    await clickButton(dom.container, /18\+ Veil/)
    expect(preview.dataset.previewVisibility).toBe('veil')
    expect(dom.container.querySelector('[data-opening-plate-veil]')?.getAttribute('data-veil-active')).toBe('true')
  })

  it('builds an ordered pool with row preview switching, reorder/remove, 5-item cap, save, and reset to auto', async () => {
    const onSaved = vi.fn()
    await renderDashboard([], onSaved)

    // Search filters candidates to Kumo (2) and adds to pool.
    const search = dom.container.querySelector<HTMLInputElement>('input[aria-label="Search eligible works"]')!
    await act(async () => {
      search.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      search.dispatchEvent(new Event('focus'))
    })
    await setInputValue(search, 'Kumo')
    await vi.waitFor(() => {
      expect([
        ...dom.container.querySelectorAll<HTMLButtonElement>('[data-opening-plate-candidate]'),
      ].map(el => el.dataset.openingPlateCandidate))
        .toEqual(['2'])
    })

    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-opening-plate-candidate="2"]')!.click())
    expect(dom.container.querySelector('[data-opening-plate-pool-count]')?.textContent).toBe('1 / 5')

    await setInputValue(search, '')
    await vi.waitFor(() => expect(dom.container.querySelectorAll('[data-opening-plate-candidate]').length).toBe(6))

    for (const id of [5, 1, 6, 7]) {
      await act(async () => dom.container.querySelector<HTMLButtonElement>(`[data-opening-plate-candidate="${id}"]`)!.click())
    }
    expect(dom.container.querySelector('[data-opening-plate-pool-count]')?.textContent).toBe('5 / 5')
    expect(dom.container.querySelector<HTMLButtonElement>('[data-opening-plate-candidate="8"]')!.disabled).toBe(true)
    expect(dom.container.querySelector('[data-opening-plate-preview-slot]')).toBeNull()

    const firstPoolPreviewButton = dom.container.querySelector<HTMLButtonElement>('[data-pool-preview-id="2"]')!
    await act(async () => firstPoolPreviewButton.click())
    expect(firstPoolPreviewButton.getAttribute('aria-current')).toBe('true')
    expect(dom.container.querySelector('[data-opening-plate-preview]')?.textContent).toContain('Kumo')
    expect(dom.container.querySelector<HTMLButtonElement>('button[aria-label="Drag 2026-07-01 · Kumo"]')).not.toBeNull()

    // Remove 3 items and reorder [2, 5] -> [5, 2].
    for (const sel of ['[data-pool-remove-id="6"]', '[data-pool-remove-id="7"]', '[data-opening-plate-candidate="1"]']) {
      await act(async () => dom.container.querySelector<HTMLButtonElement>(sel)!.click())
    }
    expect(dom.container.querySelector<HTMLButtonElement>('[data-opening-plate-candidate="8"]')!.disabled).toBe(false)
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-pool-move-id="5"][data-pool-move-direction="up"]')!.click())
    expect(poolItemIds()).toEqual(['5', '2'])

    // Background refresh does not clobber dirty draft.
    await renderDashboard([1], onSaved)
    expect(poolItemIds()).toEqual(['5', '2'])

    const savedPayload = buildHomeOpeningPlateAdminData([5, 2], '2026-10-02T00:00:00.000Z')
    vi.mocked(saveHomeOpeningPlate).mockResolvedValueOnce({ status: 'success', message: 'Saved.', homeOpeningPlate: savedPayload })
    await clickButton(dom.container, 'Save')
    await vi.waitFor(() => expect(saveHomeOpeningPlate).toHaveBeenCalledWith([5, 2], {
      expectedCommissionIds: [1],
    }))
    expect(notifyDataUpdate).toHaveBeenCalled()
    expect(markPendingRebuild).toHaveBeenCalled()
    expect(onSaved).toHaveBeenCalledWith(savedPayload)
    expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Pool (2 / 5)')
    expect(readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')?.homeOpeningPlate).toEqual(savedPayload)

    // Reset to auto sends [].
    await renderDashboard([5, 2], onSaved)
    const resetPayload = buildHomeOpeningPlateAdminData([], null)
    vi.mocked(saveHomeOpeningPlate).mockResolvedValueOnce({ status: 'success', message: 'Reset.', homeOpeningPlate: resetPayload })
    await clickButton(dom.container, /Reset to auto/)
    await vi.waitFor(() => expect(saveHomeOpeningPlate).toHaveBeenCalledWith([], {
      expectedCommissionIds: [5, 2],
    }))
    expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Auto')
    expect(readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')?.homeOpeningPlate).toEqual(resetPayload)
  })

  it('tracks ordered dirty state, blocks saving stale drafted works, and clears dirty when remote catches up', async () => {
    await renderDashboard([2, 5])
    expect(btn(dom.container, 'Save').disabled).toBe(true)

    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-pool-move-id="5"][data-pool-move-direction="up"]')!.click())
    expect(btn(dom.container, 'Save').disabled).toBe(false)

    // Hiding a drafted work blocks Save and shows stale warning until removed.
    await renderDashboard([2, 5], vi.fn(), rows.map(row => (row.id === 2
      ? { ...row, hidden: true }
      : row)))
    expect(btn(dom.container, 'Save').disabled).toBe(true)
    expect(dom.container.querySelector('[data-opening-plate-stale-draft]')).not.toBeNull()

    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-pool-remove-id="2"]')!.click())
    expect(dom.container.querySelector('[data-opening-plate-stale-draft]')).toBeNull()
    expect(btn(dom.container, 'Save').disabled).toBe(false)

    await renderDashboard([5], vi.fn(), rows)
    expect(btn(dom.container, 'Save').disabled).toBe(true)
  })

  it('refreshes to the latest remote pool on 409 conflict without marking pending rebuild', async () => {
    const onSaved = vi.fn()
    await renderDashboard([1], onSaved)
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-opening-plate-candidate="2"]')!.click())

    const latestRemote = buildHomeOpeningPlateAdminData([6, 7], '2026-10-05T00:00:00.000Z')
    vi.mocked(saveHomeOpeningPlate).mockResolvedValueOnce({
      status: 'error',
      conflict: true,
      message: 'Opening plate pool was updated elsewhere. Loaded the latest pool.',
      homeOpeningPlate: latestRemote,
    })

    await clickButton(dom.container, 'Save')
    await vi.waitFor(() => expect(poolItemIds()).toEqual(['6', '7']))
    expect(saveHomeOpeningPlate).toHaveBeenCalledWith([1, 2], {
      expectedCommissionIds: [1],
    })
    expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Pool (2 / 5)')
    expect(onSaved).toHaveBeenCalledWith(latestRemote)
    expect(readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')?.homeOpeningPlate).toEqual(latestRemote)
    expect(markPendingRebuild).not.toHaveBeenCalled()
  })
})
