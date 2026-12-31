import type { CommissionWithCharacter } from '@lib/commissions/index'
import { describe, expect, it } from 'vitest'
import { buildRssItem, renderRssFeed } from './rss'

function makeCommission(overrides: Partial<CommissionWithCharacter> = {}): CommissionWithCharacter {
  return {
    id: 1,
    publicId: '00000000-0000-4000-8000-000000000001',
    characterId: 10,
    character: 'Alpha & <Test>',
    characterNameJa: 'アルファ',
    characterNameZhTw: '阿爾法',
    fileName: '20260101_artist',
    commissionDate: '2026-01-01',
    creatorName: 'Artist]]>One',
    workGroupId: null,
    partNumber: null,
    Links: [],
    ...overrides,
  }
}

describe('rss', () => {
  it('builds an English-only RSS item with Anon fallback, safe CDATA, and characterId-derived stable anchor', () => {
    const escapedItem = buildRssItem(makeCommission())
    expect(escapedItem.title).toBe('Alpha & <Test>')
    expect(escapedItem.link).toBe('https://crystallize.cc/#alpha-test-0000000')
    expect(escapedItem.guid).toBe('commission-00000000-0000-4000-8000-000000000001')
    expect(escapedItem.description).toContain('Artist]]]]><![CDATA[>One, published on 2026/01/01')

    const undatedAnon = buildRssItem(makeCommission({ commissionDate: null, creatorName: '   ' }))
    expect(undatedAnon.creator).toBe('Anon')
    expect(undatedAnon.pubDate).toBeNull()
    expect(undatedAnon.description).toBe('<![CDATA[Artist: Anon]]>')
  })

  it('renders XML-escaped items, en-US language, and deterministic lastBuildDate from newest pubDate', () => {
    const older = buildRssItem(makeCommission({ commissionDate: '2026-01-01' }))
    const newer = buildRssItem(makeCommission({ commissionDate: '2026-03-15', creatorName: 'A&B' }))

    const xml = renderRssFeed([older, newer])
    expect(xml).toContain('<language>en-US</language>')
    expect(xml).toContain('<title>Alpha &amp; &lt;Test&gt;</title>')
    expect(xml).not.toContain('アルファ')
    expect(xml).not.toContain('阿爾法')
    expect(xml).toContain('<dc:creator>A&amp;B</dc:creator>')
    expect(xml).toContain(`<lastBuildDate>${newer.pubDate}</lastBuildDate>`)

    const undatedXml = renderRssFeed([
      buildRssItem(makeCommission({ commissionDate: null })),
    ])
    expect(undatedXml).not.toContain('<lastBuildDate>')
  })
})
