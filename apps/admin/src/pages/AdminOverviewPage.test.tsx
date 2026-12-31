// @vitest-environment jsdom
import type { CommissionRow } from '@commission-index/domain'
import type { CommissionEditDrawerType } from '../components/edit/commissionEditDrawerLoader'
import type { AdminOverviewPayload } from '../lib/adminApi'
import process from 'node:process'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetCommissionEditDrawerLoaderForTest } from '../components/edit/commissionEditDrawerLoader'
import { FloatingNoticeProvider } from '../components/FloatingNotice'
import { clickButton, createDeferred, createDomHarness } from '../test/domHarness'
import {
  createMockCommissionEditDrawer,
  makeBootstrapPayload,
  makeCharacter,
  makeCommission,
  makeOverviewPayload,
  toSearchRows,
} from '../test/fixtures'
import { AdminOverviewPage } from './AdminOverviewPage'

const api = vi.hoisted(() => ({
  AnalyticsNotConfiguredError: class extends Error {},
  fetchOverview: vi.fn(),
  fetchInterest: vi.fn(),
  fetchLinkClicks: vi.fn(),
  readCachedAdminJson: vi.fn(),
  dataUpdateListeners: new Set<() => void>(),
  deferredDiscard: null as (() => void) | null,
  pendingDelete: null as (() => void) | null,
  pendingSave: null as (() => void) | null,
}))

vi.mock('../lib/adminApi', () => ({
  AdminAnalyticsNotConfiguredError: api.AnalyticsNotConfiguredError,
  fetchAdminInterest: api.fetchInterest,
  fetchAdminLinkClicks: api.fetchLinkClicks,
  fetchAdminOverviewPayload: api.fetchOverview,
  getAdminApiBaseUrl: () => '',
  getAdminApiUrl: (pathname: string) => pathname,
  readCachedAdminJson: api.readCachedAdminJson,
}))

vi.mock('../lib/dataUpdateSignal', () => ({
  subscribeToDataUpdates: (listener: () => void) => {
    api.dataUpdateListeners.add(listener)
    return () => {
      api.dataUpdateListeners.delete(listener)
    }
  },
}))

const MockCommissionEditDrawer = createMockCommissionEditDrawer(api, {
  emitCloseAutoFocus: true,
  savePatch: {
    creatorName: 'Updated Artist',
    links: ['https://example.com/published'],
  },
})

const characters = [
  makeCharacter(1, { name: 'Aster', sortOrder: 0, commissionCount: 2 }),
  makeCharacter(2, { name: 'Briar', sortOrder: 1, commissionCount: 1 }),
]

const baseCommissions: CommissionRow[] = [
  makeCommission(1, {
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-09-29',
    creatorName: 'Artist One',
    links: ['https://example.com/work/1'],
    keyword: 'Summer',
  }),
  makeCommission(2, {
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-08-15',
    creatorName: 'Artist Two',
    links: [],
    keyword: 'Winter',
  }),
  makeCommission(3, {
    characterId: 2,
    characterName: 'Briar',
    commissionDate: '2026-07-01',
    creatorName: 'Artist Three',
    links: ['https://example.com/work/3'],
    keyword: 'Snow',
  }),
]

function buildOverviewPayload(list: CommissionRow[] = baseCommissions): AdminOverviewPayload {
  return makeOverviewPayload(makeBootstrapPayload({
    characters: characters.map(character => ({
      ...character,
      commissionCount: list.filter(item => item.characterId === character.id).length,
    })),
    commissionSearchRows: toSearchRows(list),
  }))
}

