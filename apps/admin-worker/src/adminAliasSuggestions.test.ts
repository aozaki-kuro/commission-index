import type { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import { createSQLiteD1 } from '../test/sqliteD1'
import { suggestAliases } from './adminAliasSuggestions'

function insertCharacter(database: DatabaseSync, id: number, name: string) {
  database.prepare('INSERT INTO characters (id, name, status, sort_order) VALUES (?, ?, ?, ?)')
    .run(id, name, 'active', id)
}

function insertCommission(
  database: DatabaseSync,
  options: { id: number, characterId: number, fileName: string, creatorName: string | null, links?: string[] },
) {
  database.prepare(`
    INSERT INTO commissions (
      id, character_id, file_name, commission_date, creator_name, links, hidden
    ) VALUES (?, ?, ?, ?, ?, ?, 0)
  `).run(
    options.id,
    options.characterId,
    options.fileName,
    '2026-10-28',
    options.creatorName,
    JSON.stringify(options.links ?? []),
  )
}

describe('admin alias suggestions engine', () => {
  it('returns deterministic link-handle and kana hints when ALIAS_LLM_API_KEY is absent', async () => {
    const { database, db } = createSQLiteD1()
    insertCharacter(database, 1, 'Lucia')
    insertCommission(database, {
      id: 1,
      characterId: 1,
      fileName: 'c-1',
      creatorName: '流し満貫',
      links: [
        'https://twitter.com/naga4mangan/status/1741268826875159028',
        'https://www.pixiv.net/artworks/114716726',
      ],
    })
    insertCommission(database, {
      id: 2,
      characterId: 1,
      fileName: 'c-2',
      creatorName: 'アタ',
      links: ['https://www.pixiv.net/artworks/123755437'],
    })
    insertCommission(database, {
      id: 3,
      characterId: 1,
      fileName: 'c-3',
      creatorName: '温野りょく',
      links: ['https://www.pixiv.net/artworks/127207760'],
    })

    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)

    const creatorResult = await suggestAliases(db, {}, {
      kind: 'creator',
      items: ['流し満貫', 'アタ', '温野りょく'],
    })

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(creatorResult).toEqual({
      ok: true,
      data: {
        kind: 'creator',
        mode: 'deterministic_only',
        webSearchFallback: false,
        notice: 'ALIAS_LLM_API_KEY is not configured. Showing local link and kana hints only.',
        suggestions: [
          {
            term: '流し満貫',
            aliases: ['Naga4mangan'],
            source: 'link_handle',
            reason: 'From Twitter @naga4mangan',
          },
          {
            term: 'アタ',
            aliases: ['Ata'],
            source: 'kana',
            reason: 'From kana reading',
          },
          {
            term: '温野りょく',
            aliases: [],
            source: 'none',
            reason: 'No local link handle or kana hint found',
          },
        ],
      },
    })

    const keywordResult = await suggestAliases(db, {}, {
      kind: 'keyword',
      items: ['Hoshimachi Suisei'],
    })

    expect(keywordResult).toEqual({
      ok: true,
      data: {
        kind: 'keyword',
        mode: 'deterministic_only',
        webSearchFallback: false,
        notice: 'ALIAS_LLM_API_KEY is not configured. Showing local link and kana hints only.',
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
  })

  it('calls MoleAPI Responses API with privacy boundary, parses real output shape, and enforces caps/collisions', async () => {
    const { database, db } = createSQLiteD1()
    insertCharacter(database, 1, 'H*nabasami Kyo')
    database.prepare('INSERT INTO character_aliases (character_name, aliases) VALUES (?, ?)')
      .run('H*nabasami Kyo', JSON.stringify(['花鋏キ◯ウ']))
    database.prepare('INSERT INTO creator_aliases (creator_name, aliases) VALUES (?, ?)')
      .run('七市', JSON.stringify(['Nanashi']))

    insertCommission(database, {
      id: 1,
      characterId: 1,
      fileName: 'secret-internal-filename',
      creatorName: '温野りょく',
      links: ['https://www.pixiv.net/artworks/127207760', 'https://private.example.org/work/1'],
    })
    insertCommission(database, {
      id: 2,
      characterId: 1,
      fileName: 'c-2',
      creatorName: '中村六翅',
      links: ['https://twitter.com/NakamuraRohane/status/1902664754822525256'],
    })
    database.prepare('UPDATE commissions SET description = ? WHERE id = 1')
      .run('PRIVATE_COMMISSION_DESCRIPTION')

    const llmFetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => Response.json({
      id: 'resp_test',
      object: 'response',
      status: 'completed',
      output: [
        { id: 'rs_1', type: 'reasoning', content: [] },
        { id: 'ws_1', type: 'web_search_call', status: 'completed' },
        {
          id: 'msg_1',
          type: 'message',
          status: 'completed',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                suggestions: [
                  {
                    term: '中村六翅',
                    aliases: [
                      '@Nakamura Rohane',
                      'H*nabasami Kyo',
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
              }),
            },
          ],
        },
      ],
      tool_usage: {
        web_search: { num_requests: 2 },
      },
    }))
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

    expect(llmFetch).toHaveBeenCalledTimes(1)
    const [requestUrl, requestInit] = llmFetch.mock.calls[0]!
    expect(String(requestUrl)).toBe('https://api.moleapi.com/v1/responses')
    expect((requestInit?.headers as Record<string, string>).Authorization).toBe('Bearer mole-secret-key')

    const outboundBody = String(requestInit?.body)
    expect(outboundBody).not.toContain('H*nabasami Kyo')
    expect(outboundBody).not.toContain('花鋏キ◯ウ')
    expect(outboundBody).not.toContain('PRIVATE_COMMISSION_DESCRIPTION')
    expect(outboundBody).not.toContain('secret-internal-filename')
    expect(outboundBody).not.toContain('private.example.org')
    expect(outboundBody).not.toContain('https://www.pixiv.net/artworks/127207760')

    const parsedOutbound = JSON.parse(outboundBody) as {
      model: string
      tools?: Array<{ type: string }>
      input: string
    }
    expect(parsedOutbound.model).toBe('gpt-6-luna')
    expect(parsedOutbound.tools).toEqual([
      { type: 'web_search' },
    ])
    expect(JSON.parse(parsedOutbound.input)).toEqual({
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

  it('retries without tools when upstream rejects web_search and marks fallback', async () => {
    const { database, db } = createSQLiteD1()
    insertCharacter(database, 1, 'Lucia')
    database.prepare('INSERT INTO creator_aliases (creator_name, aliases) VALUES (?, ?)')
      .run('七市', JSON.stringify(['Nanashi']))

    const llmFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as { tools?: unknown }
      if (payload.tools) {
        return new Response(JSON.stringify({
          error: { message: 'web_search tool is unsupported on this channel' },
        }), { status: 400 })
      }
      return Response.json({
        output: [
          {
            type: 'message',
            content: [
              {
                type: 'output_text',
                text: '```json\n{"suggestions":[{"term":"Hoshimachi Suisei","aliases":["星街すいせい"],"reason":"Japanese VTuber name"},{"term":"isj","aliases":[],"reason":"Personal abbreviation"}]}\n```',
              },
            ],
          },
        ],
      })
    })
    vi.stubGlobal('fetch', llmFetch)

    const result = await suggestAliases(
      db,
      {
        ALIAS_LLM_API_KEY: 'mole-secret-key',
        ALIAS_LLM_WEB_SEARCH: 'true',
      },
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

  it('blocks keyword suggestions colliding with existing creator names or aliases', async () => {
    const { database, db } = createSQLiteD1()
    database.prepare('INSERT INTO creator_aliases (creator_name, aliases) VALUES (?, ?)')
      .run('七市', JSON.stringify(['Nanashi']))

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      output_text: JSON.stringify({
        suggestions: [
          {
            term: 'Unknown',
            aliases: ['Nanashi', 'FreshTag'],
            reason: 'Test',
          },
        ],
      }),
    })))

    const result = await suggestAliases(
      db,
      { ALIAS_LLM_API_KEY: 'key', ALIAS_LLM_WEB_SEARCH: 'false' },
      {
        kind: 'keyword',
        items: ['Unknown'],
      },
    )

    expect(result).toEqual({
      ok: true,
      data: {
        kind: 'keyword',
        mode: 'llm',
        webSearchFallback: false,
        notice: null,
        suggestions: [
          {
            term: 'Unknown',
            aliases: ['FreshTag'],
            source: 'llm',
            reason: 'Test',
          },
        ],
      },
    })
  })

  it('never leaks ALIAS_LLM_API_KEY when upstream rejects or throws', async () => {
    const { db } = createSQLiteD1()

    vi.stubGlobal('fetch', vi.fn(async () => new Response('invalid token secret-mole-token', { status: 401 })))
    const rejected = await suggestAliases(
      db,
      { ALIAS_LLM_API_KEY: 'secret-mole-token', ALIAS_LLM_WEB_SEARCH: 'false' },
      {
        kind: 'keyword',
        items: ['Sekai'],
      },
    )
    expect(rejected.ok).toBe(false)
    if (!rejected.ok) {
      expect(rejected.message).toContain('401')
      expect(rejected.message).not.toContain('secret-mole-token')
    }

    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('network failed secret-mole-token')
    }))
    const threw = await suggestAliases(
      db,
      { ALIAS_LLM_API_KEY: 'secret-mole-token', ALIAS_LLM_WEB_SEARCH: 'true' },
      {
        kind: 'keyword',
        items: ['Sekai'],
      },
    )
    expect(threw).toEqual({ ok: false, message: 'Could not reach alias LLM API.' })
  })
})
