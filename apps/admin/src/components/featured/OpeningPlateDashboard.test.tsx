// @vitest-environment jsdom
import type { AdminBootstrapData, AdminCommissionSearchRow, CharacterRow } from '@commission-index/domain'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveHomeOpeningPlate } from '../../lib/adminActions'
import { readCachedAdminJson, writeCachedAdminJson } from '../../lib/adminApi'
import { notifyDataUpdate } from '../../lib/dataUpdateSignal'
import { buildHomeOpeningPlateAdminData } from '../../lib/openingPlate'
import { markPendingRebuild } from '../../lib/pendingRebuildSignal'
import { createDomHarness, setInputValue } from '../../test/domHarness'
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

const characters: CharacterRow[] = [
  {
    id: 1,
    name: 'Aster',
    status: 'active',
    sortOrder: 1,
    commissionCount: 6,
  },
  {
    id: 2,
    name: 'Briar',
    status: 'archived',
    sortOrder: 2,
    commissionCount: 2,
  },
]

const rows: AdminCommissionSearchRow[] = [
  {
    id: 1,
    publicId: '00000000-0000-4000-8000-000000000001',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-09-29',
    creatorName: 'Nanashi',
    workGroupId: null,
    partNumber: null,
    fileName: 'asset-1',
    links: '[]',
    hidden: false,
    sourceImageHash: 'hash-1',
  },
  {
    id: 2,
    publicId: '00000000-0000-4000-8000-000000000002',
    characterId: 2,
    characterName: 'Briar',
    commissionDate: '2026-07-01',
    creatorName: 'Kumo',
    workGroupId: null,
    partNumber: null,
    fileName: 'asset-2',
    links: '[]',
    hidden: false,
    sourceImageHash: 'hash-2',
  },
  {
    id: 3,
    publicId: '00000000-0000-4000-8000-000000000003',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-10-10',
    creatorName: 'HiddenArtist',
    workGroupId: null,
    partNumber: null,
    fileName: 'asset-3',
    links: '[]',
    hidden: true,
    sourceImageHash: 'hash-3',
  },
  {
    id: 4,
    publicId: '00000000-0000-4000-8000-000000000004',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-10-12',
    creatorName: 'NoImageArtist',
    workGroupId: null,
    partNumber: null,
    fileName: 'asset-4',
    links: '[]',
    hidden: false,
    sourceImageHash: null,
  },
  {
    id: 5,
    publicId: '00000000-0000-4000-8000-000000000005',
    characterId: 2,
    characterName: 'Briar',
    commissionDate: '2026-08-20',
    creatorName: 'Sora',
    workGroupId: null,
    partNumber: null,
    fileName: 'asset-5',
    links: '[]',
    hidden: false,
    sourceImageHash: 'hash-5',
  },
  {
    id: 6,
    publicId: '00000000-0000-4000-8000-000000000006',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-06-15',
    creatorName: 'Mina',
    workGroupId: null,
    partNumber: null,
    fileName: 'asset-6',
    links: '[]',
    hidden: false,
    sourceImageHash: 'hash-6',
  },
  {
    id: 7,
    publicId: '00000000-0000-4000-8000-000000000007',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-05-10',
    creatorName: 'Ren',
    workGroupId: null,
    partNumber: null,
    fileName: 'asset-7',
    links: '[]',
    hidden: false,
    sourceImageHash: 'hash-7',
  },
  {
    id: 8,
    publicId: '00000000-0000-4000-8000-000000000008',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-04-01',
    creatorName: 'Yuki',
    workGroupId: null,
    partNumber: null,
    fileName: 'asset-8',
    links: '[]',
    hidden: false,
    sourceImageHash: 'hash-8',
  },
]

