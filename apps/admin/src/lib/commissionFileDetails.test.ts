import { describe, expect, it } from 'vitest'
import {
  buildFileNameSegmentContext,
  classifyFileNameSegments,
  extractCommissionDetails,
  resolveCharacterToken,
} from './commissionFileDetails'

describe('commissionFileDetails', () => {
  it('extracts dates and strict part suffixes while ignoring sequence/ex markers and rejecting invalid formats', () => {
    expect(extractCommissionDetails('20250302_Artist Studio (part 2).jpg')).toEqual({
      commissionDate: '2025-03-02',
      creatorName: 'Artist Studio',
      partNumber: 2,
      characterToken: null,
      segments: [],
    })
    expect(extractCommissionDetails('20250302_Artist Studio.jpg')).toMatchObject({ creatorName: 'Artist Studio', partNumber: null })
    expect(extractCommissionDetails('20250302_Artist Studio (part 0).jpg')).toMatchObject({ creatorName: 'Artist Studio (part 0)', partNumber: null })
    expect(extractCommissionDetails('20250302_Artist Studio (part two).jpg')).toMatchObject({ creatorName: 'Artist Studio (part two)', partNumber: null })

    expect(extractCommissionDetails('K_isj_ICHIZEN-RYUU_20261108_01.png')).toEqual({
      commissionDate: '2026-11-08',
      creatorName: '',
      partNumber: null,
      characterToken: 'K',
      segments: ['isj', 'ICHIZEN-RYUU'],
    })
    for (const name of ['Lucia_Nanashi_SC02_20230706_03ex.jpg', 'Lucia_Nanashi_SC02_20230706ex.jpg', 'Lucia_Nanashi_SC02_20230706.jpg']) {
      expect(extractCommissionDetails(name)).toMatchObject({
        commissionDate: '2023-07-06',
        partNumber: null,
        segments: ['Nanashi', 'SC02'],
      })
    }
    for (const bad of [
      'K_isj_ICHIZEN-RYUU_20261332_01.jpg',
      'K_isj_ICHIZEN-RYUU_01.jpg',
      'K_20261108_01.jpg',
      'K__ICHIZEN-RYUU_20261108.jpg',
    ]) {
      expect(extractCommissionDetails(bad)).toBeNull()
    }
  })

  it('classifies unordered segments by existing keywords/creators/aliases and ignores sort codes', () => {
    const context = buildFileNameSegmentContext(
      [
        { creatorName: '七市', keyword: 'TKS' },
        { creatorName: '月', keyword: 'isj, Sekai' },
        { creatorName: 'EyeRune', keyword: 'tks' },
        { creatorName: null, keyword: null },
      ],
      [
        {
          creatorName: '七市',
          aliases: ['Nanashi'],
        },
        {
          creatorName: '温野りょく',
          aliases: ['UnoRyoku'],
        },
      ],
    )

    expect(classifyFileNameSegments(['isj', 'ICHIZEN-RYUU'], context)).toEqual({ creatorName: 'ICHIZEN-RYUU', keyword: 'isj' })
    expect(classifyFileNameSegments(['Nanashi', 'TKS'], context)).toEqual({ creatorName: '七市', keyword: 'TKS' })
    expect(classifyFileNameSegments(['tks', 'sekai', 'EyeRune'], context)).toEqual({ creatorName: 'EyeRune', keyword: 'TKS, Sekai' })
    expect(classifyFileNameSegments(['Ryoku'], context).creatorName).toBe('温野りょく')
    expect(classifyFileNameSegments(['uno-ryoku'], context).creatorName).toBe('温野りょく')
    expect(classifyFileNameSegments(['Nanashi', 'SC02'], context)).toEqual({ creatorName: '七市', keyword: '' })
    expect(classifyFileNameSegments(['NewArtist', 'SC02', 'Mystery'], context)).toEqual({ creatorName: 'NewArtist', keyword: '' })
    expect(classifyFileNameSegments(['SC02'], context)).toEqual({ creatorName: '', keyword: '' })
  })

  it('resolves full/word/masked character tokens and returns null for unknown or ambiguous tokens', () => {
    const characters = [
      { id: 2, name: 'Studio K' },
      { id: 3, name: 'Lucia' },
      { id: 4, name: 'Kanaut Nishe' },
      { id: 12, name: 'K*toha' },
      { id: 13, name: 'Ak*shi Myu' },
      { id: 7, name: 'Ninomae Ina\'nis' },
    ]

    expect(resolveCharacterToken('K', characters)?.id).toBe(2)
    expect(resolveCharacterToken('Nishe', characters)?.id).toBe(4)
    expect(resolveCharacterToken('Kanaut-Nishe', characters)?.id).toBe(4)
    expect(resolveCharacterToken('Inanis', characters)?.id).toBe(7)
    expect(resolveCharacterToken('Kotoha', characters)?.id).toBe(12)
    expect(resolveCharacterToken('AkashiMyu', characters)?.id).toBe(13)
    expect(resolveCharacterToken('Akashi', characters)?.id).toBe(13)
    expect(resolveCharacterToken('L*cia', characters)?.id).toBe(3)
    expect(resolveCharacterToken('Kotohaa', characters)).toBeNull()
    expect(resolveCharacterToken('Unknown', characters)).toBeNull()
    expect(resolveCharacterToken('*', characters)).toBeNull()
    expect(resolveCharacterToken('K', [
      ...characters,
      { id: 9, name: 'Project K' },
    ])).toBeNull()
  })

  it('applies Japanese kana folding and strict 3-tier resolution across localized names and searchAliases', () => {
    const characters = [
      {
        id: 1,
        name: 'Hanabasami Kyo',
        nameJa: '花鋏キョウ',
        nameZhTw: '花鋏鏡',
        searchAliases: ['キョウちゃん', 'Kyo K'],
      },
      {
        id: 2,
        name: 'Ak*shi Myu',
        nameJa: '明石 ミュウ',
        nameZhTw: '明石繆',
        searchAliases: ['Myuu', 'Kyo'],
      },
      {
        id: 3,
        name: 'Lucia',
        nameJa: null,
        nameZhTw: null,
        searchAliases: ['Luci'],
      },
    ]

    // Tier 1: exact full match against [name, nameJa, nameZhTw] with kana folding.
    expect(resolveCharacterToken('花鋏キョウ', characters)?.id).toBe(1)
    expect(resolveCharacterToken('花鋏きょう', characters)?.id).toBe(1)
    expect(resolveCharacterToken('花鋏鏡', characters)?.id).toBe(1)
    expect(resolveCharacterToken('明石みゅう', characters)?.id).toBe(2)
    expect(resolveCharacterToken('明石繆', characters)?.id).toBe(2)

    // Tier 2: exact full match against searchAliases beats Tier 3 whitespace token match.
    // "Kyo" is a word in Hanabasami Kyo (Tier 3) AND an exact searchAlias of Ak*shi Myu (Tier 2).
    expect(resolveCharacterToken('Kyo', characters)?.id).toBe(2)
    expect(resolveCharacterToken('きょうちゃん', characters)?.id).toBe(1)
    expect(resolveCharacterToken('Luci', characters)?.id).toBe(3)

    // Tier 3: whitespace token match across all names and aliases (including kana folding).
    expect(resolveCharacterToken('みゅう', characters)?.id).toBe(2)
    expect(resolveCharacterToken('K', characters)?.id).toBe(1)

    // Ambiguous Tier 1 does not fall through to Tier 2/3.
    expect(resolveCharacterToken('花鋏キョウ', [
      ...characters,
      {
        id: 9,
        name: 'Other',
        nameJa: '花鋏きょう',
        nameZhTw: null,
        searchAliases: [],
      },
    ])).toBeNull()

    // Ambiguous Tier 2 does not fall through to Tier 3.
    expect(resolveCharacterToken('Luci', [
      ...characters,
      {
        id: 10,
        name: 'Another',
        nameJa: null,
        nameZhTw: null,
        searchAliases: ['luci'],
      },
    ])).toBeNull()
  })
})
