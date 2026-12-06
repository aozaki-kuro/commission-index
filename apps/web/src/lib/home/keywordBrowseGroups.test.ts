import type { CharacterAliasEntry, CharacterCommissions, KeywordAliasEntry } from '@commission-index/domain'
import { describe, expect, it } from 'vitest'
import { buildCreatorBrowseTerms, buildKeywordBrowseGroups } from './keywordBrowseGroups'

function makeCommission(id: number, creatorName: string, keyword: string) {
  return {
    id,
    publicId: `00000000-0000-4000-8000-00000000000${id}`,
    commissionDate: '2026-01-01',
    creatorName,
    workGroupId: null,
    partNumber: null,
    fileName: `f${id}`,
    Links: [],
    Keyword: keyword,
  }
}

describe('keywordBrowseGroups', () => {
  it('groups keywords by character, collapses aliases, separates co-characters, and drops empty characters', () => {
    const characters: CharacterCommissions[] = [
      {
        Character: 'Blue',
        Commissions: [
          makeCommission(1, 'Artist A', 'Blue, 水手服, Red, cafe'),
          makeCommission(2, 'Artist B', 'Sailor Uniform, Red alias'),
        ],
      },
      {
        Character: 'Red',
        Commissions: [
          makeCommission(3, 'Artist A (part 2)', 'Blue, café'),
        ],
      },
      {
        Character: 'EmptyChar',
        Commissions: [],
      },
    ]
    const keywordAliases: KeywordAliasEntry[] = [
      {
        baseKeyword: 'Sailor Uniform',
        aliases: ['水手服'],
      },
      {
        baseKeyword: 'cafe',
        aliases: ['café'],
      },
    ]
    const characterAliases: CharacterAliasEntry[] = [
      {
        characterName: 'Red',
        aliases: ['Red alias'],
      },
    ]

    expect(buildKeywordBrowseGroups(characters, keywordAliases, characterAliases)).toEqual([
      {
        character: 'Blue',
        coCharacters: ['Red'],
        keywords: ['Sailor Uniform', 'cafe'],
      },
      {
        character: 'Red',
        coCharacters: ['Blue'],
        keywords: ['cafe'],
      },
    ])

    expect(buildCreatorBrowseTerms(characters)).toEqual(['Artist A', 'Artist B'])
  })
})
