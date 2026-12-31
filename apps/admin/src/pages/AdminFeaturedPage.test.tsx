// @vitest-environment jsdom
import type { HomeSuggestionAdminData } from '@commission-index/domain'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FloatingNoticeProvider } from '../components/FloatingNotice'
import { saveHomeOpeningPlate } from '../lib/adminActions'
import { fetchAdminJsonWithRetry, readCachedAdminJson } from '../lib/adminApi'
import { buildHomeOpeningPlateAdminData } from '../lib/openingPlate'
import { clickButton, createDeferred, createDomHarness } from '../test/domHarness'
import { makeBootstrapPayload, makeCharacter, makeSearchRow } from '../test/fixtures'
import { AdminFeaturedPage } from './AdminFeaturedPage'

vi.mock('../lib/adminApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/adminApi')>()
  return {
    ...actual,
    fetchAdminJsonWithRetry: vi.fn(),
    readCachedAdminJson: vi.fn(),
    writeCachedAdminJson: vi.fn(),
  }
})
vi.mock('../lib/adminActions', () => ({
  saveHomeFeaturedKeywordsAction: vi.fn(),
  saveHomeOpeningPlate: vi.fn(),
}))
vi.mock('../lib/dataUpdateSignal', () => ({
  notifyDataUpdate: vi.fn(),
  subscribeToDataUpdates: () => () => {},
}))
vi.mock('../lib/pendingRebuildSignal', () => ({
  markPendingRebuild: vi.fn(),
}))

const bootstrapPayload = makeBootstrapPayload({
  characters: [
    makeCharacter(1, { name: 'Aster', sortOrder: 1, commissionCount: 2 }),
  ],
  commissionSearchRows: [
    makeSearchRow(1, {
      characterId: 1,
      characterName: 'Aster',
      commissionDate: '2026-09-29',
      creatorName: 'Nanashi',
      sourceImageHash: 'hash-1',
    }),
    makeSearchRow(2, {
      characterId: 1,
      characterName: 'Aster',
      commissionDate: '2026-08-15',
      creatorName: 'Kumo',
      sourceImageHash: 'hash-2',
    }),
  ],
})
const suggestionPayload: HomeSuggestionAdminData = {
  featuredKeywords: ['Summer'],
  keywordOptions: ['Summer', 'Winter'],
}

describe('admin featured page resource and save synchronization', () => {
  const dom = createDomHarness()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(readCachedAdminJson).mockReturnValue(null)
  })

  afterEach(async () => {
    await dom.unmount()
  })

  it('keeps newly saved curated opening plate even when background bootstrap refresh is delayed or fails', async () => {
    const refreshDeferred = createDeferred<typeof bootstrapPayload>()
    let bootstrapCallCount = 0
    vi.mocked(fetchAdminJsonWithRetry).mockImplementation((path) => {
      if (path === '/api/admin/bootstrap') {
        bootstrapCallCount += 1
        return bootstrapCallCount === 1
          ? Promise.resolve(bootstrapPayload)
          : refreshDeferred.promise
      }
      return Promise.resolve(suggestionPayload)
    })
    vi.mocked(saveHomeOpeningPlate).mockResolvedValueOnce({
      status: 'success',
      message: 'Home opening plate saved.',
      homeOpeningPlate: buildHomeOpeningPlateAdminData([2, 1], '2026-10-02T00:00:00.000Z'),
    })

    await dom.render(<FloatingNoticeProvider><AdminFeaturedPage /></FloatingNoticeProvider>)
    await vi.waitFor(() => expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Auto'))

    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-opening-plate-candidate="2"]')!.click())
    await act(async () => dom.container.querySelector<HTMLButtonElement>('[data-opening-plate-candidate="1"]')!.click())
    await clickButton(dom.container, 'Save')

    await vi.waitFor(() => expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Pool (2 / 5)'))
    await act(async () => {
      refreshDeferred.reject(new Error('Refresh offline'))
      await Promise.resolve()
    })
    expect(dom.container.querySelector('[data-opening-plate-status]')?.textContent).toBe('Pool (2 / 5)')
    expect(dom.container.textContent).toContain('Refresh failed. Showing saved data.')
  })

  it('reports initial load failure accurately when one resource fails without cache while the other succeeds', async () => {
    vi.mocked(fetchAdminJsonWithRetry).mockImplementation(path =>
      path === '/api/admin/bootstrap'
        ? Promise.reject(new Error('Bootstrap offline'))
        : Promise.resolve(suggestionPayload))

    await dom.render(<FloatingNoticeProvider><AdminFeaturedPage /></FloatingNoticeProvider>)
    await vi.waitFor(() => expect(dom.container.textContent).toContain('Admin data could not be loaded.'))
    expect(dom.container.textContent).not.toContain('Refresh failed. Showing saved data.')
  })
})
