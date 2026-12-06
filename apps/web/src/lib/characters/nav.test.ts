import { describe, expect, it } from 'vitest'
import {
  buildCharacterNavItems,
  buildCharacterSectionIds,
  getCharacterSlug,
  getCommissionEntryAnchorId,
} from './nav'

describe('characters nav', () => {
  it('assigns unique slugs, falls back to character-<id> on collisions/CJK, and avoids clobbering explicit character-<n> slugs', () => {
    const ids = buildCharacterSectionIds([
      { id: 1, name: 'Kanaut', sortOrder: 0 },
      { id: 2, name: 'Kanaut!', sortOrder: 1 },
      { id: 3, name: '水着キャラ', sortOrder: 2 },
      { id: 4, name: 'character-2', sortOrder: 3 },
    ])

    expect(getCharacterSlug('Kanaut')).toBe('kanaut')
    expect(ids.get('Kanaut')).toBe('kanaut')
    expect(ids.get('Kanaut!')).toBe('character-2-2')
    expect(ids.get('水着キャラ')).toBe('character-3')
    expect(ids.get('character-2')).toBe('character-2')
  })

  it('builds character nav items and entry anchors consistently', () => {
    expect(buildCharacterNavItems([
      { DisplayName: 'Kanaut' },
    ])).toEqual([
      {
        displayName: 'Kanaut',
        sectionId: 'kanaut',
        titleId: 'title-kanaut',
        sectionHash: '#kanaut',
        titleHash: '#title-kanaut',
      },
    ])
    expect(getCommissionEntryAnchorId('Kanaut', 'abc-123')).toBe('kanaut-commission-abc-123')
  })
})
