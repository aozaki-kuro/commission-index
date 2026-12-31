import type Fuse from 'fuse.js'
import type { SearchEntryLike, SearchIndexLike, Suggestion, SuggestionEntryLike } from './search'
import { describe, expect, it, vi } from 'vitest'
import {
  buildDateSearchTokensFromCompactDate,
  normalizeDateQueryToken,
  parseDateSearchInput,
} from './dateSearch'
import {
  applySuggestionToQuery,
  buildRelatedSuggestionTermsMap,
  collectSuggestions,
  createSearchFuse,
  createSearchIndex,
  filterSuggestions,
  foldJapaneseKana,
  getMatchedEntryIds,
  hydrateSearchIndexFuse,
  isExactSuggestionMatch,
  normalizeQuotedTokenBoundary,
  normalizeSuggestionTerm,
  parseSuggestionInputState,
  parseSuggestionRows,
  resolveSuggestionContextMatchedIds,
} from './search'

type Entry = SearchEntryLike

const sortedIds = (ids: Set<number>) => [...ids].sort((a, b) => a - b)

function buildStrictIndex(entries: Entry[], fuse: Fuse<Entry> | null = null): SearchIndexLike<Entry> {
  return {
    ...createSearchIndex(entries),
    fuse,
  }
}

describe('search strict and fuzzy matching', () => {
  const entries: Entry[] = [
    { id: 1, searchText: 'lucia blue dragon' },
    { id: 2, searchText: 'lucia red dragon' },
    { id: 3, searchText: 'max red wolf' },
    { id: 4, searchText: 'alpha date_ym_2024_02 date_y_2024' },
  ]
  const index = buildStrictIndex(entries)

  it('matches word boundaries, prefixes, exact-over-prefix priority, case/date normalization, and empty queries', async () => {
    expect(sortedIds(getMatchedEntryIds('max', index))).toEqual([3])
    expect(sortedIds(getMatchedEntryIds('luc', index))).toEqual([1, 2])
    expect(sortedIds(getMatchedEntryIds('dra', index))).toEqual([1, 2])
    expect(sortedIds(getMatchedEntryIds('LUCIA', index))).toEqual([1, 2])
    expect(sortedIds(getMatchedEntryIds('2024/02', index))).toEqual([4])
    expect(sortedIds(getMatchedEntryIds('2024', index))).toEqual([4])

    const prefixEntries: Entry[] = [
      { id: 1, searchText: 'lucia' },
      { id: 2, searchText: 'lucian' },
    ]
    expect(sortedIds(getMatchedEntryIds('lucia', buildStrictIndex(prefixEntries)))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('luci', buildStrictIndex(prefixEntries)))).toEqual([1, 2])
    expect(sortedIds(getMatchedEntryIds('lucia', buildStrictIndex([prefixEntries[1]])))).toEqual([2])
    expect(sortedIds(getMatchedEntryIds('lucia', buildStrictIndex([])))).toEqual([])

    const warm = buildStrictIndex(entries, await createSearchFuse(entries))
    for (const currentIndex of [index, warm]) {
      for (const blank of ['', '   ', '|']) {
        expect(sortedIds(getMatchedEntryIds(blank, currentIndex))).toEqual([1, 2, 3, 4])
      }
    }
  })

  it('supports implicit AND, | OR-of-AND precedence, negation, and quoted/negated phrases', async () => {
    const phraseIndex = buildStrictIndex([
      ...entries,
      { id: 5, searchText: 'dragon blue' },
    ])
    expect(sortedIds(getMatchedEntryIds('blue dragon', index))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('blue | wolf', index))).toEqual([1, 3])
    expect(sortedIds(getMatchedEntryIds('dragon !red', index))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('!dragon', index))).toEqual([3, 4])
    expect(sortedIds(getMatchedEntryIds('blue | !dragon', index))).toEqual([1, 3, 4])
    expect(sortedIds(getMatchedEntryIds('"red dragon"', index))).toEqual([2])
    expect(sortedIds(getMatchedEntryIds('!"blue dragon"', phraseIndex))).toEqual([2, 3, 4, 5])
    expect(sortedIds(getMatchedEntryIds('lucia !"blue dragon"', phraseIndex))).toEqual([2])
    expect(sortedIds(getMatchedEntryIds('"blue dragon"', phraseIndex))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('!blue', phraseIndex))).toEqual([2, 3, 4])

    const orEntries: Entry[] = [
      { id: 1, searchText: 'blue' },
      { id: 2, searchText: 'wolf red' },
      { id: 3, searchText: 'red' },
      { id: 4, searchText: 'blue sky' },
    ]
    const orIndex = buildStrictIndex(orEntries)
    expect(sortedIds(getMatchedEntryIds('blue | wolf red', orIndex))).toEqual([1, 2, 4])
    expect(sortedIds(getMatchedEntryIds('blue !sky | red', orIndex))).toEqual([1, 2, 3])
    expect(sortedIds(getMatchedEntryIds('blue | zzz red', orIndex))).toEqual([1, 4])
    expect(sortedIds(getMatchedEntryIds('blue | | red', orIndex))).toEqual([1, 2, 3, 4])
    expect(sortedIds(getMatchedEntryIds('blue |', orIndex))).toEqual([1, 4])

    const fuzzyEntries = orEntries.slice(0, 3)
    const fuzzyIndex = buildStrictIndex(fuzzyEntries, await createSearchFuse(fuzzyEntries))
    expect(sortedIds(getMatchedEntryIds('bleu | wolff redd', fuzzyIndex))).toEqual([1, 2])
  })

  it('handles CJK substring matching, CJK exclusions without Fuse fallback, and ASCII boundaries', () => {
    const cjkEntries: Entry[] = [
      { id: 1, searchText: 'kanaut nishe 七市画伯' },
      { id: 2, searchText: 'kanaut nishe ナナシ' },
      { id: 3, searchText: 'kanaut nishe ななし' },
      { id: 4, searchText: 'kanaut nishe lucia' },
      { id: 5, searchText: 'vtuber七市' },
      { id: 6, searchText: 'kanaut nisheline' },
    ]
    const cjkIndex = buildStrictIndex(cjkEntries)
    expect(sortedIds(getMatchedEntryIds('kanaut 七市', cjkIndex))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('七市', cjkIndex))).toEqual([1, 5])
    expect(sortedIds(getMatchedEntryIds('画伯', cjkIndex))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('vtuber七市', cjkIndex))).toEqual([5])
    expect(sortedIds(getMatchedEntryIds('"kanaut nishe"', cjkIndex))).toEqual([1, 2, 3, 4])
    expect(sortedIds(getMatchedEntryIds('"Kanaut Nishe" !Lucia !七市', cjkIndex))).toEqual([2, 3])
    expect(sortedIds(getMatchedEntryIds('"Kanaut Nishe" !ナナシ !ななし', cjkIndex))).toEqual([1, 4])

    const fuse = {
      search: vi.fn(() => cjkEntries.map(item => ({ item }))),
    } as unknown as Fuse<Entry>
    expect(sortedIds(getMatchedEntryIds('"kanaut nishe" !七市', buildStrictIndex(cjkEntries, fuse)))).toEqual([2, 3, 4])
    expect(fuse.search).not.toHaveBeenCalled()
  })

  it('folds katakana to hiragana bidirectionally in search and suggestions while preserving ASCII boundaries', () => {
    expect(foldJapaneseKana('ァアィイヴヵヶヽヾ')).toBe('ぁあぃいう゛ゕゖゝゞ'.replace('う゛', 'ゔ'))
    expect(foldJapaneseKana('セイバー・オルタ')).toBe('せいばー・おるた')
    expect(foldJapaneseKana('ヷヸヹヺ・ー')).toBe('ヷヸヹヺ・ー')
    const ascii = 'Hoshimachi Suisei 2026'
    expect(foldJapaneseKana(ascii)).toBe(ascii)
    const hiraganaAndKanji = '星街すいせい'
    expect(foldJapaneseKana(hiraganaAndKanji)).toBe(hiraganaAndKanji)

    const kanaEntries: Entry[] = [
      { id: 1, searchText: 'kanaut nishe カナウト・ニーシェ' },
      { id: 2, searchText: 'hoshimachi suisei 星街すいせい' },
      { id: 3, searchText: 'vtuberナナシ' },
      { id: 4, searchText: 'myvtuberナナシ' },
      { id: 5, searchText: 'saber セイバー' },
    ]
    const kanaIndex = buildStrictIndex(kanaEntries)

    // Bidirectional katakana <-> hiragana matching without Fuse
    expect(sortedIds(getMatchedEntryIds('かなうと', kanaIndex))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('カナウト', kanaIndex))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('星街スイセイ', kanaIndex))).toEqual([2])
    expect(sortedIds(getMatchedEntryIds('スイセイ', kanaIndex))).toEqual([2])
    expect(sortedIds(getMatchedEntryIds('せいばー', kanaIndex))).toEqual([5])
    expect(sortedIds(getMatchedEntryIds('セ', kanaIndex))).toEqual([2, 5])
    expect(sortedIds(getMatchedEntryIds('せ', kanaIndex))).toEqual([2, 5])
    expect(sortedIds(getMatchedEntryIds('ば', kanaIndex))).toEqual([5])
    expect(sortedIds(getMatchedEntryIds('!ななし', kanaIndex))).toEqual([1, 2, 5])

    // Mixed ASCII + kana preserves ASCII leading word boundary
    expect(sortedIds(getMatchedEntryIds('vtuberななし', kanaIndex))).toEqual([3])
    expect(sortedIds(getMatchedEntryIds('vtuberナナシ', kanaIndex))).toEqual([3])
    expect(sortedIds(getMatchedEntryIds('tuberななし', kanaIndex))).toEqual([])

    // Suggestion matching folds kana bidirectionally while keeping display spelling intact
    const suggestionEntries: SuggestionEntryLike[] = [
      {
        id: 1,
        suggestionRows: parseSuggestionRows('Character\tカナウト\nCharacter\t星街すいせい\nCharacter\tセイバー'),
      },
    ]
    const suggestions = collectSuggestions(suggestionEntries)
    const allIds = new Set([1])
    const termsFor = (q: string) =>
      filterSuggestions({
        entries: suggestionEntries,
        suggestions,
        suggestionQuery: q,
        suggestionContextMatchedIds: allIds,
      }).map(s => s.term)

    expect(termsFor('かなうと')).toEqual(['カナウト'])
    expect(termsFor('スイセイ')).toEqual(['星街すいせい'])
    expect(termsFor('せいばー')).toEqual(['セイバー'])
    expect(termsFor('星街スセイ')).toEqual(['星街すいせい'])
    expect(isExactSuggestionMatch('カナウト', 'かなうと')).toBe(true)
    expect(isExactSuggestionMatch('星街すいせい', '星街スイセイ')).toBe(true)
    expect(applySuggestionToQuery('かなう', 'カナウト')).toBe('カナウト ')
  })

  it('treats ! and | literally inside quotes or trailing tokens and escapes | for Fuse', () => {
    const opEntries: Entry[] = [
      { id: 1, searchText: 'k-on! movie' },
      { id: 2, searchText: 'k-on movie' },
      { id: 3, searchText: 'black|white set' },
      { id: 4, searchText: 'black white set' },
    ]
    const opIndex = buildStrictIndex(opEntries)
    expect(sortedIds(getMatchedEntryIds('k-on! movie', opIndex))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('"k-on! movie"', opIndex))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('"black|white set"', opIndex))).toEqual([3])
    expect(sortedIds(getMatchedEntryIds('!"k-on! movie"', opIndex))).toEqual([2, 3, 4])
    expect(sortedIds(getMatchedEntryIds('! "k-on! movie"', opIndex))).toEqual([2, 3, 4])
    expect(sortedIds(getMatchedEntryIds('set|"k-on! movie"', opIndex))).toEqual([1, 3, 4])
    expect(sortedIds(getMatchedEntryIds('"k-on! movie"|set', opIndex))).toEqual([1, 3, 4])

    const fuse = {
      search: vi.fn(() => []),
    } as unknown as Fuse<Entry>
    const warm = buildStrictIndex(opEntries, fuse)
    getMatchedEntryIds('"k-on! zzz"', warm)
    getMatchedEntryIds('"black|zzz" | qqq', warm)
    expect(vi.mocked(fuse.search).mock.calls.map(call => call[0])).toEqual(['"k-on! zzz"', '"black\\|zzz" | qqq'])
  })

  it('caches queries with LRU eviction, shares wrapper cache via fuse, and isolates cold vs warm cache', async () => {
    const single: Entry[] = [
      { id: 1, searchText: 'lucia maid outfit' },
    ]
    const created = createSearchIndex(single)
    expect(createSearchIndex(single)).toBe(created)

    const fuse = {
      search: vi.fn(() => [
        { item: single[0] },
      ]),
    } as unknown as Fuse<Entry>
    const coldIndex: SearchIndexLike<Entry> = {
      cacheKey: single,
      entries: single,
      allIds: new Set([1]),
      strictTermIndex: new Map(),
      fuse: null,
    }
    const warmWrapperA: SearchIndexLike<Entry> = { ...coldIndex, fuse }
    const warmWrapperB: SearchIndexLike<Entry> = { ...warmWrapperA }

    expect(await hydrateSearchIndexFuse(warmWrapperA)).toBe(warmWrapperA)
    expect(getMatchedEntryIds('luc', coldIndex).size).toBe(0)
    const firstMatch = getMatchedEntryIds('luc', warmWrapperA)
    const secondMatch = getMatchedEntryIds('luc', warmWrapperB)
    expect(firstMatch).toEqual(new Set([1]))
    expect(secondMatch).toBe(firstMatch)
    expect(fuse.search).toHaveBeenCalledTimes(1)

    const lruFuse = {
      search: vi.fn(() => [
        { item: single[0] },
      ]),
    } as unknown as Fuse<Entry>
    const lruIndex = buildStrictIndex(single, lruFuse)
    for (let i = 0; i < 300; i += 1)
      getMatchedEntryIds(`term-${i}`, lruIndex)
    getMatchedEntryIds('term-0', lruIndex)
    expect(lruFuse.search).toHaveBeenCalledTimes(300)

    getMatchedEntryIds('term-extra', lruIndex)
    getMatchedEntryIds('term-0', lruIndex)
    expect(lruFuse.search).toHaveBeenCalledTimes(302)
  })

  it('requires exact date tokens on fuzzy fallback while preserving word typo tolerance', async () => {
    const dated: Entry[] = [
      { id: 1, searchText: 'lucia date_y_2018 date_ym_2018_05' },
      { id: 2, searchText: 'max date_y_2010 date_ym_2010_01' },
    ]
    const cold = buildStrictIndex(dated)
    const warm = buildStrictIndex(dated, await createSearchFuse(dated))
    for (const current of [cold, warm]) {
      expect(sortedIds(getMatchedEntryIds('2019', current))).toEqual([])
      expect(sortedIds(getMatchedEntryIds('2018/06', current))).toEqual([])
      expect(sortedIds(getMatchedEntryIds('lucia 2019', current))).toEqual([])
    }
    expect(sortedIds(getMatchedEntryIds('lucai', warm))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('lucai 2018', warm))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('lucai 2010', warm))).toEqual([])

    const spyFuse = {
      search: vi.fn(() => []),
    } as unknown as Fuse<Entry>
    const spyIndex = buildStrictIndex(dated, spyFuse)
    expect(sortedIds(getMatchedEntryIds('2019', spyIndex))).toEqual([])
    expect(sortedIds(getMatchedEntryIds('lucai 2019', spyIndex))).toEqual([])
    expect(spyFuse.search).not.toHaveBeenCalled()

    expect(sortedIds(getMatchedEntryIds('2019 | lucai', spyIndex))).toEqual([1])
    expect(spyFuse.search).not.toHaveBeenCalled()

    expect(sortedIds(getMatchedEntryIds('2019 | "k-on! zzz"', spyIndex))).toEqual([])
    expect(spyFuse.search).toHaveBeenCalledTimes(1)
  })

  it('rejects mid-word ASCII fuzzy false positives and matches masked character names strictly', async () => {
    const realistic: Entry[] = [
      { id: 1, searchText: 'tokomachi hoshimachi suisei 星街すいせい uedazirou' },
      { id: 2, searchText: 'studio k summer vacation isj sekai 星界' },
      { id: 3, searchText: 'ak*shi myu' },
      { id: 4, searchText: 'n*yuta' },
      { id: 5, searchText: 'azki' },
    ]
    const warm = buildStrictIndex(realistic, await createSearchFuse(realistic))

    // Partial / unrelated ASCII queries must not match mid-word substrings via Fuse
    expect(sortedIds(getMatchedEntryIds('ise', warm))).toEqual([])
    expect(sortedIds(getMatchedEntryIds('isek', warm))).toEqual([])
    expect(sortedIds(getMatchedEntryIds('iseka', warm))).toEqual([])
    expect(sortedIds(getMatchedEntryIds('cat', warm))).toEqual([])
    expect(sortedIds(getMatchedEntryIds('swim', warm))).toEqual([])

    // Word-level typos still match the intended whole word without mid-word noise
    expect(sortedIds(getMatchedEntryIds('isekai', warm))).toEqual([2])
    expect(sortedIds(getMatchedEntryIds('azik', warm))).toEqual([5])
    expect(sortedIds(getMatchedEntryIds('susei', warm))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('vacaton', warm))).toEqual([2])

    // Word-start fuzzy prefixes and 2-char-anchored subsequences match misspelled/abbreviated long names
    const longNameIndex = buildStrictIndex([
      { id: 1, searchText: 'saizenrian character' },
      { id: 2, searchText: 'sailor uniform' },
    ])
    expect(sortedIds(getMatchedEntryIds('saza', longNameIndex))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('saze', longNameIndex))).toEqual([1])
    expect(sortedIds(getMatchedEntryIds('sazen', longNameIndex))).toEqual([1])

    // Masked character names match unmasked/prefix/literal forms without leaking half-words
    expect(sortedIds(getMatchedEntryIds('akashi', warm))).toEqual([3])
    expect(sortedIds(getMatchedEntryIds('akas', warm))).toEqual([3])
    expect(sortedIds(getMatchedEntryIds('ak*shi', warm))).toEqual([3])
    expect(sortedIds(getMatchedEntryIds('nayuta', warm))).toEqual([4])
    expect(sortedIds(getMatchedEntryIds('nayu', warm))).toEqual([4])
    expect(sortedIds(getMatchedEntryIds('n*yuta', warm))).toEqual([4])
    expect(sortedIds(getMatchedEntryIds('yuka', warm))).toEqual([])

    // CJK typo fallback still works via Fuse
    expect(sortedIds(getMatchedEntryIds('星街すせい', warm))).toEqual([1])
  })

  it('caches related suggestion terms and shares parsed suggestion rows and hydrated fuse per entries', async () => {
    const firstRows = parseSuggestionRows('Character\tAlpha\nCreator\tArtist A\nCreator\tArtist B')
    const secondRows = parseSuggestionRows('Character\tAlpha\nCreator\tArtist A\nCreator\tArtist B')
    expect(secondRows).toBe(firstRows)

    const suggestionEntries: SuggestionEntryLike[] = [
      { id: 1, suggestionRows: firstRows },
    ]
    const aliasGroups = [
      {
        term: 'Alpha',
        aliases: ['Alfa'],
      },
    ]
    const mapA = buildRelatedSuggestionTermsMap(suggestionEntries, aliasGroups)
    const mapB = buildRelatedSuggestionTermsMap(suggestionEntries, aliasGroups)
    expect(mapB).toBe(mapA)
    expect(mapA.get('alpha')).toEqual(['Alfa'])
    expect(mapA.get('artist a')).toEqual(['Artist B'])

    const sharedEntries: Entry[] = [
      { id: 1, searchText: 'lucia maid' },
    ]
    const base = createSearchIndex(sharedEntries)
    const [hydratedA, hydratedB] = await Promise.all([
      hydrateSearchIndexFuse(base),
      hydrateSearchIndexFuse(base),
    ])
    expect(hydratedA.fuse).not.toBeNull()
    expect(hydratedB.fuse).toBe(hydratedA.fuse)
    expect(createSearchIndex(sharedEntries).fuse).toBe(hydratedA.fuse)
  })
})

