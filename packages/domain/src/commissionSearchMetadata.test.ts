import { describe, expect, it } from 'vitest'
import {
  buildCharacterAliasesMap,
  buildCommissionSearchDomKey,
  buildCommissionSearchMetadata,
  buildCommissionSuggestionRows,
  buildCreatorAliasesMap,
  buildKeywordAliasesMap,
} from './commissionSearchMetadata'
import {
  buildPopularKeywordPoolFromSuggestionRows,
  buildPopularKeywordPoolFromSuggestTexts,
} from './popularKeywords'
import { parseSuggestionRows } from './search'

function buildMetadata(overrides: Partial<Parameters<typeof buildCommissionSearchMetadata>[0]> = {}) {
  return buildCommissionSearchMetadata({
    characterName: 'Alpha',
    commissionDate: null,
    creatorName: null,
    fileName: 'opaque-key',
    ...overrides,
  })
}

describe('commissionSearchMetadata', () => {
  it('builds core fields, date tokens, non-URL design and description while skipping raw design URLs', () => {
    const core = buildMetadata({
      commissionDate: '2024-02-15',
      creatorName: 'Artist Name',
      fileName: '20240215_artist-name',
      keyword: 'blue, dragon',
      design: 'casual outfit',
      description: 'winter scene',
    })
    expect(core.searchText).toContain('alpha')
    expect(core.searchText).toContain('artist name')
    expect(core.searchText).toContain('20240215')
    expect(core.searchText).toContain('date_y_2024')
    expect(core.searchText).toContain('date_ym_2024_02')
    expect(core.searchText).toContain('blue')
    expect(core.searchText).toContain('dragon')
    expect(core.searchText).toContain('casual outfit')
    expect(core.searchText).toContain('winter scene')
    expect(core.searchSuggestionText).toContain('Date\t2024/02')
    expect(core.searchSuggestionText).toContain('Creator\tArtist Name')

    const withUrl = buildMetadata({
      design: 'https://x.com/artist/status/123',
      description: 'winter scene',
    })
    expect(withUrl.searchText).not.toContain('x.com')
    expect(withUrl.searchText).not.toContain('https')
    expect(withUrl.searchText).toContain('winter scene')
  })

  it('expands character, creator, and keyword aliases and deduplicates normalized suggestions', () => {
    const expanded = buildMetadata({
      creatorName: 'Artist Name',
      keyword: 'blue',
      characterAliasesMap: new Map([
        [
          'alpha',
          [
            'Alfa',
            'Alpha',
            'alpha',
            'Alpha Prime',
          ],
        ],
      ]),
      creatorAliasesMap: new Map([
        [
          'Artist Name',
          ['ArtistAlias'],
        ],
      ]),
      keywordAliasesMap: new Map([
        [
          'blue',
          ['azure', 'cyan'],
        ],
      ]),
    })

    expect(expanded.searchText).toContain('alfa')
    expect(expanded.searchText).toContain('alpha prime')
    expect(expanded.searchText).toContain('artistalias')
    expect(expanded.searchText).toContain('azure')
    expect(expanded.searchText).toContain('cyan')
    expect(expanded.searchSuggestionText).toContain('Character\tAlfa')
    expect(expanded.searchSuggestionText).toContain('Character\tAlpha Prime')
    expect(expanded.searchSuggestionText).toContain('Creator\tArtist Name')
    expect(expanded.searchSuggestionText).toContain('Creator\tArtistAlias')

    const charLines = expanded.searchSuggestionText
      .split('\n')
      .filter(line => line.startsWith('Character\t') && line.toLowerCase() === 'character\talpha')
    expect(charLines).toHaveLength(1)
  })

  it('handles missing fields, legacy vs opaque fileName, creator modes, and DOM key formatting', () => {
    const minimal = buildMetadata()
    expect(minimal.searchText).not.toContain('date_')
    expect(minimal.searchSuggestionText).not.toContain('Date\t')
    expect(minimal.searchSuggestionText).not.toContain('Creator\t')

    expect(buildMetadata({ commissionDate: '2024-01-01', fileName: '19990315_legacy-file' }).searchText)
      .toContain('19990315_legacy-file')
    expect(buildMetadata({ commissionDate: '2024-01-01', fileName: 'opaque-key' }).searchText)
      .not
      .toMatch(/opaque-key/)

    const rawAndBoth = buildMetadata({
      creatorName: 'Artist Name (part 2)',
      creatorSuggestionMode: 'raw',
      creatorSearchTextMode: 'both',
    })
    expect(rawAndBoth.searchSuggestionText).toContain('Creator\tArtist Name (part 2)')
    expect(rawAndBoth.searchSuggestionText).not.toContain('Creator\tArtist Name\n')
    expect(rawAndBoth.searchText).toContain('artist name (part 2)')
    expect(rawAndBoth.searchText).toContain('artist name')

    expect(buildCommissionSearchDomKey('section-alpha', 'opaque-key')).toBe('section-alpha::opaque-key')

    const adminLike = buildMetadata({
      commissionDate: '2025-03-02',
      creatorName: 'Artist Name',
      creatorAliasesMap: buildCreatorAliasesMap([
        {
          creatorName: 'artist name',
          aliases: ['A. Name'],
        },
      ], { caseInsensitive: true }),
      includeDelimitedDate: true,
      includeSuggestions: false,
      caseInsensitiveCreatorAliases: true,
    })
    expect(adminLike.searchText).toContain('2025-03-02')
    expect(adminLike.searchText).toContain('20250302')
    expect(adminLike.searchText).toContain('a. name')
    expect(adminLike.searchSuggestionText).toBe('')

    expect(buildCharacterAliasesMap([
      {
        characterName: '  Alpha  ',
        aliases: ['Alfa'],
      },
    ]).get('alpha')).toEqual(['Alfa'])
    expect(buildKeywordAliasesMap([
      {
        baseKeyword: '  Blue Sky ',
        aliases: ['Azure'],
      },
    ]).get('blue sky')).toEqual(['Azure'])
  })

  it('produces identical suggestion rows and keyword rankings to parseSuggestionRows(searchSuggestionText)', () => {
    const inputs = [
      {
        characterName: 'Sky (preview)',
        commissionDate: '2025-04-01',
        creatorName: 'Artist (part 2)',
        keyword: 'Sky, Sky (preview), Sunset (part 1), Sunset',
        characterAliasesMap: buildCharacterAliasesMap([
          {
            characterName: 'Sky (preview)',
            aliases: ['Sky', 'Azure (part 3)'],
          },
        ]),
        creatorAliasesMap: buildCreatorAliasesMap([
          {
            creatorName: 'Artist',
            aliases: ['Artist (preview)', 'ArtAlias'],
          },
        ]),
        keywordAliasesMap: buildKeywordAliasesMap([
          {
            baseKeyword: 'Sunset',
            aliases: ['Dusk (preview)', 'Dusk'],
          },
        ]),
        creatorSuggestionMode: 'raw' as const,
      },
      {
        characterName: 'Moon',
        commissionDate: '2025-04-02',
        creatorName: 'Artist',
        keyword: 'Sky, Dusk',
        creatorSuggestionMode: 'normalized' as const,
      },
      {
        characterName: 'Alpha\nBeta',
        commissionDate: '2025-04-03',
        creatorName: 'Creator\r\nLine',
        keyword: 'Tag',
        characterAliasesMap: buildCharacterAliasesMap([
          {
            characterName: 'Alpha\nBeta',
            aliases: ['AliasOne\nAliasTwo'],
          },
        ]),
        creatorSuggestionMode: 'normalized' as const,
      },
    ]

    for (const input of inputs) {
      const fromDirect = buildCommissionSuggestionRows(input)
      const fromParsed = parseSuggestionRows(buildCommissionSearchMetadata(input).searchSuggestionText)
      expect([
        ...fromDirect.entries(),
      ]).toEqual([
        ...fromParsed.entries(),
      ])
    }
    expect(buildCommissionSuggestionRows(inputs[2]).has('alpha')).toBe(true)
    expect(buildCommissionSuggestionRows(inputs[2]).has('alpha\nbeta')).toBe(false)

    // First-seen source wins after suffix cleanup (`Character\tSky (preview)` beats `Keyword\tSky`).
    const firstRows = buildCommissionSuggestionRows(inputs[0])
    expect(firstRows.get('sky')).toEqual({ source: 'Character', term: 'Sky' })
    expect(firstRows.get('sunset')).toEqual({ source: 'Keyword', term: 'Sunset' })
    expect(firstRows.get('dusk')).toEqual({ source: 'Keyword', term: 'Dusk' })
    expect(firstRows.get('artist')).toEqual({ source: 'Creator', term: 'Artist' })

    // Popular keyword ranking matches 1:1 between direct rows and suggestText parsing.
    const directPool = buildPopularKeywordPoolFromSuggestionRows(
      inputs.map(input => buildCommissionSuggestionRows(input)),
      20,
    )
    const textPool = buildPopularKeywordPoolFromSuggestTexts(
      inputs.map(input => buildCommissionSearchMetadata(input).searchSuggestionText),
      20,
    )
    expect(directPool).toEqual(textPool)
  })

  it('indexes localized character names and searchAliases with deduplication across metadata and suggestion rows', () => {
    const input = {
      characterName: 'Saber',
      characterNameJa: ' セイバー ',
      characterNameZhTw: '阿爾托莉雅',
      characterSearchAliases: [
        'saber',
        'セイバー',
        'せいばー',
        'Altria',
        'altria',
      ],
      commissionDate: '2026-01-15',
      creatorName: 'Artist',
      keyword: 'knight',
      characterAliasesMap: buildCharacterAliasesMap([
        {
          characterName: 'Saber',
          aliases: ['Altria', 'Artoria'],
        },
      ]),
    }

    const metadata = buildCommissionSearchMetadata(input)
    expect(metadata.searchText).toContain('saber セイバー 阿爾托莉雅 せいばー altria artoria')

    const characterLines = metadata.searchSuggestionText
      .split('\n')
      .filter(line => line.startsWith('Character\t'))
    expect(characterLines).toEqual([
      'Character\tSaber',
      'Character\tセイバー',
      'Character\t阿爾托莉雅',
      'Character\tせいばー',
      'Character\tAltria',
      'Character\tArtoria',
    ])

    const fromDirect = buildCommissionSuggestionRows(input)
    const fromParsed = parseSuggestionRows(metadata.searchSuggestionText)
    expect(Array.from(fromDirect.entries())).toEqual(Array.from(fromParsed.entries()))

    // Identical localized names (e.g. AZKi) are deduplicated cleanly.
    const sameScript = buildCommissionSearchMetadata({
      characterName: 'AZKi',
      characterNameJa: 'AZKi',
      characterNameZhTw: 'azki',
      characterSearchAliases: ['あずき'],
      commissionDate: null,
      creatorName: null,
    })
    expect(sameScript.searchText.trim()).toBe('azki あずき')
    expect(sameScript.searchSuggestionText).toBe('Character\tAZKi\nCharacter\tあずき')
  })
})
