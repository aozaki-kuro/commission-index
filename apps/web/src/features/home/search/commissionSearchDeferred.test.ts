// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildSearchEntriesFromDom,
  ensureHomeSearchEntriesPromise,
  getCachedHomeSearchEntries,
  resetHomeSearchEntriesCache,
} from './commissionSearchDeferred'

const PUBLIC_ID_1 = '00000000-0000-4000-8000-000000000001'

describe('commissionSearchDeferred', () => {
  afterEach(() => {
    resetHomeSearchEntriesCache()
  })

  it('extracts deduplicated search entries from DOM markers', () => {
    document.body.innerHTML = `
      <article data-commission-entry="true" data-commission-search-key="k1" data-search-text="Alpha Artist" data-search-suggest="keyword\tSummer"></article>
      <article data-commission-entry="true" data-commission-search-key="k1" data-search-text="Duplicate"></article>
      <article data-commission-entry="true" data-commission-search-key="k2" data-search-text="Beta"></article>
    `

    expect(buildSearchEntriesFromDom()).toEqual([
      {
        id: 0,
        domKey: 'k1',
        searchText: 'Alpha Artist',
        searchSuggest: 'keyword\tSummer',
      },
      {
        id: 1,
        domKey: 'k2',
        searchText: 'Beta',
        searchSuggest: undefined,
      },
    ])
  })

  it('caches resolved search entries, deduplicates in-flight fetches, and recovers from 404 or transient errors', async () => {
    resetHomeSearchEntriesCache()
    document.body.innerHTML = '<div id="--------Commissions--------" data-search-index-version="v1"></div>'

    let callCount = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      callCount += 1
      if (callCount === 1) {
        return { ok: false, status: 500 }
      }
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
          { publicId: PUBLIC_ID_1, domKey: 'k1', searchText: 'Alpha' },
        ],
      }
    }))

    await expect(ensureHomeSearchEntriesPromise()).rejects.toThrow('Failed to load search index: 500')

    const [a, b] = await Promise.all([
      ensureHomeSearchEntriesPromise(),
      ensureHomeSearchEntriesPromise(),
    ])
    expect(a).toHaveLength(1)
    expect(b).toBe(a)
    expect(getCachedHomeSearchEntries()).toBe(a)
  })
})
