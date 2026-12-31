import { describe, expect, it } from 'vitest'
import {
  GENERATED_FACT_SOURCE_SCHEMA_VERSION,
  validateGeneratedFactSourceSnapshot,
} from './factSource'

const COMMISSION_PUBLIC_ID = '550e8400-e29b-41d4-a716-446655440000'
const COMMISSION_FILE_NAME = '20260101_artist'

function createValidSnapshot() {
  const content = {
    meta: {
      schemaVersion: GENERATED_FACT_SOURCE_SCHEMA_VERSION,
      revision: 'rev-1',
    },
    characters: [
      {
        id: 1,
        name: 'Alpha',
        nameJa: 'アルファ',
        nameZhTw: '阿爾法',
        searchAliases: ['あるふぁ', 'Alfa'],
        status: 'active',
        sortOrder: 0,
        commissions: [
          {
            id: 101,
            publicId: COMMISSION_PUBLIC_ID,
            commissionDate: '2026-01-01',
            creatorName: 'Artist',
            workGroupId: null,
            partNumber: null,
            legacySeriesKind: null,
            fileName: COMMISSION_FILE_NAME,
            Links: [],
            Hidden: true,
          },
        ],
      },
    ],
  }
  const manifest = {
    meta: {
      schemaVersion: GENERATED_FACT_SOURCE_SCHEMA_VERSION,
      revision: 'rev-1',
    },
    files: [
      {
        commissionId: 101,
        commissionFileName: COMMISSION_FILE_NAME,
        relativePath: 'source-images/example.jpg',
      },
    ],
    missing: [],
  }
  return { content, manifest }
}

describe('factSource v4 schema validation', () => {
  it('uses schema version 4 and accepts valid snapshots with localized names and searchAliases', () => {
    expect(GENERATED_FACT_SOURCE_SCHEMA_VERSION).toBe(4)

    const { content, manifest } = createValidSnapshot()
    expect(() => validateGeneratedFactSourceSnapshot(content, manifest)).not.toThrow()

    // Nullable nameJa/nameZhTw and empty searchAliases are valid.
    const nullableCharacter = {
      ...content,
      characters: [
        {
          ...content.characters[0],
          nameJa: null,
          nameZhTw: null,
          searchAliases: [],
        },
      ],
    }
    expect(() => validateGeneratedFactSourceSnapshot(nullableCharacter, manifest)).not.toThrow()
  })

  it.each([
    [
      'content schemaVersion 3',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        ;(c.meta as Record<string, unknown>).schemaVersion = 3
      },
    ],
    [
      'manifest schemaVersion 3',
      (_c: ReturnType<typeof createValidSnapshot>['content'], m: ReturnType<typeof createValidSnapshot>['manifest']) => {
        ;(m.meta as Record<string, unknown>).schemaVersion = 3
      },
    ],
    [
      'missing nameJa',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        delete (c.characters[0] as Record<string, unknown>).nameJa
      },
    ],
    [
      'non-string nameJa',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        ;(c.characters[0] as Record<string, unknown>).nameJa = 123
      },
    ],
    [
      'missing nameZhTw',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        delete (c.characters[0] as Record<string, unknown>).nameZhTw
      },
    ],
    [
      'non-string nameZhTw',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        ;(c.characters[0] as Record<string, unknown>).nameZhTw = false
      },
    ],
    [
      'missing searchAliases',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        delete (c.characters[0] as Record<string, unknown>).searchAliases
      },
    ],
    [
      'non-array searchAliases',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        ;(c.characters[0] as Record<string, unknown>).searchAliases = 'Alfa'
      },
    ],
    [
      'non-string entry in searchAliases',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        ;(c.characters[0] as Record<string, unknown>).searchAliases = ['Alfa', 42]
      },
    ],
    [
      'revision mismatch',
      (_c: ReturnType<typeof createValidSnapshot>['content'], m: ReturnType<typeof createValidSnapshot>['manifest']) => {
        m.meta.revision = 'rev-2'
      },
    ],
    [
      'missing commission in manifest',
      (_c: ReturnType<typeof createValidSnapshot>['content'], m: ReturnType<typeof createValidSnapshot>['manifest']) => {
        m.files = []
      },
    ],
    [
      'mismatched workGroupId and partNumber',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        c.characters[0].commissions[0].partNumber = 1 as never
      },
    ],
  ])('rejects snapshot with %s', (_label, mutate) => {
    const { content, manifest } = createValidSnapshot()
    mutate(content, manifest)
    expect(() => validateGeneratedFactSourceSnapshot(content, manifest)).toThrow()
  })
})
