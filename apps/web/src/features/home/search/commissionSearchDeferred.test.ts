// @vitest-environment jsdom
import { createDeferred } from '@features/home/testUtils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ensureHomeSearchEntriesPromise,
  getCachedHomeSearchCharacters,
  getCachedHomeSearchEntries,
  getHomeSearchIndexError,
  isHomeSearchEntriesUnverifiedFallback,
  loadHomeSearchEntriesSafe,
  parseHomeSearchEntries,
  parseHomeSearchIndexPayload,
  resetHomeSearchEntriesCache,
  retryHomeSearchEntries,
  revalidateHomeSearchEntries,
  SearchIndexVersionMismatchError,
} from './commissionSearchDeferred'

const PUBLIC_ID_1 = '00000000-0000-4000-8000-000000000001'
const PUBLIC_ID_2 = '00000000-0000-4000-8000-000000000002'

const entry1 = {
  publicId: PUBLIC_ID_1,
  sectionId: 'alpha',
  status: 'active' as const,
  yearKey: '2025',
  searchText: 'alpha summer',
  searchSuggest: 'Keyword\tSummer',
}
const entry2 = {
  publicId: PUBLIC_ID_2,
  sectionId: 'beta',
  status: 'archived' as const,
  yearKey: null,
  searchText: 'beta undated',
}

function mountSearchRoot(version = 'v1') {
  document.body.innerHTML = `<div id="--------Commissions--------" data-search-index-version="${version}"></div>`
}

function stub404FallbackFetch(getEntries: () => unknown, getVersion = () => 'v2') {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('home-search-entries-v2.v1.json'))
      return { ok: false, status: 404 }
    if (url.endsWith('/home-search-version-v2.json')) {
      return {
        ok: true,
        json: async () => ({
          v: getVersion(),
        }),
      }
    }
    return {
      ok: true,
      json: async () => getEntries(),
    }
  }))
}

