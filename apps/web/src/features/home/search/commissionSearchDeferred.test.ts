// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildPopularKeywordPoolFromEntries,
  ensureHomeSearchEntriesPromise,
  getCachedHomeSearchEntries,
  getHomeSearchIndexError,
  isHomeSearchEntriesUnverifiedFallback,
  loadHomeSearchEntriesSafe,
  parseHomeSearchEntries,
  resetHomeSearchEntriesCache,
  retryHomeSearchEntries,
  revalidateHomeSearchEntries,
  SearchIndexVersionMismatchError,
} from './commissionSearchDeferred'

const PUBLIC_ID_1 = '00000000-0000-4000-8000-000000000001'
const PUBLIC_ID_2 = '00000000-0000-4000-8000-000000000002'

describe('commissionSearchDeferred', () => {
  afterEach(() => {
    resetHomeSearchEntriesCache()
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
  })

  it('validates enriched search entry payloads and rejects leaked internal id or fileName', () => {
    const parsed = parseHomeSearchEntries([
      {
        publicId: PUBLIC_ID_1,
        domKey: `alpha::${PUBLIC_ID_1}`,
        sectionId: 'alpha',
        status: 'active',
        yearKey: '2025',
        searchText: 'alpha summer',
        searchSuggest: 'Keyword\tSummer',
      },
      {
        publicId: PUBLIC_ID_2,
        domKey: `beta::${PUBLIC_ID_2}`,
        sectionId: 'beta',
        status: 'archived',
        yearKey: null,
        searchText: 'beta undated',
      },
    ])

    expect(parsed).toEqual([
      {
        id: 0,
        publicId: PUBLIC_ID_1,
        domKey: `alpha::${PUBLIC_ID_1}`,
        sectionId: 'alpha',
        status: 'active',
        yearKey: '2025',
        searchText: 'alpha summer',
        searchSuggest: 'Keyword\tSummer',
      },
      {
        id: 1,
        publicId: PUBLIC_ID_2,
        domKey: `beta::${PUBLIC_ID_2}`,
        sectionId: 'beta',
        status: 'archived',
        yearKey: null,
        searchText: 'beta undated',
        searchSuggest: undefined,
      },
    ])

    expect(buildPopularKeywordPoolFromEntries(parsed)).toEqual(['Summer'])

    // Reject internal integer id leak
    expect(() => parseHomeSearchEntries([
      {
        id: 12,
        publicId: PUBLIC_ID_1,
        domKey: `alpha::${PUBLIC_ID_1}`,
        sectionId: 'alpha',
        status: 'active',
        yearKey: '2025',
        searchText: 'alpha',
      },
    ])).toThrow(TypeError)

    // Reject fileName leak
    expect(() => parseHomeSearchEntries([
      {
        publicId: PUBLIC_ID_1,
        domKey: `alpha::${PUBLIC_ID_1}`,
        sectionId: 'alpha',
        status: 'active',
        yearKey: '2025',
        fileName: 'secret.png',
        searchText: 'alpha',
      },
    ])).toThrow(TypeError)

    // Reject invalid status or yearKey or missing sectionId
    expect(() => parseHomeSearchEntries([
      {
        publicId: PUBLIC_ID_1,
        domKey: `alpha::${PUBLIC_ID_1}`,
        sectionId: '',
        status: 'active',
        yearKey: '2025',
        searchText: 'alpha',
      },
    ])).toThrow(TypeError)

    expect(() => parseHomeSearchEntries([
      {
        publicId: PUBLIC_ID_1,
        domKey: `alpha::${PUBLIC_ID_1}`,
        sectionId: 'alpha',
        status: 'hidden',
        yearKey: '2025',
        searchText: 'alpha',
      },
    ])).toThrow(TypeError)

    expect(() => parseHomeSearchEntries([
      {
        publicId: PUBLIC_ID_1,
        domKey: `alpha::${PUBLIC_ID_1}`,
        sectionId: 'alpha',
        status: 'active',
        yearKey: '25',
        searchText: 'alpha',
      },
    ])).toThrow(TypeError)
  })

  it('caches resolved search entries, deduplicates in-flight fetches, and recovers cleanly from 404 or offline failures', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-search-index-version="v1"></div>'

    let attempt = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      attempt += 1
      // Attempt 1: offline network error
      if (attempt === 1) {
        throw new TypeError('Failed to fetch')
      }
      // Attempt 2: stale v1 404 + version pointer 503 -> clean recoverable error
      if (attempt === 2 && url.endsWith('v1.json')) {
        return { ok: false, status: 404 }
      }
      if (attempt === 3 && url.endsWith('/home-search-version.json')) {
        return { ok: false, status: 503 }
      }
      // Subsequent retry: stale v1 404 -> fresh version v2 -> succeeds
      if (url.endsWith('v1.json')) {
        return { ok: false, status: 404 }
      }
      if (url.endsWith('/home-search-version.json')) {
        return {
          ok: true,
          json: async () => ({ v: 'v2' }),
        }
      }
      return {
        ok: true,
        json: async () => [
          {
            publicId: PUBLIC_ID_1,
            domKey: `alpha::${PUBLIC_ID_1}`,
            sectionId: 'alpha',
            status: 'active',
            yearKey: '2025',
            searchText: 'Alpha',
          },
        ],
      }
    }))

    // Offline failure returns clean recoverable error (never throws unhandled).
    const offlineResult = await loadHomeSearchEntriesSafe()
    expect(offlineResult.status).toBe('error')
    if (offlineResult.status === 'error') {
      expect(offlineResult.retryable).toBe(true)
      expect(offlineResult.error.message).toBe('Failed to fetch')
    }
    expect(getHomeSearchIndexError()?.message).toBe('Failed to fetch')
    expect(getCachedHomeSearchEntries()).toBeNull()

    // Failed 404 version recovery also returns clean recoverable error.
    const failed404Result = await retryHomeSearchEntries()
    expect(failed404Result.status).toBe('error')
    expect(getHomeSearchIndexError()?.message).toBe('Failed to load search index: 404')

    // Explicit retry after recovery succeeds and caches cleanly.
    const [a, b] = await Promise.all([
      ensureHomeSearchEntriesPromise(),
      ensureHomeSearchEntriesPromise(),
    ])
    expect(a).toHaveLength(1)
    expect(b).toBe(a)
    expect(getCachedHomeSearchEntries()).toBe(a)
    expect(getHomeSearchIndexError()).toBeNull()

    const cachedResult = await loadHomeSearchEntriesSafe()
    expect(cachedResult).toEqual({ status: 'ready', entries: a, isUnverifiedFallback: true })
  })

  it('rejects 404 fallback entries whose publicId set does not match the active catalog instead of mixing releases', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-search-index-version="v1"></div>'
    const expectedCatalogPublicIds = new Set([PUBLIC_ID_1])

    let useMatchingPayload = false
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('v1.json')) {
        return { ok: false, status: 404 }
      }
      if (url.endsWith('/home-search-version.json')) {
        return {
          ok: true,
          json: async () => ({ v: 'v2' }),
        }
      }
      return {
        ok: true,
        json: async () => useMatchingPayload
          ? [
              {
                publicId: PUBLIC_ID_1,
                domKey: `alpha::${PUBLIC_ID_1}`,
                sectionId: 'alpha',
                status: 'active',
                yearKey: '2025',
                searchText: 'Alpha',
              },
            ]
          : [
              {
                publicId: PUBLIC_ID_1,
                domKey: `alpha::${PUBLIC_ID_1}`,
                sectionId: 'alpha',
                status: 'active',
                yearKey: '2025',
                searchText: 'Alpha',
              },
              {
                publicId: PUBLIC_ID_2,
                domKey: `beta::${PUBLIC_ID_2}`,
                sectionId: 'beta',
                status: 'archived',
                yearKey: '2024',
                searchText: 'Beta from newer deploy',
              },
            ],
      }
    }))

    // Mismatched v2 entries must fail with a recoverable version-mismatch error and NOT be cached.
    const mismatchResult = await loadHomeSearchEntriesSafe({
      expectedPublicIds: expectedCatalogPublicIds,
    })
    expect(mismatchResult.status).toBe('error')
    if (mismatchResult.status === 'error') {
      expect(mismatchResult.kind).toBe('version-mismatch')
      expect(mismatchResult.retryable).toBe(true)
    }
    expect(getCachedHomeSearchEntries()).toBeNull()
    expect(getHomeSearchIndexError()?.name).toBe('SearchIndexVersionMismatchError')

    // Retrying once matching entries are available succeeds cleanly.
    useMatchingPayload = true
    const recoveredResult = await retryHomeSearchEntries({
      expectedPublicIds: expectedCatalogPublicIds,
    })
    expect(recoveredResult.status).toBe('ready')
    if (recoveredResult.status === 'ready') {
      expect(recoveredResult.entries).toHaveLength(1)
      expect(recoveredResult.entries[0].publicId).toBe(PUBLIC_ID_1)
    }
    expect(getCachedHomeSearchEntries()).toHaveLength(1)
    expect(isHomeSearchEntriesUnverifiedFallback()).toBe(false)
  })

  it('tracks unverified 404 fallback entries loaded before catalog hydration and clears cache on mismatch revalidation', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-search-index-version="v1"></div>'

    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('v1.json')) {
        return { ok: false, status: 404 }
      }
      if (url.endsWith('/home-search-version.json')) {
        return {
          ok: true,
          json: async () => ({ v: 'v2' }),
        }
      }
      return {
        ok: true,
        json: async () => [
          {
            publicId: PUBLIC_ID_1,
            domKey: `alpha::${PUBLIC_ID_1}`,
            sectionId: 'alpha',
            status: 'active',
            yearKey: '2025',
            searchText: 'Alpha',
          },
          {
            publicId: PUBLIC_ID_2,
            domKey: `beta::${PUBLIC_ID_2}`,
            sectionId: 'beta',
            status: 'archived',
            yearKey: '2024',
            searchText: 'Beta from newer deploy',
          },
        ],
      }
    }))

    // Loaded via 404 fallback while catalog is still hydrating (expectedPublicIds unavailable).
    const initialResult = await loadHomeSearchEntriesSafe({ expectedPublicIds: null })
    expect(initialResult.status).toBe('ready')
    if (initialResult.status === 'ready') {
      expect(initialResult.isUnverifiedFallback).toBe(true)
      expect(initialResult.entries).toHaveLength(2)
    }
    expect(isHomeSearchEntriesUnverifiedFallback()).toBe(true)

    // Matching catalog revalidation promotes cache to verified without clearing it.
    expect(revalidateHomeSearchEntries(new Set([PUBLIC_ID_1, PUBLIC_ID_2]))).toEqual({ ok: true })
    expect(isHomeSearchEntriesUnverifiedFallback()).toBe(false)
    expect(getCachedHomeSearchEntries()).toHaveLength(2)

    // Mismatched catalog revalidation clears both cache and fallback flag and surfaces mismatch error.
    const mismatch = revalidateHomeSearchEntries(new Set([PUBLIC_ID_1]))
    expect(mismatch.ok).toBe(false)
    if (!mismatch.ok) {
      expect(mismatch.error).toBeInstanceOf(SearchIndexVersionMismatchError)
    }
    expect(getCachedHomeSearchEntries()).toBeNull()
    expect(isHomeSearchEntriesUnverifiedFallback()).toBe(false)
    expect(getHomeSearchIndexError()).toBeInstanceOf(SearchIndexVersionMismatchError)
  })

  it('clears a non-empty incompatible cache on retryHomeSearchEntries and re-fetches cleanly', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-search-index-version="v1"></div>'

    let fetchCount = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('v1.json')) {
        return { ok: false, status: 404 }
      }
      if (url.endsWith('/home-search-version.json')) {
        return {
          ok: true,
          json: async () => ({
            v: fetchCount === 0
              ? 'v2-skewed'
              : 'v2-aligned',
          }),
        }
      }
      fetchCount += 1
      return {
        ok: true,
        json: async () => fetchCount === 1
          ? [
              {
                publicId: PUBLIC_ID_1,
                domKey: `alpha::${PUBLIC_ID_1}`,
                sectionId: 'alpha',
                status: 'active',
                yearKey: '2025',
                searchText: 'Alpha',
              },
              {
                publicId: PUBLIC_ID_2,
                domKey: `beta::${PUBLIC_ID_2}`,
                sectionId: 'beta',
                status: 'archived',
                yearKey: '2024',
                searchText: 'Beta skewed',
              },
            ]
          : [
              {
                publicId: PUBLIC_ID_1,
                domKey: `alpha::${PUBLIC_ID_1}`,
                sectionId: 'alpha',
                status: 'active',
                yearKey: '2025',
                searchText: 'Alpha',
              },
            ],
      }
    }))

    // Populate a non-empty unverified fallback cache first.
    const first = await loadHomeSearchEntriesSafe()
    expect(first.status).toBe('ready')
    expect(getCachedHomeSearchEntries()).toHaveLength(2)

    // Calling retryHomeSearchEntries MUST clear the non-empty cache and re-fetch from network.
    const retried = await retryHomeSearchEntries({
      expectedPublicIds: new Set([PUBLIC_ID_1]),
    })
    expect(fetchCount).toBe(2)
    expect(retried.status).toBe('ready')
    if (retried.status === 'ready') {
      expect(retried.isUnverifiedFallback).toBe(false)
      expect(retried.entries).toHaveLength(1)
      expect(retried.entries[0].publicId).toBe(PUBLIC_ID_1)
    }
    expect(getCachedHomeSearchEntries()).toHaveLength(1)

    // Even when a cached entry exists, calling ensureHomeSearchEntriesPromise with a mismatched
    // expectedPublicIds set clears both cache and in-flight promise immediately.
    await expect(
      ensureHomeSearchEntriesPromise({
        expectedPublicIds: new Set([PUBLIC_ID_2]),
      }),
    ).rejects.toBeInstanceOf(SearchIndexVersionMismatchError)
    expect(getCachedHomeSearchEntries()).toBeNull()
  })

  it('prevents a slow stale pre-retry request from overwriting a newer retry cache on late resolve or reject (R3 P2-2)', async () => {
    document.body.innerHTML = '<div id="--------Commissions--------" data-search-index-version="v1"></div>'

    const makeEntries = (count: number) => Array.from({ length: count }, (_, index) => {
      const suffix = String(index + 1).padStart(12, '0')
      const publicId = `00000000-0000-4000-8000-${suffix}`
      return {
        publicId,
        domKey: `alpha::${publicId}`,
        sectionId: 'alpha',
        status: 'active' as const,
        yearKey: '2025',
        searchText: `alpha item ${index + 1}`,
      }
    })

    const stale146Payload = makeEntries(146)
    const fresh147Payload = makeEntries(147)

    let resolveSlowFirstFetch: ((value: unknown) => void) | undefined
    let rejectSlowSecondFetch: ((reason?: unknown) => void) | undefined
    let callIndex = 0

    vi.stubGlobal('fetch', vi.fn(() => {
      callIndex += 1
      if (callIndex === 1) {
        return new Promise((resolve) => {
          resolveSlowFirstFetch = resolve
        })
      }
      if (callIndex === 2) {
        return Promise.resolve({
          ok: true,
          json: async () => fresh147Payload,
        })
      }
      if (callIndex === 3) {
        return new Promise((_resolve, reject) => {
          rejectSlowSecondFetch = reject
        })
      }
      return Promise.resolve({
        ok: true,
        json: async () => fresh147Payload,
      })
    }))

    // 1. Start slow 146-entry request.
    const slowFirstPromise = loadHomeSearchEntriesSafe()

    // 2. Retry fires before the slow request settles and resolves with 147 entries.
    const retryResult = await retryHomeSearchEntries()
    expect(retryResult.status).toBe('ready')
    if (retryResult.status === 'ready') {
      expect(retryResult.entries).toHaveLength(147)
    }
    expect(getCachedHomeSearchEntries()).toHaveLength(147)

    // 3. Slow stale 146-entry request finally resolves late -> MUST NOT overwrite the 147-entry cache.
    resolveSlowFirstFetch?.({
      ok: true,
      json: async () => stale146Payload,
    })
    await slowFirstPromise
    expect(getCachedHomeSearchEntries()).toHaveLength(147)
    expect(getHomeSearchIndexError()).toBeNull()

    // 4. Also verify a stale pre-retry rejection settling late does not clobber cache or error state.
    resetHomeSearchEntriesCache()
    const slowRejectPromise = loadHomeSearchEntriesSafe()
    const secondRetryResult = await retryHomeSearchEntries()
    expect(secondRetryResult.status).toBe('ready')
    expect(getCachedHomeSearchEntries()).toHaveLength(147)

    rejectSlowSecondFetch?.(new TypeError('Stale offline error'))
    await slowRejectPromise
    expect(getCachedHomeSearchEntries()).toHaveLength(147)
    expect(getHomeSearchIndexError()).toBeNull()
  })
})
