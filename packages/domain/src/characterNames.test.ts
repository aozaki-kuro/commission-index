import { describe, expect, it } from 'vitest'
import {
  collectCharacterSearchTerms,
  normalizeCharacterLocalizedName,
  normalizeCharacterSearchAliases,
  resolveCharacterDisplayName,
} from './characterNames'

describe('character localized names and search aliases', () => {
  it('resolves display names strictly monolingually with English fallback and never falls back from zh-tw to ja', () => {
    const full = {
      name: 'Hoshimachi Suisei',
      nameJa: '  星街すいせい  ',
      nameZhTw: ' 星街彗星 ',
    }
    expect(resolveCharacterDisplayName(full, 'en')).toEqual({
      text: 'Hoshimachi Suisei',
      lang: 'en',
    })
    expect(resolveCharacterDisplayName(full, 'ja')).toEqual({
      text: '星街すいせい',
      lang: 'ja',
    })
    expect(resolveCharacterDisplayName(full, 'zh-tw')).toEqual({
      text: '星街彗星',
      lang: 'zh-Hant-TW',
    })

    const jaOnly = {
      name: 'Kanaut Nishe',
      nameJa: 'カナウト・ニーシェ',
      nameZhTw: null,
    }
    expect(resolveCharacterDisplayName(jaOnly, 'ja')).toEqual({
      text: 'カナウト・ニーシェ',
      lang: 'ja',
    })
    // Critical invariant: zh-tw falls back directly to English, never to ja.
    expect(resolveCharacterDisplayName(jaOnly, 'zh-tw')).toEqual({
      text: 'Kanaut Nishe',
      lang: 'en',
    })

    const blankLocalized = {
      name: 'Saber',
      nameJa: '   ',
      nameZhTw: '\t\n',
    }
    expect(resolveCharacterDisplayName(blankLocalized, 'ja')).toEqual({
      text: 'Saber',
      lang: 'en',
    })
    expect(resolveCharacterDisplayName(blankLocalized, 'zh-tw')).toEqual({
      text: 'Saber',
      lang: 'en',
    })

    const missingLocalized = { name: 'Lucia' }
    expect(resolveCharacterDisplayName(missingLocalized, 'ja')).toEqual({
      text: 'Lucia',
      lang: 'en',
    })
    expect(resolveCharacterDisplayName(missingLocalized, 'zh-tw')).toEqual({
      text: 'Lucia',
      lang: 'en',
    })

    // Equal-to-English localized names keep their target lang intentionally.
    const sameScript = {
      name: 'AZKi',
      nameJa: 'AZKi',
      nameZhTw: 'AZKi',
    }
    expect(resolveCharacterDisplayName(sameScript, 'ja')).toEqual({
      text: 'AZKi',
      lang: 'ja',
    })
    expect(resolveCharacterDisplayName(sameScript, 'zh-tw')).toEqual({
      text: 'AZKi',
      lang: 'zh-Hant-TW',
    })
  })

  it('normalizes localized names by trimming and collapsing whitespace without stripping equality to English name', () => {
    expect(normalizeCharacterLocalizedName(null)).toBeNull()
    expect(normalizeCharacterLocalizedName(undefined)).toBeNull()
    expect(normalizeCharacterLocalizedName('')).toBeNull()
    expect(normalizeCharacterLocalizedName('   \t\n\u3000 ')).toBeNull()
    expect(normalizeCharacterLocalizedName('  星街   すいせい  ')).toBe('星街 すいせい')
    expect(normalizeCharacterLocalizedName('星街\u3000すいせい')).toBe('星街 すいせい')
    expect(normalizeCharacterLocalizedName('AZKi')).toBe('AZKi')
  })

  it('normalizes search aliases, strips formal names, dedupes ASCII case-insensitively, and preserves hiragana readings', () => {
    const formal = {
      name: 'Saber Alter',
      nameJa: 'セイバー オルタ',
      nameZhTw: '阿爾托莉雅 Alter',
    }

    expect(normalizeCharacterSearchAliases([
      'saber alter',
      'SABER   ALTER',
      'セイバー  オルタ',
      'せいばー おるた',
      '阿爾托莉雅 alter',
      'Altria',
      'altria',
      'アルトリア',
      'あるとりあ',
      '  ',
      '',
    ], formal)).toEqual([
      'せいばー おるた',
      'Altria',
      'アルトリア',
      'あるとりあ',
    ])

    expect(normalizeCharacterSearchAliases(
      'Saber Alter, Altria，altria、アルトリア；あるとりあ\nセイバー オルタ',
      formal,
    )).toEqual([
      'Altria',
      'アルトリア',
      'あるとりあ',
    ])
  })

  it('collects deduplicated non-empty character search terms in order', () => {
    expect(collectCharacterSearchTerms({
      name: 'Saber',
      nameJa: '  セイバー ',
      nameZhTw: '阿爾托莉雅',
      searchAliases: [
        'saber',
        'セイバー',
        'せいばー',
        'Altria',
        'altria',
        '   ',
      ],
    })).toEqual([
      'Saber',
      'セイバー',
      '阿爾托莉雅',
      'せいばー',
      'Altria',
    ])

    expect(collectCharacterSearchTerms({
      name: 'AZKi',
      nameJa: 'AZKi',
      nameZhTw: 'azki',
      searchAliases: ['あずき'],
    })).toEqual([
      'AZKi',
      'あずき',
    ])

    expect(collectCharacterSearchTerms({
      name: 'Lucia',
      nameJa: null,
      nameZhTw: undefined,
    })).toEqual(['Lucia'])
  })
})
