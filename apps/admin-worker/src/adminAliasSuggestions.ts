import type {
  AliasSuggestionItem,
  AliasSuggestionKind,
  AliasSuggestionResponse,
  AliasSuggestionSource,
} from '@commission-index/domain'
import type { D1DatabaseLike } from './adminPersistence'
import {
  buildDeterministicCreatorSuggestion,
  normalizeAliases,
  normalizeCharacterAliasKey,
  normalizeCreatorName,
  normalizeKeywordAliases,
  normalizeKeywordBaseTerm,
  parseAliasesJson,
  parseCharacterAliasesJson,
  parseCommissionLinksJson,
  parseKeywordAliasesJson,
} from '@commission-index/domain'
import { queryBatch } from './adminPersistence'

const DEFAULT_ALIAS_LLM_BASE_URL = 'https://api.moleapi.com/v1'
const DEFAULT_ALIAS_LLM_MODEL = 'gpt-6-luna'
const ALIAS_LLM_TIMEOUT_MS = 50_000
export const MAX_SUGGEST_ITEMS = 20
const MAX_SUGGESTED_ALIASES_PER_ITEM = 2
const MAX_REASON_LENGTH = 120

const MAX_STYLE_EXAMPLES = 6
const STYLE_EXAMPLE_QUERY_LIMIT = MAX_STYLE_EXAMPLES * 4
const MAX_ALIAS_TERM_LENGTH = 200
const TRUTHY_ENV_VALUES = new Set(['true', '1', 'yes', 'on'])
const URL_SCHEME_PATTERN = /^https?:\/\//i
const ANY_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i
const CONTROL_CHAR_PATTERN = /\p{Cc}/u
const MARKDOWN_LINK_PATTERN = /\[([^\]]+)\]\([^)]+\)/g

export interface AliasSuggestionEnv {
  ALIAS_LLM_API_KEY?: string
  ALIAS_LLM_BASE_URL?: string
  ALIAS_LLM_MODEL?: string
  ALIAS_LLM_WEB_SEARCH?: string
}

type AliasSuggestionResult
  = | { ok: true, data: AliasSuggestionResponse }
    | { ok: false, message: string }

interface PreparedSuggestionItem {
  term: string
  handles: Array<{ platform: string, handle: string }>
  platforms: string[]
  kanaRomaji: string | null
  deterministic: {
    aliases: string[]
    source: 'link_handle' | 'kana'
    reason: string
  } | null
}

interface SuggestionContext {
  items: PreparedSuggestionItem[]
  blockedKeys: Set<string>
  examples: Array<{ term: string, aliases: string[] }>
}

function parseBooleanEnv(value?: string): boolean {
  if (!value) {
    return false
  }
  return TRUTHY_ENV_VALUES.has(value.trim().toLowerCase())
}

function normalizeCollisionKey(value: string): string | null {
  return normalizeCharacterAliasKey(value)
}

function normalizeLooseComparisonKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, '')
}

function sanitizeReason(reason: unknown, fallback: string): string {
  if (typeof reason !== 'string') {
    return fallback
  }

  const cleaned = reason
    .replace(MARKDOWN_LINK_PATTERN, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) {
    return fallback
  }

  return cleaned.slice(0, MAX_REASON_LENGTH).trim()
}

function sanitizeSuggestedAliases(
  kind: AliasSuggestionKind,
  term: string,
  candidates: unknown,
  blockedKeys: Set<string>,
): string[] {
  if (!Array.isArray(candidates)) {
    return []
  }

  const rawStrings = candidates
    .filter((item): item is string => typeof item === 'string')
    .map(item => item.trim().replace(/^@+/, '').trim())
    .filter((item) => {
      if (!item || item.length > MAX_ALIAS_TERM_LENGTH) {
        return false
      }
      if (CONTROL_CHAR_PATTERN.test(item)) {
        return false
      }
      if (URL_SCHEME_PATTERN.test(item) || ANY_SCHEME_PATTERN.test(item)) {
        return false
      }
      return true
    })

  const normalized = kind === 'creator'
    ? normalizeAliases(rawStrings)
    : normalizeKeywordAliases(rawStrings)

  const selfKey = normalizeCollisionKey(term)
  const filtered: string[] = []

  for (const alias of normalized) {
    const key = normalizeCollisionKey(alias)
    if (!key) {
      continue
    }
    if (selfKey && key === selfKey) {
      continue
    }
    if (blockedKeys.has(key)) {
      continue
    }
    filtered.push(alias)
    if (filtered.length >= MAX_SUGGESTED_ALIASES_PER_ITEM) {
      break
    }
  }

  return filtered
}

