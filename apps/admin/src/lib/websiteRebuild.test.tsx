// @vitest-environment jsdom
import type { BuildInfo } from '@commission-index/domain'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FloatingNoticeProvider } from '../components/FloatingNotice'
import { FloatingRebuildButton } from '../components/FloatingRebuildButton'
import { AdminOverviewPage } from '../pages/AdminOverviewPage'
import { btn, createDeferred, createDomHarness } from '../test/domHarness'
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
  return { ...actual, fetchLiveBuildInfo: api.fetchBuildInfo, getLiveBuildInfo: api.getLiveBuildInfo }
})

const dispatchedAt = '2026-10-09T10:00:00.000Z'
function makeInfo(dataRevision: string, dataExportedAt: string, builtAt = '2026-10-09T10:01:00.000Z'): BuildInfo {
  return {
    dataRevision,
    dataExportedAt,
    codeSha: null,
    builtAt,
  }
}
const staleBuild = makeInfo('old', '2026-10-09T09:59:00.000Z')
const confirmedBuild = makeInfo('new', '2026-10-09T10:00:01.000Z')
const recentPreDispatchBuild = makeInfo('pre-dispatch-recent', '2026-10-09T09:59:50.000Z', '2026-10-09T09:59:55.000Z')
const skewedNewBuild = makeInfo('post-dispatch-skewed', '2026-10-09T09:59:52.000Z', '2026-10-09T10:02:00.000Z')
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
    const validInfo = makeInfo('a'.repeat(64), '2026-10-09T10:00:05.000Z', '2026-10-09T10:03:00.000Z')

    for (const [info, at, baseline, expected] of [
      [
        { ...validInfo, dataExportedAt: dispatchedAt },
        dispatchedAt,
        undefined,
        true,
      ],
      [
        { ...validInfo, dataExportedAt: '2026-10-09T09:59:59.999Z' },
        dispatchedAt,
        undefined,
        false,
      ],
      [
        recentPreDispatchBuild,
        dispatchedAt,
        null,
        false,
      ],
      [
        { ...validInfo, dataExportedAt: '2026-10-09T09:59:30.000Z' },
        dispatchedAt,
        staleBuild,
        true,
      ],
      [
        { ...validInfo, dataExportedAt: '2026-10-09T09:59:29.999Z' },
        dispatchedAt,
        staleBuild,
        false,
      ],
      [
        { ...validInfo, dataExportedAt: 'not-a-date' },
        dispatchedAt,
        undefined,
        false,
      ],
      [
        validInfo,
        'not-a-date',
        undefined,
        false,
      ],
      [
        recentPreDispatchBuild,
        dispatchedAt,
        recentPreDispatchBuild,
        false,
      ],
      [
        { ...recentPreDispatchBuild, builtAt: '2026-10-09T10:00:10.000Z' },
        dispatchedAt,
        recentPreDispatchBuild,
        false,
      ],
      [
        skewedNewBuild,
        dispatchedAt,
        recentPreDispatchBuild,
        true,
      ],
      [
        { ...recentPreDispatchBuild, dataExportedAt: '2026-10-09T09:59:51.000Z' },
        dispatchedAt,
        recentPreDispatchBuild,
        true,
      ],
    ] as const) {
      expect(isBuildConfirmed(info, at, baseline)).toBe(expected)
    }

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

  it.each([
    {
      name: 'excludes pre-dispatch snapshot within 30s skew while confirming a new skewed build',
      cached: null,
      baseline: () => Promise.resolve(recentPreDispatchBuild),
      poll2: skewedNewBuild,
    },
    {
      name: 'falls back to cached build info when pre-dispatch fetch fails',
      cached: recentPreDispatchBuild,
      baseline: () => Promise.reject(new Error('Network blip')),
      poll2: skewedNewBuild,
    },
    {
      name: 'requires exportedAt >= dispatchedAt when pre-dispatch baseline fails and cache is empty',
      cached: null,
      baseline: () => Promise.reject(new Error('Baseline unavailable')),
      poll2: confirmedBuild,
    },
  ])('$name', async ({ cached, baseline, poll2 }) => {
    api.getLiveBuildInfo.mockReturnValue(cached)
    api.fetchBuildInfo.mockReset()
      .mockImplementationOnce(baseline)
      .mockResolvedValueOnce(recentPreDispatchBuild)
      .mockResolvedValueOnce(poll2)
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

  it('aborts slow pre-dispatch baseline reads before first poll without delaying dispatch', async () => {
    api.getLiveBuildInfo.mockReturnValue(recentPreDispatchBuild)
    let baselineAborted = false
    api.fetchBuildInfo.mockReset()
      .mockImplementationOnce((signal?: AbortSignal) => new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          baselineAborted = true
          reject(new Error('aborted'))
        })
      }))
      .mockResolvedValueOnce(recentPreDispatchBuild)
      .mockResolvedValueOnce(skewedNewBuild)
    markPendingRebuild()

    const rebuild = queueWebsiteRebuild()
    expect(api.trigger).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(firstPollMs)
    expect(baselineAborted).toBe(true)
    expect(getWebsiteRebuildState().status).toBe('pending')

    await vi.advanceTimersByTimeAsync(secondPollMs)
    await rebuild
    await vi.waitFor(() => expect(getWebsiteRebuildState().status).toBe('success'))
  })

  it('dedupes single-flight queues, persists pending revisions, and keeps newer edits pending', async () => {
    api.fetchBuildInfo.mockReset().mockResolvedValueOnce(staleBuild).mockResolvedValueOnce(staleBuild).mockResolvedValueOnce(confirmedBuild)
    markPendingRebuild()
    expect(sessionStorage.getItem('pending-rebuild')).toBe('1')
    const initialRev = getPendingRebuildRevision()

    const first = queueWebsiteRebuild()
    expect(queueWebsiteRebuild()).toBe(first)
    expect(api.trigger).toHaveBeenCalledOnce()

    markPendingRebuild()
    expect(getPendingRebuildRevision()).toBe(initialRev + 1)
    expect(api.fetchBuildInfo).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(firstPollMs + secondPollMs)
    await first
    await vi.waitFor(() => expect(getWebsiteRebuildState().status).toBe('success'))
    expect(isPendingRebuild()).toBe(true)

    clearPendingRebuild()
    expect(sessionStorage.getItem('pending-rebuild')).toBeNull()
  })

  it('keeps route-specific buttons disabled through navigation and drops stale success on newer edits', async () => {
    const triggerDeferred = createDeferred<{ status: 'success', dispatchedAt: string }>()
    api.trigger.mockImplementationOnce(() => triggerDeferred.promise)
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
    expect(btn(dom.container, 'Queueing…').disabled).toBe(true)
    await render(false)
    expect(dom.container.querySelector<HTMLButtonElement>('button')!.disabled).toBe(true)

    await act(async () => {
      triggerDeferred.resolve({ status: 'success', dispatchedAt })
      await vi.advanceTimersByTimeAsync(firstPollMs)
      await vi.waitFor(() => expect(dom.container.textContent).toContain('Website updated and confirmed live.'))
    })

    await act(async () => markPendingRebuild())
    await render(true)
    expect(dom.container.textContent).toContain('Saved changes are waiting to be published.')
    expect(dom.container.textContent).not.toContain('Website updated and confirmed live.')
    await render(false)
    expect(dom.container.textContent).not.toContain('Website updated and confirmed live.')
  })

  it('reaches unconfirmed on timeout/hung AbortSignal, retains pending on dispatch error, and expires success', async () => {
    api.fetchBuildInfo.mockReset().mockResolvedValue(staleBuild)
    markPendingRebuild()
    const timeoutReq = queueWebsiteRebuild()
    await vi.advanceTimersByTimeAsync(websiteRebuildPollTimeoutMs)
    await timeoutReq
    expect(getWebsiteRebuildState().status).toBe('unconfirmed')
    expect(isPendingRebuild()).toBe(true)

    dismissWebsiteRebuildNotice()
    api.fetchBuildInfo.mockImplementation((signal?: AbortSignal) => new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new Error('timed out')))
    }))
    const hungReq = queueWebsiteRebuild()
    await vi.advanceTimersByTimeAsync(websiteRebuildPollTimeoutMs + 60_000)
    await hungReq
    expect(getWebsiteRebuildState().message).toContain('Last check failed: timed out')
    expect(isPendingRebuild()).toBe(true)

    dismissWebsiteRebuildNotice()
    api.trigger.mockRejectedValueOnce(new Error('Offline'))
    await queueWebsiteRebuild()
    expect(getWebsiteRebuildState()).toEqual({ status: 'error', message: 'Offline' })
    expect(isPendingRebuild()).toBe(true)

    api.fetchBuildInfo.mockReset().mockResolvedValueOnce(staleBuild).mockResolvedValue(confirmedBuild)
    const retryReq = queueWebsiteRebuild()
    await vi.advanceTimersByTimeAsync(firstPollMs)
    await retryReq
    expect(getWebsiteRebuildState().status).toBe('success')
    expect(isPendingRebuild()).toBe(false)

    markPendingRebuild()
    await vi.advanceTimersByTimeAsync(4000)
    expect(getWebsiteRebuildState().status).toBe('idle')
    expect(isPendingRebuild()).toBe(true)
  })
})
