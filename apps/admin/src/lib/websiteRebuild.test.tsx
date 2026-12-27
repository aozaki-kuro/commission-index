// @vitest-environment jsdom
import type { BuildInfo } from '@commission-index/domain'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FloatingNoticeProvider } from '../components/FloatingNotice'
import { FloatingRebuildButton } from '../components/FloatingRebuildButton'
import { AdminOverviewPage } from '../pages/AdminOverviewPage'
import { createDomHarness } from '../test/domHarness'
import { isBuildConfirmed, parseBuildInfo } from './liveBuildInfo'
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
  getLiveBuildInfo: vi.fn<() => BuildInfo | null>(() => null),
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
    getLiveBuildInfo: api.getLiveBuildInfo,
  }
})

const dispatchedAt = '2026-10-09T10:00:00.000Z'
const staleBuild: BuildInfo = {
  dataRevision: 'old',
  dataExportedAt: '2026-10-09T09:59:00.000Z',
  codeSha: null,
  builtAt: '2026-10-09T10:01:00.000Z',
}
const confirmedBuild: BuildInfo = {
  ...staleBuild,
  dataRevision: 'new',
  dataExportedAt: '2026-10-09T10:00:01.000Z',
}
const recentPreDispatchBuild: BuildInfo = {
  dataRevision: 'pre-dispatch-recent',
  dataExportedAt: '2026-10-09T09:59:50.000Z',
  codeSha: null,
  builtAt: '2026-10-09T09:59:55.000Z',
}
const skewedNewBuild: BuildInfo = {
  dataRevision: 'post-dispatch-skewed',
  dataExportedAt: '2026-10-09T09:59:52.000Z',
  codeSha: null,
  builtAt: '2026-10-09T10:02:00.000Z',
}
const firstPollMs = 5000
const secondPollMs = 10000

