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

const UUID = '89624188-2054-4ad7-975a-e025e8baa6b3'

describe('homeLocation', () => {
  it.each([
    ['en', 'character', '/'],
    ['en', 'timeline', '/timeline/'],
    ['zh-tw', 'character', '/zh-tw/'],
    ['zh-tw', 'timeline', '/zh-tw/timeline/'],
    ['ja', 'character', '/ja/'],
    ['ja', 'timeline', '/ja/timeline/'],
  ] as const)('formats canonical pathname %s/%s -> %s', (locale, viewMode, expected) => {
    expect(getHomeRoutePathname(locale, viewMode)).toBe(expected)
  })

  it.each([
    [
      '/',
      {
        locale: 'en',
        viewMode: 'character',
        pathname: '/',
        query: '',
        hash: '',
        needsLegacyRedirect: false,
      },
    ],
    [
      '/timeline',
      {
        locale: 'en',
        viewMode: 'timeline',
        pathname: '/timeline/',
        needsLegacyRedirect: false,
      },
    ],
    [
      '/ZH-TW/Timeline/?q=alice#alice-8962418',
      {
        locale: 'zh-tw',
        viewMode: 'timeline',
        pathname: '/zh-tw/timeline/',
        query: 'alice',
        hash: '#alice-8962418',
        hashKind: 'commission-entry',
      },
    ],
    [
      'https://crystallize.cc/ja/timeline/?q=%E7%A7%8B#timeline-year-2025',
      {
        locale: 'ja',
        viewMode: 'timeline',
        query: '秋',
        hashKind: 'timeline-year',
      },
    ],
    [
      '/zh-tw/?view=timeline&q=rain&ref=rss#alice-8962418',
      {
        locale: 'zh-tw',
        viewMode: 'timeline',
        pathnameViewMode: 'character',
        needsLegacyRedirect: true,
        extraParams: [
          ['ref', 'rss'],
        ],
      },
    ],
    [
      '/timeline/?view=character&q=test',
      { locale: 'en', viewMode: 'timeline', needsLegacyRedirect: false },
    ],
  ])('parses %s cleanly', (url, expected) => {
    expect(parseHomeLocation(url)).toMatchObject(expected)
  })

  it.each([
    ['/zh-tw/?view=timeline&q=rain&ref=rss#alice-8962418', '/zh-tw/timeline/?q=rain&ref=rss#alice-8962418'],
    ['/?view=timeline', '/timeline/'],
    ['/ja/?view=timeline#timeline-year-2025', '/ja/timeline/#timeline-year-2025'],
    ['/timeline/?view=character&q=test', null],
    ['/timeline/?view=timeline', null],
    ['/?view=character', null],
  ])('buildLegacyTimelineRedirectUrl(%s) -> %s', (input, expected) => {
    expect(buildLegacyTimelineRedirectUrl(input)).toBe(expected)
  })

  it('builds canonical URLs stripping legacy view params and empty queries', () => {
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
    }))
      .toBe('/zh-tw/timeline/?utm_source=rss&q=alice#alice-8962418')
    expect(buildHomeLocation({ locale: 'en', viewMode: 'timeline', origin: 'https://crystallize.cc/' })).toBe('https://crystallize.cc/timeline/')
    expect(buildHomeSearchUrl('https://crystallize.cc/ja/timeline/?ref=top#timeline-year-2025', 'Summer')).toBe('/ja/timeline/?ref=top&q=Summer#timeline-year-2025')
    expect(buildHomeSearchUrl('https://crystallize.cc/ja/timeline/?ref=top&q=Summer#timeline-year-2025', '   ')).toBe('/ja/timeline/?ref=top#timeline-year-2025')
  })

  it.each([
    ['', 'empty', false],
    ['#studio-k', 'character-section', false],
    ['#title-studio-k', 'character-title', false],
    ['#studio-k-8962418ab9', 'commission-entry', true],
    [`#studio-k-commission-${UUID}`, 'commission-legacy-uuid', true],
    ['#studio-k-20250102', 'commission-legacy-date', true],
    ['#timeline-year-2025', 'timeline-year', false],
    ['#title-timeline-year-2025', 'timeline-year-title', false],
  ] as const)('classifies %s as %s (workLevel=%s)', (hash, kind, workLevel) => {
    expect(classifyHomeHash(hash)).toBe(kind)
    expect(isWorkLevelHash(hash)).toBe(workLevel)
  })

  it('filters hashes cleanly across view switches and locale switches', () => {
    expect(classifyHomeHash('#char-abcdef0', new Set(['char-abcdef0']))).toBe('character-section')
    expect(buildHomeViewSwitchUrl('/ja/?q=rain#studio-k-8962418', 'timeline')).toBe('/ja/timeline/?q=rain#studio-k-8962418')
    expect(buildHomeViewSwitchUrl(`/ja/#studio-k-commission-${UUID}`, 'timeline')).toBe(`/ja/timeline/#studio-k-commission-${UUID}`)
    expect(buildHomeViewSwitchUrl('/ja/?q=rain#studio-k', 'timeline')).toBe('/ja/timeline/?q=rain')
    expect(buildHomeViewSwitchUrl('/zh-tw/timeline/?q=rain#timeline-year-2025', 'character')).toBe('/zh-tw/?q=rain')
    expect(filterHashForViewSwitch('#studio-k-8962418', 'character', 'timeline')).toBe('#studio-k-8962418')

    expect(buildHomeLocaleSwitchUrl('https://crystallize.cc/timeline/?q=alice#timeline-year-2025', 'ja')).toBe('/ja/timeline/?q=alice#timeline-year-2025')
    expect(buildHomeLocaleSwitchUrl('https://crystallize.cc/?view=timeline&q=alice#studio-k-8962418', 'zh-tw')).toBe('/zh-tw/timeline/?q=alice#studio-k-8962418')
    expect(buildHomeLocaleSwitchUrl('https://crystallize.cc/zh-tw/#timeline-year-2025', 'ja')).toBe('/ja/')
  })
})
