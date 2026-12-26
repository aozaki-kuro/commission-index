// @vitest-environment jsdom
import type { AdminCommissionSearchRow, CharacterRow, CommissionRow } from '@commission-index/domain'
import type { ComponentProps } from 'react'
import type { CommissionEditDrawerType } from '../components/edit/commissionEditDrawerLoader'
import type { AdminOverviewPayload } from '../lib/adminApi'
import process from 'node:process'
import { act, createElement, useEffect, useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetCommissionEditDrawerLoaderForTest } from '../components/edit/commissionEditDrawerLoader'
import { FloatingNoticeProvider } from '../components/FloatingNotice'
import { createDomHarness } from '../test/domHarness'
import { AdminOverviewPage } from './AdminOverviewPage'

const api = vi.hoisted(() => ({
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
  AdminAnalyticsNotConfiguredError: class extends Error {},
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

function MockCommissionEditDrawer({
  commission,
  discardGuardRef,
  onClose,
  onCloseAutoFocus,
  onDelete,
  onSaveSuccess,
  open,
}: ComponentProps<CommissionEditDrawerType>) {
  const wasOpenRef = useRef(false)
  useEffect(() => {
    const wasOpen = wasOpenRef.current
    wasOpenRef.current = open
    if (wasOpen && !open) {
      onCloseAutoFocus?.(new Event('closeAutoFocus'))
    }
  }, [onCloseAutoFocus, open])

  return open && commission
    ? createElement(
        'div',
        {
          'role': 'dialog',
          'data-editing-id': String(commission.id),
          'data-creator': commission.creatorName ?? '',
        },
        `Editing ${commission.id} (${commission.creatorName ?? 'Anon'})`,
        createElement('button', {
          type: 'button',
          onClick: () => {
            discardGuardRef!.current = (action) => {
              api.deferredDiscard = action
            }
          },
        }, 'Make dirty'),
        createElement('button', {
          type: 'button',
          onClick: () => onSaveSuccess({
            ...commission,
            creatorName: 'Updated Artist',
            links: ['https://example.com/published'],
          }),
        }, 'Save edit'),
        createElement('button', {
          type: 'button',
          onClick: () => {
            api.pendingSave = () => onSaveSuccess({
              ...commission,
              creatorName: 'Late Save Artist',
            })
          },
        }, 'Start delayed save'),
        createElement('button', {
          type: 'button',
          onClick: () => {
            api.pendingDelete = () => onDelete()
          },
        }, 'Start delayed delete'),
        createElement('button', { type: 'button', onClick: onDelete }, 'Delete entry'),
        createElement('button', { type: 'button', onClick: onClose }, 'Close editor'),
      )
    : null
}

const characters: CharacterRow[] = [
  {
    id: 1,
    name: 'Aster',
    status: 'active',
    sortOrder: 0,
    commissionCount: 2,
  },
  {
    id: 2,
    name: 'Briar',
    status: 'active',
    sortOrder: 1,
    commissionCount: 1,
  },
]

const baseCommissions: CommissionRow[] = [
  {
    id: 1,
    publicId: '00000000-0000-4000-8000-000000000001',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-09-29',
    creatorName: 'Artist One',
    workGroupId: null,
    partNumber: null,
    fileName: 'asset-1',
    links: ['https://example.com/work/1'],
    design: null,
    description: null,
    keyword: 'Summer',
    hidden: false,
  },
  {
    id: 2,
    publicId: '00000000-0000-4000-8000-000000000002',
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-08-15',
    creatorName: 'Artist Two',
    workGroupId: null,
    partNumber: null,
    fileName: 'asset-2',
    links: [],
    design: null,
    description: null,
    keyword: 'Winter',
    hidden: false,
  },
  {
    id: 3,
    publicId: '00000000-0000-4000-8000-000000000003',
    characterId: 2,
    characterName: 'Briar',
    commissionDate: '2026-07-01',
    creatorName: 'Artist Three',
    workGroupId: null,
    partNumber: null,
    fileName: 'asset-3',
    links: ['https://example.com/work/3'],
    design: null,
    description: null,
    keyword: 'Snow',
    hidden: false,
  },
]

function toSearchRows(list: CommissionRow[]): AdminCommissionSearchRow[] {
  return list.map(item => ({
    ...item,
    links: JSON.stringify(item.links),
  }))
}

function buildOverviewPayload(list: CommissionRow[] = baseCommissions): AdminOverviewPayload {
  return {
    health: { status: 'ok' },
    bootstrap: {
      characters: characters.map(character => ({
        ...character,
        commissionCount: list.filter(item => item.characterId === character.id).length,
      })),
      commissionSearchRows: toSearchRows(list),
      creatorAliases: [],
    },
    aliases: {
      characterAliases: [],
      creatorAliases: [],
      keywordAliases: [],
    },
    suggestion: {
      featuredKeywords: [],
      keywordOptions: [],
    },
  }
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
      counts: {
        [baseCommissions[1]!.publicId]: 5,
      },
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

  const renderPage = async () => {
    await dom.render(
      <FloatingNoticeProvider>
        <AdminOverviewPage />
      </FloatingNoticeProvider>,
    )
    await vi.waitFor(() => {
      expect(dom.container.querySelector('#overview-panel-latest [data-overview-commission-id="1"]')).not.toBeNull()
    })
  }

  const getCard = (panel: 'latest' | 'wanted' | 'popular', id: number) =>
    dom.container.querySelector<HTMLButtonElement>(`#overview-panel-${panel} button[data-overview-commission-id="${id}"]`)

  const getTab = (panel: 'latest' | 'wanted' | 'popular') =>
    dom.container.querySelector<HTMLButtonElement>(`#overview-tab-${panel}`)!

  const clickButtonByText = async (label: string) => {
    await act(async () => [
      ...dom.container.querySelectorAll('button'),
    ].find(button => button.textContent === label)!.click())
  }

  it('opens immediately from fresh bootstrap with prefetched chunk, zero loading cursor, and restores focus on close', async () => {
    await renderPage()
    const card1 = getCard('latest', 1)!

    // Hover/focus preloads the drawer chunk before clicking.
    await act(async () => {
      card1.focus()
      await Promise.resolve()
    })
    const overviewCallsBefore = api.fetchOverview.mock.calls.length

    await act(async () => card1.click())

    // No secondary fetch or loading cursor when bootstrap is fresh and chunk is loaded.
    expect(api.fetchOverview).toHaveBeenCalledTimes(overviewCallsBefore)
    expect(card1.getAttribute('aria-busy')).toBeNull()
    expect(card1.className).not.toContain('cursor-progress')
    expect(card1.querySelector('svg[class*="animate-spin"]')).toBeNull()
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    expect(card1.className).toContain('border-blue-500')
    expect(card1.className).toContain('dark:border-blue-400')
    expect(card1.className).not.toContain('ring-')
    expect(card1.className).not.toContain('hover:border-gray-400')

    // Clicking the already-open card is a no-op.
    await act(async () => card1.click())
    expect(api.fetchOverview).toHaveBeenCalledTimes(overviewCallsBefore)

    // Clean close restores focus to the card button via onCloseAutoFocus.
    await clickButtonByText('Close editor')
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(card1)
  })

  it('awaits fresh bootstrap with card loading state when refreshing or stale, ignores duplicate clicks, and retries on failure', async () => {
    let resolveInitial!: (payload: AdminOverviewPayload) => void
    api.readCachedAdminJson.mockImplementation((pathname: string) =>
      pathname === '/api/admin/overview'
        ? buildOverviewPayload()
        : null,
    )
    api.fetchOverview.mockImplementationOnce(() => new Promise((resolve) => {
      resolveInitial = resolve
    }))

    await renderPage()
    const card1 = getCard('latest', 1)!
    await act(async () => card1.click())

    expect(api.fetchOverview).toHaveBeenCalledTimes(1)
    expect(card1.getAttribute('aria-busy')).toBe('true')
    expect(card1.className).toContain('cursor-progress')
    expect(card1.querySelector('svg[class*="animate-spin"]')).not.toBeNull()
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()

    // Clicking an already-loading card does not trigger another refresh.
    await act(async () => card1.click())
    expect(api.fetchOverview).toHaveBeenCalledTimes(1)

    await act(async () => resolveInitial(buildOverviewPayload([
      {
        ...baseCommissions[0]!,
        creatorName: 'Fresh Bootstrap Artist',
      },
      baseCommissions[1]!,
      baseCommissions[2]!,
    ])))
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    })
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-creator')).toBe('Fresh Bootstrap Artist')
    expect(card1.getAttribute('aria-busy')).toBeNull()

    // Failed cross-tab refresh leaves bootstrap stale -> clicking retries -> failure shows Try again -> recovers.
    await clickButtonByText('Close editor')
    api.fetchOverview
      .mockRejectedValueOnce(new Error('Network offline'))
      .mockRejectedValueOnce(new Error('Still offline'))
      .mockResolvedValueOnce(buildOverviewPayload())

    await act(async () => {
      for (const listener of api.dataUpdateListeners) {
        listener()
      }
    })
    await vi.waitFor(() => {
      expect(api.fetchOverview).toHaveBeenCalledTimes(2)
    })

    await act(async () => getCard('latest', 3)!.click())
    await vi.waitFor(() => {
      expect(dom.container.textContent).toContain('Could not load the latest commission. Try again before editing.')
    })
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()

    await clickButtonByText('Retry opening commission')
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('3')
    })
  })

  it('waits for both bootstrap refresh and drawer chunk import, cancelling cleanly when switching tabs while chunk is pending', async () => {
    let resolveBootstrap!: (payload: AdminOverviewPayload) => void
    let resolveDrawerChunk!: (mod: { CommissionEditDrawer: CommissionEditDrawerType }) => void
    api.readCachedAdminJson.mockImplementation((pathname: string) =>
      pathname === '/api/admin/overview'
        ? buildOverviewPayload()
        : null,
    )
    api.fetchOverview.mockImplementationOnce(() => new Promise((resolve) => {
      resolveBootstrap = resolve
    }))
    resetCommissionEditDrawerLoaderForTest(() => new Promise((resolve) => {
      resolveDrawerChunk = resolve
    }))

    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')

    // Bootstrap resolves first while drawer chunk is still pending: card stays loading and drawer stays closed.
    await act(async () => resolveBootstrap(buildOverviewPayload()))
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()

    await act(async () => getTab('wanted').click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBeNull()

    await act(async () => resolveDrawerChunk({ CommissionEditDrawer: MockCommissionEditDrawer }))
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()
  })

  it('re-checks bootstrap freshness after the drawer chunk resolves when a cross-tab update deletes the target commission mid-load', async () => {
    let resolveDrawerChunk!: (mod: { CommissionEditDrawer: CommissionEditDrawerType }) => void
    resetCommissionEditDrawerLoaderForTest(() => new Promise((resolve) => {
      resolveDrawerChunk = resolve
    }))

    await renderPage()
    await act(async () => getCard('latest', 3)!.click())
    expect(getCard('latest', 3)!.getAttribute('aria-busy')).toBe('true')
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()

    // While the drawer chunk is still downloading, a cross-tab update arrives and deletes card 3.
    let resolveRefresh!: (payload: AdminOverviewPayload) => void
    api.fetchOverview.mockImplementationOnce(() => new Promise((resolve) => {
      resolveRefresh = resolve
    }))
    await act(async () => {
      for (const listener of api.dataUpdateListeners) {
        listener()
      }
    })

    // Chunk finishes while the cross-tab refresh is still in flight -> must NOT open stale card 3.
    await act(async () => resolveDrawerChunk({ CommissionEditDrawer: MockCommissionEditDrawer }))
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()
    expect(getCard('latest', 3)!.getAttribute('aria-busy')).toBe('true')

    // Refreshed bootstrap omits card 3 -> surfaces unavailable notice instead of opening deleted row.
    await act(async () => resolveRefresh(buildOverviewPayload(baseCommissions.filter(item => item.id !== 3))))
    await vi.waitFor(() => {
      expect(dom.container.textContent).toContain('This commission is no longer available.')
    })
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()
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

      // Hover/focus prefetch failure must not produce an unhandled rejection or poison retries.
      await act(async () => {
        card1.focus()
      })
      await vi.waitFor(() => {
        expect(importMock).toHaveBeenCalledTimes(1)
      })
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0))
      })
      expect(unhandledRejections).toHaveLength(0)

      // Clicking retries the chunk import; failure surfaces retryable error notice.
      await act(async () => card1.click())
      await vi.waitFor(() => {
        expect(dom.container.textContent).toContain('Drawer chunk failed')
      })
      expect(importMock).toHaveBeenCalledTimes(2)
      expect(dom.container.querySelector('[role="dialog"]')).toBeNull()

      // Hovering/focusing another card after failure prefetches the chunk without auto-opening the failed card.
      await act(async () => {
        getCard('latest', 3)!.focus()
      })
      await vi.waitFor(() => {
        expect(importMock).toHaveBeenCalledTimes(3)
      })
      expect(dom.container.querySelector('[role="dialog"]')).toBeNull()

      // Clicking Try again explicitly opens the previously failed card.
      await clickButtonByText('Try again')
      await vi.waitFor(() => {
        expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
      })
      expect(importMock).toHaveBeenCalledTimes(3)
    }
    finally {
      process.off('unhandledRejection', onUnhandledRejection)
    }
  })

  it('closes the open drawer before switching cards on discard confirmation and surfaces stale-refresh failure cleanly', async () => {
    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    })

    // A cross-tab update fails in the background, marking bootstrap stale while card 1 stays open.
    api.fetchOverview
      .mockRejectedValueOnce(new Error('Background refresh failed'))
      .mockRejectedValueOnce(new Error('Switch refresh failed'))
      .mockResolvedValueOnce(buildOverviewPayload())
    await act(async () => {
      for (const listener of api.dataUpdateListeners) {
        listener()
      }
    })
    await vi.waitFor(() => {
      expect(api.fetchOverview).toHaveBeenCalledTimes(2)
    })

    await clickButtonByText('Make dirty')
    await act(async () => getCard('latest', 3)!.click())

    // Dirty card 1 stays open until Discard is confirmed.
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    expect(api.deferredDiscard).not.toBeNull()

    await act(async () => api.deferredDiscard?.())
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')).toBeNull()
      expect(dom.container.textContent).toContain('Could not load the latest commission. Try again before editing.')
    })

    // Retrying from the error notice opens card 3 without another discard prompt.
    await clickButtonByText('Retry opening commission')
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('3')
    })
  })

  it('ignores late delete and save from a prior session while switching/loading B and after B opens, still refreshing overview', async () => {
    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    })

    await clickButtonByText('Start delayed delete')
    await clickButtonByText('Start delayed save')
    await clickButtonByText('Make dirty')

    let resolveCrossTab!: (payload: AdminOverviewPayload) => void
    let resolveLateDeleteReload!: (payload: AdminOverviewPayload) => void
    api.fetchOverview
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveCrossTab = resolve
      }))
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveLateDeleteReload = resolve
      }))

    // Put overview into refreshing state so switching to card 3 awaits fresh bootstrap.
    await act(async () => {
      for (const listener of api.dataUpdateListeners) {
        listener()
      }
    })
    await act(async () => getCard('latest', 3)!.click())
    await act(async () => api.deferredDiscard?.())
    expect(getCard('latest', 3)!.getAttribute('aria-busy')).toBe('true')

    // Late onDelete from session 1 while card 3 is loading must refresh overview without cancelling card 3's load.
    const callsWhileLoading = api.fetchOverview.mock.calls.length
    await act(async () => api.pendingDelete?.())
    await vi.waitFor(() => {
      expect(api.fetchOverview).toHaveBeenCalledTimes(callsWhileLoading + 1)
    })
    expect(getCard('latest', 3)!.getAttribute('aria-busy')).toBe('true')

    await act(async () => {
      resolveCrossTab(buildOverviewPayload())
      resolveLateDeleteReload(buildOverviewPayload())
    })
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('3')
    })

    // Late onDelete from session 1 after card 3 is open must refresh overview without closing card 3.
    const callsBeforeLateDelete = api.fetchOverview.mock.calls.length
    await act(async () => api.pendingDelete?.())
    await vi.waitFor(() => {
      expect(api.fetchOverview).toHaveBeenCalledTimes(callsBeforeLateDelete + 1)
    })
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('3')

    // Late onSaveSuccess from session 1 after card 3 is open must refresh overview without mutating card 3.
    const callsBeforeLateSave = api.fetchOverview.mock.calls.length
    await act(async () => api.pendingSave?.())
    await vi.waitFor(() => {
      expect(api.fetchOverview).toHaveBeenCalledTimes(callsBeforeLateSave + 1)
    })
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('3')
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-creator')).toBe('Artist Three')
  })

  it('omits Try again when the requested commission disappears from the refreshed bootstrap', async () => {
    let resolveInitial!: (payload: AdminOverviewPayload) => void
    api.readCachedAdminJson.mockImplementation((pathname: string) =>
      pathname === '/api/admin/overview'
        ? buildOverviewPayload()
        : null,
    )
    api.fetchOverview.mockImplementationOnce(() => new Promise((resolve) => {
      resolveInitial = resolve
    }))

    await renderPage()
    await act(async () => getCard('latest', 3)!.click())
    await act(async () => resolveInitial(buildOverviewPayload(baseCommissions.filter(item => item.id !== 3))))

    await vi.waitFor(() => {
      expect(dom.container.textContent).toContain('This commission is no longer available.')
    })
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()
    expect([
      ...dom.container.querySelectorAll('button'),
    ].find(button => button.textContent === 'Try again')).toBeUndefined()
    expect(api.fetchInterest).toHaveBeenCalledTimes(1)
    expect(api.fetchLinkClicks).toHaveBeenCalledTimes(1)
  })

  it('keeps the latest selection in rapid-click races and ignores bootstrap resolution after unmount', async () => {
    let resolveInitial!: (payload: AdminOverviewPayload) => void
    api.readCachedAdminJson.mockImplementation((pathname: string) =>
      pathname === '/api/admin/overview'
        ? buildOverviewPayload()
        : null,
    )
    api.fetchOverview.mockImplementationOnce(() => new Promise((resolve) => {
      resolveInitial = resolve
    }))

    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')

    await act(async () => getCard('latest', 3)!.click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBeNull()
    expect(getCard('latest', 3)!.getAttribute('aria-busy')).toBe('true')

    await act(async () => resolveInitial(buildOverviewPayload()))
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('3')
    })

    // Unmounting while a refresh-backed open is pending safely drops late resolution.
    await clickButtonByText('Close editor')
    let resolveAfterUnmount!: (payload: AdminOverviewPayload) => void
    api.fetchOverview.mockImplementationOnce(() => new Promise((resolve) => {
      resolveAfterUnmount = resolve
    }))
    await act(async () => {
      for (const listener of api.dataUpdateListeners) {
        listener()
      }
    })
    await act(async () => getCard('latest', 1)!.click())
    await dom.unmount()
    await act(async () => resolveAfterUnmount(buildOverviewPayload()))
  })

  it('cancels a pending open request when switching tabs but keeps loading when re-clicking the active tab', async () => {
    let resolveFirst!: (payload: AdminOverviewPayload) => void
    api.readCachedAdminJson.mockImplementation((pathname: string) =>
      pathname === '/api/admin/overview'
        ? buildOverviewPayload()
        : null,
    )
    api.fetchOverview.mockImplementationOnce(() => new Promise((resolve) => {
      resolveFirst = resolve
    }))

    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')

    // Re-clicking the already-active tab must not cancel the in-flight card load.
    await act(async () => getTab('latest').click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')

    await act(async () => resolveFirst(buildOverviewPayload()))
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    })

    // Switching to another tab cancels an in-flight card load.
    await clickButtonByText('Close editor')
    let resolveCancelled!: (payload: AdminOverviewPayload) => void
    api.fetchOverview.mockImplementationOnce(() => new Promise((resolve) => {
      resolveCancelled = resolve
    }))
    await act(async () => {
      for (const listener of api.dataUpdateListeners) {
        listener()
      }
    })
    await act(async () => getCard('latest', 1)!.click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')

    await act(async () => getTab('wanted').click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBeNull()

    await act(async () => resolveCancelled(buildOverviewPayload()))
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()
  })

  it('refreshes overview on save/delete without re-fetching analytics and guards late saves', async () => {
    await renderPage()
    expect(api.fetchOverview).toHaveBeenCalledTimes(1)
    expect(api.fetchInterest).toHaveBeenCalledTimes(1)
    expect(api.fetchLinkClicks).toHaveBeenCalledTimes(1)

    await act(async () => getCard('latest', 1)!.click())
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    })

    await clickButtonByText('Save edit')

    await vi.waitFor(() => {
      expect(api.fetchOverview).toHaveBeenCalledTimes(2)
    })
    expect(api.fetchOverview.mock.calls[1]?.[0]).toMatchObject({ preferPreloaded: false })
    expect(api.fetchInterest).toHaveBeenCalledTimes(1)
    expect(api.fetchLinkClicks).toHaveBeenCalledTimes(1)
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-creator')).toBe('Updated Artist')

    // Late save arriving after close refreshes overview without reopening the drawer.
    await clickButtonByText('Start delayed save')
    await clickButtonByText('Close editor')
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()
    const overviewCallsBeforeLateSave = api.fetchOverview.mock.calls.length
    await act(async () => api.pendingSave?.())
    await vi.waitFor(() => {
      expect(api.fetchOverview).toHaveBeenCalledTimes(overviewCallsBeforeLateSave + 1)
    })
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()

    // Delete closes the drawer and refreshes overview without re-fetching analytics.
    await act(async () => getCard('latest', 3)!.click())
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('3')
    })
    const overviewCallsBeforeDelete = api.fetchOverview.mock.calls.length
    await clickButtonByText('Delete entry')
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()
    await vi.waitFor(() => {
      expect(api.fetchOverview).toHaveBeenCalledTimes(overviewCallsBeforeDelete + 1)
    })
    expect(api.fetchInterest).toHaveBeenCalledTimes(1)
    expect(api.fetchLinkClicks).toHaveBeenCalledTimes(1)
  })

  it('refreshes overview on cross-tab data updates without clobbering an open draft', async () => {
    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    })

    const callsBefore = api.fetchOverview.mock.calls.length
    await act(async () => {
      for (const listener of api.dataUpdateListeners) {
        listener()
      }
    })

    await vi.waitFor(() => {
      expect(api.fetchOverview).toHaveBeenCalledTimes(callsBefore + 1)
    })
    expect(api.fetchInterest).toHaveBeenCalledTimes(1)
    expect(api.fetchLinkClicks).toHaveBeenCalledTimes(1)
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-creator')).toBe('Artist One')
  })

  it('supersedes an in-flight bootstrap open when a cross-tab update arrives, without touching already-open drawers', async () => {
    let resolveStale!: (payload: AdminOverviewPayload) => void
    let resolveFresh!: (payload: AdminOverviewPayload) => void
    api.readCachedAdminJson.mockImplementation((pathname: string) =>
      pathname === '/api/admin/overview'
        ? buildOverviewPayload()
        : null,
    )
    api.fetchOverview
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveStale = resolve
      }))
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveFresh = resolve
      }))

    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    expect(api.fetchOverview).toHaveBeenCalledTimes(1)
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()

    // Cross-tab update supersedes the in-flight bootstrap and starts a fresh fetch.
    await act(async () => {
      for (const listener of api.dataUpdateListeners) {
        listener()
      }
    })
    expect(api.fetchOverview).toHaveBeenCalledTimes(2)

    // Pre-update bootstrap response must be ignored.
    await act(async () => {
      resolveStale(buildOverviewPayload([
        {
          ...baseCommissions[0]!,
          creatorName: 'Stale Cross-Tab Artist',
        },
        baseCommissions[1]!,
        baseCommissions[2]!,
      ]))
      await Promise.resolve()
    })
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()

    // Post-update bootstrap opens the drawer with fresh data.
    await act(async () => {
      resolveFresh(buildOverviewPayload([
        {
          ...baseCommissions[0]!,
          creatorName: 'Fresh Cross-Tab Artist',
        },
        baseCommissions[1]!,
        baseCommissions[2]!,
      ]))
    })
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    })
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-creator')).toBe('Fresh Cross-Tab Artist')

    // Another cross-tab update while the drawer is already open refreshes overview without clobbering the draft.
    api.fetchOverview.mockResolvedValueOnce(buildOverviewPayload())
    await act(async () => {
      for (const listener of api.dataUpdateListeners) {
        listener()
      }
    })
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-creator')).toBe('Fresh Cross-Tab Artist')
  })

  it('marks bootstrap fresh as soon as partial bootstrap arrives even if another overview feed fails', async () => {
    let triggerPartial!: (partial: Partial<AdminOverviewPayload>) => void
    let rejectOverview!: (error: Error) => void
    api.fetchOverview.mockImplementationOnce(({ onPartial }: { onPartial?: (partial: Partial<AdminOverviewPayload>) => void }) =>
      new Promise<AdminOverviewPayload>((_, reject) => {
        triggerPartial = partial => onPartial?.(partial)
        rejectOverview = reject
      }),
    )

    await dom.render(
      <FloatingNoticeProvider>
        <AdminOverviewPage />
      </FloatingNoticeProvider>,
    )
    const freshBootstrap = buildOverviewPayload().bootstrap
    await act(async () => {
      triggerPartial({ bootstrap: freshBootstrap })
    })
    await vi.waitFor(() => {
      expect(getCard('latest', 1)).not.toBeNull()
    })
    await act(async () => {
      rejectOverview(new Error('Aliases feed unavailable'))
    })

    // Bootstrap already arrived fresh for this request version, so opening card 1 stays synchronous without refetching.
    const callsBeforeClick = api.fetchOverview.mock.calls.length
    await act(async () => getCard('latest', 1)!.click())
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    })
    expect(api.fetchOverview).toHaveBeenCalledTimes(callsBeforeClick)
  })

  it('resolves the latest fresh bootstrap row even if a click lands before React commits the refreshed list', async () => {
    let triggerPartial!: (partial: Partial<AdminOverviewPayload>) => void
    api.readCachedAdminJson.mockImplementation((pathname: string) =>
      pathname === '/api/admin/overview'
        ? buildOverviewPayload()
        : null,
    )
    api.fetchOverview.mockImplementationOnce(({ onPartial }: { onPartial?: (partial: Partial<AdminOverviewPayload>) => void }) =>
      new Promise<AdminOverviewPayload>(() => {
        triggerPartial = partial => onPartial?.(partial)
      }),
    )

    await renderPage()
    const staleCard1 = getCard('latest', 1)!
    const staleCard3 = getCard('latest', 3)!
    await act(async () => {
      staleCard1.focus()
      await Promise.resolve()
    })

    // Fire partial bootstrap and click stale DOM nodes in the same tick before React commits updated cards.
    const updatedBootstrap = buildOverviewPayload([
      {
        ...baseCommissions[0]!,
        creatorName: 'Pre-Commit Fresh Artist',
      },
      baseCommissions[1]!,
    ]).bootstrap

    await act(async () => {
      triggerPartial({ bootstrap: updatedBootstrap })
      staleCard3.click()
    })
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()
    expect(dom.container.textContent).toContain('This commission is no longer available.')

    await act(async () => {
      staleCard1.click()
    })
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-creator')).toBe('Pre-Commit Fresh Artist')
  })

  it('restores focus to the active ranking tab when a saved or deleted card disappears from the panel', async () => {
    await renderPage()

    // Case 1: Card 2 leaves Most wanted after adding a link while drawer is open, then user closes drawer.
    await act(async () => getTab('wanted').click())
    const wantedCard = getCard('wanted', 2)!
    wantedCard.focus()
    await act(async () => wantedCard.click())
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('2')
    })

    const publishedList = baseCommissions.map(item => item.id === 2
      ? {
          ...item,
          links: ['https://example.com/published'],
        }
      : item)
    api.fetchOverview.mockResolvedValueOnce(buildOverviewPayload(publishedList))
    await clickButtonByText('Save edit')
    await vi.waitFor(() => {
      expect(getCard('wanted', 2)).toBeNull()
    })

    await clickButtonByText('Close editor')
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(getTab('wanted'))
    })

    // Case 2: Card 3 is deleted from Latest and disappears once the async overview reload resolves after close.
    await act(async () => getTab('latest').click())
    const latestCard = getCard('latest', 3)!
    latestCard.focus()
    await act(async () => latestCard.click())
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('3')
    })

    let resolveReload!: (payload: AdminOverviewPayload) => void
    api.fetchOverview.mockImplementationOnce(() => new Promise((resolve) => {
      resolveReload = resolve
    }))

    await clickButtonByText('Delete entry')
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()
    expect(getCard('latest', 3)).not.toBeNull()

    await act(async () => {
      resolveReload(buildOverviewPayload(baseCommissions.filter(item => item.id !== 3)))
    })
    await vi.waitFor(() => {
      expect(getCard('latest', 3)).toBeNull()
      expect(document.activeElement).toBe(getTab('latest'))
    })
  })
})