describe('admin overview inline editing lifecycle', () => {
  const dom = createDomHarness()

  beforeEach(() => {
    resetCommissionEditDrawerLoaderForTest(async () => ({ CommissionEditDrawer: MockCommissionEditDrawer }))
    api.dataUpdateListeners.clear()
    api.deferredDiscard = null
    api.pendingDelete = null
    api.pendingSave = null
    api.readCachedAdminJson.mockReset().mockReturnValue(null)
    api.fetchOverview.mockReset().mockResolvedValue(buildOverviewPayload())
    api.fetchInterest.mockReset().mockResolvedValue({
      since: '2026-10-31',
      counts: { [baseCommissions[1]!.publicId]: 5 },
    })
    api.fetchLinkClicks.mockReset().mockResolvedValue({
      since: '2026-01-01',
      until: '2026-10-31',
      clicks: [
        { url: 'https://example.com/work/1', count: 12 },
      ],
    })
  })

  afterEach(async () => {
    await dom.unmount()
    resetCommissionEditDrawerLoaderForTest()
  })

  const getCard = (panel: 'latest' | 'wanted' | 'popular', id: number) =>
    dom.container.querySelector<HTMLButtonElement>(`#overview-panel-${panel} button[data-overview-commission-id="${id}"]`)
  const getTab = (panel: 'latest' | 'wanted' | 'popular') =>
    dom.container.querySelector<HTMLButtonElement>(`#overview-tab-${panel}`)!
  const getDialog = () => dom.container.querySelector('[role="dialog"]')

  const renderPage = async () => {
    await dom.render(<FloatingNoticeProvider><AdminOverviewPage /></FloatingNoticeProvider>)
    await vi.waitFor(() => expect(getCard('latest', 1)).not.toBeNull())
  }
  const seedCachedOverview = () => {
    api.readCachedAdminJson.mockImplementation((pathname: string) =>
      pathname === '/api/admin/overview'
        ? buildOverviewPayload()
        : null)
  }
  const queueDeferredOverview = () => {
    const deferred = createDeferred<AdminOverviewPayload>()
    api.fetchOverview.mockImplementationOnce(() => deferred.promise)
    return deferred
  }
  const triggerDataUpdate = () => act(async () => {
    for (const listener of api.dataUpdateListeners) listener()
  })

  it('opens immediately from fresh bootstrap with prefetched chunk, zero busy state, and restores focus on close', async () => {
    await renderPage()
    const card1 = getCard('latest', 1)!
    await act(async () => {
      card1.focus()
      await Promise.resolve()
    })
    const overviewCallsBefore = api.fetchOverview.mock.calls.length

    await act(async () => card1.click())
    expect(api.fetchOverview).toHaveBeenCalledTimes(overviewCallsBefore)
    expect(card1.getAttribute('aria-busy')).toBeNull()
    expect(getDialog()?.getAttribute('data-editing-id')).toBe('1')

    // Clicking the already-open card is a no-op; closing restores focus via onCloseAutoFocus.
    await act(async () => card1.click())
    expect(api.fetchOverview).toHaveBeenCalledTimes(overviewCallsBefore)
    await clickButton(dom.container, 'Close editor')
    expect(getDialog()).toBeNull()
    expect(document.activeElement).toBe(card1)
  })

  it('awaits fresh bootstrap with card busy state when refreshing or stale, ignores duplicate clicks, and retries on failure', async () => {
    seedCachedOverview()
    const initial = queueDeferredOverview()

    await renderPage()
    const card1 = getCard('latest', 1)!
    await act(async () => card1.click())
    expect(api.fetchOverview).toHaveBeenCalledTimes(1)
    expect(card1.getAttribute('aria-busy')).toBe('true')
    expect(getDialog()).toBeNull()

    await act(async () => card1.click())
    expect(api.fetchOverview).toHaveBeenCalledTimes(1)

    await act(async () => initial.resolve(buildOverviewPayload([
      { ...baseCommissions[0]!, creatorName: 'Fresh Bootstrap Artist' },
      baseCommissions[1]!,
      baseCommissions[2]!,
    ])))
    await vi.waitFor(() => expect(getDialog()?.getAttribute('data-editing-id')).toBe('1'))
    expect(getDialog()?.getAttribute('data-creator')).toBe('Fresh Bootstrap Artist')
    expect(card1.getAttribute('aria-busy')).toBeNull()

    // Failed cross-tab refresh leaves bootstrap stale -> click retries -> failure shows Retry -> recovers.
    await clickButton(dom.container, 'Close editor')
    api.fetchOverview
      .mockRejectedValueOnce(new Error('Network offline'))
      .mockRejectedValueOnce(new Error('Still offline'))
      .mockResolvedValueOnce(buildOverviewPayload())

    await triggerDataUpdate()
    await vi.waitFor(() => expect(api.fetchOverview).toHaveBeenCalledTimes(2))

    await act(async () => getCard('latest', 3)!.click())
    await vi.waitFor(() => expect(dom.container.textContent).toContain('Could not load the latest commission.'))
    expect(getDialog()).toBeNull()

    await clickButton(dom.container, 'Retry opening commission')
    await vi.waitFor(() => expect(getDialog()?.getAttribute('data-editing-id')).toBe('3'))
  })

  it('waits for bootstrap + drawer chunk, keeps loading on active-tab re-click, and cancels on tab switch', async () => {
    seedCachedOverview()
    const bootstrap = queueDeferredOverview()
    const drawerChunk = createDeferred<{ CommissionEditDrawer: CommissionEditDrawerType }>()
    resetCommissionEditDrawerLoaderForTest(() => drawerChunk.promise)

    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')

    await act(async () => getTab('latest').click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')

    await act(async () => bootstrap.resolve(buildOverviewPayload()))
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')
    expect(getDialog()).toBeNull()

    await act(async () => getTab('wanted').click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBeNull()

    await act(async () => drawerChunk.resolve({ CommissionEditDrawer: MockCommissionEditDrawer }))
    expect(getDialog()).toBeNull()

    // Switching tabs while a bootstrap refresh is pending also cancels the open.
    await act(async () => getTab('latest').click())
    const cancelled = queueDeferredOverview()
    await triggerDataUpdate()
    await act(async () => getCard('latest', 1)!.click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')
    await act(async () => getTab('wanted').click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBeNull()
    await act(async () => cancelled.resolve(buildOverviewPayload()))
    expect(getDialog()).toBeNull()
  })

  it('re-checks bootstrap freshness after the drawer chunk resolves when a cross-tab update deletes the target commission mid-load', async () => {
    const drawerChunk = createDeferred<{ CommissionEditDrawer: CommissionEditDrawerType }>()
    resetCommissionEditDrawerLoaderForTest(() => drawerChunk.promise)

    await renderPage()
    await act(async () => getCard('latest', 3)!.click())
    expect(getCard('latest', 3)!.getAttribute('aria-busy')).toBe('true')

    const refresh = queueDeferredOverview()
    await triggerDataUpdate()

    await act(async () => drawerChunk.resolve({ CommissionEditDrawer: MockCommissionEditDrawer }))
    expect(getDialog()).toBeNull()
    expect(getCard('latest', 3)!.getAttribute('aria-busy')).toBe('true')

    await act(async () => refresh.resolve(buildOverviewPayload(baseCommissions.filter(item => item.id !== 3))))
    await vi.waitFor(() => expect(dom.container.textContent).toContain('This commission is no longer available.'))
    expect(getDialog()).toBeNull()
  })

  it('swallows prefetch chunk errors and retries failed drawer chunk imports on Try again', async () => {
    const unhandledRejections: unknown[] = []
    const onUnhandledRejection = (reason: unknown) => {
      unhandledRejections.push(reason)
    }
    process.on('unhandledRejection', onUnhandledRejection)

    const importMock = vi.fn<() => Promise<{ CommissionEditDrawer: CommissionEditDrawerType }>>()
      .mockRejectedValueOnce(new Error('Prefetch chunk offline'))
      .mockRejectedValueOnce(new Error('Drawer chunk failed'))
      .mockResolvedValueOnce({ CommissionEditDrawer: MockCommissionEditDrawer })
    resetCommissionEditDrawerLoaderForTest(importMock)

    try {
      await renderPage()
      const card1 = getCard('latest', 1)!
      await act(async () => {
        card1.focus()
      })
      await vi.waitFor(() => expect(importMock).toHaveBeenCalledTimes(1))
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0))
      })
      expect(unhandledRejections).toHaveLength(0)

      await act(async () => card1.click())
      await vi.waitFor(() => expect(dom.container.textContent).toContain('Drawer chunk failed'))
      expect(importMock).toHaveBeenCalledTimes(2)
      expect(getDialog()).toBeNull()

      await act(async () => {
        getCard('latest', 3)!.focus()
      })
      await vi.waitFor(() => expect(importMock).toHaveBeenCalledTimes(3))
      expect(getDialog()).toBeNull()

      await clickButton(dom.container, 'Try again')
      await vi.waitFor(() => expect(getDialog()?.getAttribute('data-editing-id')).toBe('1'))
      expect(importMock).toHaveBeenCalledTimes(3)
    }
    finally {
      process.off('unhandledRejection', onUnhandledRejection)
    }
  })

  it('closes the open drawer before switching cards on discard confirmation and surfaces stale-refresh failure cleanly', async () => {
    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    await vi.waitFor(() => expect(getDialog()?.getAttribute('data-editing-id')).toBe('1'))

    api.fetchOverview
      .mockRejectedValueOnce(new Error('Background refresh failed'))
      .mockRejectedValueOnce(new Error('Switch refresh failed'))
      .mockResolvedValueOnce(buildOverviewPayload())
    await triggerDataUpdate()
    await vi.waitFor(() => expect(api.fetchOverview).toHaveBeenCalledTimes(2))

    await clickButton(dom.container, 'Make dirty')
    await act(async () => getCard('latest', 3)!.click())
    expect(getDialog()?.getAttribute('data-editing-id')).toBe('1')
    expect(api.deferredDiscard).not.toBeNull()

    await act(async () => api.deferredDiscard?.())
    await vi.waitFor(() => {
      expect(getDialog()).toBeNull()
      expect(dom.container.textContent).toContain('Could not load the latest commission.')
    })

    await clickButton(dom.container, 'Retry opening commission')
    await vi.waitFor(() => expect(getDialog()?.getAttribute('data-editing-id')).toBe('3'))
  })

  it('refreshes overview without re-fetching analytics on save/delete and isolates late callbacks across sessions', async () => {
    await renderPage()
    expect(api.fetchOverview).toHaveBeenCalledTimes(1)
    expect(api.fetchInterest).toHaveBeenCalledTimes(1)
    expect(api.fetchLinkClicks).toHaveBeenCalledTimes(1)

    await act(async () => getCard('latest', 1)!.click())
    await vi.waitFor(() => expect(getDialog()?.getAttribute('data-editing-id')).toBe('1'))

    await clickButton(dom.container, 'Save edit')
    await vi.waitFor(() => expect(api.fetchOverview).toHaveBeenCalledTimes(2))
    expect(api.fetchOverview.mock.calls[1]?.[0]).toMatchObject({ preferPreloaded: false })
    expect(api.fetchInterest).toHaveBeenCalledTimes(1)
    expect(api.fetchLinkClicks).toHaveBeenCalledTimes(1)
    expect(getDialog()?.getAttribute('data-creator')).toBe('Updated Artist')

    await clickButton(dom.container, 'Start delayed delete')
    await clickButton(dom.container, 'Start delayed save')
    await clickButton(dom.container, 'Make dirty')

    const crossTab = queueDeferredOverview()
    const lateDeleteReload = queueDeferredOverview()

    await triggerDataUpdate()
    await act(async () => getCard('latest', 3)!.click())
    await act(async () => api.deferredDiscard?.())
    expect(getCard('latest', 3)!.getAttribute('aria-busy')).toBe('true')

    const callsWhileLoading = api.fetchOverview.mock.calls.length
    await act(async () => api.pendingDelete?.())
    await vi.waitFor(() => expect(api.fetchOverview).toHaveBeenCalledTimes(callsWhileLoading + 1))
    expect(getCard('latest', 3)!.getAttribute('aria-busy')).toBe('true')

    await act(async () => {
      crossTab.resolve(buildOverviewPayload())
      lateDeleteReload.resolve(buildOverviewPayload())
    })
    await vi.waitFor(() => expect(getDialog()?.getAttribute('data-editing-id')).toBe('3'))

    // Late callbacks from session 1 refresh overview without closing or mutating card 3.
    const callsBeforeLate = api.fetchOverview.mock.calls.length
    await act(async () => api.pendingDelete?.())
    await vi.waitFor(() => expect(api.fetchOverview).toHaveBeenCalledTimes(callsBeforeLate + 1))
    await act(async () => api.pendingSave?.())
    await vi.waitFor(() => expect(api.fetchOverview).toHaveBeenCalledTimes(callsBeforeLate + 2))
    expect(getDialog()?.getAttribute('data-editing-id')).toBe('3')
    expect(getDialog()?.getAttribute('data-creator')).toBe('Artist Three')

    // Active-session delete closes drawer and refreshes overview; late save after close does not reopen.
    const callsBeforeDelete = api.fetchOverview.mock.calls.length
    await clickButton(dom.container, 'Delete entry')
    expect(getDialog()).toBeNull()
    await vi.waitFor(() => expect(api.fetchOverview).toHaveBeenCalledTimes(callsBeforeDelete + 1))
    await act(async () => api.pendingSave?.())
    expect(getDialog()).toBeNull()
    expect(api.fetchInterest).toHaveBeenCalledTimes(1)
    expect(api.fetchLinkClicks).toHaveBeenCalledTimes(1)
  })

  it('omits Try again when the requested commission disappears from the refreshed bootstrap', async () => {
    seedCachedOverview()
    const initial = queueDeferredOverview()

    await renderPage()
    await act(async () => getCard('latest', 3)!.click())
    await act(async () => initial.resolve(buildOverviewPayload(baseCommissions.filter(item => item.id !== 3))))

    await vi.waitFor(() => expect(dom.container.textContent).toContain('This commission is no longer available.'))
    expect(getDialog()).toBeNull()
    expect([
      ...dom.container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Try again')).toBeUndefined()
    expect(api.fetchInterest).toHaveBeenCalledTimes(1)
    expect(api.fetchLinkClicks).toHaveBeenCalledTimes(1)
  })

  it('keeps the latest selection in rapid-click races and ignores bootstrap resolution after unmount', async () => {
    seedCachedOverview()
    const initial = queueDeferredOverview()

    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')
    await act(async () => getCard('latest', 3)!.click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBeNull()
    expect(getCard('latest', 3)!.getAttribute('aria-busy')).toBe('true')

    await act(async () => initial.resolve(buildOverviewPayload()))
    await vi.waitFor(() => expect(getDialog()?.getAttribute('data-editing-id')).toBe('3'))

    await clickButton(dom.container, 'Close editor')
    const afterUnmount = queueDeferredOverview()
    await triggerDataUpdate()
    await act(async () => getCard('latest', 1)!.click())
    await dom.unmount()
    await act(async () => afterUnmount.resolve(buildOverviewPayload()))
  })

  it('supersedes an in-flight bootstrap open when a cross-tab update arrives, without touching already-open drawers', async () => {
    seedCachedOverview()
    const stale = queueDeferredOverview()
    const fresh = queueDeferredOverview()

    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    await triggerDataUpdate()
    expect(api.fetchOverview).toHaveBeenCalledTimes(2)

    await act(async () => {
      stale.resolve(buildOverviewPayload([
        { ...baseCommissions[0]!, creatorName: 'Stale Cross-Tab Artist' },
        baseCommissions[1]!,
        baseCommissions[2]!,
      ]))
      await Promise.resolve()
    })
    expect(getDialog()).toBeNull()

    await act(async () => {
      fresh.resolve(buildOverviewPayload([
        { ...baseCommissions[0]!, creatorName: 'Fresh Cross-Tab Artist' },
        baseCommissions[1]!,
        baseCommissions[2]!,
      ]))
    })
    await vi.waitFor(() => expect(getDialog()?.getAttribute('data-editing-id')).toBe('1'))
    expect(getDialog()?.getAttribute('data-creator')).toBe('Fresh Cross-Tab Artist')

    api.fetchOverview.mockResolvedValueOnce(buildOverviewPayload())
    await triggerDataUpdate()
    expect(getDialog()?.getAttribute('data-creator')).toBe('Fresh Cross-Tab Artist')
    expect(api.fetchInterest).toHaveBeenCalledTimes(1)
    expect(api.fetchLinkClicks).toHaveBeenCalledTimes(1)
  })

  it('marks bootstrap fresh on partial arrival even if another feed fails, and resolves pre-commit fresh rows', async () => {
    let triggerPartial!: (partial: Partial<AdminOverviewPayload>) => void
    let rejectOverview!: (error: Error) => void
    api.fetchOverview.mockImplementationOnce(({ onPartial }: { onPartial?: (partial: Partial<AdminOverviewPayload>) => void }) =>
      new Promise<AdminOverviewPayload>((_, reject) => {
        triggerPartial = partial => onPartial?.(partial)
        rejectOverview = reject
      }),
    )

    await dom.render(<FloatingNoticeProvider><AdminOverviewPage /></FloatingNoticeProvider>)
    await act(async () => triggerPartial({ bootstrap: buildOverviewPayload().bootstrap }))
    await vi.waitFor(() => expect(getCard('latest', 1)).not.toBeNull())
    await act(async () => rejectOverview(new Error('Aliases feed unavailable')))

    const callsBefore = api.fetchOverview.mock.calls.length
    await act(async () => getCard('latest', 1)!.click())
    await vi.waitFor(() => expect(getDialog()?.getAttribute('data-editing-id')).toBe('1'))
    expect(api.fetchOverview).toHaveBeenCalledTimes(callsBefore)

    // Pre-commit fresh bootstrap click resolves updated row and detects deletions before React commits.
    await dom.unmount()
    seedCachedOverview()
    let triggerRefreshPartial!: (partial: Partial<AdminOverviewPayload>) => void
    api.fetchOverview.mockImplementationOnce(({ onPartial }: { onPartial?: (partial: Partial<AdminOverviewPayload>) => void }) =>
      new Promise<AdminOverviewPayload>(() => { triggerRefreshPartial = partial => onPartial?.(partial) }),
    )
    await renderPage()
    const staleCard1 = getCard('latest', 1)!
    const staleCard3 = getCard('latest', 3)!
    await act(async () => {
      staleCard1.focus()
      await Promise.resolve()
    })
    const updatedBootstrap = buildOverviewPayload([
      { ...baseCommissions[0]!, creatorName: 'Pre-Commit Fresh Artist' },
      baseCommissions[1]!,
    ]).bootstrap
    await act(async () => {
      triggerRefreshPartial({ bootstrap: updatedBootstrap })
      staleCard3.click()
    })
    expect(getDialog()).toBeNull()
    expect(dom.container.textContent).toContain('This commission is no longer available.')

    await act(async () => staleCard1.click())
    expect(getDialog()?.getAttribute('data-editing-id')).toBe('1')
    expect(getDialog()?.getAttribute('data-creator')).toBe('Pre-Commit Fresh Artist')
  })

  it('restores focus to the active ranking tab when a saved or deleted card disappears from the panel', async () => {
    await renderPage()

    await act(async () => getTab('wanted').click())
    const wantedCard = getCard('wanted', 2)!
    wantedCard.focus()
    await act(async () => wantedCard.click())
    await vi.waitFor(() => expect(getDialog()?.getAttribute('data-editing-id')).toBe('2'))

    const publishedList = baseCommissions.map(item => item.id === 2
      ? {
          ...item,
          links: ['https://example.com/published'],
        }
      : item)
    api.fetchOverview.mockResolvedValueOnce(buildOverviewPayload(publishedList))
    await clickButton(dom.container, 'Save edit')
    await vi.waitFor(() => expect(getCard('wanted', 2)).toBeNull())
    await clickButton(dom.container, 'Close editor')
    await vi.waitFor(() => expect(document.activeElement).toBe(getTab('wanted')))

    await act(async () => getTab('latest').click())
    const latestCard = getCard('latest', 3)!
    latestCard.focus()
    await act(async () => latestCard.click())
    await vi.waitFor(() => expect(getDialog()?.getAttribute('data-editing-id')).toBe('3'))

    const reload = queueDeferredOverview()
    await clickButton(dom.container, 'Delete entry')
    expect(getDialog()).toBeNull()
    await act(async () => reload.resolve(buildOverviewPayload(baseCommissions.filter(item => item.id !== 3))))
    await vi.waitFor(() => {
      expect(getCard('latest', 3)).toBeNull()
      expect(document.activeElement).toBe(getTab('latest'))
    })
  })

  it('isolates analytics 502 retryable errors from 503 not-connected state and recovers independently on Try again', async () => {
    api.fetchInterest
      .mockRejectedValueOnce(new Error('502 upstream'))
      .mockResolvedValueOnce({
        since: '2026-10-31',
        counts: { [baseCommissions[1]!.publicId]: 5 },
      })
    api.fetchLinkClicks.mockRejectedValueOnce(new api.AnalyticsNotConfiguredError('Not configured'))

    await renderPage()
    await act(async () => getTab('wanted').click())
    const wantedPanel = dom.container.querySelector('#overview-panel-wanted')!
    await vi.waitFor(() => expect(wantedPanel.querySelector('[role="alert"]')?.textContent).toContain('Could not load visitor votes.'))
    await clickButton(wantedPanel, 'Try again')
    await vi.waitFor(() => expect(getCard('wanted', 2)).not.toBeNull())
    expect(api.fetchInterest).toHaveBeenCalledTimes(2)

    await act(async () => getTab('popular').click())
    const popularPanel = dom.container.querySelector('#overview-panel-popular')!
    expect(popularPanel.textContent).toContain('Visitor analytics is not connected.')
    expect(popularPanel.querySelector('[role="alert"]')).toBeNull()
    expect(api.fetchLinkClicks).toHaveBeenCalledTimes(1)
  })
})