function buildBlockedCollisionKeys(
  characterRows: Array<{ name: string }>,
  characterAliasRows: Array<{ characterName: string, aliasesJson: string }>,
  creatorRows: Array<{ creatorName: string | null }>,
  creatorAliasRows: Array<{ creatorName: string, aliasesJson: string }>,
): Set<string> {
  const blocked = new Set<string>()
  const addKey = (raw: string | null | undefined) => {
    if (!raw) {
      return
    }
    const key = normalizeCollisionKey(raw)
    if (key) {
      blocked.add(key)
    }
  }

  for (const row of characterRows) {
    addKey(row.name)
  }

  for (const row of characterAliasRows) {
    addKey(row.characterName)
    for (const alias of parseCharacterAliasesJson(row.aliasesJson)) {
      addKey(alias)
    }
  }

  for (const row of creatorRows) {
    addKey(normalizeCreatorName(row.creatorName ?? ''))
  }

  for (const row of creatorAliasRows) {
    addKey(normalizeCreatorName(row.creatorName))
    for (const alias of parseAliasesJson(row.aliasesJson)) {
      addKey(alias)
    }
  }

  return blocked
}

function buildStyleExamples(
  kind: AliasSuggestionKind,
  rows: Array<{ term: string, aliasesJson: string }>,
): Array<{ term: string, aliases: string[] }> {
  const examples: Array<{ term: string, aliases: string[] }> = []
  for (const row of rows) {
    const term = kind === 'creator'
      ? normalizeCreatorName(row.term)
      : normalizeKeywordBaseTerm(row.term)
    const aliases = kind === 'creator'
      ? parseAliasesJson(row.aliasesJson)
      : parseKeywordAliasesJson(row.aliasesJson)
    if (term && aliases.length > 0) {
      examples.push({ term, aliases })
      if (examples.length >= MAX_STYLE_EXAMPLES) {
        break
      }
    }
  }
  return examples
}

function buildCreatorLinksByName(
  rows: Array<{ creatorName: string | null, links: string | null }>,
  targetCreators?: ReadonlySet<string>,
): Map<string, string[]> {
  const linksByCreator = new Map<string, string[]>()
  for (const row of rows) {
    const creatorName = normalizeCreatorName(row.creatorName ?? '')
    if (!creatorName || (targetCreators && !targetCreators.has(creatorName))) {
      continue
    }
    const parsedLinks = parseCommissionLinksJson(row.links, { dropBlank: true })
    if (parsedLinks.length === 0) {
      continue
    }
    const existing = linksByCreator.get(creatorName)
    if (existing) {
      existing.push(...parsedLinks)
    }
    else {
      linksByCreator.set(creatorName, parsedLinks)
    }
  }

  return linksByCreator
}

