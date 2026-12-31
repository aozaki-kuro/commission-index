import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  addCharacterAction,
  addCommissionAction,
  renameCharacter,
  replaceCommissionSourceImageAction,
  saveCharacterNamesBatch,
  saveHomeFeaturedKeywordsAction,
  saveHomeOpeningPlate,
  saveKeywordAliasesBatchAction,
  updateCommissionAction,
} from './adminActions'
import {
  clearAdminPreloadsForTest,
  fetchAdminInterest,
  fetchAdminJsonWithRetry,
  fetchAdminOverviewPayload,
  getAdminApiUrl,
  preloadAdminAnalytics,
  preloadAdminJson,
  triggerRebuildDeploy,
} from './adminApi'
import { getCommissionSourceImageUrl } from './sourceImagePreview'

function successResponse() {
  return new Response(JSON.stringify({ status: 'success', message: 'Saved.' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('commission admin actions and API boundary', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('posts date and creator metadata without fileName', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => successResponse())
    vi.stubGlobal('fetch', fetchMock)
    const formData = new FormData()
    formData.set('characterId', '3')
    formData.set('commissionDate', '2025-03-02')
    formData.set('creatorName', 'Artist')
    formData.set('workGroupId', 'new')
    formData.set('partNumber', '1')
    formData.set('fileName', '20250302_Artist')
    formData.set('sourceImage', new File(['image'], 'image.png', { type: 'image/png' }))

    expect((await addCommissionAction({ status: 'idle' }, formData)).status).toBe('success')
    expect(fetchMock).toHaveBeenCalledOnce()
    const body = fetchMock.mock.calls[0]![1]!.body as FormData
    expect(body.get('commissionDate')).toBe('2025-03-02')
    expect(body.get('creatorName')).toBe('Artist')
    expect(body.get('workGroupId')).toBe('new')
    expect(body.get('partNumber')).toBe('1')
    expect(body.has('fileName')).toBe(false)
  })

  it('patches nullable creator without renaming and replaces source image using only id and file', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => successResponse())
    vi.stubGlobal('fetch', fetchMock)

    const patchForm = new FormData()
    patchForm.set('id', '15')
    patchForm.set('characterId', '3')
    patchForm.set('commissionDate', '2025-03-02')
    patchForm.set('creatorName', '  ')
    patchForm.set('workGroupId', 'new')
    patchForm.set('partNumber', '2')
    expect((await updateCommissionAction({ status: 'idle' }, patchForm)).status).toBe('success')
    const patchBody = JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))
    expect(patchBody).toMatchObject({
      characterId: 3,
      commissionDate: '2025-03-02',
      creatorName: null,
      workGroupId: 'new',
      partNumber: 2,
    })
    expect(patchBody).not.toHaveProperty('fileName')

    const replaceForm = new FormData()
    replaceForm.set('id', '15')
    replaceForm.set('commissionFileName', '20250302_Artist')
    replaceForm.set('sourceImage', new File(['image'], 'image.png', { type: 'image/png' }))
    expect((await replaceCommissionSourceImageAction(replaceForm)).status).toBe('success')
    const replaceBody = fetchMock.mock.calls[1]![1]!.body as FormData
    expect(replaceBody.get('id')).toBe('15')
    expect(replaceBody.get('sourceImage')).toBeInstanceOf(File)
    expect(replaceBody.has('commissionFileName')).toBe(false)
  })

  it.each([addCharacterAction, saveKeywordAliasesBatchAction, saveHomeFeaturedKeywordsAction])(
    'keeps network failures inside the single-attempt form error boundary',
    async (action) => {
      const fetchMock = vi.fn().mockRejectedValue(new Error('Connection interrupted'))
      vi.stubGlobal('fetch', fetchMock)
      const formData = new FormData()
      formData.set('keywordsJson', JSON.stringify(['Summer']))
      await expect(action({ status: 'idle' }, formData)).resolves.toEqual({ status: 'error', message: 'Connection interrupted' })
      expect(fetchMock).toHaveBeenCalledOnce()
    },
  )

  it('triggers rebuild deploy and surfaces JSON or HTTP error statuses', async () => {
    const payload = { status: 'success', message: 'Queued', dispatchedAt: '2026-10-09T10:00:00.000Z' }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload))))
    await expect(triggerRebuildDeploy()).resolves.toEqual(payload)

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: 'Workflow dispatch refused' }), { status: 502 })))
    await expect(triggerRebuildDeploy()).rejects.toThrow('Workflow dispatch refused')

    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Bad gateway</html>', { status: 502 })))
    await expect(triggerRebuildDeploy()).rejects.toThrow('Rebuild request failed (HTTP 502).')
  })

  it('consumes preloaded admin JSON once, lets explicit reloads bypass, and caches analytics unless retrying', async () => {
    vi.useFakeTimers()
    clearAdminPreloadsForTest()
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input)
      if (url.endsWith('/api/admin/interest')) {
        return new Response(JSON.stringify({
          since: '2026-10-31',
          counts: { a: 1 },
        }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    preloadAdminJson('/api/admin/suggestion')
    await expect(fetchAdminJsonWithRetry('/api/admin/suggestion', { preferPreloaded: true })).resolves.toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await expect(fetchAdminJsonWithRetry('/api/admin/suggestion', { preferPreloaded: false })).resolves.toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // Non-429 4xx responses fail fast without retrying 4x.
    fetchMock.mockResolvedValueOnce(new Response('Forbidden', { status: 403 }))
    await expect(fetchAdminJsonWithRetry('/api/admin/forbidden')).rejects.toThrow('Failed to load /api/admin/forbidden: 403')
    expect(fetchMock).toHaveBeenCalledTimes(3)

    preloadAdminAnalytics('/api/admin/interest')
    await expect(fetchAdminInterest({ preferPreloaded: true })).resolves.toEqual({
      since: '2026-10-31',
      counts: { a: 1 },
    })
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(fetchMock.mock.calls[3]![1]).not.toHaveProperty('cache')

    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'upstream error' }), { status: 502 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        since: '2026-10-31',
        counts: { a: 2 },
      }), { status: 200 }))
    const retryRequest = fetchAdminInterest({ bypassCache: true })
    await vi.advanceTimersByTimeAsync(250)
    await expect(retryRequest).resolves.toEqual({
      since: '2026-10-31',
      counts: { a: 2 },
    })
    expect(fetchMock).toHaveBeenCalledTimes(6)
    expect(fetchMock.mock.calls[4]![1]).toMatchObject({ cache: 'no-store' })
    expect(fetchMock.mock.calls[5]![1]).toMatchObject({ cache: 'no-store' })
  })

  it('waits for bootstrap to settle via onPartial before rejecting when another overview feed fails first', async () => {
    vi.useFakeTimers()
    clearAdminPreloadsForTest()
    let resolveBootstrap!: (response: Response) => void
    const bootstrapPayload = {
      characters: [],
      commissionSearchRows: [],
      creatorAliases: [],
    }
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input)
      if (url.endsWith('/api/admin/health')) {
        return new Response('Bad gateway', { status: 502 })
      }
      if (url.endsWith('/api/admin/bootstrap')) {
        return new Promise<Response>((resolve) => {
          resolveBootstrap = resolve
        })
      }
      return new Response(JSON.stringify({}), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const onPartial = vi.fn()
    const onBootstrapError = vi.fn()
    let rejected: unknown = null
    const overviewPromise = fetchAdminOverviewPayload({
      onBootstrapError,
      onPartial,
    }).catch((error) => {
      rejected = error
    })

    // Exhaust health retries while bootstrap is still pending: overview must wait for bootstrap before rejecting.
    await vi.advanceTimersByTimeAsync(3000)
    expect(rejected).toBeNull()
    expect(onBootstrapError).not.toHaveBeenCalled()

    resolveBootstrap(new Response(JSON.stringify(bootstrapPayload), { status: 200 }))
    await overviewPromise
    expect(onPartial).toHaveBeenCalledWith({ bootstrap: bootstrapPayload })
    expect(onBootstrapError).not.toHaveBeenCalled()
    expect(rejected).toBeInstanceOf(Error)
  })

  it('builds source image preview URLs prioritizing tab replacement version over sha256 hash', () => {
    const base = getAdminApiUrl('/api/admin/commissions/42/source-image')
    expect(getCommissionSourceImageUrl(42, 0, null)).toBe(base)
    expect(getCommissionSourceImageUrl(42, 0, 'abc123')).toBe(`${base}?v=abc123`)
    expect(getCommissionSourceImageUrl(42, 999, 'abc123')).toBe(`${base}?v=999`)
  })

  it('saves and resets home opening plate pool via PUT /api/admin/home-opening-plate', async () => {
    const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonRes({
        status: 'success',
        message: 'Home opening plate saved.',
        commissionId: 12,
        commissionIds: [12, 7],
        updatedAt: '2026-10-01T00:00:00.000Z',
        homeOpeningPlate: {
          commissionId: 12,
          commissionIds: [12, 7],
          updatedAt: '2026-10-01T00:00:00.000Z',
        },
      }))
      .mockResolvedValueOnce(jsonRes({
        status: 'updated',
        commissionId: 12,
        commissionIds: [12],
        updatedAt: '2026-10-02T00:00:00.000Z',
      }))
      .mockResolvedValueOnce(jsonRes({
        status: 'success',
        message: 'Home opening plate reset to automatic.',
        homeOpeningPlate: { commissionId: null, commissionIds: [], updatedAt: null },
      }))
      .mockResolvedValueOnce(jsonRes({
        status: 'error',
        error: 'Conflict.',
        homeOpeningPlate: {
          commissionId: 5,
          commissionIds: [5, 8],
          updatedAt: '2026-10-03T00:00:00.000Z',
        },
      }, 409))
      .mockResolvedValueOnce(jsonRes({ status: 'error', message: 'Hidden commissions cannot be set as the opening plate.' }, 400))
      .mockRejectedValueOnce(new Error('Network down'))
    vi.stubGlobal('fetch', fetchMock)

    const cases = [
      {
        args: [
          [12, 7],
          {
            expectedCommissionIds: [12],
          },
        ] as const,
        body: {
          commissionIds: [12, 7],
          expectedCommissionIds: [12],
        },
        expected: {
          status: 'success',
          message: 'Home opening plate saved.',
          homeOpeningPlate: {
            commissionId: 12,
            commissionIds: [12, 7],
            updatedAt: '2026-10-01T00:00:00.000Z',
          },
        },
      },
      {
        args: [
          [12],
        ] as const,
        body: {
          commissionIds: [12],
        },
        expected: {
          status: 'success',
          message: 'Home opening plate saved.',
          homeOpeningPlate: {
            commissionId: 12,
            commissionIds: [12],
            updatedAt: '2026-10-02T00:00:00.000Z',
          },
        },
      },
      {
        args: [[]] as const,
        body: { commissionIds: [] },
        expected: {
          status: 'success',
          message: 'Home opening plate reset to automatic.',
          homeOpeningPlate: { commissionId: null, commissionIds: [], updatedAt: null },
        },
      },
      {
        args: [
          [12, 7],
          {
            expectedCommissionIds: [12],
          },
        ] as const,
        body: {
          commissionIds: [12, 7],
          expectedCommissionIds: [12],
        },
        expected: {
          status: 'error',
          conflict: true,
          message: 'Conflict.',
          homeOpeningPlate: {
            commissionId: 5,
            commissionIds: [5, 8],
            updatedAt: '2026-10-03T00:00:00.000Z',
          },
        },
      },
      {
        args: [
          [99],
        ] as const,
        body: {
          commissionIds: [99],
        },
        expected: { status: 'error', message: 'Hidden commissions cannot be set as the opening plate.' },
      },
      {
        args: [
          [12],
        ] as const,
        body: {
          commissionIds: [12],
        },
        expected: { status: 'error', message: 'Network down' },
      },
    ]

    for (const [index, entry] of cases.entries()) {
      await expect(saveHomeOpeningPlate(entry.args[0], entry.args[1])).resolves.toEqual(entry.expected)
      expect(fetchMock.mock.calls[index]![1]).toMatchObject({
        method: 'PUT',
        body: JSON.stringify(entry.body),
      })
    }
  })

  it('forwards optional character localized names on create, partial updates on patch, and batch character names', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => successResponse())
    vi.stubGlobal('fetch', fetchMock)

    const createForm = new FormData()
    createForm.set('name', 'Hanabasami Kyo')
    createForm.set('status', 'active')
    createForm.set('nameJa', '  花鋏キョウ  ')
    createForm.set('nameZhTw', '   ')
    await expect(addCharacterAction({ status: 'idle' }, createForm)).resolves.toEqual({ status: 'success', message: 'Saved.' })
    expect(fetchMock.mock.calls[0]![0]).toBe(getAdminApiUrl('/api/admin/characters'))
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({
        name: 'Hanabasami Kyo',
        status: 'active',
        nameJa: '花鋏キョウ',
      }),
    })

    await expect(renameCharacter({ id: 7, name: 'Kyo', nameJa: '花鋏キョウ' })).resolves.toEqual({ status: 'success', message: 'Saved.' })
    expect(fetchMock.mock.calls[1]![0]).toBe(getAdminApiUrl('/api/admin/characters/7'))
    expect(fetchMock.mock.calls[1]![1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({
        name: 'Kyo',
        nameJa: '花鋏キョウ',
      }),
    })

    const batchRows = [
      {
        id: 7,
        nameJa: '花鋏キョウ',
      },
    ]
    await expect(saveCharacterNamesBatch(batchRows)).resolves.toEqual({ status: 'success', message: 'Saved.' })
    expect(fetchMock.mock.calls[2]![0]).toBe(getAdminApiUrl('/api/admin/characters/names'))
    expect(fetchMock.mock.calls[2]![1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ rows: batchRows }),
    })

    fetchMock.mockRejectedValueOnce(new Error('Offline'))
    await expect(saveCharacterNamesBatch(batchRows)).resolves.toEqual({ status: 'error', message: 'Offline' })
  })
})
