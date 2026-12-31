import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DEFAULT_WEB_LOCALE, WEB_LOCALES } from '@config/locales'
import { describe, expect, it } from 'vitest'
import {
  buildCharacterNavItems,
  buildCharacterSectionIds,
  buildCommissionEntryAnchorIds,
  getCharacterSectionIdById,
  getCharacterSlug,
  getCommissionEntryAnchorId,
  getCommissionEntryAnchorIdByCharacterId,
} from './nav'

const pagesDir = fileURLToPath(new URL('../../pages', import.meta.url))

describe('characters nav', () => {
  it('has a static page for every non-default locale', () => {
    for (const locale of WEB_LOCALES) {
      if (locale === DEFAULT_WEB_LOCALE)
        continue

      expect(existsSync(`${pagesDir}/${locale}/index.astro`), `missing pages/${locale}/index.astro`).toBe(true)
    }
  })
  it('assigns unique slugs keyed by character id, falls back to character-<id> on collisions/CJK, and avoids clobbering explicit character-<n> slugs', () => {
    const ids = buildCharacterSectionIds([
      { id: 1, name: 'Kanaut', sortOrder: 0 },
      { id: 2, name: 'Kanaut!', sortOrder: 1 },
      { id: 3, name: '水着キャラ', sortOrder: 2 },
      { id: 4, name: 'character-2', sortOrder: 3 },
    ])

    expect(getCharacterSlug('Kanaut')).toBe('kanaut')
    expect(ids.get(1)).toBe('kanaut')
    expect(ids.get(2)).toBe('character-2-2')
    expect(ids.get(3)).toBe('character-3')
    expect(ids.get(4)).toBe('character-2')
  })

  it('builds character nav items and entry anchors consistently by characterId', () => {
    expect(buildCharacterNavItems([
      { id: 1, name: 'Kanaut' },
    ])).toEqual([
      {
        displayName: 'Kanaut',
        sectionId: 'kanaut',
        titleId: 'title-kanaut',
        sectionHash: '#kanaut',
        titleHash: '#title-kanaut',
      },
    ])
    expect(getCharacterSectionIdById(999, 'Kanaut')).toBe('kanaut')
    expect(getCharacterSectionIdById(999)).toBe('character-999')
    expect(getCommissionEntryAnchorIdByCharacterId(999, '89624188-2054-4ad7-975a-e025e8baa6b3', 'Kanaut')).toBe('kanaut-8962418')
    expect(getCommissionEntryAnchorId('Kanaut', '89624188-2054-4ad7-975a-e025e8baa6b3')).toBe('kanaut-8962418')
    expect(getCommissionEntryAnchorId('Kanaut', 'abc-123')).toBe('kanaut-abc123')
  })

  it('builds unique 7-char short hash anchors, extends colliding prefixes, and avoids reserved ids', () => {
    const anchors = buildCommissionEntryAnchorIds([
      {
        id: 1,
        name: 'Studio K',
        sortOrder: 0,
        commissions: [
          { id: 1, publicId: '89624188-2054-4ad7-975a-e025e8baa6b3' },
          { id: 2, publicId: '8962418f-1111-4000-8000-000000000002' },
        ],
      },
      {
        id: 2,
        name: 'Kanaut',
        sortOrder: 1,
        commissions: [
          { id: 3, publicId: '20260115-0000-4000-8000-000000000003', commissionDate: '2026-01-15' },
          // Shares the 7-char prefix `2026011`, forcing id 3 to len 8 where `kanaut-20260115` is reserved as a legacy date anchor.
          { id: 8, publicId: '2026011a-0000-4000-8000-000000000008' },
          { id: 4, publicId: 'abcdef10-0000-4000-8000-000000000004' },
        ],
      },
      {
        id: 3,
        name: 'Kanaut abcdef1',
        sortOrder: 2,
        commissions: [],
      },
      {
        id: 4,
        name: 'Cross Char',
        sortOrder: 3,
        commissions: [
          { id: 5, publicId: '8962418a-2222-4000-8000-000000000005' },
          { id: 6, publicId: '12345670-0000-4000-8000-000000000006' },
          { id: 7, publicId: '1234567f-0000-4000-8000-000000000007', Hidden: true },
        ],
      },
    ])

    expect(anchors.get('89624188-2054-4ad7-975a-e025e8baa6b3')).toBe('studio-k-89624188')
    expect(anchors.get('8962418f-1111-4000-8000-000000000002')).toBe('studio-k-8962418f')
    expect(anchors.get('8962418a-2222-4000-8000-000000000005')).toBe('cross-char-8962418a')
    expect(anchors.get('20260115-0000-4000-8000-000000000003')).toBe('kanaut-202601150')
    expect(anchors.get('2026011a-0000-4000-8000-000000000008')).toBe('kanaut-2026011a')
    expect(anchors.get('abcdef10-0000-4000-8000-000000000004')).toBe('kanaut-abcdef10')
    expect(anchors.get('12345670-0000-4000-8000-000000000006')).toBe('cross-char-1234567')
    expect(anchors.has('1234567f-0000-4000-8000-000000000007')).toBe(false)
  })
})
