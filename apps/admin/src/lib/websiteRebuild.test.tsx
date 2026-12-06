// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FloatingNoticeProvider } from '../components/FloatingNotice'
import { FloatingRebuildButton } from '../components/FloatingRebuildButton'
import { AdminOverviewPage } from '../pages/AdminOverviewPage'
import { parseBuildInfo } from './liveBuildInfo'
import { clearPendingRebuild, getPendingRebuildRevision, isPendingRebuild, markPendingRebuild } from './pendingRebuildSignal'
import {
  dismissWebsiteRebuildNotice,
  getWebsiteRebuildState,
  queueWebsiteRebuild,
  websiteRebuildPollTimeoutMs,
} from './websiteRebuild'

const api = vi.hoisted(() => ({
  trigger: vi.fn(),
  fetchBuildInfo: vi.fn(),
}))
vi.mock('./adminApi', () => ({
  triggerRebuildDeploy: api.trigger,
  getAdminApiBaseUrl: () => '',
  readCachedAdminJson: () => null,
  fetchAdminOverviewPayload: async () => ({
    health: { status: 'ok' },
    bootstrap: { characters: [], commissionSearchRows: [] },
    aliases: { characterAliases: [], creatorAliases: [], keywordAliases: [] },
    suggestion: { featuredKeywords: [] },
  }),
  fetchAdminInterest: async () => ({ since: '2026-10-31', counts: {} }),
  fetchAdminLinkClicks: async () => ({ since: '2026-01-01', until: '2026-10-31', clicks: [] }),
  AdminAnalyticsNotConfiguredError: class extends Error {},
}))
vi.mock('./liveBuildInfo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./liveBuildInfo')>()
  return {
    ...actual,
    fetchLiveBuildInfo: api.fetchBuildInfo,
    isBuildConfirmed: (info: { dataExportedAt: string }, dispatchedAt: string) => Date.parse(info.dataExportedAt) >= Date.parse(dispatchedAt),
  }
})

const dispatchedAt = '2026-10-09T10:00:00.000Z'
const staleBuild = {
  dataRevision: 'old',
  dataExportedAt: '2026-10-09T09:59:00.000Z',
  codeSha: null,
  builtAt: '2026-10-09T10:01:00.000Z',
}
const confirmedBuild = { ...staleBuild, dataRevision: 'new', dataExportedAt: '2026-10-09T10:00:01.000Z' }
const secondPollMs = 5000

