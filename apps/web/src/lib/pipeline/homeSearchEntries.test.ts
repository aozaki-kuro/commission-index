import type { CharacterCommissions, CharacterRecord } from '@commission-index/domain'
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

const mockCommissionMap = new Map<string, CharacterCommissions>(
  mockRecords.map(r => [
    r.name,
    {
      Character: r.name,
      Commissions: r.commissions.filter(c => !c.Hidden),
    },
  ]),
)

vi.mock('@data/commissionRecords', () => ({
  getCharacterRecords: () => mockRecords,
}))
vi.mock('@data/commissionData', () => ({
  getCommissionDataMap: () => mockCommissionMap,
}))
vi.mock('@data/characterAliases', () => ({
  getCharacterAliasesMap: () => new Map(),
}))
vi.mock('@data/creatorAliases', () => ({
  getCreatorAliasesMap: () => new Map(),
}))
vi.mock('@data/keywordAliases', () => ({
  getKeywordAliasesMap: () => new Map(),
}))
vi.mock('@lib/characters/nav', () => ({
  getCharacterSectionId: (name: string) => name.toLowerCase(),
}))

const { buildHomeSearchEntriesArtifact } = await import('./homeSearchEntries')

describe('buildHomeSearchEntriesArtifact', () => {
  it('enriches public search entries with domKey & trimmed searchText while omitting Hidden, internal id, and fileName', () => {
    const artifact = buildHomeSearchEntriesArtifact()
    expect(artifact.version).toMatch(/^[0-9a-f]+$/)
    expect(artifact.entries).toHaveLength(3)

    const byPublicId = new Map(artifact.entries.map(e => [e.publicId, e]))
    expect(byPublicId.has(PUBLIC_ID_HIDDEN)).toBe(false)
    expect(byPublicId.get(PUBLIC_ID_ACTIVE_DATED)).toMatchObject({
      publicId: PUBLIC_ID_ACTIVE_DATED,
      domKey: `alpha::${PUBLIC_ID_ACTIVE_DATED}`,
      sectionId: 'alpha',
      status: 'active',
      yearKey: '2025',
    })
    expect(byPublicId.get(PUBLIC_ID_ACTIVE_UNDATED)).toMatchObject({
      publicId: PUBLIC_ID_ACTIVE_UNDATED,
      domKey: `alpha::${PUBLIC_ID_ACTIVE_UNDATED}`,
      sectionId: 'alpha',
      status: 'active',
      yearKey: null,
    })
    expect(byPublicId.get(PUBLIC_ID_ARCHIVED_DATED)).toMatchObject({
      publicId: PUBLIC_ID_ARCHIVED_DATED,
      domKey: `beta::${PUBLIC_ID_ARCHIVED_DATED}`,
      sectionId: 'beta',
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
    }

    // Legacy deployed client strict validator (origin/master fallback compatibility):
    // requires non-empty string `domKey === "${sectionId}::${publicId}"` on every emitted JSON row.
    const serialized = JSON.parse(JSON.stringify(artifact.entries)) as Array<Record<string, unknown>>
    for (const row of serialized) {
      expect(typeof row.domKey).toBe('string')
      expect(row.domKey).toBe(`${String(row.sectionId)}::${String(row.publicId)}`)
    }
  })
})
