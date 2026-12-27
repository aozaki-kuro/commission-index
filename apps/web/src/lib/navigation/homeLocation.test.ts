import { describe, expect, it } from 'vitest'
import {
  buildHomeLocaleSwitchUrl,
  buildHomeLocation,
  buildHomeSearchUrl,
  buildHomeViewSwitchUrl,
  buildLegacyTimelineRedirectUrl,
  classifyHomeHash,
  filterHashForViewSwitch,
  getHomeRoutePathname,
  isWorkLevelHash,
  parseHomeLocation,
} from './homeLocation'

describe('homeLocation', () => {
  it('formats all 6 canonical static route pathnames', () => {
    expect(getHomeRoutePathname('en', 'character')).toBe('/')
    expect(getHomeRoutePathname('en', 'timeline')).toBe('/timeline/')
    expect(getHomeRoutePathname('zh-tw', 'character')).toBe('/zh-tw/')
    expect(getHomeRoutePathname('zh-tw', 'timeline')).toBe('/zh-tw/timeline/')
    expect(getHomeRoutePathname('ja', 'character')).toBe('/ja/')
    expect(getHomeRoutePathname('ja', 'timeline')).toBe('/ja/timeline/')
  })

  it('parses all 6 routes (with or without trailing slash and case-insensitively)', () => {
    expect(parseHomeLocation('/')).toMatchObject({
      locale: 'en',
      viewMode: 'character',
      pathnameViewMode: 'character',
      pathname: '/',
      query: '',
      hash: '',
      needsLegacyRedirect: false,
    })
    expect(parseHomeLocation('/timeline')).toMatchObject({
      locale: 'en',
      viewMode: 'timeline',
      pathnameViewMode: 'timeline',
      pathname: '/timeline/',
      needsLegacyRedirect: false,
    })
    expect(parseHomeLocation('/zh-tw')).toMatchObject({
      locale: 'zh-tw',
      viewMode: 'character',
      pathnameViewMode: 'character',
      pathname: '/zh-tw/',
      needsLegacyRedirect: false,
    })
    expect(parseHomeLocation('/ZH-TW/Timeline/?q=alice#alice-8962418')).toMatchObject({
      locale: 'zh-tw',
      viewMode: 'timeline',
      pathnameViewMode: 'timeline',
      pathname: '/zh-tw/timeline/',
      query: 'alice',
      hash: '#alice-8962418',
      hashKind: 'commission-entry',
      needsLegacyRedirect: false,
    })
    expect(parseHomeLocation('https://crystallize.cc/ja/')).toMatchObject({
      locale: 'ja',
      viewMode: 'character',
      pathname: '/ja/',
    })
    expect(parseHomeLocation('https://crystallize.cc/ja/timeline/?q=%E7%A7%8B#timeline-year-2025')).toMatchObject({
      locale: 'ja',
      viewMode: 'timeline',
      pathname: '/ja/timeline/',
      query: '秋',
      hash: '#timeline-year-2025',
      hashKind: 'timeline-year',
    })
  })

  it('parses legacy ?view=timeline with strict path-precedence anti-loop rules', () => {
    const legacy = parseHomeLocation('/zh-tw/?view=timeline&q=rain&ref=rss#alice-8962418')
    expect(legacy).toMatchObject({
      locale: 'zh-tw',
      viewMode: 'timeline',
      pathnameViewMode: 'character',
      pathname: '/zh-tw/timeline/',
      query: 'rain',
      hash: '#alice-8962418',
      hasLegacyViewParam: true,
      legacyViewParam: 'timeline',
      needsLegacyRedirect: true,
      extraParams: [
        ['ref', 'rss'],
      ],
    })
    expect(buildLegacyTimelineRedirectUrl('/zh-tw/?view=timeline&q=rain&ref=rss#alice-8962418')).toBe(
      '/zh-tw/timeline/?q=rain&ref=rss#alice-8962418',
    )
    expect(buildLegacyTimelineRedirectUrl('/?view=timeline')).toBe('/timeline/')
    expect(buildLegacyTimelineRedirectUrl('/ja/?view=timeline#timeline-year-2025')).toBe(
      '/ja/timeline/#timeline-year-2025',
    )

    // Path route wins over conflicting legacy param; never redirects on timeline paths (anti-loop).
    const conflicting = parseHomeLocation('/timeline/?view=character&q=test')
    expect(conflicting.viewMode).toBe('timeline')
    expect(conflicting.needsLegacyRedirect).toBe(false)
    expect(buildLegacyTimelineRedirectUrl('/timeline/?view=character&q=test')).toBeNull()
    expect(buildLegacyTimelineRedirectUrl('/timeline/?view=timeline')).toBeNull()
    expect(buildLegacyTimelineRedirectUrl('/ja/timeline/?view=timeline')).toBeNull()
    expect(buildLegacyTimelineRedirectUrl('/?view=character')).toBeNull()
  })

  it('builds canonical 6-route URLs stripping legacy view params and empty queries', () => {
    expect(buildHomeLocation({ locale: 'en' })).toBe('/')
    expect(buildHomeLocation({ locale: 'ja', viewMode: 'timeline', query: '   ' })).toBe('/ja/timeline/')
    expect(buildHomeLocation({
      locale: 'zh-tw',
      viewMode: 'timeline',
      query: 'alice',
      hash: 'alice-8962418',
      extraParams: [
        ['view', 'character'],
        ['q', 'ignored'],
        ['utm_source', 'rss'],
      ],
    })).toBe('/zh-tw/timeline/?utm_source=rss&q=alice#alice-8962418')
    expect(buildHomeLocation({
      locale: 'en',
      viewMode: 'timeline',
      origin: 'https://crystallize.cc/',
    })).toBe('https://crystallize.cc/timeline/')
  })

  it('classifies all 7 anchor formats and detects work-level hashes accurately', () => {
    const uuid = '89624188-2054-4ad7-975a-e025e8baa6b3'
    expect(classifyHomeHash('')).toBe('empty')
    expect(classifyHomeHash('#')).toBe('empty')
    expect(classifyHomeHash('#studio-k')).toBe('character-section')
    expect(classifyHomeHash('#character-12')).toBe('character-section')
    expect(classifyHomeHash('#title-studio-k')).toBe('character-title')
    expect(classifyHomeHash('#studio-k-8962418')).toBe('commission-entry')
    expect(classifyHomeHash('#studio-k-8962418ab9')).toBe('commission-entry')
    expect(classifyHomeHash('#studio-k-8962418-2')).toBe('commission-entry')
    expect(classifyHomeHash(`#studio-k-commission-${uuid}`)).toBe('commission-legacy-uuid')
    expect(classifyHomeHash('#studio-k-20250102')).toBe('commission-legacy-date')
    expect(classifyHomeHash('#timeline-year-2025')).toBe('timeline-year')
    expect(classifyHomeHash('#title-timeline-year-2025')).toBe('timeline-year-title')

    // Known section IDs disambiguate even if a section slug looks like hex.
    expect(classifyHomeHash('#char-abcdef0', new Set(['char-abcdef0']))).toBe('character-section')

    expect(isWorkLevelHash('#studio-k-8962418')).toBe(true)
    expect(isWorkLevelHash(`#studio-k-commission-${uuid}`)).toBe(true)
    expect(isWorkLevelHash('#studio-k-20250102')).toBe(true)
    expect(isWorkLevelHash('#studio-k')).toBe(false)
    expect(isWorkLevelHash('#title-studio-k')).toBe(false)
    expect(isWorkLevelHash('#timeline-year-2025')).toBe(false)
    expect(isWorkLevelHash('#title-timeline-year-2025')).toBe(false)
  })

  it('preserves work-level hashes and drops view-specific hashes across view switches', () => {
    const uuid = '89624188-2054-4ad7-975a-e025e8baa6b3'

    // Character -> Timeline: keep work-level, drop character section & title hashes.
    expect(buildHomeViewSwitchUrl('/ja/?q=rain#studio-k-8962418', 'timeline')).toBe(
      '/ja/timeline/?q=rain#studio-k-8962418',
    )
    expect(buildHomeViewSwitchUrl(`/ja/#studio-k-commission-${uuid}`, 'timeline')).toBe(
      `/ja/timeline/#studio-k-commission-${uuid}`,
    )
    expect(buildHomeViewSwitchUrl('/ja/#studio-k-20250102', 'timeline')).toBe(
      '/ja/timeline/#studio-k-20250102',
    )
    expect(buildHomeViewSwitchUrl('/ja/?q=rain#studio-k', 'timeline')).toBe('/ja/timeline/?q=rain')
    expect(buildHomeViewSwitchUrl('/ja/#title-studio-k', 'timeline')).toBe('/ja/timeline/')

    // Timeline -> Character: keep work-level, drop timeline year & title hashes.
    expect(buildHomeViewSwitchUrl('/zh-tw/timeline/?q=rain#studio-k-8962418', 'character')).toBe(
      '/zh-tw/?q=rain#studio-k-8962418',
    )
    expect(buildHomeViewSwitchUrl('/zh-tw/timeline/?q=rain#timeline-year-2025', 'character')).toBe(
      '/zh-tw/?q=rain',
    )
    expect(buildHomeViewSwitchUrl('/zh-tw/timeline/#title-timeline-year-2025', 'character')).toBe(
      '/zh-tw/',
    )

    expect(filterHashForViewSwitch('#timeline-year-2025', 'timeline', 'character')).toBe('')
    expect(filterHashForViewSwitch('#studio-k', 'character', 'timeline')).toBe('')
    expect(filterHashForViewSwitch('#studio-k-8962418', 'character', 'timeline')).toBe('#studio-k-8962418')
  })

  it('preserves view, query, extra params, and valid hashes during locale switches', () => {
    expect(buildHomeLocaleSwitchUrl('https://crystallize.cc/timeline/?q=alice#timeline-year-2025', 'ja')).toBe(
      '/ja/timeline/?q=alice#timeline-year-2025',
    )
    expect(buildHomeLocaleSwitchUrl('https://crystallize.cc/?view=timeline&q=alice#studio-k-8962418', 'zh-tw')).toBe(
      '/zh-tw/timeline/?q=alice#studio-k-8962418',
    )
    expect(buildHomeLocaleSwitchUrl('https://crystallize.cc/zh-tw/?q=rain#studio-k', 'en')).toBe(
      '/?q=rain#studio-k',
    )
    // Opposite-view hashes are stripped on locale switch.
    expect(buildHomeLocaleSwitchUrl('https://crystallize.cc/zh-tw/#timeline-year-2025', 'ja')).toBe('/ja/')
    expect(buildHomeLocaleSwitchUrl('https://crystallize.cc/zh-tw/timeline/#title-studio-k', 'ja')).toBe(
      '/ja/timeline/',
    )
  })

  it('updates only ?q= in buildHomeSearchUrl while preserving pathname, other params, and hash', () => {
    expect(buildHomeSearchUrl('https://crystallize.cc/ja/timeline/?ref=top#timeline-year-2025', 'Summer')).toBe(
      '/ja/timeline/?ref=top&q=Summer#timeline-year-2025',
    )
    expect(buildHomeSearchUrl('https://crystallize.cc/ja/timeline/?ref=top&q=Summer#timeline-year-2025', '   ')).toBe(
      '/ja/timeline/?ref=top#timeline-year-2025',
    )
  })
})