describe('shared website rebuild lifecycle', () => {
  let container: HTMLDivElement | undefined
  let root: ReturnType<typeof createRoot> | undefined

  beforeEach(() => {
    vi.useFakeTimers()
    api.trigger.mockReset().mockResolvedValue({ status: 'success', message: 'Queued', dispatchedAt })
    api.fetchBuildInfo.mockReset().mockResolvedValue(confirmedBuild)
    clearPendingRebuild()
    sessionStorage.clear()
    dismissWebsiteRebuildNotice()
  })

  afterEach(async () => {
    await act(async () => root?.unmount())
    container?.remove()
    root = undefined
    container = undefined
    dismissWebsiteRebuildNotice()
    clearPendingRebuild()
    sessionStorage.clear()
    vi.useRealTimers()
  })

  it('validates live build-info payloads, 30s clock-skew bounds, and uncached fetch', async () => {
    const realLive = await vi.importActual<typeof import('./liveBuildInfo')>('./liveBuildInfo')
    const validInfo = {
      dataRevision: 'a'.repeat(64),
      dataExportedAt: '2026-10-09T10:00:05.000Z',
      codeSha: null,
      builtAt: '2026-10-09T10:03:00.000Z',
    }
    expect(realLive.isBuildConfirmed({ ...validInfo, dataExportedAt: dispatchedAt }, dispatchedAt)).toBe(true)
    expect(realLive.isBuildConfirmed({ ...validInfo, dataExportedAt: '2026-10-09T09:59:30.000Z' }, dispatchedAt)).toBe(true)
    expect(realLive.isBuildConfirmed({ ...validInfo, dataExportedAt: '2026-10-09T09:59:29.999Z' }, dispatchedAt)).toBe(false)
    expect(realLive.isBuildConfirmed({ ...validInfo, dataExportedAt: 'not-a-date' }, dispatchedAt)).toBe(false)
    expect(realLive.isBuildConfirmed(validInfo, 'not-a-date')).toBe(false)

    expect(parseBuildInfo(validInfo)).toEqual(validInfo)
    expect(() => parseBuildInfo({ ...validInfo, dataRevision: undefined })).toThrow()
    expect(() => parseBuildInfo('<!doctype html>')).toThrow()

    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(validInfo), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(realLive.fetchLiveBuildInfo()).resolves.toEqual(validInfo)
    expect((fetchMock.mock.calls[0]?.[0] as URL).pathname).toBe('/build-info.json')
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ cache: 'no-store' })

    vi.stubGlobal('fetch', vi.fn(async () => new Response('missing', { status: 404 })))
    await expect(realLive.fetchLiveBuildInfo()).rejects.toThrow('HTTP 404')
  })

  it('dedupes single-flight queues, persists pending revision snapshots, and keeps newer edits pending', async () => {
    api.fetchBuildInfo.mockResolvedValueOnce(staleBuild).mockResolvedValueOnce(confirmedBuild)
    markPendingRebuild()
    expect(sessionStorage.getItem('pending-rebuild')).toBe('1')
    const initialRev = getPendingRebuildRevision()

    const first = queueWebsiteRebuild()
    expect(queueWebsiteRebuild()).toBe(first)
    expect(api.trigger).toHaveBeenCalledOnce()
    expect(getWebsiteRebuildState().status).toBe('pending')

    markPendingRebuild()
    expect(getPendingRebuildRevision()).toBe(initialRev + 1)
    await vi.advanceTimersByTimeAsync(secondPollMs)
    await first
    await vi.waitFor(() => expect(getWebsiteRebuildState().status).toBe('success'))
    expect(isPendingRebuild()).toBe(true)

    clearPendingRebuild()
    expect(sessionStorage.getItem('pending-rebuild')).toBeNull()
  })

  it('keeps both route-specific buttons disabled through navigation and hides stale success on newer edits', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    let finish!: () => void
    api.trigger.mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve({ status: 'success', dispatchedAt })
    }))
    markPendingRebuild()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    const render = (overview: boolean) => act(async () => root!.render(
      <FloatingNoticeProvider>
        {overview
          ? <AdminOverviewPage onNavigate={() => {}} />
          : <FloatingRebuildButton />}
      </FloatingNoticeProvider>,
    ))

    await render(false)
    await act(async () => container!.querySelector('button')!.click())
    await render(true)
    const overviewBtn = [
      ...container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Queueing…')!
    expect(overviewBtn.disabled).toBe(true)
    await render(false)
    expect(container.querySelector<HTMLButtonElement>('button')!.disabled).toBe(true)
    await act(async () => {
      finish()
      await vi.waitFor(() => expect(container!.textContent).toContain('Website updated and confirmed live.'))
    })

    // Newer edit drops stale live confirmation notice on both Overview and FloatingRebuildButton.
    await act(async () => markPendingRebuild())
    await render(true)
    expect(container.textContent).toContain('Saved changes are waiting to be published.')
    expect(container.textContent).not.toContain('Website updated and confirmed live.')
    await render(false)
    expect(container.textContent).not.toContain('Website updated and confirmed live.')
  })

  it('reaches unconfirmed on poll timeout or hung AbortSignal while preserving pending state', async () => {
    api.fetchBuildInfo.mockResolvedValue(staleBuild)
    markPendingRebuild()
    const timeoutReq = queueWebsiteRebuild()
    await vi.advanceTimersByTimeAsync(websiteRebuildPollTimeoutMs)
    await timeoutReq
    await vi.waitFor(() => expect(getWebsiteRebuildState().status).toBe('unconfirmed'))
    expect(getWebsiteRebuildState().message).toContain('not confirmed')
    expect(isPendingRebuild()).toBe(true)

    dismissWebsiteRebuildNotice()
    api.fetchBuildInfo.mockImplementation((signal?: AbortSignal) => new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new Error('timed out')))
    }))
    const hungReq = queueWebsiteRebuild()
    await vi.advanceTimersByTimeAsync(websiteRebuildPollTimeoutMs + 60_000)
    await hungReq
    expect(getWebsiteRebuildState().status).toBe('unconfirmed')
    expect(getWebsiteRebuildState().message).toContain('Last check failed: timed out')
    expect(isPendingRebuild()).toBe(true)
  })

  it('retains pending revision on dispatch error, allows retry, and expires success without clearing newer edits', async () => {
    markPendingRebuild()
    api.trigger.mockRejectedValueOnce(new Error('Offline'))
    await queueWebsiteRebuild()
    expect(getWebsiteRebuildState()).toEqual({ status: 'error', message: 'Offline' })
    expect(isPendingRebuild()).toBe(true)

    await queueWebsiteRebuild()
    await vi.waitFor(() => expect(getWebsiteRebuildState().status).toBe('success'))
    expect(isPendingRebuild()).toBe(false)

    markPendingRebuild()
    await vi.advanceTimersByTimeAsync(4000)
    expect(getWebsiteRebuildState().status).toBe('idle')
    expect(isPendingRebuild()).toBe(true)
  })
})
