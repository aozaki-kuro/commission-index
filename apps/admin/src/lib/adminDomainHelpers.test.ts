import type { AdminCommissionSearchRow, CharacterRow, CreatorAliasRow } from '@commission-index/domain'
import { createSearchIndex, getMatchedEntryIds } from '@commission-index/domain'
import { describe, expect, it } from 'vitest'
import { makeCharacter } from '../test/fixtures'
import { findDuplicateCommissionHints } from './duplicateCommissionHints'
import { normalizeLinkUrl, rankPopularCommissions } from './popularCommissions'
import { buildAdminCommissionSearchEntries } from './search/adminCommissionSearch'
import { rankUnpublishedInterest } from './unpublishedInterest'

function row(id: number, overrides: Partial<AdminCommissionSearchRow> = {}): AdminCommissionSearchRow {
  return {
    id,
    publicId: `public-${id}`,
    characterId: 1,
    characterName: 'Aster',
    commissionDate: '2026-01-01',
    creatorName: null,
    workGroupId: null,
    partNumber: null,
    fileName: `asset-${id}`,
    links: '[]',
    hidden: false,
    ...overrides,
  }
}

describe('admin domain ranking and search helpers', () => {
  it('normalizes link URLs and ranks popular commissions by clicks, votes, then date', () => {
    expect(normalizeLinkUrl('http://www.Twitter.com/Artist/status/1/')).toBe(normalizeLinkUrl('https://x.com/artist/status/1'))
    expect(normalizeLinkUrl('https://www.pixiv.net/artworks/9#top')).toBe('pixiv.net/artworks/9')
    expect(normalizeLinkUrl('https://www.hedaoapp.com/goods?pid=1')).not.toBe(normalizeLinkUrl('https://www.hedaoapp.com/goods?pid=2'))

    const rows = [
      row(1, {
        links: JSON.stringify(['https://twitter.com/a/status/1', 'https://www.hedaoapp.com/goods?pid=1']),
        commissionDate: '2026-01-01',
      }),
      row(2, {
        links: JSON.stringify(['https://www.pixiv.net/artworks/2']),
        commissionDate: '2026-02-01',
      }),
      row(3, {
        links: JSON.stringify(['https://www.pixiv.net/artworks/2']),
        commissionDate: '2026-03-01',
      }),
      row(4, { links: '[]', commissionDate: '2026-04-01' }),
      row(5, {
        links: JSON.stringify(['https://example.com/never-clicked']),
      }),
      row(6, { links: 'not json' }),
    ]
    const clicks = [
      { url: 'https://x.com/a/status/1', count: 5 },
      { url: 'https://hedaoapp.com/goods?pid=1', count: 4 },
      { url: 'https://www.pixiv.net/artworks/2/', count: 6 },
      { url: 'https://odaibako.net/u/someone', count: 99 },
    ]
    const votes = { 'public-4': 3, 'public-2': 1, 'public-deleted': 8 }

    expect(rankPopularCommissions(rows, clicks, votes).map(({ row: r, clicks: c, votes: v }) => [r.id, c, v])).toEqual([
      [1, 9, 0],
      [2, 6, 1],
      [3, 6, 0],
      [4, 0, 3],
    ])
    expect(rankPopularCommissions(rows, clicks, votes, 2)).toHaveLength(2)
  })

  it('ranks voted unpublished works without source links by votes then newest date', () => {
    const rows = [
      row(1, { links: '[]', commissionDate: '2026-01-01' }),
      row(2, { links: '["https://example.com/2"]' }),
      row(3, { links: '', commissionDate: '2026-03-01' }),
      row(4, { links: '[]', commissionDate: '2026-02-01' }),
      row(5, { links: 'not json' }),
      row(6, { links: '[]' }),
      row(7, { links: '[""]' }),
    ]
    const counts = {
      'public-1': 2,
      'public-2': 9,
      'public-3': 2,
      'public-4': 5,
      'public-5': 1,
      'public-7': 1,
      'public-deleted': 4,
    }

    expect(rankUnpublishedInterest(rows, counts).map(({ row: r, votes }) => [r.id, votes])).toEqual([
      [4, 5],
      [3, 2],
      [1, 2],
      [7, 1],
      [5, 1],
    ])
    expect(rankUnpublishedInterest(rows, counts, 2).map(({ row: r }) => r.id)).toEqual([4, 3])
  })

  it('indexes explicit search metadata and never indexes opaque storage filenames', () => {
    const aliases: CreatorAliasRow[] = [
      {
        creatorName: 'artist name',
        aliases: ['A. Name'],
        commissionCount: 1,
      },
    ]
    const [dated] = buildAdminCommissionSearchEntries([
      row(4, {
        characterId: 2,
        characterName: 'Sakura',
        fileName: 'opaque-object-key',
        commissionDate: '2025-03-02',
        creatorName: 'Artist Name',
        design: 'Summer dress',
        description: 'Beach scene',
        keyword: 'blue sky',
      }),
    ], aliases)

    expect(dated?.searchText).toContain('2025-03-02')
    expect(dated?.searchText).toContain('20250302')
    expect(dated?.searchText).toContain('date_y_2025')
    expect(dated?.searchText).toContain('date_ym_2025_03')
    expect(dated?.searchText).toContain('artist name')
    expect(dated?.searchText).toContain('a. name')
    expect(dated?.searchText).not.toContain('opaque-object-key')

    const [undated] = buildAdminCommissionSearchEntries([
      row(5, {
        characterName: 'Sakura',
        commissionDate: null,
        creatorName: null,
        fileName: 'private-storage-key',
        description: 'Beach scene',
      }),
    ], [])
    expect(undated?.searchText).toContain('sakura')
    expect(undated?.searchText).toContain('beach scene')
    expect(undated?.searchText).not.toContain('private-storage-key')

    // Reuses per-row cached entries when unrelated rows change and avoids duplicating date/creator tokens.
    expect(dated?.searchText.match(/20250302/g)).toHaveLength(1)
    expect(dated?.searchText.match(/a\. name/g)).toHaveLength(1)
    const rowA = row(10, { characterName: 'Alpha', keyword: 'sun' })
    const rowB = row(11, { characterName: 'Beta', keyword: 'moon' })
    const firstPass = buildAdminCommissionSearchEntries([rowA, rowB], aliases)
    const secondPass = buildAdminCommissionSearchEntries([
      rowA,
      { ...rowB, keyword: 'star' },
    ], aliases)
    expect(secondPass[0]).toBe(firstPass[0])
    expect(secondPass[1]).not.toBe(firstPass[1])

    // Indexes character localized names + searchAliases, folds kana on search, and invalidates cache when characters change.
    const rowC = row(12, { characterId: 7, characterName: 'Hanabasami Kyo' })
    const initialChars: CharacterRow[] = [
      makeCharacter(7, {
        name: 'Hanabasami Kyo',
        nameJa: '花鋏キョウ',
        nameZhTw: '花鋏鏡',
        searchAliases: ['Kyo-chan'],
      }),
    ]
    const initialEntries = buildAdminCommissionSearchEntries([rowC], aliases, initialChars)
    expect(initialEntries[0]?.searchText).toContain('花鋏キョウ')
    expect(initialEntries[0]?.searchText).toContain('花鋏鏡')
    expect(initialEntries[0]?.searchText).toContain('kyo-chan')

    const index = createSearchIndex(initialEntries)
    expect(getMatchedEntryIds('花鋏きょう', index)).toEqual(new Set([12]))
    expect(getMatchedEntryIds('花鋏鏡', index)).toEqual(new Set([12]))
    expect(getMatchedEntryIds('kyo-chan', index)).toEqual(new Set([12]))

    const updatedChars: CharacterRow[] = [
      makeCharacter(7, {
        name: 'Hanabasami Kyo',
        nameJa: '花鋏キョウ',
        nameZhTw: null,
        searchAliases: ['Kyokyo'],
      }),
    ]
    const updatedEntries = buildAdminCommissionSearchEntries([rowC], aliases, updatedChars)
    expect(updatedEntries[0]).not.toBe(initialEntries[0])
    expect(updatedEntries[0]?.searchText).toContain('kyokyo')
    expect(updatedEntries[0]?.searchText).not.toContain('kyo-chan')
  })

  it('favors precision in duplicate hints and keeps multi-part entries distinct', () => {
    const commissions: AdminCommissionSearchRow[] = [
      row(1, {
        characterName: 'Sakura',
        commissionDate: '2025-03-02',
        creatorName: 'Artist',
        keyword: 'dress, smile',
      }),
      row(2, {
        characterName: 'Sakura',
        commissionDate: '2025-03-02',
        creatorName: 'Other Artist',
        keyword: 'dress',
      }),
      row(3, {
        characterName: 'Sakura',
        commissionDate: '2025-03-02',
        creatorName: 'Artist (part 2)',
        keyword: 'dress, smile',
      }),
      row(8, { characterName: 'Sakura', commissionDate: '2025-03-02', creatorName: null }),
    ]

    expect(findDuplicateCommissionHints({
      characterId: 1,
      commissionDate: null,
      creatorName: 'Artist',
      commissions,
    })).toEqual([])
    expect(findDuplicateCommissionHints({
      characterId: 1,
      commissionDate: '2025-03-02',
      creatorName: '',
      commissions,
    })).toEqual([])
    expect(findDuplicateCommissionHints({
      characterId: 1,
      commissionDate: '2025-03-02',
      creatorName: 'New Artist',
      commissions,
      keyword: 'dress',
    })).toEqual([])
    expect(findDuplicateCommissionHints({
      characterId: 1,
      commissionId: 1,
      commissionDate: '2025-03-02',
      creatorName: 'Artist',
      commissions,
    })).toEqual([])

    const matches = findDuplicateCommissionHints({
      characterId: 1,
      commissionDate: '2025-03-02',
      creatorName: ' Artist ',
      commissions,
      keyword: 'dress, smile',
    })
    expect(matches).toHaveLength(1)
    expect(matches[0]).toMatchObject({
      commissionId: 1,
      reasons: [
        'Same character',
        'Same date 2025-03-02',
        'Same creator',
        'Shared keyword: dress, smile',
      ],
    })

    const workGroupId = '9d2c7e2b-fbc4-4fe3-96a5-e62144a83c12'
    const grouped = [
      row(20, {
        commissionDate: '2025-03-02',
        creatorName: 'Artist',
        workGroupId,
        partNumber: 1,
      }),
    ]
    expect(findDuplicateCommissionHints({
      characterId: 1,
      commissionDate: '2025-03-02',
      creatorName: 'Artist',
      workGroupId,
      partNumber: 2,
      commissions: grouped,
    })).toEqual([])
    expect(findDuplicateCommissionHints({
      characterId: 1,
      commissionDate: '2025-03-02',
      creatorName: 'Artist',
      workGroupId,
      partNumber: 1,
      commissions: grouped,
    })).toHaveLength(1)
  })
})
