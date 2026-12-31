import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { GENERATED_FACT_SOURCE_SCHEMA_VERSION } from '@commission-index/domain'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  collectHiddenCommissionIds,
  resolveGeneratedFactSourcePath,
  validateGeneratedFactSourceSnapshot,
} from './generatedFactSource'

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
        nameZhTw: null,
        searchAliases: ['α'],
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

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('generatedFactSource', () => {
  it('validates a well-formed snapshot (with omitted, null, or UUID openingPlatePublicId) and collects hidden commission IDs', () => {
    const { content, manifest } = createValidSnapshot()
    expect(() => validateGeneratedFactSourceSnapshot(content, manifest)).not.toThrow()
    expect([
      ...collectHiddenCommissionIds(content as never),
    ]).toEqual([101])

    expect(() => validateGeneratedFactSourceSnapshot({
      ...content,
      openingPlatePublicId: null,
    }, manifest)).not.toThrow()

    expect(() => validateGeneratedFactSourceSnapshot({
      ...content,
      openingPlatePublicId: COMMISSION_PUBLIC_ID,
    }, manifest)).not.toThrow()

    expect(() => validateGeneratedFactSourceSnapshot({
      ...content,
      openingPlatePublicIds: [],
      openingPlatePublicId: null,
    }, manifest)).not.toThrow()

    expect(() => validateGeneratedFactSourceSnapshot({
      ...content,
      openingPlatePublicIds: [COMMISSION_PUBLIC_ID],
      openingPlatePublicId: COMMISSION_PUBLIC_ID,
    }, manifest)).not.toThrow()
  })

  it.each([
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
      'invalid publicId',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        c.characters[0].commissions[0].publicId = 'not-a-uuid'
      },
    ],
    [
      'invalid openingPlatePublicId',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        ;(c as Record<string, unknown>).openingPlatePublicId = 'not-a-uuid'
      },
    ],
    [
      'non-array openingPlatePublicIds',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        ;(c as Record<string, unknown>).openingPlatePublicIds = COMMISSION_PUBLIC_ID
      },
    ],
    [
      'openingPlatePublicIds exceeding max length 5',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        ;(c as Record<string, unknown>).openingPlatePublicIds = [
          '11111111-1111-4111-8111-111111111111',
          '22222222-2222-4222-8222-222222222222',
          '33333333-3333-4333-8333-333333333333',
          '44444444-4444-4444-8444-444444444444',
          '55555555-5555-4555-8555-555555555555',
          '66666666-6666-4666-8666-666666666666',
        ]
      },
    ],
    [
      'duplicate openingPlatePublicIds',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        ;(c as Record<string, unknown>).openingPlatePublicIds = [
          COMMISSION_PUBLIC_ID,
          COMMISSION_PUBLIC_ID,
        ]
      },
    ],
    [
      'invalid UUID in openingPlatePublicIds',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        ;(c as Record<string, unknown>).openingPlatePublicIds = ['not-a-uuid']
      },
    ],
    [
      'mismatched workGroupId and partNumber',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        c.characters[0].commissions[0].partNumber = 1 as never
      },
    ],
    [
      'invalid legacySeriesKind',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        c.characters[0].commissions[0].legacySeriesKind = 'invalid' as never
      },
    ],
    [
      'invalid character nameJa',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        c.characters[0].nameJa = 123 as never
      },
    ],
    [
      'invalid character nameZhTw',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        c.characters[0].nameZhTw = 456 as never
      },
    ],
    [
      'invalid character searchAliases',
      (c: ReturnType<typeof createValidSnapshot>['content']) => {
        c.characters[0].searchAliases = ['ok', 42] as never
      },
    ],
  ])('rejects snapshot with %s', (_label, mutate) => {
    const { content, manifest } = createValidSnapshot()
    mutate(content, manifest)
    expect(() => validateGeneratedFactSourceSnapshot(content, manifest)).toThrow()
  })

  it('honors FACT_SOURCE_DIR override and falls back to workspace generated directory otherwise', () => {
    const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fact-source-fixture-'))
    tempDirs.push(fixtureRoot)

    vi.stubEnv('FACT_SOURCE_DIR', fixtureRoot)
    expect(resolveGeneratedFactSourcePath('content.json')).toBe(
      path.join(fixtureRoot, 'fact-source', 'content.json'),
    )

    vi.stubEnv('FACT_SOURCE_DIR', 'generated-fixture')
    expect(resolveGeneratedFactSourcePath('content.json')).toBe(
      path.join(process.cwd(), 'apps', 'web', 'generated-fixture', 'fact-source', 'content.json'),
    )
  })
})