describe('opening plate dashboard', () => {
  const dom = createDomHarness()

  beforeEach(() => {
    vi.clearAllMocks()
    writeCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap', {
      characters,
      commissionSearchRows: rows,
      creatorAliases: [],
      homeOpeningPlate: buildHomeOpeningPlateAdminData([], null),
    })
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

  const findButton = (label: string) => [
    ...dom.container.querySelectorAll<HTMLButtonElement>('button'),
  ].find(button => button.textContent === label)!

  it('excludes hidden and image-less rows, displays auto fallback, and toggles viewport and 18+ veil preview', async () => {
    await renderDashboard([])

    expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Auto')
    expect(dom.container.querySelector('[data-opening-plate-pool-count]')?.textContent).toBe('0 / 5')
    expect(dom.container.textContent).toContain('Auto fallback: 2026-09-29 · Nanashi · Aster')

    // Picker only lists eligible works (1, 5, 2, 6, 7, 8); hidden (3) and image-less (4) are excluded.
    const candidates = [
      ...dom.container.querySelectorAll<HTMLButtonElement>('[data-opening-plate-candidate]'),
    ]
    expect(candidates.map(el => el.dataset.openingPlateCandidate)).toEqual(['1', '5', '2', '6', '7', '8'])
    expect(dom.container.textContent).toContain('2 excluded')

    const preview = dom.container.querySelector<HTMLElement>('[data-opening-plate-preview]')!
    expect(preview.dataset.previewViewport).toBe('desktop')
    expect(preview.dataset.previewVisibility).toBe('unlocked')
    expect(preview.textContent).toContain('640×262.5')

    await act(async () => {
      dom.container.querySelector<HTMLButtonElement>('button[aria-label="Mobile preview (390 by 160)"]')!.click()
    })
    expect(preview.dataset.previewViewport).toBe('mobile')
    expect(preview.textContent).toContain('390×160')

    const veilToggle = [
      ...dom.container.querySelectorAll<HTMLButtonElement>('button'),
    ].find(button => button.textContent?.includes('18+ Veil'))!
    await act(async () => veilToggle.click())
    expect(preview.dataset.previewVisibility).toBe('veil')
    expect(dom.container.querySelector('[data-opening-plate-veil]')?.getAttribute('data-veil-active')).toBe('true')
  })

  it('builds an ordered pool with preview slot tabs, reorder/remove controls, 5-item cap, save, and reset to auto', async () => {
    const onSaved = vi.fn()
    await renderDashboard([], onSaved)

    // Filter by search and add Kumo (id 2).
    const search = dom.container.querySelector<HTMLInputElement>('input[aria-label="Search eligible works"]')!
    await act(async () => {
      search.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      search.dispatchEvent(new Event('focus'))
    })
    await setInputValue(search, 'Kumo')
    await vi.waitFor(() => {
      const visible = [
        ...dom.container.querySelectorAll<HTMLButtonElement>('[data-opening-plate-candidate]'),
      ]
      expect(visible.map(el => el.dataset.openingPlateCandidate)).toEqual(['2'])
    })

    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-opening-plate-candidate="2"]')!.click())
    expect(dom.container.querySelector('[data-opening-plate-pool-count]')?.textContent).toBe('1 / 5')
    expect(dom.container.querySelector('[data-opening-plate-mode-summary]')?.textContent).toContain('Fixed single (1 / 5)')
    expect(dom.container.textContent).toContain('Unsaved changes')

    // Clear search and add 4 more works to reach the 5-item cap.
    await setInputValue(search, '')
    await vi.waitFor(() => {
      expect(dom.container.querySelectorAll('[data-opening-plate-candidate]').length).toBe(6)
    })

    for (const id of [5, 1, 6, 7]) {
      await act(async () => {
        dom.container.querySelector<HTMLButtonElement>(`[data-opening-plate-candidate="${id}"]`)!.click()
      })
    }

    expect(dom.container.querySelector('[data-opening-plate-pool-count]')?.textContent).toBe('5 / 5')
    expect(dom.container.querySelector('[data-opening-plate-mode-summary]')?.textContent).toContain('Random rotation pool (5 / 5)')
    // 6th unselected candidate (id 8) is disabled when pool is at 5.
    expect(dom.container.querySelector<HTMLButtonElement>('[data-opening-plate-candidate="8"]')!.disabled).toBe(true)
    expect(dom.container.querySelector('[data-opening-plate-candidate="2"]')?.getAttribute('data-opening-plate-slot')).toBe('1')
    expect(dom.container.querySelector('[data-opening-plate-candidate="7"]')?.getAttribute('data-opening-plate-slot')).toBe('5')

    // Preview stage exposes 1..5 slot buttons and switches previewed work.
    const slotButtons = [
      ...dom.container.querySelectorAll<HTMLButtonElement>('[data-opening-plate-preview-slot]'),
    ]
    expect(slotButtons.map(button => button.dataset.openingPlatePreviewSlot)).toEqual(['1', '2', '3', '4', '5'])
    await act(async () => slotButtons[0]!.click())
    expect(dom.container.querySelector('[data-opening-plate-preview]')?.textContent).toContain('Kumo')

    // Remove 3 works via queue remove and candidate toggle, leaving [2, 5].
    await act(async () => {
      dom.container.querySelector<HTMLButtonElement>('[data-pool-remove-id="6"]')!.click()
    })
    await act(async () => {
      dom.container.querySelector<HTMLButtonElement>('[data-pool-remove-id="7"]')!.click()
    })
    await act(async () => {
      dom.container.querySelector<HTMLButtonElement>('[data-opening-plate-candidate="1"]')!.click()
    })
    expect(dom.container.querySelector<HTMLButtonElement>('[data-opening-plate-candidate="8"]')!.disabled).toBe(false)

    // Reorder [2, 5] -> [5, 2] via Move Up on id 5.
    await act(async () => {
      dom.container.querySelector<HTMLButtonElement>('[data-pool-move-id="5"][data-pool-move-direction="up"]')!.click()
    })
    const queueIds = [
      ...dom.container.querySelectorAll<HTMLElement>('[data-opening-plate-pool-item]'),
    ].map(el => el.dataset.openingPlatePoolItem)
    expect(queueIds).toEqual(['5', '2'])

    // Background refresh with a different remote value must not clobber dirty pool draft.
    await renderDashboard([1], onSaved)
    const preservedQueueIds = [
      ...dom.container.querySelectorAll<HTMLElement>('[data-opening-plate-pool-item]'),
    ].map(el => el.dataset.openingPlatePoolItem)
    expect(preservedQueueIds).toEqual(['5', '2'])

    const savedPayload = buildHomeOpeningPlateAdminData([5, 2], '2026-10-02T00:00:00.000Z')
    vi.mocked(saveHomeOpeningPlate).mockResolvedValueOnce({
      status: 'success',
      message: 'Home opening plate saved.',
      homeOpeningPlate: savedPayload,
    })

    await act(async () => findButton('Save').click())
    await vi.waitFor(() => expect(saveHomeOpeningPlate).toHaveBeenCalledWith(
      [5, 2],
      {
        expectedCommissionIds: [1],
      },
    ))
    expect(notifyDataUpdate).toHaveBeenCalled()
    expect(markPendingRebuild).toHaveBeenCalled()
    expect(onSaved).toHaveBeenCalledWith(savedPayload)
    expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Pool (2 / 5)')
    expect(dom.container.textContent).toContain('Saved rotation pool (2 works)')
    expect(readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')?.homeOpeningPlate).toEqual(savedPayload)

    // Parent prop syncs and Reset to auto sends [].
    await renderDashboard([5, 2], onSaved)
    const resetPayload = buildHomeOpeningPlateAdminData([], null)
    vi.mocked(saveHomeOpeningPlate).mockResolvedValueOnce({
      status: 'success',
      message: 'Home opening plate reset to automatic.',
      homeOpeningPlate: resetPayload,
    })
    const resetButton = [
      ...dom.container.querySelectorAll<HTMLButtonElement>('button'),
    ].find(button => button.textContent?.includes('Reset to auto'))!
    await act(async () => resetButton.click())
    await vi.waitFor(() => expect(saveHomeOpeningPlate).toHaveBeenCalledWith(
      [],
      {
        expectedCommissionIds: [5, 2],
      },
    ))
    expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Auto')
    expect(readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')?.homeOpeningPlate).toEqual(resetPayload)
  })

  it('tracks ordered dirty state, blocks saving stale drafted works, and clears dirty when remote catches up', async () => {
    await renderDashboard([2, 5])

    // Reordering saved [2, 5] -> [5, 2] marks dirty and enables Save.
    expect(findButton('Save').disabled).toBe(true)
    await act(async () => {
      dom.container.querySelector<HTMLButtonElement>('[data-pool-move-id="5"][data-pool-move-direction="up"]')!.click()
    })
    expect(dom.container.textContent).toContain('Unsaved changes')
    expect(findButton('Save').disabled).toBe(false)

    // Another tab hides commission 2: Save must disable and inline warning must explain why.
    const rowsWithTwoHidden = rows.map(row => row.id === 2
      ? { ...row, hidden: true }
      : row)
    await renderDashboard([2, 5], vi.fn(), rowsWithTwoHidden)
    expect(findButton('Save').disabled).toBe(true)
    expect(dom.container.querySelector('[data-opening-plate-stale-draft]')?.textContent)
      .toContain('Selected artwork is no longer eligible')

    // Removing the unavailable entry re-enables Save for the remaining eligible work [5].
    await act(async () => {
      dom.container.querySelector<HTMLButtonElement>('[data-pool-remove-id="2"]')!.click()
    })
    expect(dom.container.querySelector('[data-opening-plate-stale-draft]')).toBeNull()
    expect(findButton('Save').disabled).toBe(false)

    // When remote catches up to [5], dirty clears automatically.
    await renderDashboard([5], vi.fn(), rows)
    expect(dom.container.textContent).toContain('Saved fixed plate')
    expect(findButton('Save').disabled).toBe(true)
  })

  it('refreshes to the latest remote pool on 409 conflict without marking pending rebuild', async () => {
    const onSaved = vi.fn()
    await renderDashboard([1], onSaved)

    await act(async () => {
      dom.container.querySelector<HTMLButtonElement>('[data-opening-plate-candidate="2"]')!.click()
    })

    const latestRemote = buildHomeOpeningPlateAdminData([6, 7], '2026-10-05T00:00:00.000Z')
    vi.mocked(saveHomeOpeningPlate).mockResolvedValueOnce({
      status: 'error',
      conflict: true,
      message: 'Opening plate pool was updated elsewhere. Loaded the latest pool.',
      homeOpeningPlate: latestRemote,
    })

    await act(async () => findButton('Save').click())
    await vi.waitFor(() => {
      expect(dom.container.textContent).toContain('Opening plate pool was updated elsewhere. Loaded the latest pool.')
    })

    expect(saveHomeOpeningPlate).toHaveBeenCalledWith(
      [1, 2],
      {
        expectedCommissionIds: [1],
      },
    )
    const refreshedIds = [
      ...dom.container.querySelectorAll<HTMLElement>('[data-opening-plate-pool-item]'),
    ].map(el => el.dataset.openingPlatePoolItem)
    expect(refreshedIds).toEqual(['6', '7'])
    expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Pool (2 / 5)')
    expect(onSaved).toHaveBeenCalledWith(latestRemote)
    expect(readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')?.homeOpeningPlate).toEqual(latestRemote)
    expect(markPendingRebuild).not.toHaveBeenCalled()
  })
})