async function loadSuggestionContext(
  db: D1DatabaseLike,
  kind: AliasSuggestionKind,
  terms: string[],
): Promise<SuggestionContext> {
  let blockedKeys: Set<string>
  let examples: Array<{ term: string, aliases: string[] }>
  let linksByCreator = new Map<string, string[]>()

  if (kind === 'creator') {
    // `terms` are already canonical API creator terms; do not double-strip `(part N)` suffixes,
    // and let SQL return a strict superset so JS `normalizeCreatorName` handles Unicode whitespace identically.
    const targetCreators = new Set(terms.filter(Boolean))
    const linkQuery = {
      query: `
        SELECT creator_name as creatorName, links
        FROM commissions
        WHERE creator_name IS NOT NULL
          AND links IS NOT NULL
          AND links != ''
          AND links != '[]'
      `,
    }

    const [characterRows, characterAliasRows, styleExampleRows, linkRows] = await queryBatch(db, [
      { query: 'SELECT name FROM characters' },
      { query: 'SELECT character_name as characterName, aliases as aliasesJson FROM character_aliases' },
      {
        query: 'SELECT creator_name as term, aliases as aliasesJson FROM creator_aliases WHERE aliases != \'[]\' ORDER BY creator_name ASC LIMIT ?',
        values: [STYLE_EXAMPLE_QUERY_LIMIT],
      },
      linkQuery,
    ]) as [
      Array<{ name: string }>,
      Array<{ characterName: string, aliasesJson: string }>,
      Array<{ term: string, aliasesJson: string }>,
      Array<{ creatorName: string | null, links: string | null }>,
    ]

    blockedKeys = buildBlockedCollisionKeys(characterRows, characterAliasRows, [], [])
    examples = buildStyleExamples('creator', styleExampleRows)
    linksByCreator = buildCreatorLinksByName(linkRows, targetCreators.size > 0
      ? targetCreators
      : undefined)
  }
  else {
    const [characterRows, characterAliasRows, creatorRows, creatorAliasRows, styleExampleRows] = await queryBatch(db, [
      { query: 'SELECT name FROM characters' },
      { query: 'SELECT character_name as characterName, aliases as aliasesJson FROM character_aliases' },
      { query: 'SELECT DISTINCT creator_name as creatorName FROM commissions WHERE creator_name IS NOT NULL' },
      { query: 'SELECT creator_name as creatorName, aliases as aliasesJson FROM creator_aliases' },
      {
        query: 'SELECT base_keyword as term, aliases as aliasesJson FROM keyword_aliases WHERE aliases != \'[]\' ORDER BY base_keyword ASC LIMIT ?',
        values: [STYLE_EXAMPLE_QUERY_LIMIT],
      },
    ]) as [
      Array<{ name: string }>,
      Array<{ characterName: string, aliasesJson: string }>,
      Array<{ creatorName: string | null }>,
      Array<{ creatorName: string, aliasesJson: string }>,
      Array<{ term: string, aliasesJson: string }>,
    ]

    blockedKeys = buildBlockedCollisionKeys(characterRows, characterAliasRows, creatorRows, creatorAliasRows)
    examples = buildStyleExamples('keyword', styleExampleRows)
  }

  const items: PreparedSuggestionItem[] = terms.map((term) => {
    if (kind !== 'creator') {
      return {
        term,
        handles: [],
        platforms: [],
        kanaRomaji: null,
        deterministic: null,
      }
    }

    const creatorLinks = linksByCreator.get(term) ?? []
    const { hints, kanaRomaji, deterministic } = buildDeterministicCreatorSuggestion(term, creatorLinks)
    return {
      term,
      handles: hints.handles,
      platforms: hints.platforms,
      kanaRomaji,
      deterministic,
    }
  })

  return {
    items,
    blockedKeys,
    examples,
  }
}

function buildDeterministicOnlyResponse(
  kind: AliasSuggestionKind,
  context: SuggestionContext,
): AliasSuggestionResponse {
  const suggestions: AliasSuggestionItem[] = context.items.map((item) => {
    if (kind === 'creator' && item.deterministic) {
      const aliases = sanitizeSuggestedAliases(kind, item.term, item.deterministic.aliases, context.blockedKeys)
      if (aliases.length > 0) {
        return {
          term: item.term,
          aliases,
          source: item.deterministic.source,
          reason: sanitizeReason(item.deterministic.reason, 'Local hint'),
        }
      }
    }

    return {
      term: item.term,
      aliases: [],
      source: 'none',
      reason: kind === 'creator'
        ? 'No local link handle or kana hint found'
        : 'Requires LLM connection',
    }
  })

  return {
    kind,
    mode: 'deterministic_only',
    webSearchFallback: false,
    notice: 'ALIAS_LLM_API_KEY is not configured. Showing local link and kana hints only.',
    suggestions,
  }
}

