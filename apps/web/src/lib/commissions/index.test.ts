import type { CharacterRecord, Commission, KeywordAliasEntry } from '@commission-index/domain'
import type { CommissionWithCharacter } from './index'
import { buildCommissionData } from '@data/commissionData'
import { buildTagBrowseTerms } from '@lib/home/keywordBrowseGroups'
import { buildHomeUpdateSummary, isMilestoneCommissionCount } from '@lib/home/updateSummary'
import { describe, expect, it } from 'vitest'
import { collectUniqueCommissions, filterHiddenCommissions, flattenCommissions } from './index'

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
        nameJa: null,
        nameZhTw: null,
        searchAliases: [],
        status: 'active',
        sortOrder: 0,
        commissions: [
          makeCommission({ id: 1, fileName: 'visible', commissionDate: '2026-01-02' }),
          makeCommission({
            id: 2,
            publicId: '00000000-0000-4000-8000-000000000002',
            fileName: 'hidden',
            Hidden: true,
          }),
        ],
      },
    ]
    const built = buildCommissionData(records)
    expect(built[0]!.Commissions.map(i => i.id)).toEqual([1])
    expect(filterHiddenCommissions(built)[0]!.Commissions.map(i => i.id)).toEqual([1])
  })

  it('keeps independent workGroupId parts separate while deduping legacy series and previews', () => {
    const unique = collectUniqueCommissions([
      makeCommission({
        id: 1,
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
    expect(unique.map(i => i.id)).toEqual([2, 1, 4, 6])
    expect(flattenCommissions([
      { Character: 'Alpha', Commissions: unique },
    ])).toHaveLength(4)
  })

  it('builds home update summary using total count across all characters and top 3 active entries', () => {
    const records: CharacterRecord[] = [
      {
        id: 1,
        name: 'Alpha',
        nameJa: 'アルファ',
        nameZhTw: '阿爾法',
        searchAliases: [],
        status: 'active',
        sortOrder: 0,
        commissions: [
          makeCommission({ id: 1, publicId: '10000000-0000-4000-8000-000000000001', commissionDate: '2026-03-01' }),
          makeCommission({ id: 2, publicId: '20000000-0000-4000-8000-000000000002', commissionDate: '2026-01-15' }),
        ],
      },
      {
        id: 2,
        name: 'Beta',
        nameJa: 'ベータ',
        nameZhTw: null,
        searchAliases: [],
        status: 'active',
        sortOrder: 1,
        commissions: [
          makeCommission({ id: 3, publicId: '30000000-0000-4000-8000-000000000003', commissionDate: '2026-02-20' }),
          makeCommission({ id: 4, publicId: '40000000-0000-4000-8000-000000000004', commissionDate: '2026-02-10' }),
        ],
      },
      {
        id: 3,
        name: 'ArchivedChar',
        nameJa: null,
        nameZhTw: null,
        searchAliases: [],
        status: 'archived',
        sortOrder: 2,
        commissions: [
          makeCommission({ id: 5, publicId: '50000000-0000-4000-8000-000000000005', commissionDate: '2026-04-01' }),
        ],
      },
    ]
    const summary = buildHomeUpdateSummary(records, [1, 2])
    expect(summary.totalCommissions).toBe(5)
    expect(summary.entries).toEqual([
      {
        key: '10000000-0000-4000-8000-000000000001',
        characterId: 1,
        character: 'Alpha',
        characterNames: { name: 'Alpha', nameJa: 'アルファ', nameZhTw: '阿爾法' },
        href: '#alpha-1000000',
        dateLabel: '2026/03/01',
      },
      {
        key: '30000000-0000-4000-8000-000000000003',
        characterId: 2,
        character: 'Beta',
        characterNames: { name: 'Beta', nameJa: 'ベータ', nameZhTw: null },
        href: '#beta-3000000',
        dateLabel: '2026/02/20',
      },
      {
        key: '40000000-0000-4000-8000-000000000004',
        characterId: 2,
        character: 'Beta',
        characterNames: { name: 'Beta', nameJa: 'ベータ', nameZhTw: null },
        href: '#beta-4000000',
        dateLabel: '2026/02/10',
      },
    ])
    expect(isMilestoneCommissionCount(0)).toBe(false)
    expect(isMilestoneCommissionCount(50)).toBe(true)
  })

  it('builds secondary tag browse counts collapsing keyword aliases and excluding canonical, localized character names, and search aliases', () => {
    const characters: CharacterRecord[] = [
      {
        id: 1,
        name: 'Blue',
        nameJa: 'ブルー',
        nameZhTw: '藍',
        searchAliases: [],
        status: 'active',
        sortOrder: 0,
        commissions: [
          makeCommission({ id: 1, Keyword: 'Blue, ブルー, 藍, 水手服, Red, cafe' }),
          makeCommission({ id: 2, Keyword: 'Sailor Uniform, Red alias, レッド' }),
          makeCommission({ id: 4, Keyword: 'crimson-tag' }),
        ],
      },
      {
        id: 2,
        name: 'Red',
        nameJa: 'レッド',
        nameZhTw: '紅',
        searchAliases: ['Red alias'],
        status: 'active',
        sortOrder: 1,
        commissions: [
          makeCommission({ id: 3, Keyword: 'Blue, 紅, café' }),
        ],
      },
      {
        id: 3,
        name: 'EmptyChar',
        nameJa: null,
        nameZhTw: null,
        searchAliases: [],
        status: 'active',
        sortOrder: 2,
        commissions: [],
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
    expect(buildTagBrowseTerms(characters, keywordAliases)).toEqual([
      { name: 'cafe', count: 2 },
      { name: 'Sailor Uniform', count: 2 },
    ])
  })
})
