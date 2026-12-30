import type { CharacterAliasEntry, CharacterCommissions, CharacterRecord, Commission, KeywordAliasEntry } from '@commission-index/domain'
import type { CommissionWithCharacter } from './index'
import { buildCommissionData } from '@data/commissionData'
import {
  buildCreatorBrowseTerms,
  buildKeywordBrowseGroups,
  buildTagBrowseTerms,
} from '@lib/home/keywordBrowseGroups'
import { buildHomeUpdateSummary, isMilestoneCommissionCount } from '@lib/home/updateSummary'
import { describe, expect, it } from 'vitest'
import {
  collectUniqueCommissions,
  filterHiddenCommissions,
  flattenCommissions,
} from './index'

function makeCommission(overrides: Partial<Commission> = {}): CommissionWithCharacter {
  return {
    id: 1,
    publicId: '00000000-0000-4000-8000-000000000001',
    character: 'Alpha',
    fileName: '20260101_artist',
    commissionDate: '2026-01-01',
    creatorName: 'Artist',
    workGroupId: null,
    partNumber: null,
    Links: [],
    ...overrides,
  }
}

describe('commissions aggregation and hidden filtering', () => {
  it('excludes Hidden commissions when building public character data', () => {
    const records: CharacterRecord[] = [
      {
        id: 1,
        name: 'Alpha',
        status: 'active',
        sortOrder: 0,
        commissions: [
          {
            id: 1,
            publicId: '00000000-0000-4000-8000-000000000001',
            fileName: 'visible',
            commissionDate: '2026-01-02',
            creatorName: 'Artist A',
            workGroupId: null,
            partNumber: null,
            Links: [],
          },
          {
            id: 2,
            publicId: '00000000-0000-4000-8000-000000000002',
            fileName: 'hidden',
            commissionDate: '2026-01-03',
            creatorName: 'Artist B',
            workGroupId: null,
            partNumber: null,
            Links: [],
            Hidden: true,
          },
        ],
      },
    ]

    const built = buildCommissionData(records)
    expect(built).toHaveLength(1)
    expect(built[0].Commissions.map(item => item.id)).toEqual([1])
    expect(filterHiddenCommissions(built)[0].Commissions.map(item => item.id)).toEqual([1])
  })

  it('keeps independent workGroupId parts separate while deduping legacy series and previews', () => {
    const unique = collectUniqueCommissions([
      makeCommission({
        id: 1,
        publicId: '00000000-0000-4000-8000-000000000001',
        workGroupId: '11111111-1111-4111-8111-111111111111',
        partNumber: 1,
        commissionDate: '2026-01-01',
      }),
      makeCommission({
        id: 2,
        publicId: '00000000-0000-4000-8000-000000000002',
        workGroupId: '11111111-1111-4111-8111-111111111111',
        partNumber: 2,
        commissionDate: '2026-01-02',
      }),
      makeCommission({
        id: 3,
        publicId: '00000000-0000-4000-8000-000000000003',
        seriesKey: '20250101_legacy',
        legacySeriesKind: 'preview',
        seriesOrder: '1',
      }),
      makeCommission({
        id: 4,
        publicId: '00000000-0000-4000-8000-000000000004',
        seriesKey: '20250101_legacy',
        partNumber: 1,
        commissionDate: '2025-01-01',
      }),
      makeCommission({
        id: 5,
        publicId: '00000000-0000-4000-8000-000000000005',
        seriesKey: '20240101_preview',
        legacySeriesKind: 'preview',
        seriesOrder: '1',
        commissionDate: '2024-01-01',
      }),
      makeCommission({
        id: 6,
        publicId: '00000000-0000-4000-8000-000000000006',
        seriesKey: '20240101_preview',
        legacySeriesKind: 'preview',
        seriesOrder: '2',
        commissionDate: '2024-01-01',
      }),
    ])

    expect(unique.map(item => item.id)).toEqual([2, 1, 4, 6])
    expect(flattenCommissions([
      { Character: 'Alpha', Commissions: unique },
    ])).toHaveLength(4)
  })

  it('builds home update summary using total count across all characters and top 3 active entries', () => {
    const data = [
      {
        Character: 'Alpha',
        Commissions: [
          makeCommission({ id: 1, publicId: '10000000-0000-4000-8000-000000000001', commissionDate: '2026-03-01' }),
          makeCommission({ id: 2, publicId: '20000000-0000-4000-8000-000000000002', commissionDate: '2026-01-15' }),
        ],
      },
      {
        Character: 'Beta',
        Commissions: [
          makeCommission({ id: 3, publicId: '30000000-0000-4000-8000-000000000003', commissionDate: '2026-02-20' }),
          makeCommission({ id: 4, publicId: '40000000-0000-4000-8000-000000000004', commissionDate: '2026-02-10' }),
        ],
      },
      {
        Character: 'ArchivedChar',
        Commissions: [
          makeCommission({ id: 5, publicId: '50000000-0000-4000-8000-000000000005', commissionDate: '2026-04-01' }),
        ],
      },
    ]

    const summary = buildHomeUpdateSummary(data, ['Alpha', 'Beta'])
    expect(summary.totalCommissions).toBe(5)
    expect(summary.entries).toEqual([
      {
        key: '10000000-0000-4000-8000-000000000001',
        character: 'Alpha',
        href: '#alpha-1000000',
        dateLabel: '2026/03/01',
      },
      {
        key: '30000000-0000-4000-8000-000000000003',
        character: 'Beta',
        href: '#beta-3000000',
        dateLabel: '2026/02/20',
      },
      {
        key: '40000000-0000-4000-8000-000000000004',
        character: 'Beta',
        href: '#beta-4000000',
        dateLabel: '2026/02/10',
      },
    ])
    expect(isMilestoneCommissionCount(0)).toBe(false)
    expect(isMilestoneCommissionCount(50)).toBe(true)
  })

  it('groups browse keywords by character, collapses aliases, separates co-characters, and ranks creators', () => {
    const characters: CharacterCommissions[] = [
      {
        Character: 'Blue',
        Commissions: [
          makeCommission({ id: 1, creatorName: 'Artist A', Keyword: 'Blue, 水手服, Red, cafe' }),
          makeCommission({ id: 2, creatorName: 'Artist B', Keyword: 'Sailor Uniform, Red alias' }),
        ],
      },
      {
        Character: 'Red',
        Commissions: [
          makeCommission({ id: 3, creatorName: 'Artist A (part 2)', Keyword: 'Blue, café' }),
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
      {
        baseKeyword: 'Red',
        aliases: ['crimson-tag'],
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
    // Also excludes a keyword alias whose canonical baseKeyword resolves to a character name.
    const withCrossAlias: CharacterCommissions[] = [
      {
        Character: 'Blue',
        Commissions: [
          ...characters[0]!.Commissions,
          makeCommission({ id: 4, creatorName: 'Artist B', Keyword: 'crimson-tag' }),
        ],
      },
      ...characters.slice(1),
    ]
    expect(buildTagBrowseTerms(withCrossAlias, keywordAliases, characterAliases)).toEqual([
      { name: 'cafe', count: 2 },
      { name: 'Sailor Uniform', count: 2 },
    ])
  })
})