function buildInstructions(kind: AliasSuggestionKind, webSearchEnabled: boolean): string {
  const common = [
    'You suggest concise search aliases for a private artwork commission archive.',
    'Prefer 1 canonical alias per term; include at most 2 only when two distinct spellings are both widely used.',
    'Do not repeat the input term itself. Never include URLs, @ prefixes, or uncertain guesses.',
    'Return an empty aliases array [] when no reliable alias applies.',
    'Keep each reason factual, plain text, and 60 characters or fewer.',
    'Return JSON matching the requested schema with one entry per input term.',
  ]

  if (kind === 'creator') {
    const webSearchGuidance = webSearchEnabled
      ? ' via web search when helpful.'
      : ' conservatively; return [] if uncertain.'
    return [
      ...common,
      'Task: identify the creator\'s standard English/romanized pen name or public social handle.',
      `Use provided link handles and kanaRomaji hints when accurate, and verify obscure kanji pen names${webSearchGuidance}`,
    ].join('\n')
  }

  return [
    ...common,
    'Task: provide the standard counterpart name (e.g., Japanese name for an English VTuber/character/series keyword, or vice versa).',
    'For personal abbreviations (e.g. "isj", "TKS"), generic English tags (e.g. "Cosplay"), or ambiguous codes, return [] with a brief note.',
  ].join('\n')
}

function buildInputPayload(kind: AliasSuggestionKind, context: SuggestionContext): string {
  if (kind === 'creator') {
    return JSON.stringify({
      kind,
      styleExamples: context.examples,
      items: context.items.map(item => ({
        term: item.term,
        handles: item.handles,
        platforms: item.platforms,
        kanaRomaji: item.kanaRomaji,
      })),
    })
  }

  return JSON.stringify({
    kind,
    styleExamples: context.examples,
    items: context.items.map(item => ({
      term: item.term,
    })),
  })
}

function shouldFallbackWithoutWebSearch(status: number, bodyText: string): boolean {
  if (status !== 400 && status !== 404 && status !== 422) {
    return false
  }
  const lower = bodyText.toLowerCase()
  return lower.includes('web_search') || lower.includes('tool') || lower.includes('unsupported')
}

function sanitizeUpstreamErrorMessage(message: string, apiKey: string): string {
  const stripped = apiKey
    ? message.replaceAll(apiKey, '[redacted]')
    : message
  return stripped.replace(/\s+/g, ' ').trim().slice(0, 180)
}

function extractOutputText(payload: Record<string, unknown>): string {
  const output = payload.output
  if (Array.isArray(output)) {
    const chunks: string[] = []
    for (const item of output) {
      if (!item || typeof item !== 'object') {
        continue
      }
      const entry = item as { type?: unknown, content?: unknown }
      if (entry.type !== 'message' || !Array.isArray(entry.content)) {
        continue
      }
      for (const part of entry.content) {
        if (!part || typeof part !== 'object') {
          continue
        }
        const contentPart = part as { type?: unknown, text?: unknown }
        if (contentPart.type === 'output_text' && typeof contentPart.text === 'string') {
          chunks.push(contentPart.text)
        }
      }
    }
    const joined = chunks.join('\n').trim()
    if (joined) {
      return joined
    }
  }

  if (typeof payload.output_text === 'string') {
    return payload.output_text.trim()
  }

  return ''
}

function didWebSearchRun(payload: Record<string, unknown>, useWebSearch: boolean): boolean {
  if (!useWebSearch) {
    return false
  }

  const output = payload.output
  if (Array.isArray(output) && output.some((item) => {
    if (!item || typeof item !== 'object') {
      return false
    }
    const entry = item as { type?: unknown, status?: unknown }
    return entry.type === 'web_search_call' && entry.status === 'completed'
  })) {
    return true
  }

  const toolUsage = payload.tool_usage as { web_search?: { num_requests?: unknown } } | undefined
  return Number(toolUsage?.web_search?.num_requests ?? 0) > 0
}

interface RawLlmSuggestionEntry {
  term?: unknown
  aliases?: unknown
  reason?: unknown
}

function stripCodeFence(text: string): string {
  if (!text.startsWith('```')) {
    return text
  }
  const firstNewline = text.indexOf('\n')
  const lastFence = text.lastIndexOf('```')
  if (firstNewline === -1 || lastFence <= firstNewline) {
    return text
  }
  return text.slice(firstNewline + 1, lastFence).trim()
}

