import { describe, expect, it, vi } from 'vitest'
import { createSQLiteD1 } from '../test/sqliteD1'
import { suggestAliases } from './adminAliasSuggestions'

function responsesJson(payload: unknown, withWebSearchCall = false) {
  return Response.json({
    id: 'resp_test',
    object: 'response',
    status: 'completed',
    output: [
      ...(withWebSearchCall
        ? [
            { id: 'ws_1', type: 'web_search_call', status: 'completed' },
          ]
        : []),
      {
        type: 'message',
        status: 'completed',
        content: [
          {
            type: 'output_text',
            text: JSON.stringify(payload),
          },
        ],
      },
    ],
  })
}

describe('admin alias suggestions engine', () => {
  it('runs deterministic_only without API key and enforces outbound privacy boundary', async () => {
    const { database, db, batchCallCount } = createSQLiteD1()
    database.exec(`
      INSERT INTO characters (id, name, name_ja, name_zh_tw, search_aliases, status, sort_order)
      VALUES (1, 'H*nabasami Kyo', '花鋏キョウ', '花鋏杏', '["花鋏キ◯ウ"]', 'active', 1);
      INSERT INTO creator_aliases VALUES ('七市', '["Nanashi"]');
      INSERT INTO commissions (id, character_id, file_name, commission_date, creator_name, links, description, hidden) VALUES
        (1, 1, 'secret-internal-filename', '2026-10-28', '温野りょく', '["https://www.pixiv.net/artworks/127207760","https://private.example.org/work/1"]', 'PRIVATE_COMMISSION_DESCRIPTION', 0),
        (2, 1, 'c-2', '2026-10-28', '中村六翅', '["https://twitter.com/NakamuraRohane/status/1902664754822525256"]', NULL, 0);
    `)

    const noKeyFetch = vi.fn()
    vi.stubGlobal('fetch', noKeyFetch)
    expect(await suggestAliases(db, {}, {
      kind: 'creator',
      items: ['中村六翅'],
    })).toMatchObject({
      ok: true,
      data: {
        mode: 'deterministic_only',
        suggestions: [
          {
            term: '中村六翅',
            aliases: ['NakamuraRohane'],
            source: 'link_handle',
          },
        ],
      },
    })
    expect(await suggestAliases(db, {}, {
      kind: 'keyword',
      items: ['Hoshimachi Suisei'],
    })).toMatchObject({
      ok: true,
      data: {
        mode: 'deterministic_only',
        suggestions: [
          {
            term: 'Hoshimachi Suisei',
            aliases: [],
            source: 'none',
            reason: 'Requires LLM connection',
          },
        ],
      },
    })
    expect(noKeyFetch).not.toHaveBeenCalled()
    expect(batchCallCount()).toBe(2)

    const llmFetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => responsesJson({
      suggestions: [
        {
          term: '中村六翅',
          aliases: [
            '@Nakamura Rohane',
            'H*nabasami Kyo',
            '花鋏キョウ',
            '花鋏杏',
            '花鋏キ◯ウ',
            'NakamuraRohane',
            'ExtraThree',
          ],
          reason: 'Matched Twitter handle ([twitter.com](https://twitter.com/NakamuraRohane))',
        },
        {
          term: '温野りょく',
          aliases: ['UnoRyoku', '温野りょく', 'https://www.pixiv.net/users/8089358'],
          reason: 'Official Pixiv romanization',
        },
      ],
    }, true))
    vi.stubGlobal('fetch', llmFetch)

    const result = await suggestAliases(
      db,
      {
        ALIAS_LLM_API_KEY: 'mole-secret-key',
        ALIAS_LLM_BASE_URL: 'https://api.moleapi.com/v1/',
        ALIAS_LLM_MODEL: 'gpt-6-luna',
        ALIAS_LLM_WEB_SEARCH: 'true',
      },
      {
        kind: 'creator',
        items: ['温野りょく', '中村六翅', 'アタ'],
      },
    )

    const [url, init] = llmFetch.mock.calls[0]!
    expect(String(url)).toBe('https://api.moleapi.com/v1/responses')
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer mole-secret-key')
    const outbound = String(init?.body)
    for (const forbidden of [
      'H*nabasami Kyo',
      '花鋏キョウ',
      '花鋏杏',
      '花鋏キ◯ウ',
      'PRIVATE_COMMISSION_DESCRIPTION',
      'secret-internal-filename',
      'private.example.org',
      'https://www.pixiv.net/artworks/127207760',
    ]) {
      expect(outbound).not.toContain(forbidden)
    }
    expect(JSON.parse(JSON.parse(outbound).input)).toEqual({
      kind: 'creator',
      styleExamples: [
        {
          term: '七市',
          aliases: ['Nanashi'],
        },
      ],
      items: [
        {
          term: '温野りょく',
          handles: [],
          platforms: ['pixiv'],
          kanaRomaji: null,
        },
        {
          term: '中村六翅',
          handles: [
            { platform: 'twitter', handle: 'NakamuraRohane' },
          ],
          platforms: [],
          kanaRomaji: null,
        },
        {
          term: 'アタ',
          handles: [],
          platforms: [],
          kanaRomaji: 'Ata',
        },
      ],
    })
    expect(result).toEqual({
      ok: true,
      data: {
        kind: 'creator',
        mode: 'llm_web_search',
        webSearchFallback: false,
        notice: null,
        suggestions: [
          {
            term: '温野りょく',
            aliases: ['UnoRyoku'],
            source: 'web_search',
            reason: 'Official Pixiv romanization',
          },
          {
            term: '中村六翅',
            aliases: ['Nakamura Rohane', 'NakamuraRohane'],
            source: 'link_handle',
            reason: 'Matched Twitter handle (twitter.com)',
          },
          {
            term: 'アタ',
            aliases: ['Ata'],
            source: 'kana',
            reason: 'From kana reading',
          },
        ],
      },
    })
  })

  it('falls back when upstream rejects web_search and blocks keyword collisions with creators', async () => {
    const { database, db } = createSQLiteD1()
    database.exec(`
      INSERT INTO characters (id, name, status, sort_order) VALUES (1, 'Lucia', 'active', 1);
      INSERT INTO creator_aliases VALUES ('七市', '["Nanashi"]');
    `)

    const llmFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      if ((JSON.parse(String(init?.body)) as { tools?: unknown }).tools) {
        return new Response(JSON.stringify({
          error: { message: 'web_search tool is unsupported on this channel' },
        }), { status: 400 })
      }
      return responsesJson({
        suggestions: [
          {
            term: 'Hoshimachi Suisei',
            aliases: ['Nanashi', '星街すいせい'],
            reason: 'Japanese VTuber name',
          },
          { term: 'isj', aliases: [], reason: 'Personal abbreviation' },
        ],
      })
    })
    vi.stubGlobal('fetch', llmFetch)

    const result = await suggestAliases(
      db,
      { ALIAS_LLM_API_KEY: 'mole-secret-key', ALIAS_LLM_WEB_SEARCH: 'true' },
      {
        kind: 'keyword',
        items: ['Hoshimachi Suisei', 'isj'],
      },
    )

    expect(llmFetch).toHaveBeenCalledTimes(2)
    expect(result).toEqual({
      ok: true,
      data: {
        kind: 'keyword',
        mode: 'llm',
        webSearchFallback: true,
        notice: 'Web search was unavailable on the upstream model; suggestions were generated without web search.',
        suggestions: [
          {
            term: 'Hoshimachi Suisei',
            aliases: ['星街すいせい'],
            source: 'llm',
            reason: 'Japanese VTuber name',
          },
          {
            term: 'isj',
            aliases: [],
            source: 'none',
            reason: 'Personal abbreviation',
          },
        ],
      },
    })
  })

  it('never leaks ALIAS_LLM_API_KEY when upstream rejects or throws', async () => {
    const { db } = createSQLiteD1()

    vi.stubGlobal('fetch', vi.fn(async () => new Response('invalid token secret-mole-token', { status: 401 })))
    const rejected = await suggestAliases(db, { ALIAS_LLM_API_KEY: 'secret-mole-token', ALIAS_LLM_WEB_SEARCH: 'false' }, {
      kind: 'keyword',
      items: ['Sekai'],
    })
    expect(rejected.ok).toBe(false)
    if (!rejected.ok) {
      expect(rejected.message).toContain('401')
      expect(rejected.message).not.toContain('secret-mole-token')
    }

    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('network failed secret-mole-token'))))
    expect(await suggestAliases(db, { ALIAS_LLM_API_KEY: 'secret-mole-token', ALIAS_LLM_WEB_SEARCH: 'true' }, {
      kind: 'keyword',
      items: ['Sekai'],
    }))
      .toEqual({ ok: false, message: 'Could not reach alias LLM API.' })
  })

  it('matches creator links across full-width spaces, tabs, and repeated part suffixes', async () => {
    const { database, db } = createSQLiteD1()
    database.exec(`
      INSERT INTO characters (id, name, status, sort_order) VALUES (1, 'Alice', 'active', 1);
      INSERT INTO commissions (id, character_id, file_name, commission_date, creator_name, links, hidden) VALUES
        (1, 1, 'c-1', '2026-10-01', '\u3000Q\u3000', '["https://twitter.com/QFullWidth/status/1"]', 0),
        (2, 1, 'c-2', '2026-10-02', '\tTabArtist\t', '["https://x.com/TabArtistHandle/status/2"]', 0),
        (3, 1, 'c-3', '2026-10-03', 'Series (part 1) (part 2)', '["https://twitter.com/SeriesPartOne/status/3"]', 0),
        (4, 1, 'c-4', '2026-10-04', 'OtherCreator', '["https://twitter.com/Unrelated/status/4"]', 0);
    `)

    const result = await suggestAliases(db, {}, {
      kind: 'creator',
      items: ['Q', 'TabArtist', 'Series (part 1)'],
    })

    expect(result).toMatchObject({
      ok: true,
      data: {
        mode: 'deterministic_only',
        suggestions: [
          {
            term: 'Q',
            aliases: ['QFullWidth'],
            source: 'link_handle',
          },
          {
            term: 'TabArtist',
            aliases: ['TabArtistHandle'],
            source: 'link_handle',
          },
          {
            term: 'Series (part 1)',
            aliases: ['SeriesPartOne'],
            source: 'link_handle',
          },
        ],
      },
    })
  })

  it('suggests official Japanese character names capped at 1 while excluding masked characters from style examples', async () => {
    const { database, db } = createSQLiteD1()
    database.exec(`
      INSERT INTO characters (id, name, name_ja, name_zh_tw, search_aliases, status, sort_order) VALUES
        (1, 'Ak*shi Myu', '明石繆', NULL, '[]', 'active', 1),
        (2, 'Kanaut Nishe', '銀海渡ニシェ', NULL, '[]', 'active', 2),
        (3, 'Hanabasami Kyo', NULL, NULL, '["花鋏キョウ"]', 'active', 3),
        (4, 'AZKi', NULL, NULL, '[]', 'active', 4);
    `)

    const noKeyFetch = vi.fn()
    vi.stubGlobal('fetch', noKeyFetch)
    expect(await suggestAliases(db, {}, {
      kind: 'character',
      items: ['Hanabasami Kyo'],
    })).toMatchObject({
      ok: true,
      data: {
        kind: 'character',
        mode: 'deterministic_only',
        suggestions: [
          {
            term: 'Hanabasami Kyo',
            aliases: [],
            source: 'none',
            reason: 'Requires LLM connection',
          },
        ],
      },
    })
    expect(noKeyFetch).not.toHaveBeenCalled()

    const llmFetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => responsesJson({
      suggestions: [
        {
          term: 'Hanabasami Kyo',
          aliases: ['Hanabasami Kyo', '花鋏キョウ', '花鋏きょう'],
          reason: 'Official VTuber Japanese name',
        },
        {
          term: 'AZKi',
          aliases: ['AZKi'],
          reason: 'Official name uses Latin script',
        },
      ],
    }, true))
    vi.stubGlobal('fetch', llmFetch)

    const result = await suggestAliases(db, {
      ALIAS_LLM_API_KEY: 'secret-key',
      ALIAS_LLM_WEB_SEARCH: 'true',
    }, {
      kind: 'character',
      items: ['Hanabasami Kyo', 'AZKi'],
    })

    expect(result).toEqual({
      ok: true,
      data: {
        kind: 'character',
        mode: 'llm_web_search',
        webSearchFallback: false,
        notice: null,
        suggestions: [
          {
            term: 'Hanabasami Kyo',
            aliases: ['花鋏キョウ'],
            source: 'web_search',
            reason: 'Official VTuber Japanese name',
          },
          {
            term: 'AZKi',
            aliases: [],
            source: 'none',
            reason: 'Official name uses Latin script',
          },
        ],
      },
    })

    const requestBody = JSON.parse(String(llmFetch.mock.calls[0]?.[1]?.body)) as { input: string }
    const parsedInput = JSON.parse(requestBody.input) as {
      kind: string
      styleExamples: Array<{ term: string, aliases: string[] }>
      items: Array<{ term: string }>
    }
    expect(parsedInput.kind).toBe('character')
    expect(parsedInput.styleExamples).toEqual([
      {
        term: 'Kanaut Nishe',
        aliases: ['銀海渡ニシェ'],
      },
    ])
    expect(requestBody.input).not.toContain('Ak*shi Myu')
    expect(requestBody.input).not.toContain('明石繆')
  })
})
