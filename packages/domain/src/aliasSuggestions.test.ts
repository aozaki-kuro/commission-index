import { describe, expect, it } from 'vitest'
import {
  buildDeterministicCreatorSuggestion,
  extractCreatorLinkHints,
  formatLinkHandleAsAlias,
  romanizePureKana,
} from './aliasSuggestions'

describe('extractCreatorLinkHints', () => {
  it('extracts allowlisted creator handles, filters reserved paths, and records pixiv/fantia platforms', () => {
    const hints = extractCreatorLinkHints([
      'not a url',
      'ftp://twitter.com/ignored',
      'https://twitter.com/i/web/status/123',
      'https://twitter.com/intent/user?screen_name=ignored',
      'https://x.com/naga4mangan/status/1741268826875159028',
      'https://www.pixiv.net/artworks/114716726',
      'https://fantia.jp/posts/4309580',
      'https://skeb.jp/@Kariume_art/works/4',
      'https://www.fanbox.cc/@simado-ma/posts/5996475',
      'https://yukiguni16.fanbox.cc/posts/7769811',
      'https://www.fanbox.cc/creators/support',
      'https://bsky.app/profile/nanashi.bsky.social/post/3abc',
      'https://bsky.app/profile/did:plc:123456',
      'https://lit.link/en',
      'https://lit.link/moketa',
      'https://example.com/private/secret-path',
    ])

    expect(hints.platforms).toEqual(['pixiv', 'fantia'])
    expect(hints.handles).toEqual([
      { platform: 'twitter', handle: 'naga4mangan' },
      { platform: 'skeb', handle: 'Kariume_art' },
      { platform: 'fanbox', handle: 'simado-ma' },
      { platform: 'fanbox', handle: 'yukiguni16' },
      { platform: 'bluesky', handle: 'nanashi' },
      { platform: 'litlink', handle: 'moketa' },
    ])
  })

  it('deduplicates handles case-insensitively with higher-priority platform winning', () => {
    const hints = extractCreatorLinkHints([
      'https://fanbox.cc/@nakamurarohane/posts/1',
      'https://twitter.com/NakamuraRohane/status/1902664754822525256',
      'https://x.com/nakamurarohane/status/2',
    ])

    expect(hints.handles).toEqual([
      { platform: 'twitter', handle: 'NakamuraRohane' },
    ])
  })
})

describe('formatLinkHandleAsAlias', () => {
  it('capitalizes all-lowercase handles while preserving intentional mixed case', () => {
    expect(formatLinkHandleAsAlias('@naga4mangan')).toBe('Naga4mangan')
    expect(formatLinkHandleAsAlias('NakamuraRohane')).toBe('NakamuraRohane')
    expect(formatLinkHandleAsAlias('simado-ma')).toBe('Simado-ma')
  })
})

describe('romanizePureKana', () => {
  it('romanizes pure hiragana and katakana including digraphs, sokuon, and choonpu', () => {
    expect(romanizePureKana('アタ')).toBe('Ata')
    expect(romanizePureKana('かりうめ')).toBe('Kariume')
    expect(romanizePureKana('うたゆうか')).toBe('Utayuuka')
    expect(romanizePureKana('けーえぬ')).toBe('Keenu')
    expect(romanizePureKana('まっちゃ')).toBe('Matcha')
    expect(romanizePureKana('ポップコーン')).toBe('Poppukoon')
    expect(romanizePureKana('てぃふぁ ゔぇ')).toBe('Tifa Ve')
  })

  it('returns null when kanji, latin characters, or blank strings are present', () => {
    expect(romanizePureKana('')).toBeNull()
    expect(romanizePureKana('   ')).toBeNull()
    expect(romanizePureKana('温野りょく')).toBeNull()
    expect(romanizePureKana('七市')).toBeNull()
    expect(romanizePureKana('もけ太')).toBeNull()
    expect(romanizePureKana('U枝Z狼')).toBeNull()
  })
})

describe('buildDeterministicCreatorSuggestion', () => {
  it('prioritizes link handles over kana romanization', () => {
    const result = buildDeterministicCreatorSuggestion('かりうめ', [
      'https://twitter.com/Kariume_art/status/1',
    ])

    expect(result.kanaRomaji).toBe('Kariume')
    expect(result.deterministic).toEqual({
      aliases: ['Kariume_art'],
      source: 'link_handle',
      reason: 'From Twitter @Kariume_art',
    })
  })

  it('falls back to kana reading when no handle is available', () => {
    const result = buildDeterministicCreatorSuggestion('アタ', [
      'https://www.pixiv.net/artworks/123755437',
    ])

    expect(result.hints.platforms).toEqual(['pixiv'])
    expect(result.deterministic).toEqual({
      aliases: ['Ata'],
      source: 'kana',
      reason: 'From kana reading',
    })
  })

  it('returns null deterministic suggestion for kanji creators without handle links', () => {
    const result = buildDeterministicCreatorSuggestion('温野りょく', [
      'https://www.pixiv.net/artworks/127207760',
    ])

    expect(result.kanaRomaji).toBeNull()
    expect(result.deterministic).toBeNull()
  })
})
