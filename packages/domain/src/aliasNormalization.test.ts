import { describe, expect, it } from 'vitest'
import {
  buildDeterministicCreatorSuggestion,
  extractCreatorLinkHints,
  formatLinkHandleAsAlias,
  romanizePureKana,
} from './aliasSuggestions'
import { normalizeCharacterAliases, parseCharacterAliasesJson } from './characterAliases'
import { normalizeAliases, normalizeCreatorName, parseAliasesJson } from './creatorAliases'
import { normalizeKeywordAliases, parseKeywordAliasesJson } from './keywordAliases'

describe('alias normalization and creator suggestions', () => {
  it('preserves case variants for creators across arrays, JSON, and comma-delimited splits', () => {
    expect(normalizeAliases([
      'Nanashi',
      'nanashi',
      'NANASHI',
      'Nanashi',
      '',
      '  ',
    ])).toEqual([
      'Nanashi',
      'nanashi',
      'NANASHI',
    ])
    expect(parseAliasesJson('["Nanashi", "nanashi", "Nanashi"]')).toEqual(['Nanashi', 'nanashi'])
    expect(normalizeAliases('Nanashi,nanashi，NANASHI')).toEqual(['Nanashi', 'nanashi', 'NANASHI'])

    const merged = normalizeAliases([
      ...normalizeAliases(['Nanashi', '七市']),
      ...normalizeAliases(['nanashi', 'Nanashi (old)']),
    ])
    expect(merged).toEqual([
      'Nanashi',
      '七市',
      'nanashi',
      'Nanashi (old)',
    ])
  })

  it('deduplicates character aliases case-insensitively with whitespace normalization', () => {
    expect(normalizeCharacterAliases(['Saber', 'saber', 'SABER', '', '  '])).toEqual(['Saber'])
    expect(normalizeCharacterAliases(['Saber  Alter', 'saber alter', 'SABER ALTER'])).toEqual(['Saber Alter'])
    expect(parseCharacterAliasesJson('["Saber", "saber", "Saber Alter", "saber alter"]')).toEqual(['Saber', 'Saber Alter'])
    expect(normalizeCharacterAliases('Saber,saber，SABER')).toEqual(['Saber'])
  })

  it('deduplicates keyword aliases case-insensitively with whitespace normalization', () => {
    expect(normalizeKeywordAliases([
      'Full Body',
      'full body',
      'FULL BODY',
      '',
      '  ',
    ])).toEqual(['Full Body'])
    expect(normalizeKeywordAliases(['Full  Body', 'full body', 'FULL BODY'])).toEqual(['Full Body'])
    expect(parseKeywordAliasesJson('["Full Body", "full body", "Chibi", "chibi"]')).toEqual(['Full Body', 'Chibi'])
    expect(normalizeKeywordAliases('Full Body,full body，FULL BODY')).toEqual(['Full Body'])
  })

  it('strips trailing (part N) from creator names while preserving other parentheticals', () => {
    expect(normalizeCreatorName('Q (part 2)')).toBe('Q')
    expect(normalizeCreatorName('Q(part 2)')).toBe('Q')
    expect(normalizeCreatorName('Q (Part12)')).toBe('Q')
    expect(normalizeCreatorName('Q (party)')).toBe('Q (party)')
    expect(normalizeCreatorName('Q (preview)')).toBe('Q (preview)')
  })

  it('extracts allowlisted creator link handles with platform-priority dedupe', () => {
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

    expect(extractCreatorLinkHints([
      'https://fanbox.cc/@nakamurarohane/posts/1',
      'https://twitter.com/NakamuraRohane/status/1902664754822525256',
      'https://x.com/nakamurarohane/status/2',
    ]).handles).toEqual([
      { platform: 'twitter', handle: 'NakamuraRohane' },
    ])

    expect(formatLinkHandleAsAlias('@naga4mangan')).toBe('Naga4mangan')
    expect(formatLinkHandleAsAlias('NakamuraRohane')).toBe('NakamuraRohane')
    expect(formatLinkHandleAsAlias('simado-ma')).toBe('Simado-ma')
  })

  it('romanizes pure kana and prioritizes handles over kana in deterministic creator suggestions', () => {
    expect(romanizePureKana('アタ')).toBe('Ata')
    expect(romanizePureKana('かりうめ')).toBe('Kariume')
    expect(romanizePureKana('うたゆうか')).toBe('Utayuuka')
    expect(romanizePureKana('けーえぬ')).toBe('Keenu')
    expect(romanizePureKana('まっちゃ')).toBe('Matcha')
    expect(romanizePureKana('ポップコーン')).toBe('Poppukoon')
    expect(romanizePureKana('てぃふぁ ゔぇ')).toBe('Tifa Ve')
    for (const nonPureKana of [
      '',
      '   ',
      '温野りょく',
      '七市',
      'もけ太',
      'U枝Z狼',
    ]) {
      expect(romanizePureKana(nonPureKana)).toBeNull()
    }

    expect(buildDeterministicCreatorSuggestion('かりうめ', ['https://twitter.com/Kariume_art/status/1']).deterministic).toEqual({
      aliases: ['Kariume_art'],
      source: 'link_handle',
      reason: 'From Twitter @Kariume_art',
    })
    expect(buildDeterministicCreatorSuggestion('アタ', ['https://www.pixiv.net/artworks/123755437'])).toMatchObject({
      hints: {
        platforms: ['pixiv'],
      },
      deterministic: {
        aliases: ['Ata'],
        source: 'kana',
        reason: 'From kana reading',
      },
    })
    expect(buildDeterministicCreatorSuggestion('温野りょく', ['https://www.pixiv.net/artworks/127207760'])).toMatchObject({
      kanaRomaji: null,
      deterministic: null,
    })
  })
})
