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
  fetchCharacterCommissions: vi.fn(),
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
  readCachedAdminJson: () => null,
}))

vi.mock('../lib/adminActions', () => ({
  fetchCharacterCommissionsAction: api.fetchCharacterCommissions,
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
    api.fetchCharacterCommissions.mockReset().mockImplementation(async (characterId: number) =>
      baseCommissions.filter(item => item.characterId === characterId),
    )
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

  it('fetches full row with card loading state, ignores duplicate loading clicks, restores card focus on clean close, and retries on failure', async () => {
    let resolveLoad!: (rows: CommissionRow[]) => void
    api.fetchCharacterCommissions.mockImplementationOnce(() => new Promise((resolve) => {
      resolveLoad = resolve
    }))

    await renderPage()
    const card1 = getCard('latest', 1)!
    await act(async () => card1.click())

    expect(api.fetchCharacterCommissions).toHaveBeenCalledExactlyOnceWith(1)
    expect(card1.getAttribute('aria-busy')).toBe('true')
    expect(card1.className).toContain('cursor-progress')
    expect(card1.querySelector('svg[class*="animate-spin"]')).not.toBeNull()
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()

    // Clicking an already-loading card does not issue a duplicate fetch.
    await act(async () => card1.click())
    expect(api.fetchCharacterCommissions).toHaveBeenCalledTimes(1)

    await act(async () => resolveLoad(baseCommissions.filter(item => item.characterId === 1)))
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    })
    expect(card1.getAttribute('aria-busy')).toBeNull()
    expect(card1.className).toContain('border-blue-500')
    expect(card1.className).toContain('dark:border-blue-400')
    expect(card1.className).not.toContain('ring-')
    expect(card1.className).not.toContain('hover:border-gray-400')

    // Clicking the already-open card is a no-op.
    api.fetchCharacterCommissions.mockClear()
    await act(async () => card1.click())
    expect(api.fetchCharacterCommissions).not.toHaveBeenCalled()

    // Clean close restores focus to the card button via onCloseAutoFocus.
    await clickButtonByText('Close editor')
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(card1)

    // Load failure shows retryable error notice and recovers via Try again.
    api.fetchCharacterCommissions.mockRejectedValueOnce(new Error('Network offline'))
    await act(async () => getCard('latest', 3)!.click())
    await vi.waitFor(() => {
      expect(dom.container.textContent).toContain('Network offline')
    })
    await clickButtonByText('Try again')
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('3')
    })
  })

  it('waits for both detail fetch and drawer chunk import, cancelling cleanly when switching tabs while chunk is pending', async () => {
    let resolveDetail!: (rows: CommissionRow[]) => void
    let resolveDrawerChunk!: (mod: { CommissionEditDrawer: CommissionEditDrawerType }) => void
    api.fetchCharacterCommissions.mockImplementationOnce(() => new Promise((resolve) => {
      resolveDetail = resolve
    }))
    resetCommissionEditDrawerLoaderForTest(() => new Promise((resolve) => {
      resolveDrawerChunk = resolve
    }))

    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')

    // Detail resolves first while drawer chunk is still pending: card stays loading and drawer stays closed.
    await act(async () => resolveDetail([baseCommissions[0]!]))
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()

    await act(async () => getTab('wanted').click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBeNull()

    await act(async () => resolveDrawerChunk({ CommissionEditDrawer: MockCommissionEditDrawer }))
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

      // Clicking Try again retries the chunk import and opens the drawer.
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

  it('closes the open drawer before switching cards on discard confirmation and surfaces B load failure cleanly', async () => {
    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    })

    await clickButtonByText('Make dirty')
    api.fetchCharacterCommissions.mockRejectedValueOnce(new Error('Switch fetch failed'))
    await act(async () => getCard('latest', 3)!.click())

    // Dirty card 1 stays open until Discard is confirmed.
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    expect(api.deferredDiscard).not.toBeNull()

    await act(async () => api.deferredDiscard?.())
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')).toBeNull()
      expect(dom.container.textContent).toContain('Switch fetch failed')
    })

    // Retrying from the error notice opens card 3 without another discard prompt.
    await clickButtonByText('Try again')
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

    let resolveB!: (rows: CommissionRow[]) => void
    api.fetchCharacterCommissions.mockImplementationOnce(() => new Promise((resolve) => {
      resolveB = resolve
    }))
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

    await act(async () => resolveB([baseCommissions[2]!]))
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

  it('omits Try again and refreshes overview when the requested commission is no longer found', async () => {
    await renderPage()
    const overviewCallsBefore = api.fetchOverview.mock.calls.length
    api.fetchCharacterCommissions.mockResolvedValueOnce([])

    await act(async () => getCard('latest', 3)!.click())
    await vi.waitFor(() => {
      expect(dom.container.textContent).toContain('This commission is no longer available.')
    })
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()
    expect([
      ...dom.container.querySelectorAll('button'),
    ].find(button => button.textContent === 'Try again')).toBeUndefined()
    await vi.waitFor(() => {
      expect(api.fetchOverview).toHaveBeenCalledTimes(overviewCallsBefore + 1)
    })
    expect(api.fetchInterest).toHaveBeenCalledTimes(1)
    expect(api.fetchLinkClicks).toHaveBeenCalledTimes(1)
  })

  it('drops stale responses in rapid-click races and ignores responses after unmount', async () => {
    let resolveA!: (rows: CommissionRow[]) => void
    let resolveB!: (rows: CommissionRow[]) => void
    api.fetchCharacterCommissions
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveA = resolve
      }))
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveB = resolve
      }))

    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')

    await act(async () => getCard('latest', 3)!.click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBeNull()
    expect(getCard('latest', 3)!.getAttribute('aria-busy')).toBe('true')

    await act(async () => resolveB([baseCommissions[2]!]))
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('3')
    })

    // Late resolution of card A must not replace card B in the open drawer.
    await act(async () => resolveA([baseCommissions[0]!]))
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('3')

    // Unmounting while a load is pending safely drops late resolution.
    await clickButtonByText('Close editor')
    let resolveAfterUnmount!: (rows: CommissionRow[]) => void
    api.fetchCharacterCommissions.mockImplementationOnce(() => new Promise((resolve) => {
      resolveAfterUnmount = resolve
    }))
    await act(async () => getCard('latest', 1)!.click())
    await dom.unmount()
    await act(async () => resolveAfterUnmount([baseCommissions[0]!]))
  })

  it('cancels a pending open request when switching tabs but keeps loading when re-clicking the active tab', async () => {
    let resolveLoad!: (rows: CommissionRow[]) => void
    api.fetchCharacterCommissions.mockImplementationOnce(() => new Promise((resolve) => {
      resolveLoad = resolve
    }))

    await renderPage()
    await act(async () => getCard('latest', 1)!.click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')

    // Re-clicking the already-active tab must not cancel the in-flight card load.
    await act(async () => getTab('latest').click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')

    await act(async () => resolveLoad([baseCommissions[0]!]))
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    })

    // Switching to another tab cancels an in-flight card load.
    await clickButtonByText('Close editor')
    let resolveCancelled!: (rows: CommissionRow[]) => void
    api.fetchCharacterCommissions.mockImplementationOnce(() => new Promise((resolve) => {
      resolveCancelled = resolve
    }))
    await act(async () => getCard('latest', 1)!.click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBe('true')

    await act(async () => getTab('wanted').click())
    expect(getCard('latest', 1)!.getAttribute('aria-busy')).toBeNull()

    await act(async () => resolveCancelled([baseCommissions[0]!]))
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

  it('invalidates and re-fetches an in-flight card open when a cross-tab update arrives, without touching already-open drawers', async () => {
    await renderPage()

    let resolveStale!: (rows: CommissionRow[]) => void
    let resolveFresh!: (rows: CommissionRow[]) => void
    api.fetchCharacterCommissions
      .mockImplementationOnce(() => new Promise<CommissionRow[]>((resolve) => {
        resolveStale = resolve
      }))
      .mockImplementationOnce(() => new Promise<CommissionRow[]>((resolve) => {
        resolveFresh = resolve
      }))

    await act(async () => getCard('latest', 1)!.click())
    expect(api.fetchCharacterCommissions).toHaveBeenCalledTimes(1)
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()

    // Cross-tab update invalidates the in-flight detail request and starts a fresh fetch.
    await act(async () => {
      for (const listener of api.dataUpdateListeners) {
        listener()
      }
    })
    expect(api.fetchCharacterCommissions).toHaveBeenCalledTimes(2)

    // Pre-update response must be ignored.
    await act(async () => {
      resolveStale([
        {
          ...baseCommissions[0]!,
          creatorName: 'Stale Cross-Tab Artist',
        },
      ])
      await Promise.resolve()
    })
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull()

    // Post-update response opens the drawer with fresh data.
    await act(async () => {
      resolveFresh([
        {
          ...baseCommissions[0]!,
          creatorName: 'Fresh Cross-Tab Artist',
        },
      ])
    })
    await vi.waitFor(() => {
      expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-editing-id')).toBe('1')
    })
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-creator')).toBe('Fresh Cross-Tab Artist')

    // Another cross-tab update while the drawer is already open does not re-fetch or clobber it.
    await act(async () => {
      for (const listener of api.dataUpdateListeners) {
        listener()
      }
    })
    expect(api.fetchCharacterCommissions).toHaveBeenCalledTimes(2)
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('data-creator')).toBe('Fresh Cross-Tab Artist')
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
