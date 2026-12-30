// @vitest-environment jsdom
import type { AdminBootstrapData, AdminCommissionSearchRow, CharacterRow } from '@commission-index/domain'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveHomeOpeningPlate } from '../../lib/adminActions'
import { readCachedAdminJson, writeCachedAdminJson } from '../../lib/adminApi'
import { notifyDataUpdate } from '../../lib/dataUpdateSignal'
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
    commissionCount: 3,
  },
  {
    id: 2,
    name: 'Briar',
    status: 'archived',
    sortOrder: 2,
    commissionCount: 1,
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
]

describe('opening plate dashboard', () => {
  const dom = createDomHarness()

  beforeEach(() => {
    vi.clearAllMocks()
    writeCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap', {
      characters,
      commissionSearchRows: rows,
      creatorAliases: [],
      homeOpeningPlate: { commissionId: null, updatedAt: null },
    })
  })

  afterEach(async () => {
    await dom.unmount()
  })

  const renderDashboard = (
    commissionId: number | null = null,
    onSaved = vi.fn(),
    overrideRows: AdminCommissionSearchRow[] = rows,
  ) => dom.render(
    <FloatingNoticeProvider>
      <OpeningPlateDashboard
        characters={characters}
        commissionSearchRows={overrideRows}
        creatorAliases={[]}
        homeOpeningPlate={{
          commissionId,
          updatedAt: commissionId
            ? '2026-10-01T00:00:00.000Z'
            : null,
        }}
        isReady
        isLoading={false}
        onSaved={onSaved}
      />
    </FloatingNoticeProvider>,
  )

  it('excludes hidden and image-less rows, displays auto fallback, and toggles viewport and 18+ veil preview', async () => {
    await renderDashboard(null)

    expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Auto')
    expect(dom.container.textContent).toContain('Auto fallback: 2026-09-29 · Nanashi · Aster')

    // Picker only lists eligible works (1 and 2); hidden (3) and image-less (4) are excluded.
    const candidates = [
      ...dom.container.querySelectorAll<HTMLButtonElement>('[data-opening-plate-candidate]'),
    ]
    expect(candidates.map(el => el.dataset.openingPlateCandidate)).toEqual(['1', '2'])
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
    ].find(b => b.textContent?.includes('18+ Veil'))!
    await act(async () => veilToggle.click())
    expect(preview.dataset.previewVisibility).toBe('veil')
    expect(dom.container.querySelector('[data-opening-plate-veil]')?.getAttribute('data-veil-active')).toBe('true')
  })

  it('filters candidates, saves curated selection, preserves dirty drafts across refresh, and resets to auto', async () => {
    const onSaved = vi.fn()
    await renderDashboard(null, onSaved)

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
    expect(dom.container.textContent).toContain('Unsaved changes')

    // Background refresh with a different remote value must not clobber dirty selection.
    await renderDashboard(1, onSaved)
    expect(dom.container.querySelector('[data-opening-plate-candidate="2"]')?.getAttribute('aria-pressed')).toBe('true')

    vi.mocked(saveHomeOpeningPlate).mockResolvedValueOnce({
      status: 'success',
      message: 'Home opening plate saved.',
      homeOpeningPlate: { commissionId: 2, updatedAt: '2026-10-02T00:00:00.000Z' },
    })
    const saveButton = [
      ...dom.container.querySelectorAll<HTMLButtonElement>('button'),
    ].find(b => b.textContent === 'Save')!
    await act(async () => saveButton.click())
    await vi.waitFor(() => expect(saveHomeOpeningPlate).toHaveBeenCalledWith(2))
    expect(notifyDataUpdate).toHaveBeenCalled()
    expect(markPendingRebuild).toHaveBeenCalled()
    expect(onSaved).toHaveBeenCalledWith({
      commissionId: 2,
      updatedAt: '2026-10-02T00:00:00.000Z',
    })
    // Even before parent bootstrap prop refreshes (or if refresh fails), status stays Curated and Reset stays enabled.
    expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Curated')
    expect(dom.container.textContent).toContain('Saved curated plate')
    const resetBeforeRefresh = [
      ...dom.container.querySelectorAll<HTMLButtonElement>('button'),
    ].find(b => b.textContent?.includes('Reset to auto'))!
    expect(resetBeforeRefresh.disabled).toBe(false)
    expect(readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')?.homeOpeningPlate).toEqual({
      commissionId: 2,
      updatedAt: '2026-10-02T00:00:00.000Z',
    })

    await renderDashboard(2, onSaved)
    expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Curated')

    vi.mocked(saveHomeOpeningPlate).mockResolvedValueOnce({
      status: 'success',
      message: 'Home opening plate reset to automatic.',
      homeOpeningPlate: { commissionId: null, updatedAt: null },
    })
    const resetButton = [
      ...dom.container.querySelectorAll<HTMLButtonElement>('button'),
    ].find(b => b.textContent?.includes('Reset to auto'))!
    await act(async () => resetButton.click())
    await vi.waitFor(() => expect(saveHomeOpeningPlate).toHaveBeenCalledWith(null))
    // Authoritative reset persists immediately even before parent bootstrap prop updates.
    expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Auto')
    expect(readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')?.homeOpeningPlate).toEqual({
      commissionId: null,
      updatedAt: null,
    })
  })

  it('blocks saving a stale drafted commission that becomes hidden/deleted and clears dirty when remote catches up', async () => {
    await renderDashboard(null)

    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-opening-plate-candidate="2"]')!.click())
    expect(dom.container.textContent).toContain('Unsaved changes')
    const findSave = () => [
      ...dom.container.querySelectorAll<HTMLButtonElement>('button'),
    ].find(b => b.textContent === 'Save')!
    expect(findSave().disabled).toBe(false)

    // Another tab hides commission 2: Save must disable and an inline warning must explain why.
    const rowsWithTwoHidden = rows.map(row => row.id === 2
      ? { ...row, hidden: true }
      : row)
    await renderDashboard(null, vi.fn(), rowsWithTwoHidden)
    expect(findSave().disabled).toBe(true)
    expect(dom.container.querySelector('[data-opening-plate-stale-draft]')?.textContent)
      .toContain('Selected artwork is no longer eligible')

    // When commission 2 is eligible again and remote catches up to commission 2, dirty clears automatically.
    await renderDashboard(2, vi.fn(), rows)
    expect(dom.container.querySelector('[data-opening-plate-stale-draft]')).toBeNull()
    expect(dom.container.textContent).toContain('Saved curated plate')
    expect(findSave().disabled).toBe(true)
  })
})
