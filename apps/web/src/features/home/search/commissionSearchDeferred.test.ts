// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildPopularKeywordPoolFromEntries,
  ensureHomeSearchEntriesPromise,
  getCachedHomeSearchEntries,
  getHomeSearchIndexError,
  loadHomeSearchEntriesSafe,
  parseHomeSearchEntries,
  resetHomeSearchEntriesCache,
  retryHomeSearchEntries,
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
    expect(cachedResult).toEqual({ status: 'ready', entries: a })
  })
})