function parseLlmSuggestions(outputText: string): RawLlmSuggestionEntry[] | null {
  const trimmed = outputText.trim()
  if (!trimmed) {
    return null
  }
  const jsonText = stripCodeFence(trimmed)

  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  }
  catch {
    return null
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null
  }

  const suggestions = (parsed as { suggestions?: unknown }).suggestions
  if (!Array.isArray(suggestions)) {
    return null
  }

  return suggestions as RawLlmSuggestionEntry[]
}

async function callResponsesApi(options: {
  baseUrl: string
  apiKey: string
  model: string
  instructions: string
  input: string
  useWebSearch: boolean
}): Promise<{ ok: true, payload: Record<string, unknown> } | { ok: false, status: number, bodyText: string, message: string }> {
  const body: Record<string, unknown> = {
    model: options.model,
    reasoning: { effort: 'low' },
    instructions: options.instructions,
    input: options.input,
    text: {
      format: {
        type: 'json_schema',
        name: 'alias_suggestions',
        strict: true,
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['suggestions'],
          properties: {
            suggestions: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['term', 'aliases', 'reason'],
                properties: {
                  term: { type: 'string' },
                  aliases: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                  reason: { type: 'string' },
                },
              },
            },
          },
        },
      },
    },
  }

  if (options.useWebSearch) {
    body.tools = [
      { type: 'web_search' },
    ]
  }

  let response: Response
  try {
    response = await fetch(`${options.baseUrl}/responses`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${options.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ALIAS_LLM_TIMEOUT_MS),
    })
  }
  catch {
    return {
      ok: false,
      status: 0,
      bodyText: '',
      message: 'Could not reach alias LLM API.',
    }
  }

  if (!response.ok) {
    const rawBody = await response.text().catch(() => '')
    const detail = sanitizeUpstreamErrorMessage(rawBody, options.apiKey)
    return {
      ok: false,
      status: response.status,
      bodyText: rawBody,
      message: `Alias LLM API returned ${response.status}${detail
        ? `: ${detail}`
        : ''}`,
    }
  }

  let payload: unknown
  try {
    payload = await response.json()
  }
  catch {
    return {
      ok: false,
      status: response.status,
      bodyText: '',
      message: 'Alias LLM API returned an unreadable body.',
    }
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      ok: false,
      status: response.status,
      bodyText: '',
      message: 'Alias LLM API returned an unreadable body.',
    }
  }

  const record = payload as Record<string, unknown>
  if (record.error) {
    const errorMessage = typeof (record.error as { message?: unknown }).message === 'string'
      ? sanitizeUpstreamErrorMessage((record.error as { message: string }).message, options.apiKey)
      : 'upstream error'
    return {
      ok: false,
      status: response.status,
      bodyText: '',
      message: `Alias LLM API error: ${errorMessage}`,
    }
  }

  return { ok: true, payload: record }
}

function classifySuggestionSource(options: {
  kind: AliasSuggestionKind
  aliases: string[]
  item: PreparedSuggestionItem
  webSearchUsed: boolean
}): AliasSuggestionSource {
  if (options.aliases.length === 0) {
    return 'none'
  }

  if (options.kind === 'creator' && options.item.handles.length > 0) {
    const handleKeys = new Set(options.item.handles.map(handle => normalizeLooseComparisonKey(handle.handle)))
    if (options.aliases.some(alias => handleKeys.has(normalizeLooseComparisonKey(alias)))) {
      return 'link_handle'
    }
  }

  if (options.webSearchUsed) {
    return 'web_search'
  }

  if (options.kind === 'creator' && options.item.kanaRomaji) {
    const kanaKey = normalizeLooseComparisonKey(options.item.kanaRomaji)
    if (options.aliases.some(alias => normalizeLooseComparisonKey(alias) === kanaKey)) {
      return 'kana'
    }
  }

  return 'llm'
}