describe('shared website rebuild lifecycle', () => {
  const dom = createDomHarness()

  beforeEach(() => {
    vi.useFakeTimers()
    api.trigger.mockReset().mockResolvedValue({ status: 'success', message: 'Queued', dispatchedAt })
    api.fetchBuildInfo.mockReset().mockResolvedValueOnce(staleBuild).mockResolvedValue(confirmedBuild)
    api.getLiveBuildInfo.mockReset().mockReturnValue(null)
    clearPendingRebuild()
    sessionStorage.clear()
    dismissWebsiteRebuildNotice()
  })

  afterEach(async () => {
    await dom.unmount()
    dismissWebsiteRebuildNotice()
    clearPendingRebuild()
    sessionStorage.clear()
    vi.useRealTimers()
  })

  it('validates live build-info payloads, 30s clock-skew bounds, baseline exclusion, and uncached fetch', async () => {
    const realLive = await vi.importActual<typeof import('./liveBuildInfo')>('./liveBuildInfo')
    const validInfo: BuildInfo = {
      dataRevision: 'a'.repeat(64),
      dataExportedAt: '2026-10-09T10:00:05.000Z',
      codeSha: null,
      builtAt: '2026-10-09T10:03:00.000Z',
    }
    // Without a trusted pre-dispatch baseline, require strict `exportedAt >= dispatched`.
    expect(isBuildConfirmed({ ...validInfo, dataExportedAt: dispatchedAt }, dispatchedAt)).toBe(true)
    expect(isBuildConfirmed({ ...validInfo, dataExportedAt: '2026-10-09T09:59:59.999Z' }, dispatchedAt)).toBe(false)
    expect(isBuildConfirmed(recentPreDispatchBuild, dispatchedAt, null)).toBe(false)
    // With a pre-dispatch baseline, allow 30s runner↔worker skew for genuinely new snapshots.
    expect(isBuildConfirmed({ ...validInfo, dataExportedAt: '2026-10-09T09:59:30.000Z' }, dispatchedAt, staleBuild)).toBe(true)
    expect(isBuildConfirmed({ ...validInfo, dataExportedAt: '2026-10-09T09:59:29.999Z' }, dispatchedAt, staleBuild)).toBe(false)
    expect(isBuildConfirmed({ ...validInfo, dataExportedAt: 'not-a-date' }, dispatchedAt)).toBe(false)
    expect(isBuildConfirmed(validInfo, 'not-a-date')).toBe(false)
    // Same pre-dispatch snapshot is excluded even within the 30s clock-skew tolerance.
    expect(isBuildConfirmed(recentPreDispatchBuild, dispatchedAt, recentPreDispatchBuild)).toBe(false)
    expect(isBuildConfirmed({ ...recentPreDispatchBuild, builtAt: '2026-10-09T10:00:10.000Z' }, dispatchedAt, recentPreDispatchBuild)).toBe(false)
    // Genuinely new snapshot within the 30s clock-skew tolerance still confirms.
    expect(isBuildConfirmed(skewedNewBuild, dispatchedAt, recentPreDispatchBuild)).toBe(true)
    expect(isBuildConfirmed({ ...recentPreDispatchBuild, dataExportedAt: '2026-10-09T09:59:51.000Z' }, dispatchedAt, recentPreDispatchBuild)).toBe(true)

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

  it('excludes a pre-dispatch snapshot within the 30s clock-skew window while confirming a genuinely new skewed snapshot', async () => {
    api.fetchBuildInfo
      .mockReset()
      .mockResolvedValueOnce(recentPreDispatchBuild) // pre-dispatch baseline capture
      .mockResolvedValueOnce(recentPreDispatchBuild) // first poll: still the pre-dispatch snapshot
      .mockResolvedValueOnce(skewedNewBuild) // second poll: genuinely new build within 30s skew
    markPendingRebuild()

    const rebuild = queueWebsiteRebuild()
    await vi.advanceTimersByTimeAsync(firstPollMs)
    expect(getWebsiteRebuildState().status).toBe('pending')
    expect(isPendingRebuild()).toBe(true)

    await vi.advanceTimersByTimeAsync(secondPollMs)
    await rebuild
    await vi.waitFor(() => expect(getWebsiteRebuildState().status).toBe('success'))
    expect(isPendingRebuild()).toBe(false)
  })

  it('falls back to cached live build info when pre-dispatch fetch fails and never blocks dispatch on slow reads', async () => {
    api.getLiveBuildInfo.mockReturnValue(recentPreDispatchBuild)
    api.fetchBuildInfo
      .mockReset()
      .mockRejectedValueOnce(new Error('Network blip')) // failing pre-dispatch read
      .mockResolvedValueOnce(recentPreDispatchBuild) // first poll matches cached baseline
      .mockResolvedValueOnce(skewedNewBuild) // second poll confirms new build
    markPendingRebuild()

    const rebuild = queueWebsiteRebuild()
    expect(api.trigger).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(firstPollMs)
    expect(getWebsiteRebuildState().status).toBe('pending')
    expect(isPendingRebuild()).toBe(true)

    await vi.advanceTimersByTimeAsync(secondPollMs)
    await rebuild
    await vi.waitFor(() => expect(getWebsiteRebuildState().status).toBe('success'))
    expect(isPendingRebuild()).toBe(false)

    // Slow pre-dispatch read is aborted before the first poll without delaying dispatch.
    dismissWebsiteRebuildNotice()
    let baselineAborted = false
    api.fetchBuildInfo
      .mockReset()
      .mockImplementationOnce((signal?: AbortSignal) => new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          baselineAborted = true
          reject(new Error('aborted'))
        })
      }))
      .mockResolvedValueOnce(recentPreDispatchBuild)
      .mockResolvedValueOnce(skewedNewBuild)
    markPendingRebuild()

    const slowBaselineRebuild = queueWebsiteRebuild()
    expect(api.trigger).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(firstPollMs)
    expect(baselineAborted).toBe(true)
    expect(getWebsiteRebuildState().status).toBe('pending')

    await vi.advanceTimersByTimeAsync(secondPollMs)
    await slowBaselineRebuild
    await vi.waitFor(() => expect(getWebsiteRebuildState().status).toBe('success'))
    expect(isPendingRebuild()).toBe(false)
  })

  it('requires exportedAt >= dispatchedAt when pre-dispatch baseline fails and cache is empty', async () => {
    api.getLiveBuildInfo.mockReturnValue(null)
    api.fetchBuildInfo
      .mockReset()
      .mockRejectedValueOnce(new Error('Baseline unavailable')) // pre-dispatch baseline fails
      .mockResolvedValueOnce(recentPreDispatchBuild) // first poll: 10s before dispatch -> must NOT confirm
      .mockResolvedValueOnce(confirmedBuild) // second poll: exportedAt >= dispatchedAt -> confirms
    markPendingRebuild()

    const rebuild = queueWebsiteRebuild()
    await vi.advanceTimersByTimeAsync(firstPollMs)
    expect(getWebsiteRebuildState().status).toBe('pending')
    expect(isPendingRebuild()).toBe(true)

    await vi.advanceTimersByTimeAsync(secondPollMs)
    await rebuild
    await vi.waitFor(() => expect(getWebsiteRebuildState().status).toBe('success'))
    expect(isPendingRebuild()).toBe(false)
  })

  it('dedupes single-flight queues, persists pending revision snapshots, and keeps newer edits pending', async () => {
    api.fetchBuildInfo
      .mockReset()
      .mockResolvedValueOnce(staleBuild) // pre-dispatch baseline
      .mockResolvedValueOnce(staleBuild) // first poll
      .mockResolvedValueOnce(confirmedBuild) // second poll
    markPendingRebuild()
    expect(sessionStorage.getItem('pending-rebuild')).toBe('1')
    const initialRev = getPendingRebuildRevision()

    const first = queueWebsiteRebuild()
    expect(queueWebsiteRebuild()).toBe(first)
    expect(api.trigger).toHaveBeenCalledOnce()
    expect(getWebsiteRebuildState().status).toBe('pending')

    markPendingRebuild()
    expect(getPendingRebuildRevision()).toBe(initialRev + 1)
    // Only the pre-dispatch baseline fetch runs at t=0; polling waits until firstPollMs.
    expect(api.fetchBuildInfo).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(firstPollMs + secondPollMs)
    await first
    await vi.waitFor(() => expect(getWebsiteRebuildState().status).toBe('success'))
    expect(isPendingRebuild()).toBe(true)

    clearPendingRebuild()
    expect(sessionStorage.getItem('pending-rebuild')).toBeNull()
  })

  it('keeps both route-specific buttons disabled through navigation and hides stale success on newer edits', async () => {
    let finish!: () => void
    api.trigger.mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve({ status: 'success', dispatchedAt })
    }))
    markPendingRebuild()
    const render = (overview: boolean) => dom.render(
      <FloatingNoticeProvider>
        {overview
          ? <AdminOverviewPage />
          : <FloatingRebuildButton />}
      </FloatingNoticeProvider>,
    )

    await render(false)
    await act(async () => dom.container.querySelector('button')!.click())
    await render(true)
    const overviewBtn = [
      ...dom.container.querySelectorAll('button'),
    ].find(b => b.textContent === 'Queueing…')!
    expect(overviewBtn.disabled).toBe(true)
    await render(false)
    expect(dom.container.querySelector<HTMLButtonElement>('button')!.disabled).toBe(true)
    await act(async () => {
      finish()
      await vi.advanceTimersByTimeAsync(firstPollMs)
      await vi.waitFor(() => expect(dom.container.textContent).toContain('Website updated and confirmed live.'))
    })

    // Newer edit drops stale live confirmation notice on both Overview and FloatingRebuildButton.
    await act(async () => markPendingRebuild())
    await render(true)
    expect(dom.container.textContent).toContain('Saved changes are waiting to be published.')
    expect(dom.container.textContent).not.toContain('Website updated and confirmed live.')
    await render(false)
    expect(dom.container.textContent).not.toContain('Website updated and confirmed live.')
  })

  it('reaches unconfirmed on poll timeout or hung AbortSignal while preserving pending state', async () => {
    api.fetchBuildInfo.mockReset().mockResolvedValue(staleBuild)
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

    api.fetchBuildInfo.mockReset().mockResolvedValueOnce(staleBuild).mockResolvedValue(confirmedBuild)
    const retryReq = queueWebsiteRebuild()
    await vi.advanceTimersByTimeAsync(firstPollMs)
    await retryReq
    await vi.waitFor(() => expect(getWebsiteRebuildState().status).toBe('success'))
    expect(isPendingRebuild()).toBe(false)

    markPendingRebuild()
    await vi.advanceTimersByTimeAsync(4000)
    expect(getWebsiteRebuildState().status).toBe('idle')
    expect(isPendingRebuild()).toBe(true)
  })
})
