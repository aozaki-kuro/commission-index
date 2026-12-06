// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import {
  buildSearchEntriesFromDom,
  collapseAliasKeywordVariants,
  getPopularKeywordBatch,
} from './commissionSearchDeferred'

const PUBLIC_ID_1 = '00000000-0000-4000-8000-000000000001'

describe('commissionSearchDeferred', () => {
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
    await vi.resetModules()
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

    const mod = await import('./commissionSearchDeferred')
    await expect(mod.ensureHomeSearchEntriesPromise()).rejects.toThrow('Failed to load search index: 500')

    const [a, b] = await Promise.all([
      mod.ensureHomeSearchEntriesPromise(),
      mod.ensureHomeSearchEntriesPromise(),
    ])
    expect(a).toHaveLength(1)
    expect(b).toBe(a)
    expect(mod.getCachedHomeSearchEntries()).toBe(a)
  })

  it('returns deterministic seeded popular keyword batches', () => {
    const pool = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    expect(getPopularKeywordBatch(pool, 0, 4)).toEqual(getPopularKeywordBatch(pool, 0, 4))
    expect(getPopularKeywordBatch(pool, 0, 4)).toHaveLength(4)
    expect(getPopularKeywordBatch(['only', 'two'], 0, 4)).toEqual(['only', 'two'])
  })

  it('collapses alias keyword variants down to one representative per alias group', () => {
    const collapsed = collapseAliasKeywordVariants(
      [
        'Sailor Uniform',
        '水手服',
        'Rooftop',
        'セーラー服',
      ],
      [
        {
          term: 'Sailor Uniform',
          aliases: ['水手服', 'セーラー服'],
        },
      ],
      0x9E3779B9,
    )
    expect(collapsed).toHaveLength(2)
    expect(collapsed).toContain('Rooftop')
  })
})