export async function suggestAliases(
  db: D1DatabaseLike,
  env: AliasSuggestionEnv,
  input: { kind: AliasSuggestionKind, items: string[] },
): Promise<AliasSuggestionResult> {
  const context = await loadSuggestionContext(db, input.kind, input.items)
  const apiKey = env.ALIAS_LLM_API_KEY?.trim()

  if (!apiKey) {
    return {
      ok: true,
      data: buildDeterministicOnlyResponse(input.kind, context),
    }
  }

  const baseUrl = (env.ALIAS_LLM_BASE_URL?.trim() || DEFAULT_ALIAS_LLM_BASE_URL).replace(/\/+$/, '')
  const model = env.ALIAS_LLM_MODEL?.trim() || DEFAULT_ALIAS_LLM_MODEL
  const webSearchEnabled = parseBooleanEnv(env.ALIAS_LLM_WEB_SEARCH)

  let usedWebSearch = webSearchEnabled
  let webSearchFallback = false
  let response = await callResponsesApi({
    baseUrl,
    apiKey,
    model,
    instructions: buildInstructions(input.kind, webSearchEnabled),
    input: buildInputPayload(input.kind, context),
    useWebSearch: webSearchEnabled,
  })

  if (!response.ok && webSearchEnabled && shouldFallbackWithoutWebSearch(response.status, response.bodyText)) {
    usedWebSearch = false
    webSearchFallback = true
    response = await callResponsesApi({
      baseUrl,
      apiKey,
      model,
      instructions: buildInstructions(input.kind, false),
      input: buildInputPayload(input.kind, context),
      useWebSearch: false,
    })
  }

  if (!response.ok) {
    return { ok: false, message: response.message }
  }

  const outputText = extractOutputText(response.payload)
  const rawSuggestions = parseLlmSuggestions(outputText)
  if (!rawSuggestions) {
    return { ok: false, message: 'Alias LLM API returned an unreadable response.' }
  }

  const webSearchUsed = didWebSearchRun(response.payload, usedWebSearch)
  const byExactTerm = new Map<string, RawLlmSuggestionEntry>()
  const byLowerTerm = new Map<string, RawLlmSuggestionEntry>()
  for (const entry of rawSuggestions) {
    if (typeof entry.term !== 'string') {
      continue
    }
    const trimmed = entry.term.trim()
    if (!trimmed) {
      continue
    }
    if (!byExactTerm.has(trimmed)) {
      byExactTerm.set(trimmed, entry)
    }
    const lower = trimmed.toLowerCase()
    if (!byLowerTerm.has(lower)) {
      byLowerTerm.set(lower, entry)
    }
  }

  const suggestions: AliasSuggestionItem[] = context.items.map((item) => {
    const matched = byExactTerm.get(item.term) ?? byLowerTerm.get(item.term.toLowerCase())
    if (!matched) {
      if (input.kind === 'creator' && item.deterministic) {
        const fallbackAliases = sanitizeSuggestedAliases(input.kind, item.term, item.deterministic.aliases, context.blockedKeys)
        if (fallbackAliases.length > 0) {
          return {
            term: item.term,
            aliases: fallbackAliases,
            source: item.deterministic.source,
            reason: sanitizeReason(item.deterministic.reason, 'Local hint'),
          }
        }
      }
      return {
        term: item.term,
        aliases: [],
        source: 'none',
        reason: 'No alias suggested',
      }
    }

    const aliases = sanitizeSuggestedAliases(input.kind, item.term, matched.aliases, context.blockedKeys)
    const source = classifySuggestionSource({
      kind: input.kind,
      aliases,
      item,
      webSearchUsed,
    })

    const fallbackReason = aliases.length === 0
      ? 'No alias needed'
      : item.deterministic?.reason ?? 'Suggested alias'

    return {
      term: item.term,
      aliases,
      source,
      reason: sanitizeReason(matched.reason, fallbackReason),
    }
  })

  return {
    ok: true,
    data: {
      kind: input.kind,
      mode: webSearchFallback
        ? 'llm'
        : webSearchEnabled
          ? 'llm_web_search'
          : 'llm',
      webSearchFallback,
      notice: webSearchFallback
        ? 'Web search was unavailable on the upstream model; suggestions were generated without web search.'
        : null,
      suggestions,
    },
  }
}