describe('commissionSearchDeferred', () => {
  afterEach(() => {
    resetHomeSearchEntriesCache()
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
  })

  it('parses valid public search entries without domKey and parses v2 { entries, characters } payload', () => {
    expect(parseHomeSearchEntries([entry1, entry2])).toEqual([
      { id: 0, ...entry1 },
      { id: 1, ...entry2, searchSuggest: undefined },
    ])

    const v2Payload = {
      entries: [
        { ...entry1, characterId: 1 },
      ],
      characters: [
        {
          id: 1,
          sectionId: 'alpha',
          name: 'Alpha',
          nameJa: 'アルファ',
          nameZhTw: null,
          searchAliases: ['アル'],
        },
      ],
    }
    expect(parseHomeSearchIndexPayload(v2Payload)).toEqual({
      entries: [
        { id: 0, ...entry1, characterId: 1 },
      ],
      characters: v2Payload.characters,
    })
    expect(() => parseHomeSearchIndexPayload({
      entries: [entry1],
      characters: [
        {
          id: 0,
          sectionId: 'alpha',
          name: 'Alpha',
          nameJa: null,
          nameZhTw: null,
          searchAliases: [],
        },
      ],
    })).toThrow(TypeError)
  })

  it.each([
    [
      'leaked internal id',
      { ...entry1, id: 12 },
    ],
    [
      'leaked fileName',
      { ...entry1, fileName: 'secret.png' },
    ],
    [
      'empty sectionId',
      { ...entry1, sectionId: '' },
    ],
    [
      'invalid status',
      { ...entry1, status: 'hidden' },
    ],
    [
      'malformed yearKey',
      { ...entry1, yearKey: '25' },
    ],
  ])('rejects invalid payload (%s)', (_label, badEntry) => {
    expect(() => parseHomeSearchEntries([badEntry])).toThrow(TypeError)
  })

  it('caches entries, deduplicates in-flight fetches, and recovers cleanly from offline or 404 failures', async () => {
    mountSearchRoot('v1')
    let attempt = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      attempt += 1
      if (attempt === 1)
        throw new TypeError('Failed to fetch')
      if (attempt === 2 && url.endsWith('home-search-entries-v2.v1.json'))
        return { ok: false, status: 404 }
      if (attempt === 3 && url.endsWith('/home-search-version-v2.json'))
        return { ok: false, status: 503 }
      if (url.endsWith('home-search-entries-v2.v1.json'))
        return { ok: false, status: 404 }
      if (url.endsWith('/home-search-version-v2.json')) {
        return {
          ok: true,
          json: async () => ({ v: 'v2' }),
        }
      }
      return {
        ok: true,
        json: async () => [entry1],
      }
    }))

    const offline = await loadHomeSearchEntriesSafe()
    expect(offline.status).toBe('error')
    expect(getHomeSearchIndexError()?.message).toBe('Failed to fetch')
    expect(getCachedHomeSearchEntries()).toBeNull()

    const failed404 = await retryHomeSearchEntries()
    expect(failed404.status).toBe('error')

    const [a, b] = await Promise.all([
      ensureHomeSearchEntriesPromise(),
      ensureHomeSearchEntriesPromise(),
    ])
    expect(a).toHaveLength(1)
    expect(b).toBe(a)
    expect(getCachedHomeSearchEntries()).toBe(a)
    expect(getCachedHomeSearchCharacters()).toEqual([])
    expect(getHomeSearchIndexError()).toBeNull()
    expect(await loadHomeSearchEntriesSafe()).toEqual({
      status: 'ready',
      entries: a,
      characters: [],
      isUnverifiedFallback: true,
    })
  })

  it('rejects mismatched 404 fallbacks, revalidates unverified caches, and clears non-empty cache on retry', async () => {
    mountSearchRoot('v1')
    let payload: unknown[] = [entry1, entry2]
    stub404FallbackFetch(() => payload)

    // Mismatched expectedPublicIds rejects without caching.
    const mismatch = await loadHomeSearchEntriesSafe({
      expectedPublicIds: new Set([PUBLIC_ID_1]),
    })
    expect(mismatch).toMatchObject({ status: 'error', kind: 'version-mismatch', retryable: true })
    expect(getCachedHomeSearchEntries()).toBeNull()
    expect(getHomeSearchIndexError()).toBeInstanceOf(SearchIndexVersionMismatchError)

    // Unverified load before catalog hydration is tracked, promoted on matching revalidation, and cleared on mismatch.
    const unverified = await loadHomeSearchEntriesSafe({ expectedPublicIds: null })
    expect(unverified).toMatchObject({ status: 'ready', isUnverifiedFallback: true })
    expect(isHomeSearchEntriesUnverifiedFallback()).toBe(true)

    expect(revalidateHomeSearchEntries(new Set([PUBLIC_ID_1, PUBLIC_ID_2]))).toEqual({ ok: true })
    expect(isHomeSearchEntriesUnverifiedFallback()).toBe(false)

    const revalMismatch = revalidateHomeSearchEntries(new Set([PUBLIC_ID_1]))
    expect(revalMismatch.ok).toBe(false)
    expect(getCachedHomeSearchEntries()).toBeNull()

    // Populate skewed cache, then retry clears non-empty cache and adopts matching fresh entries.
    await loadHomeSearchEntriesSafe()
    expect(getCachedHomeSearchEntries()).toHaveLength(2)

    payload = [entry1]
    const retried = await retryHomeSearchEntries({
      expectedPublicIds: new Set([PUBLIC_ID_1]),
    })
    expect(retried).toMatchObject({ status: 'ready', isUnverifiedFallback: false })
    expect(getCachedHomeSearchEntries()).toHaveLength(1)

    await expect(ensureHomeSearchEntriesPromise({
      expectedPublicIds: new Set([PUBLIC_ID_2]),
    }))
      .rejects
      .toBeInstanceOf(SearchIndexVersionMismatchError)
    expect(getCachedHomeSearchEntries()).toBeNull()
  })

  it('prevents a stale pre-retry request from overwriting a newer retry cache on late resolve or reject', async () => {
    mountSearchRoot('v1')
    const makeList = (n: number) => Array.from({ length: n }, (_, i) => ({
      publicId: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      sectionId: 'alpha',
      status: 'active' as const,
      yearKey: '2025',
      searchText: `alpha ${i + 1}`,
    }))
    const stale146 = makeList(146)
    const fresh147 = makeList(147)

    const slowResolve = createDeferred<unknown>()
    const slowReject = createDeferred<unknown>()
    let call = 0
    vi.stubGlobal('fetch', vi.fn(() => {
      call += 1
      if (call === 1)
        return slowResolve.promise
      if (call === 3)
        return slowReject.promise
      return Promise.resolve({
        ok: true,
        json: async () => fresh147,
      })
    }))

    const p1 = loadHomeSearchEntriesSafe()
    expect((await retryHomeSearchEntries()).status).toBe('ready')
    expect(getCachedHomeSearchEntries()).toHaveLength(147)

    slowResolve.resolve({
      ok: true,
      json: async () => stale146,
    })
    await p1
    expect(getCachedHomeSearchEntries()).toHaveLength(147)
    expect(getHomeSearchIndexError()).toBeNull()

    resetHomeSearchEntriesCache()
    const p2 = loadHomeSearchEntriesSafe()
    await retryHomeSearchEntries()
    slowReject.reject(new TypeError('Stale offline error'))
    await p2
    expect(getCachedHomeSearchEntries()).toHaveLength(147)
    expect(getHomeSearchIndexError()).toBeNull()
  })
})
