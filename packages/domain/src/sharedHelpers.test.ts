import { describe, expect, it } from 'vitest'
import { createPublicBuildInfo } from './buildInfo'
import { getLatestCommissionDate, isFutureCommissionDate } from './commissionDate'
import { parseCommissionLinksJson } from './commissionLinks'
import { dedupeKeywords, normalizeKeyword, normalizeKeywordBaseTerm, normalizeKeywordKey } from './keywordAliases'
import { buildPopularKeywordPoolFromSuggestTexts } from './popularKeywords'
import { buildCommissionTimeline, sortCommissionsByDate } from './timeline'
import { CANONICAL_UUID_PATTERN, isUuidV4 } from './uuid'

describe('domain shared helpers', () => {
  it('normalizes, dedupes, caps, and ranks keywords', () => {
    expect(normalizeKeyword('  blue \t\n dragon ')).toBe('blue dragon')
    expect(normalizeKeyword('   ')).toBe('')
    expect(normalizeKeywordKey(' Blue  Dragon ')).toBe('blue dragon')
    expect(normalizeKeywordBaseTerm('   ')).toBeNull()

    expect(dedupeKeywords([
      ' Blue  Dragon',
      'blue dragon',
      '',
      '  ',
      'Red',
      'BLUE DRAGON',
      'red ',
    ])).toEqual([
      'Blue Dragon',
      'Red',
    ])
    expect(dedupeKeywords(['a', '', 'A', 'b', 'c'], 2)).toEqual(['a', 'b'])
    expect(dedupeKeywords(new Set(['x', 'y']))).toEqual(['x', 'y'])
    expect(dedupeKeywords(['a', 'b'], 0)).toEqual([])
    expect(dedupeKeywords(['a', 'b'], -1)).toEqual([])

    expect(buildPopularKeywordPoolFromSuggestTexts([
      'Creator\tAlice (part 1)\nCreator\tBob\nKeyword\tblue\nDate\t2024',
      'Creator\tBob\nKeyword\tBlue\nCharacter\tLucia',
      'Keyword\tred\nDate\t2024',
    ], 10)).toEqual(['blue', 'Alice', 'Bob', 'Lucia', 'red'])

    expect(buildPopularKeywordPoolFromSuggestTexts([
      'Keyword\tb',
      'Keyword\tb\nKeyword\ta',
      'Keyword\tc',
    ], 2)).toEqual(['b', 'a'])
  })

  it('parses commission links JSON safely', () => {
    for (const invalid of [
      '',
      null,
      undefined,
      '[]',
      '{"a":1}',
      'not json',
    ]) {
      expect(parseCommissionLinksJson(invalid)).toEqual([])
    }
    expect(parseCommissionLinksJson('', { dropBlank: true })).toEqual([])
    expect(parseCommissionLinksJson('[" https://a.example ","",1]')).toEqual([' https://a.example ', ''])
    expect(parseCommissionLinksJson('[" https://a.example ","","  ",1]', { dropBlank: true })).toEqual(['https://a.example'])
  })

  it('validates v4 and canonical UUID patterns', () => {
    expect(isUuidV4('a1b2c3d4-e5f6-4789-a012-3456789abcde')).toBe(true)
    for (const bad of [
      'A1B2C3D4-E5F6-4789-A012-3456789ABCDE',
      'a1b2c3d4-e5f6-1789-a012-3456789abcde',
      'a1b2c3d4-e5f6-4789-c012-3456789abcde',
      'xa1b2c3d4-e5f6-4789-a012-3456789abcde',
      'a1b2c3d4-e5f6-4789-a012-3456789abcdex',
    ]) {
      expect(isUuidV4(bad)).toBe(false)
    }

    expect(CANONICAL_UUID_PATTERN.test('a1b2c3d4-e5f6-1789-a012-3456789abcde')).toBe(true)
    expect(CANONICAL_UUID_PATTERN.test('a1b2c3d4-e5f6-8789-b012-3456789abcde')).toBe(true)
    expect(CANONICAL_UUID_PATTERN.test('a1b2c3d4-e5f6-9789-a012-3456789abcde')).toBe(false)
    expect(CANONICAL_UUID_PATTERN.test('A1B2C3D4-E5F6-4789-A012-3456789ABCDE')).toBe(false)
  })

  it('sorts commissions by date desc then id desc with nulls last', () => {
    const rows = [
      { id: 1, commissionDate: '2024-01-01' },
      { id: 2, commissionDate: null },
      { id: 3, commissionDate: '2024-01-01' },
      { id: 4, commissionDate: '2025-06-01' },
      { id: 5, commissionDate: null },
    ]
    expect(rows.toSorted(sortCommissionsByDate).map(row => row.id)).toEqual([4, 3, 1, 5, 2])
  })

  it('builds timeline grouped by explicit commissionDate year ignoring fileName and undated rows', () => {
    const commission = (id: number, commissionDate: string | null, fileName = `opaque-${id}`) => ({
      id,
      publicId: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
      commissionDate,
      creatorName: null,
      fileName,
      workGroupId: null,
      partNumber: null,
      Links: [],
    })

    const timeline = buildCommissionTimeline(new Map([
      [
        'alpha',
        {
          Character: 'Alpha',
          Commissions: [
            commission(1, '2024-01-01', '19990101_wrong-year'),
            commission(2, '2024-02-01'),
            commission(3, '2024-02-01'),
            commission(4, null, '20990101_undated'),
            commission(5, ''),
          ],
        },
      ],
      [
        'beta',
        {
          Character: 'Beta',
          Commissions: [
            commission(6, '2025-06-01'),
          ],
        },
      ],
    ]))

    expect(timeline.groups.map(group => group.yearKey)).toEqual(['2025', '2024'])
    expect(timeline.groups[1].entries.map(entry => entry.commission.id)).toEqual([3, 2, 1])
    expect(timeline.navItems.map(item => item.sectionId)).toEqual(['timeline-year-2025', 'timeline-year-2024'])
  })

  it('enforces UTC+14 future commission date boundaries and year rollover', () => {
    const now = new Date('2026-10-09T12:00:00Z')
    expect(getLatestCommissionDate(now)).toBe('2026-10-10')
    expect(isFutureCommissionDate('2026-10-09', now)).toBe(false)
    expect(isFutureCommissionDate('2026-10-10', now)).toBe(false)
    expect(isFutureCommissionDate('2026-10-11', now)).toBe(true)
    expect(isFutureCommissionDate('2999-12-31', now)).toBe(true)

    const justBefore = new Date('2026-10-09T09:59:59.999Z')
    const atBoundary = new Date('2026-10-09T10:00:00Z')
    expect(getLatestCommissionDate(justBefore)).toBe('2026-10-09')
    expect(isFutureCommissionDate('2026-10-10', justBefore)).toBe(true)
    expect(getLatestCommissionDate(atBoundary)).toBe('2026-10-10')
    expect(isFutureCommissionDate('2026-10-10', atBoundary)).toBe(false)
    expect(isFutureCommissionDate('2026-10-11', atBoundary)).toBe(true)

    expect(getLatestCommissionDate(new Date('2026-12-31T11:00:00Z'))).toBe('2027-01-01')
  })

  it('never exposes a commit sha in public build info', () => {
    const meta = {
      revision: 'b889e3a673dab13609d363168df8b30637ce5a661008e446ddbfce28053250f8',
      exportedAt: '2000-01-01T00:00:00.000Z',
    }
    expect(createPublicBuildInfo(meta, '2026-10-12T00:00:00.000Z')).toEqual({
      dataRevision: meta.revision,
      dataExportedAt: meta.exportedAt,
      codeSha: null,
      builtAt: '2026-10-12T00:00:00.000Z',
    })
  })
})