describe('search suggestions and date helpers', () => {
  it.each([
    [
      'lucia b',
      {
        suggestionQuery: 'b',
        suggestionContextQuery: 'lucia',
        suggestionOperator: 'and',
        suggestionIsExclusion: false,
      },
    ],
    [
      'lucia | b',
      {
        suggestionQuery: 'b',
        suggestionContextQuery: 'lucia |',
        suggestionOperator: 'or',
        suggestionIsExclusion: false,
      },
    ],
    [
      'lucia !b',
      {
        suggestionQuery: 'b',
        suggestionContextQuery: 'lucia',
        suggestionOperator: 'exclude',
        suggestionIsExclusion: true,
      },
    ],
    [
      '!b',
      {
        suggestionQuery: 'b',
        suggestionContextQuery: '',
        suggestionOperator: 'exclude',
        suggestionIsExclusion: true,
      },
    ],
    [
      'lucia "red dragon"',
      { suggestionQuery: 'red dragon' },
    ],
    [
      'アリア　ク',
      {
        suggestionQuery: 'ク',
        suggestionContextQuery: 'アリア',
        suggestionOperator: 'and',
        suggestionIsExclusion: false,
      },
    ],
    [
      '',
      {
        suggestionQuery: '',
        suggestionContextQuery: '',
        suggestionOperator: null,
        suggestionIsExclusion: false,
      },
    ],
    [
      'lucia ',
      { suggestionQuery: '' },
    ],
    [
      'lucia !',
      { suggestionQuery: '' },
    ],
    [
      '|',
      { suggestionQuery: '' },
    ],
  ])('parses suggestion input state for %j', (input, expected) => {
    expect(parseSuggestionInputState(input)).toMatchObject(expected)
  })

  it('parses suggestion rows, strips suffixes, applies multi-word suggestions, and round-trips negated phrases', () => {
    const rows = parseSuggestionRows('Character\tL*cia\nCharacter\tLucia\nCharacter\tL*cia\nKeyword\tblue, dragon')
    expect([
      ...rows.keys(),
    ]).toEqual(['l*cia', 'lucia', 'blue, dragon'])
    expect(rows.get('lucia')?.source).toBe('Character')

    expect(normalizeSuggestionTerm('Maid (preview)')).toBe('Maid')
    expect(normalizeSuggestionTerm('Maid (part 2)')).toBe('Maid')
    expect(normalizeSuggestionTerm('Maid (PART 12)')).toBe('Maid')
    expect(normalizeSuggestionTerm('Maid (Party dress)')).toBe('Maid (Party dress)')
    expect(normalizeSuggestionTerm('Maid (Partial)')).toBe('Maid (Partial)')
    expect(normalizeQuotedTokenBoundary('"red dragon"wolf')).toBe('"red dragon" wolf')

    expect(applySuggestionToQuery('lucia b', 'blue')).toBe('lucia blue ')
    expect(applySuggestionToQuery('lucia b', 'blue dragon')).toBe('lucia "blue dragon" ')
    expect(applySuggestionToQuery('アリア　ク', 'クレア')).toBe('アリア　クレア ')
    expect(applySuggestionToQuery('Kanaut N', 'Kanaut Nishe')).toBe('"Kanaut Nishe" ')
    expect(applySuggestionToQuery('Kanaut Nishe', 'Kanaut Nishe')).toBe('"Kanaut Nishe" ')

    const completed = applySuggestionToQuery('lucia !"blue dr', 'blue dragon')
    expect(completed).toBe('lucia !"blue dragon" ')
    const phraseIndex = buildStrictIndex([
      { id: 1, searchText: 'lucia blue dragon' },
      { id: 2, searchText: 'lucia dragon blue' },
    ])
    expect(sortedIds(getMatchedEntryIds(completed, phraseIndex))).toEqual([2])
  })

  it('collects and filters suggestions with narrowed context, exclusion counts, and date gate', () => {
    const toRows = (pairs: [Suggestion['sources'][number], string][]) =>
      new Map(pairs.map(([source, term]) => [
        term.toLowerCase(),
        { source, term },
      ]))

    const entries: SuggestionEntryLike[] = [
      {
        id: 1,
        suggestionRows: toRows([
          ['Character', 'Karin'],
          ['Keyword', 'Maid'],
        ]),
      },
      {
        id: 2,
        suggestionRows: toRows([
          ['Character', 'Karin'],
        ]),
      },
      {
        id: 3,
        suggestionRows: toRows([
          ['Keyword', 'Maid'],
        ]),
      },
    ]
    const suggestions = collectSuggestions(entries)
    expect(suggestions).toEqual([
      {
        term: 'Karin',
        count: 2,
        sources: ['Character'],
      },
      {
        term: 'Maid',
        count: 2,
        sources: ['Keyword'],
      },
    ])

    const allIds = new Set([1, 2, 3])
    const runFilter = (
      suggestionQuery: string,
      suggestionContextMatchedIds: Set<number> = allIds,
      extra?: Partial<Parameters<typeof filterSuggestions>[0]>,
    ) => filterSuggestions({
      entries,
      suggestions,
      suggestionQuery,
      suggestionContextMatchedIds,
      ...extra,
    })

    expect(runFilter('ka')).toEqual([
      {
        term: 'Karin',
        count: 2,
        sources: ['Character'],
        matchedCount: 2,
      },
    ])
    expect(runFilter('')).toEqual([])
    expect(runFilter('ka', allIds, { limit: 0 })).toEqual([])
    expect(runFilter('ma', new Set([1, 2]))).toEqual([
      {
        term: 'Maid',
        count: 2,
        sources: ['Keyword'],
        matchedCount: 1,
      },
    ])
    expect(runFilter('ka', new Set([1, 3]), { isExclusionSuggestion: true })).toEqual([
      {
        term: 'Karin',
        count: 2,
        sources: ['Character'],
        matchedCount: 1,
      },
    ])
    expect(runFilter('lu', new Set([2]))).toEqual([])

    const dateSuggestions: Suggestion[] = [
      {
        term: '2024/02',
        count: 4,
        sources: ['Date'],
      },
    ]
    const dateEntries: SuggestionEntryLike[] = [
      {
        id: 1,
        suggestionRows: new Map(),
      },
    ]
    expect(filterSuggestions({
      entries: dateEntries,
      suggestions: dateSuggestions,
      suggestionQuery: '2024',
      suggestionContextMatchedIds: new Set([1]),
    }))
      .toEqual([
        {
          term: '2024/02',
          count: 4,
          sources: ['Date'],
          matchedCount: 4,
        },
      ])
    expect(filterSuggestions({
      entries: dateEntries,
      suggestions: dateSuggestions,
      suggestionQuery: 'ma',
      suggestionContextMatchedIds: new Set([1]),
    }))
      .toEqual([])

    const boundaryEntries: SuggestionEntryLike[] = [
      {
        id: 1,
        suggestionRows: toRows([
          ['Keyword', 'Hoshimachi Suisei'],
          ['Keyword', '星街すいせい'],
          ['Character', 'Kanaut Nishe'],
          ['Character', 'Ak*shi Myu'],
          ['Character', 'n*yuta'],
          ['Creator', 'Saizenrian'],
          ['Creator', 'Saizen Rian'],
          ['Keyword', 'sailor uniform'],
          ['Character', 'AZKi'],
        ]),
      },
    ]
    const boundarySuggestions = collectSuggestions(boundaryEntries)
    const boundaryAllIds = new Set([1])
    const termsFor = (q: string) =>
      filterSuggestions({
        entries: boundaryEntries,
        suggestions: boundarySuggestions,
        suggestionQuery: q,
        suggestionContextMatchedIds: boundaryAllIds,
      }).map(s => s.term)

    // Mid-word ASCII substrings must not match suggestions
    expect(termsFor('ise')).toEqual([])
    expect(termsFor('is')).toEqual([])
    expect(termsFor('isek')).toEqual([])
    // Word-start ASCII prefixes, masked names, and CJK substrings match cleanly
    expect(termsFor('sui')).toEqual(['Hoshimachi Suisei'])
    expect(termsFor('nishe')).toEqual(['Kanaut Nishe'])
    expect(termsFor('akashi')).toEqual(['Ak*shi Myu'])
    expect(termsFor('nayu')).toEqual(['n*yuta'])
    expect(termsFor('すいせい')).toEqual(['星街すいせい'])
    // Fuzzy suggestions handle typos, fuzzy prefixes, and 2-char-anchored subsequences without cross-word false positives
    expect(termsFor('Saza')).toEqual(['Saizenrian'])
    expect(termsFor('saze')).toEqual(['Saizen Rian', 'Saizenrian'])
    expect(termsFor('susei')).toEqual(['Hoshimachi Suisei'])
    expect(termsFor('kanut')).toEqual(['Kanaut Nishe'])
    expect(termsFor('azik')).toEqual(['AZKi'])
    expect(termsFor('星街すせい')).toEqual(['星街すいせい'])

    expect(isExactSuggestionMatch('AZKi', 'azki')).toBe(true)
    expect(isExactSuggestionMatch('n*yuta', 'nayuta')).toBe(true)
    expect(isExactSuggestionMatch('n*yuta', 'nayu')).toBe(false)
  })

  it('resolves suggestion context matched ids across OR, reuse, and re-search paths', () => {
    const index = buildStrictIndex([
      { id: 1, searchText: 'lucia blue' },
      { id: 2, searchText: 'max red' },
    ])
    const matchedIds = new Set([1])

    expect(resolveSuggestionContextMatchedIds({
      suggestionQuery: '',
      suggestionContextQuery: 'lucia',
      matchedIds,
      index,
      suggestionOperator: null,
      rawQuery: 'lucia',
    })).toBe(index.allIds)
    expect(resolveSuggestionContextMatchedIds({
      suggestionQuery: 'b',
      suggestionContextQuery: 'lucia |',
      matchedIds,
      index,
      suggestionOperator: 'or',
      rawQuery: 'lucia | b',
    })).toBe(index.allIds)
    expect(resolveSuggestionContextMatchedIds({
      suggestionQuery: 'b',
      suggestionContextQuery: 'lucia',
      matchedIds: index.allIds,
      index,
      suggestionOperator: 'and',
      rawQuery: 'lucia',
    })).toBe(index.allIds)
    expect(sortedIds(resolveSuggestionContextMatchedIds({
      suggestionQuery: 'x',
      suggestionContextQuery: 'max',
      matchedIds,
      index,
      suggestionOperator: 'and',
      rawQuery: 'max x',
    }))).toEqual([2])
  })

  it('parses date search inputs and builds date tokens', () => {
    for (const [input, expected] of [
      [
        '20240315',
        { year: '2024', month: '03' },
      ],
      [
        '2024-03',
        { year: '2024', month: '03' },
      ],
      [
        '2024/3',
        { year: '2024', month: '03' },
      ],
      [
        '2024.03',
        { year: '2024', month: '03' },
      ],
      [
        '3-2024',
        { year: '2024', month: '03' },
      ],
      [
        '03/2024',
        { year: '2024', month: '03' },
      ],
      [
        '2024',
        { year: '2024' },
      ],
      ['20241315', null],
      ['2024-13', null],
      ['2024-00', null],
      ['999-01', null],
      ['999901', null],
      ['', null],
      ['   ', null],
      ['abc', null],
      ['2024-MM', null],
    ] as const) {
      expect(parseDateSearchInput(input)).toEqual(expected)
    }

    expect(buildDateSearchTokensFromCompactDate('20240315')).toEqual(['date_y_2024', 'date_ym_2024_03'])
    expect(buildDateSearchTokensFromCompactDate('2024')).toEqual(['date_y_2024'])
    expect(buildDateSearchTokensFromCompactDate('invalid')).toEqual([])
    expect(normalizeDateQueryToken('2024-03-15')).toBe('date_ym_2024_03')
    expect(normalizeDateQueryToken('2024')).toBe('date_y_2024')
    expect(normalizeDateQueryToken('invalid')).toBeNull()
  })

  it('clears cached Fuse loader promise on rejection so retrying re-attempts import', async () => {
    vi.resetModules()
    const realFuseModule = await vi.importActual<typeof import('fuse.js')>('fuse.js')
    let attempts = 0

    vi.doMock('fuse.js', () => {
      attempts += 1
      if (attempts === 1) {
        throw new Error('transient fuse chunk failure')
      }
      return realFuseModule
    })

    try {
      const searchModule = await import('./search')
      const index = searchModule.createSearchIndex([
        { id: 1, searchText: 'character alpha artist beta' },
      ])

      await expect(searchModule.hydrateSearchIndexFuse(index)).rejects.toThrow()
      expect(attempts).toBe(1)

      const hydrated = await searchModule.hydrateSearchIndexFuse(index)
      expect(attempts).toBe(2)
      expect(hydrated.fuse).not.toBeNull()
    }
    finally {
      vi.doUnmock('fuse.js')
      vi.resetModules()
    }
  })
})
