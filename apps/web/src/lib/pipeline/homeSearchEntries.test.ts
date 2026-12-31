import type { CharacterRecord } from '@commission-index/domain'
import { CANONICAL_UUID_PATTERN } from '@commission-index/domain'
import { describe, expect, it, vi } from 'vitest'

const PUBLIC_ID_ACTIVE_DATED = '00000000-0000-4000-8000-000000000001'
const PUBLIC_ID_ACTIVE_UNDATED = '00000000-0000-4000-8000-000000000002'
const PUBLIC_ID_ARCHIVED_DATED = '00000000-0000-4000-8000-000000000003'
const PUBLIC_ID_HIDDEN = '00000000-0000-4000-8000-000000000004'

const mockRecords: CharacterRecord[] = [
  {
    id: 1,
    name: 'Alpha',
    nameJa: 'アルファ',
    nameZhTw: '阿爾法',
    searchAliases: ['アル'],
    status: 'active',
    sortOrder: 0,
    commissions: [
      {
        id: 101,
        publicId: PUBLIC_ID_ACTIVE_DATED,
        commissionDate: '2025-07-12',
        creatorName: 'Artist One',
        workGroupId: null,
        partNumber: null,
        fileName: 'secret_alpha_20250712_artist.png',
        Links: [],
        Keyword: 'Summer',
      },
      {
        id: 102,
        publicId: PUBLIC_ID_ACTIVE_UNDATED,
        commissionDate: null,
        creatorName: 'Artist Two',
        workGroupId: null,
        partNumber: null,
        fileName: 'secret_alpha_undated.png',
        Links: [],
        Keyword: 'Sketch',
      },
      {
        id: 103,
        publicId: PUBLIC_ID_HIDDEN,
        commissionDate: '2025-08-01',
        creatorName: 'Hidden Artist',
        workGroupId: null,
        partNumber: null,
        fileName: 'secret_hidden.png',
        Links: [],
        Keyword: 'Private',
        Hidden: true,
      },
    ],
  },
  {
    id: 2,
    name: 'Beta',
    nameJa: 'ベータ',
    nameZhTw: null,
    searchAliases: ['べーた'],
    status: 'archived',
    sortOrder: 1,
    commissions: [
      {
        id: 201,
        publicId: PUBLIC_ID_ARCHIVED_DATED,
        commissionDate: '2024-01-15',
        creatorName: 'Artist Three',
        workGroupId: null,
        partNumber: null,
        fileName: 'secret_beta_20240115.png',
        Links: [],
        Keyword: 'Winter',
      },
    ],
  },
]

const mockPublicRecordMap = new Map<number, CharacterRecord>(
  mockRecords.map(r => [
    r.id,
    {
      ...r,
      commissions: r.commissions.filter(c => !c.Hidden),
    },
  ]),
)

vi.mock('@data/commissionRecords', () => ({
  getCharacterRecords: () => mockRecords,
}))
vi.mock('@data/commissionData', () => ({
  getPublicCharacterRecordMap: () => mockPublicRecordMap,
}))
vi.mock('@data/creatorAliases', () => ({
  getCreatorAliasesMap: () => new Map(),
}))
vi.mock('@data/keywordAliases', () => ({
  getKeywordAliasesMap: () => new Map(),
}))
vi.mock('@lib/characters/nav', () => ({
  getCharacterSectionIdById: (_id: number, name?: string) => (name ?? '').toLowerCase(),
}))

const { buildHomeSearchEntriesArtifact } = await import('./homeSearchEntries')

describe('buildHomeSearchEntriesArtifact', () => {
  it('indexes localized names & searchAliases in searchText, emits lightweight characters metadata, and omits Hidden, internal id, and fileName', () => {
    const artifact = buildHomeSearchEntriesArtifact()
    expect(artifact.version).toMatch(/^[0-9a-f]+$/)
    expect(artifact.entries).toHaveLength(3)
    expect(artifact.characters).toEqual([
      {
        id: 1,
        sectionId: 'alpha',
        name: 'Alpha',
        nameJa: 'アルファ',
        nameZhTw: '阿爾法',
        searchAliases: ['アル'],
      },
      {
        id: 2,
        sectionId: 'beta',
        name: 'Beta',
        nameJa: 'ベータ',
        nameZhTw: null,
        searchAliases: ['べーた'],
      },
    ])

    const byPublicId = new Map(artifact.entries.map(e => [e.publicId, e]))
    expect(byPublicId.has(PUBLIC_ID_HIDDEN)).toBe(false)
    expect(byPublicId.get(PUBLIC_ID_ACTIVE_DATED)).toMatchObject({
      publicId: PUBLIC_ID_ACTIVE_DATED,
      domKey: `alpha::${PUBLIC_ID_ACTIVE_DATED}`,
      sectionId: 'alpha',
      characterId: 1,
      status: 'active',
      yearKey: '2025',
    })
    expect(byPublicId.get(PUBLIC_ID_ACTIVE_DATED)?.searchText).toContain('アルファ')
    expect(byPublicId.get(PUBLIC_ID_ACTIVE_DATED)?.searchText).toContain('阿爾法')
    expect(byPublicId.get(PUBLIC_ID_ACTIVE_DATED)?.searchText).toContain('アル')
    expect(byPublicId.get(PUBLIC_ID_ACTIVE_UNDATED)).toMatchObject({
      publicId: PUBLIC_ID_ACTIVE_UNDATED,
      domKey: `alpha::${PUBLIC_ID_ACTIVE_UNDATED}`,
      sectionId: 'alpha',
      characterId: 1,
      status: 'active',
      yearKey: null,
    })
    expect(byPublicId.get(PUBLIC_ID_ARCHIVED_DATED)).toMatchObject({
      publicId: PUBLIC_ID_ARCHIVED_DATED,
      domKey: `beta::${PUBLIC_ID_ARCHIVED_DATED}`,
      sectionId: 'beta',
      characterId: 2,
      status: 'archived',
      yearKey: '2024',
    })

    for (const entry of artifact.entries) {
      expect(CANONICAL_UUID_PATTERN.test(entry.publicId)).toBe(true)
      expect(Object.hasOwn(entry, 'id')).toBe(false)
      expect(Object.hasOwn(entry, 'fileName')).toBe(false)
      expect(entry.searchText).toBe(entry.searchText.trim())
      expect(entry.searchText).not.toContain('secret_')
      expect(entry.searchSuggest).not.toContain('secret_')
      expect(entry.searchSuggest).not.toContain('Character\t')
    }

    const serialized = JSON.parse(JSON.stringify(artifact.payload)) as {
      entries: Array<Record<string, unknown>>
      characters: Array<Record<string, unknown>>
    }
    expect(serialized.characters).toHaveLength(2)
    for (const row of serialized.entries) {
      expect(typeof row.domKey).toBe('string')
      expect(row.domKey).toBe(`${String(row.sectionId)}::${String(row.publicId)}`)
    }

    // Legacy v1 array artifact remains strictly compatible with origin/master 404 recovery.
    expect(artifact.legacyVersion).toMatch(/^[0-9a-f]+$/)
    expect(artifact.legacyEntries).toHaveLength(3)
    for (const row of artifact.legacyEntries) {
      expect(Object.hasOwn(row, 'characterId')).toBe(false)
      expect(row.domKey).toBe(`${row.sectionId}::${row.publicId}`)
      expect(row.searchSuggest).not.toContain('Character\tアルファ')
      expect(row.searchSuggest).not.toContain('Character\tアル')
    }
  })
})
