import type { AliasSuggestionKind, CharacterStatus } from '@commission-index/domain'
import type { AliasSuggestionEnv } from './adminAliasSuggestions'
import type {
  CharacterNamesBatchRowInput,
  CreateCharacterInput,
  D1DatabaseLike,
  UpdateCharacterInput,
} from './adminPersistence'
import {
  ALIAS_SPLIT_PATTERN,
  MAX_OPENING_PLATE_POOL_SIZE,
  normalizeCharacterAliasKey,
  normalizeCharacterLocalizedName,
  normalizeCreatorName,
  normalizeKeywordAliasKey,
  normalizeKeywordBaseTerm,
} from '@commission-index/domain'
import { MAX_SUGGEST_ITEMS, suggestAliases } from './adminAliasSuggestions'
import { failure, failureFrom, handleAdminReadRequest, json, missingDbBinding, parsePositiveId, success } from './adminData'
import { INTEREST_SINCE, loadInterestCounts, loadLinkClicks } from './adminInterest'
import {
  CharacterConflictError,
  CharacterNotFoundError,
  HomeOpeningPlateConflictError,
  createCharacter as persistCharacterCreate,
  deleteCharacter as persistCharacterDelete,
  saveCharacterNamesBatch as persistCharacterNamesBatch,
  updateCharacterOrder as persistCharacterOrderUpdate,
  updateCharacter as persistCharacterUpdate,
  createCommission as persistCommissionCreate,
  deleteCommission as persistCommissionDelete,
  getCommissionSourceImageTarget as persistCommissionSourceImageTarget,
  updateCommission as persistCommissionUpdate,
  saveHomeOpeningPlate as persistHomeOpeningPlate,
  saveSourceImageMetadata as persistSourceImageMetadata,
  queryRows,
  resolveD1Database,
  saveCreatorAliasesBatch,
  saveHomeFeaturedSearchKeywords,
  saveKeywordAliasesBatch,
} from './adminPersistence'
import {
  MAX_SOURCE_IMAGE_BYTES,
  resolveImageWriteBucket,
  saveSourceImageToBucket,
  UPLOAD_TOO_LARGE_MESSAGE,
} from './adminSourceImages'
import { validateCommissionDate, validateCommissionWorkGroup } from './commissionValidation'

// R2 bulk delete rejects calls with more than 1000 keys.
const R2_DELETE_BATCH_LIMIT = 1000
const CHARACTER_ITEM_ID_PATTERN = /^\/api\/admin\/characters\/(\d+)$/
const COMMISSION_ITEM_ID_PATTERN = /^\/api\/admin\/commissions\/(\d+)$/
const COMMISSION_SOURCE_IMAGE_ID_PATTERN = /^\/api\/admin\/commissions\/(\d+)\/source-image$/
const ANALYTICS_CACHE_CONTROL = 'private, max-age=60'

export interface Env extends AliasSuggestionEnv {
  DB?: unknown
  IMAGES?: unknown
  GITHUB_DISPATCH_TOKEN?: string
  RYBBIT_API_KEY?: string
}

interface CommissionFields {
  characterId: number
  commissionDate: string
  creatorName: string | null
  workGroupId: string | null
  partNumber: number | null
  links: string[]
  design?: string
  description?: string
  keyword?: string
  hidden: boolean
}

function notFound() {
  return json({
    status: 'error',
    message: 'Not Found',
  }, 404)
}

function missingDbAndImages(hasDb: boolean, hasImages: boolean) {
  return failure(
    hasDb
      ? 'Admin worker IMAGES binding is required for this route.'
      : hasImages
        ? 'Admin worker DB binding is required for this route.'
        : 'Admin worker DB and IMAGES bindings are required for this route.',
    503,
  )
}

function parseLinks(rawValue: string) {
  return rawValue
    .split('\n')
    .map(link => link.trim())
    .filter(Boolean)
}

function parseOptionalField(rawValue: string) {
  return rawValue.trim() || undefined
}

function normalizeCommissionPartFields(input: { workGroupId: string, partNumber: string }) {
  const workGroupId = input.workGroupId.trim().toLowerCase() || null
  const rawPartNumber = input.partNumber.trim()
  const partNumber = rawPartNumber
    ? Number(rawPartNumber)
    : null
  return { workGroupId, partNumber }
}

function hasControlChar(value: string) {
  return [...value].some((character) => {
    const code = character.charCodeAt(0)
    return code <= 0x1F || code === 0x7F
  })
}

function parseStrictCharacterStatus(value: unknown):
  | { ok: true, status: CharacterStatus }
  | { ok: false, response: Response } {
  if (value === 'active' || value === 'archived') {
    return { ok: true, status: value }
  }
  return {
    ok: false,
    response: failure('Character status must be "active" or "archived".'),
  }
}

function parseCommissionFields(input: {
  characterId: number
  commissionDate: string
  creatorName: string
  workGroupId: string
  partNumber: string
  links: string
  design: string
  description: string
  keyword: string
  hidden: boolean
}): CommissionFields {
  const { workGroupId, partNumber } = normalizeCommissionPartFields(input)
  return {
    characterId: input.characterId,
    commissionDate: input.commissionDate.trim(),
    creatorName: input.creatorName.trim() || null,
    workGroupId,
    partNumber,
    links: parseLinks(input.links),
    design: parseOptionalField(input.design),
    description: parseOptionalField(input.description),
    keyword: parseOptionalField(input.keyword),
    hidden: input.hidden,
  }
}

function parseCommissionFieldsFromForm(formData: FormData) {
  return parseCommissionFields({
    characterId: Number(formData.get('characterId')),
    commissionDate: formData.get('commissionDate')?.toString() ?? '',
    creatorName: formData.get('creatorName')?.toString() ?? '',
    workGroupId: formData.get('workGroupId')?.toString() ?? '',
    partNumber: formData.get('partNumber')?.toString() ?? '',
    links: formData.get('links')?.toString() ?? '',
    design: formData.get('design')?.toString() ?? '',
    description: formData.get('description')?.toString() ?? '',
    keyword: formData.get('keyword')?.toString() ?? '',
    hidden: formData.get('hidden') === 'on',
  })
}

function parseCommissionFieldsFromJson(payload: Record<string, unknown>) {
  const rawCreatorName = payload.creatorName
  return parseCommissionFields({
    characterId: Number(payload.characterId),
    commissionDate: String(payload.commissionDate ?? ''),
    creatorName: rawCreatorName === null || typeof rawCreatorName === 'string'
      ? String(rawCreatorName ?? '')
      : '\u0000',
    workGroupId: payload.workGroupId === null || typeof payload.workGroupId === 'string'
      ? String(payload.workGroupId ?? '')
      : '\u0000',
    partNumber: payload.partNumber === null || payload.partNumber === undefined
      ? ''
      : typeof payload.partNumber === 'number' || typeof payload.partNumber === 'string'
        ? String(payload.partNumber)
        : '\u0000',
    links: String(payload.links ?? ''),
    design: String(payload.design ?? ''),
    description: String(payload.description ?? ''),
    keyword: String(payload.keyword ?? ''),
    hidden: Boolean(payload.hidden),
  })
}

const MAX_JSON_BODY_BYTES = 1024 * 1024
const JSON_TOO_LARGE_MESSAGE = 'Request JSON body must be 1 MiB or smaller.'
const MAX_CHARACTER_NAME_LENGTH = 200
const MAX_CREATOR_NAME_LENGTH = 200
const MAX_DESCRIPTION_LENGTH = 1000
const MAX_KEYWORD_LENGTH = 1000
const MAX_URL_LENGTH = 2048
const MAX_LINKS_COUNT = 20
const MAX_ALIAS_BATCH_ROWS = 1000
const MAX_ALIASES_PER_ROW = 100
const MAX_ALIAS_TERM_LENGTH = 200
const MAX_FEATURED_KEYWORD_INPUT_COUNT = 200
const MAX_FEATURED_KEYWORD_LENGTH = 200
const REBUILD_DISPATCH_TIMEOUT_MS = 10_000
const utf8Encoder = new TextEncoder()

function hasDisallowedUrlChar(value: string) {
  return /\s/.test(value)
    || [...value].some((char) => {
      const code = char.charCodeAt(0)
      return code <= 0x1F || code === 0x7F
    })
}

function isHttpUrl(value: string) {
  return !hasDisallowedUrlChar(value)
    && URL.canParse(value)
    && ['http:', 'https:'].includes(new URL(value).protocol)
}

function validateCommissionFields(
  fields: Pick<
    CommissionFields,
    'characterId' | 'commissionDate' | 'creatorName' | 'workGroupId' | 'partNumber' | 'links' | 'design' | 'description' | 'keyword'
  >,
) {
  if (!Number.isSafeInteger(fields.characterId) || fields.characterId <= 0) {
    return 'Character selection is required.'
  }

  const dateError = validateCommissionDate(fields.commissionDate)
  if (dateError) {
    return dateError
  }

  if (fields.creatorName && [...fields.creatorName].some(character => character.charCodeAt(0) <= 0x1F)) {
    return 'Creator name must be a string or null.'
  }
  if (fields.creatorName && fields.creatorName.length > MAX_CREATOR_NAME_LENGTH) {
    return `Creator name must be ${MAX_CREATOR_NAME_LENGTH} characters or fewer.`
  }
  if (fields.description && fields.description.length > MAX_DESCRIPTION_LENGTH) {
    return `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.`
  }
  if (fields.keyword && fields.keyword.length > MAX_KEYWORD_LENGTH) {
    return `Keywords must be ${MAX_KEYWORD_LENGTH} characters or fewer.`
  }

  if (fields.links.length > MAX_LINKS_COUNT) {
    return `At most ${MAX_LINKS_COUNT} links are allowed.`
  }

  // Links and design are rendered into href on the public site, so only absolute http(s) URLs may pass (blocks javascript: etc.).
  for (const link of fields.links) {
    if (link.length > MAX_URL_LENGTH) {
      return `Each link must be ${MAX_URL_LENGTH} characters or fewer.`
    }
    if (!isHttpUrl(link)) {
      return `Link "${link}" must be an http(s) URL.`
    }
  }
  if (fields.design && fields.design.length > MAX_URL_LENGTH) {
    return `Design URL must be ${MAX_URL_LENGTH} characters or fewer.`
  }
  if (fields.design && !isHttpUrl(fields.design)) {
    return `Design "${fields.design}" must be an http(s) URL.`
  }

  return validateCommissionWorkGroup(fields.workGroupId, fields.partNumber)
}

// Allowance for the other form fields and multipart framing around the image part.
const UPLOAD_MULTIPART_OVERHEAD_BYTES = 1024 * 1024

// request.formData() buffers the whole body, so reject a declared oversized body before reading it. A body without
// Content-Length (chunked) still reaches the per-file check in saveSourceImageToBucket.
function exceedsUploadBodyLimit(request: Request) {
  const declaredLength = Number(request.headers.get('content-length'))
  return Number.isFinite(declaredLength) && declaredLength > MAX_SOURCE_IMAGE_BYTES + UPLOAD_MULTIPART_OVERHEAD_BYTES
}

function getUploadedSourceImage(formData: FormData) {
  const entry = formData.get('sourceImage')
  if (!(entry instanceof File)) {
    return null
  }

  if (!entry.name.trim() || entry.size <= 0) {
    return null
  }

  return entry
}

type FormDataReadResult
  = | { ok: true, formData: FormData }
    | { ok: false, response: Response }

async function readFormData(request: Request): Promise<FormDataReadResult> {
  try {
    return { ok: true, formData: await request.formData() }
  }
  catch (error) {
    if (error instanceof TypeError) {
      return {
        ok: false,
        response: failure('Request body is not valid multipart/form-data.', 400),
      }
    }
    throw error
  }
}

type JsonBodyReadResult
  = | { ok: true, body: Record<string, unknown> }
    | { ok: false, response: Response }

async function readJsonBody(request: Request): Promise<JsonBodyReadResult> {
  const declaredLength = Number(request.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BODY_BYTES) {
    return {
      ok: false,
      response: failure(JSON_TOO_LARGE_MESSAGE, 413),
    }
  }
  const rawText = await request.text()
  if (utf8Encoder.encode(rawText).byteLength > MAX_JSON_BODY_BYTES) {
    return {
      ok: false,
      response: failure(JSON_TOO_LARGE_MESSAGE, 413),
    }
  }

  let payload: unknown
  try {
    payload = JSON.parse(rawText)
  }
  catch (error) {
    if (error instanceof SyntaxError) {
      return {
        ok: false,
        response: failure('Request body is not valid JSON.', 400),
      }
    }
    throw error
  }

  return {
    ok: true,
    body: payload && typeof payload === 'object' && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : {},
  }
}

function parseLocalizedCharacterNameField(
  rawValue: unknown,
  label: string,
): { ok: true, value: string | null } | { ok: false, response: Response } {
  if (rawValue === null) {
    return { ok: true, value: null }
  }
  if (typeof rawValue !== 'string') {
    return {
      ok: false,
      response: failure(`${label} must be a string or null.`),
    }
  }
  if (hasControlChar(rawValue)) {
    return {
      ok: false,
      response: failure(`${label} must not contain control characters.`),
    }
  }
  const normalized = normalizeCharacterLocalizedName(rawValue)
  if (normalized && normalized.length > MAX_CHARACTER_NAME_LENGTH) {
    return {
      ok: false,
      response: failure(`${label} must be ${MAX_CHARACTER_NAME_LENGTH} characters or fewer.`),
    }
  }
  return { ok: true, value: normalized }
}

function parseCharacterSearchAliasesField(
  rawValue: unknown,
): { ok: true, value: string[] } | { ok: false, response: Response } {
  let items: string[]
  if (Array.isArray(rawValue)) {
    if (rawValue.some(entry => typeof entry !== 'string')) {
      return {
        ok: false,
        response: failure('Search aliases must be a string or an array of strings.'),
      }
    }
    items = rawValue as string[]
  }
  else if (typeof rawValue === 'string') {
    items = rawValue.replaceAll('\r\n', '\n').split(ALIAS_SPLIT_PATTERN)
  }
  else {
    return {
      ok: false,
      response: failure('Search aliases must be a string or an array of strings.'),
    }
  }

  if (items.length > MAX_ALIASES_PER_ROW) {
    return {
      ok: false,
      response: failure(`At most ${MAX_ALIASES_PER_ROW} aliases may be submitted per row.`),
    }
  }

  for (const item of items) {
    if (hasControlChar(item)) {
      return {
        ok: false,
        response: failure('Each search alias must not contain control characters.'),
      }
    }
    if (item.trim().length > MAX_ALIAS_TERM_LENGTH) {
      return {
        ok: false,
        response: failure(`Each alias must be ${MAX_ALIAS_TERM_LENGTH} characters or fewer.`),
      }
    }
  }

  return { ok: true, value: items }
}

function parseCharacterNameField(
  rawValue: unknown,
): { ok: true, value: string } | { ok: false, response: Response } {
  if (typeof rawValue !== 'string') {
    return {
      ok: false,
      response: failure('Character name is required.'),
    }
  }
  if (hasControlChar(rawValue)) {
    return {
      ok: false,
      response: failure('Character name must not contain control characters.'),
    }
  }
  const name = rawValue.trim()
  if (!name) {
    return {
      ok: false,
      response: failure('Character name is required.'),
    }
  }
  if (name.length > MAX_CHARACTER_NAME_LENGTH) {
    return {
      ok: false,
      response: failure(`Character name must be ${MAX_CHARACTER_NAME_LENGTH} characters or fewer.`),
    }
  }
  return { ok: true, value: name }
}

function parseCharacterCreateBody(body: Record<string, unknown>):
  | { ok: true, input: CreateCharacterInput }
  | { ok: false, response: Response } {
  const nameResult = parseCharacterNameField(body.name)
  if (!nameResult.ok) {
    return nameResult
  }

  let status: CharacterStatus = 'active'
  if (Object.hasOwn(body, 'status') && body.status !== undefined) {
    const statusResult = parseStrictCharacterStatus(body.status)
    if (!statusResult.ok) {
      return statusResult
    }
    status = statusResult.status
  }

  const input: CreateCharacterInput = {
    name: nameResult.value,
    status,
  }

  if (Object.hasOwn(body, 'nameJa') && body.nameJa !== undefined) {
    const parsedJa = parseLocalizedCharacterNameField(body.nameJa, 'Japanese name')
    if (!parsedJa.ok) {
      return parsedJa
    }
    input.nameJa = parsedJa.value
  }

  if (Object.hasOwn(body, 'nameZhTw') && body.nameZhTw !== undefined) {
    const parsedZhTw = parseLocalizedCharacterNameField(body.nameZhTw, 'Traditional Chinese name')
    if (!parsedZhTw.ok) {
      return parsedZhTw
    }
    input.nameZhTw = parsedZhTw.value
  }

  if (Object.hasOwn(body, 'searchAliases') && body.searchAliases !== undefined) {
    const parsedAliases = parseCharacterSearchAliasesField(body.searchAliases)
    if (!parsedAliases.ok) {
      return parsedAliases
    }
    input.searchAliases = parsedAliases.value
  }

  return { ok: true, input }
}

function parseCharacterPatchBody(id: number, body: Record<string, unknown>):
  | { ok: true, input: UpdateCharacterInput }
  | { ok: false, response: Response } {
  const input: UpdateCharacterInput = { id }
  let hasAnyField = false

  if (Object.hasOwn(body, 'name') && body.name !== undefined) {
    const nameResult = parseCharacterNameField(body.name)
    if (!nameResult.ok) {
      return nameResult
    }
    input.name = nameResult.value
    hasAnyField = true
  }

  if (Object.hasOwn(body, 'status') && body.status !== undefined) {
    const statusResult = parseStrictCharacterStatus(body.status)
    if (!statusResult.ok) {
      return statusResult
    }
    input.status = statusResult.status
    hasAnyField = true
  }

  if (Object.hasOwn(body, 'nameJa') && body.nameJa !== undefined) {
    const parsedJa = parseLocalizedCharacterNameField(body.nameJa, 'Japanese name')
    if (!parsedJa.ok) {
      return parsedJa
    }
    input.nameJa = parsedJa.value
    hasAnyField = true
  }

  if (Object.hasOwn(body, 'nameZhTw') && body.nameZhTw !== undefined) {
    const parsedZhTw = parseLocalizedCharacterNameField(body.nameZhTw, 'Traditional Chinese name')
    if (!parsedZhTw.ok) {
      return parsedZhTw
    }
    input.nameZhTw = parsedZhTw.value
    hasAnyField = true
  }

  if (Object.hasOwn(body, 'searchAliases') && body.searchAliases !== undefined) {
    const parsedAliases = parseCharacterSearchAliasesField(body.searchAliases)
    if (!parsedAliases.ok) {
      return parsedAliases
    }
    input.searchAliases = parsedAliases.value
    hasAnyField = true
  }

  if (!hasAnyField) {
    return {
      ok: false,
      response: failure('At least one character field must be provided.'),
    }
  }

  return { ok: true, input }
}

function parseCharacterNamesBatchBody(body: Record<string, unknown>):
  | { ok: true, rows: CharacterNamesBatchRowInput[] }
  | { ok: false, response: Response } {
  let rawRows: unknown
  if (Array.isArray(body.rows)) {
    rawRows = body.rows
  }
  else if (typeof body.rowsJson === 'string') {
    try {
      rawRows = JSON.parse(body.rowsJson) as unknown
    }
    catch {
      return {
        ok: false,
        response: failure('Character names rows must be valid JSON array.'),
      }
    }
  }
  else if (typeof body.rows === 'string') {
    try {
      rawRows = JSON.parse(body.rows) as unknown
    }
    catch {
      return {
        ok: false,
        response: failure('Character names rows must be valid JSON array.'),
      }
    }
  }
  else {
    return {
      ok: false,
      response: failure('Character names rows must be an array.'),
    }
  }

  if (!Array.isArray(rawRows)) {
    return {
      ok: false,
      response: failure('Character names rows must be an array.'),
    }
  }

  if (rawRows.length > MAX_ALIAS_BATCH_ROWS) {
    return {
      ok: false,
      response: failure(`At most ${MAX_ALIAS_BATCH_ROWS} character name rows may be updated per request.`),
    }
  }

  const seenIds = new Set<number>()
  const rows: CharacterNamesBatchRowInput[] = []

  for (const rawRow of rawRows) {
    if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
      return {
        ok: false,
        response: failure('Invalid character names row.'),
      }
    }
    const rowRecord = rawRow as Record<string, unknown>
    const id = rowRecord.id
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
      return {
        ok: false,
        response: failure('Character identifier must be a positive integer.'),
      }
    }
    if (seenIds.has(id)) {
      return {
        ok: false,
        response: failure('Character names payload contains duplicate character identifiers.'),
      }
    }
    seenIds.add(id)

    const parsedRow: CharacterNamesBatchRowInput = { id }

    if (Object.hasOwn(rowRecord, 'nameJa') && rowRecord.nameJa !== undefined) {
      const parsedJa = parseLocalizedCharacterNameField(rowRecord.nameJa, 'Japanese name')
      if (!parsedJa.ok) {
        return parsedJa
      }
      parsedRow.nameJa = parsedJa.value
    }

    if (Object.hasOwn(rowRecord, 'nameZhTw') && rowRecord.nameZhTw !== undefined) {
      const parsedZhTw = parseLocalizedCharacterNameField(rowRecord.nameZhTw, 'Traditional Chinese name')
      if (!parsedZhTw.ok) {
        return parsedZhTw
      }
      parsedRow.nameZhTw = parsedZhTw.value
    }

    if (Object.hasOwn(rowRecord, 'searchAliases') && rowRecord.searchAliases !== undefined) {
      const parsedAliases = parseCharacterSearchAliasesField(rowRecord.searchAliases)
      if (!parsedAliases.ok) {
        return parsedAliases
      }
      parsedRow.searchAliases = parsedAliases.value
    }

    rows.push(parsedRow)
  }

  return { ok: true, rows }
}

function parseStructuredArray<T>(value: unknown, fallbackFieldValue?: unknown): T[] {
  if (Array.isArray(value)) {
    return value as T[]
  }

  const rawValue = fallbackFieldValue ?? value ?? '[]'
  const parsed = JSON.parse(String(rawValue)) as unknown
  return Array.isArray(parsed)
    ? parsed as T[]
    : []
}

function validateAliasBatchRows(
  rows: Array<{ name: string, aliases: string[] | string }>,
) {
  if (rows.length > MAX_ALIAS_BATCH_ROWS) {
    throw new Error(`At most ${MAX_ALIAS_BATCH_ROWS} alias rows may be updated per request.`)
  }

  for (const row of rows) {
    if (row.name.trim().length > MAX_ALIAS_TERM_LENGTH) {
      throw new Error(`Alias key must be ${MAX_ALIAS_TERM_LENGTH} characters or fewer.`)
    }
    const items = Array.isArray(row.aliases)
      ? row.aliases.filter((value): value is string => typeof value === 'string')
      : String(row.aliases ?? '').split(ALIAS_SPLIT_PATTERN)
    if (items.length > MAX_ALIASES_PER_ROW) {
      throw new Error(`At most ${MAX_ALIASES_PER_ROW} aliases may be submitted per row.`)
    }
    for (const item of items) {
      if (item.trim().length > MAX_ALIAS_TERM_LENGTH) {
        throw new Error(`Each alias must be ${MAX_ALIAS_TERM_LENGTH} characters or fewer.`)
      }
    }
  }
}

// Full replace: a payload that carries no recognisable list must not be read as "clear everything".
function parseFeaturedKeywords(body: Record<string, unknown>) {
  let keywords: string[] | null = null
  if (Array.isArray(body.keywords)) {
    keywords = body.keywords.map(String)
  }
  else {
    const raw = typeof body.keywordsJson === 'string'
      ? body.keywordsJson
      : body.keywords
    if (typeof raw !== 'string') {
      return null
    }
    const parsed = JSON.parse(raw) as unknown
    keywords = Array.isArray(parsed)
      ? parsed.map(String)
      : null
  }
  if (!keywords) {
    return null
  }
  if (keywords.length > MAX_FEATURED_KEYWORD_INPUT_COUNT) {
    throw new Error(`At most ${MAX_FEATURED_KEYWORD_INPUT_COUNT} featured keywords may be submitted.`)
  }
  if (keywords.some(keyword => keyword.trim().length > MAX_FEATURED_KEYWORD_LENGTH)) {
    throw new Error(`Each featured keyword must be ${MAX_FEATURED_KEYWORD_LENGTH} characters or fewer.`)
  }
  return keywords
}

function parseOpeningPlateCommissionIds(
  rawValue: unknown,
  fieldName: 'commissionIds' | 'expectedCommissionIds',
): { ok: true, ids: number[] } | { ok: false, response: Response } {
  if (!Array.isArray(rawValue)) {
    return {
      ok: false,
      response: failure(`Opening plate ${fieldName} must be an array of up to ${MAX_OPENING_PLATE_POOL_SIZE} positive integers.`),
    }
  }
  if (rawValue.length > MAX_OPENING_PLATE_POOL_SIZE) {
    return {
      ok: false,
      response: failure(`At most ${MAX_OPENING_PLATE_POOL_SIZE} commissions can be set in the opening plate pool.`),
    }
  }

  const seen = new Set<number>()
  const ids: number[] = []
  for (const rawId of rawValue) {
    if (typeof rawId !== 'number' || !Number.isSafeInteger(rawId) || rawId <= 0) {
      return {
        ok: false,
        response: failure('Commission identifier must be a positive integer.'),
      }
    }
    if (seen.has(rawId)) {
      return {
        ok: false,
        response: failure(`Opening plate ${fieldName} must not contain duplicates.`),
      }
    }
    seen.add(rawId)
    ids.push(rawId)
  }

  return { ok: true, ids }
}

async function handleCrudRequest(request: Request, env: Env, pathname: string) {
  const db = resolveD1Database(env.DB)
  const imagesBucket = resolveImageWriteBucket(env.IMAGES)

  if (request.method === 'POST' && pathname === '/api/admin/characters') {
    const jsonResult = await readJsonBody(request)
    if (!jsonResult.ok) {
      return jsonResult.response
    }
    const parsed = parseCharacterCreateBody(jsonResult.body)
    if (!parsed.ok) {
      return parsed.response
    }
    if (!db) {
      return missingDbBinding()
    }
    try {
      const name = await persistCharacterCreate(db, parsed.input)
      return success(`Character "${name}" created.`)
    }
    catch (error) {
      return failureFrom(error, 'Failed to create character.')
    }
  }

  if (request.method === 'PATCH' && pathname === '/api/admin/characters/names') {
    const jsonResult = await readJsonBody(request)
    if (!jsonResult.ok) {
      return jsonResult.response
    }
    const parsed = parseCharacterNamesBatchBody(jsonResult.body)
    if (!parsed.ok) {
      return parsed.response
    }
    if (!db) {
      return missingDbBinding()
    }
    try {
      await persistCharacterNamesBatch(db, parsed.rows)
      return success('Character names saved.')
    }
    catch (error) {
      if (error instanceof CharacterConflictError) {
        return failure(error.message, 409)
      }
      return failureFrom(error, 'Failed to save character names.')
    }
  }

  const characterMatch = pathname.match(CHARACTER_ITEM_ID_PATTERN)
  if (characterMatch && request.method === 'PATCH') {
    const id = parsePositiveId(characterMatch[1]!)
    if (!id) {
      return failure('Invalid character identifier.')
    }
    const jsonResult = await readJsonBody(request)
    if (!jsonResult.ok) {
      return jsonResult.response
    }
    const parsed = parseCharacterPatchBody(id, jsonResult.body)
    if (!parsed.ok) {
      return parsed.response
    }
    if (!db) {
      return missingDbBinding()
    }
    try {
      const name = await persistCharacterUpdate(db, parsed.input)
      return success(`Character "${name}" updated.`)
    }
    catch (error) {
      if (error instanceof CharacterNotFoundError) {
        return failure(error.message, 404)
      }
      if (error instanceof CharacterConflictError) {
        return failure(error.message, 409)
      }
      return failureFrom(error, 'Failed to update character.')
    }
  }

  if (request.method === 'PUT' && pathname === '/api/admin/characters/order') {
    const jsonResult = await readJsonBody(request)
    if (!jsonResult.ok) {
      return jsonResult.response
    }
    if (!db) {
      return missingDbBinding()
    }
    const body = jsonResult.body
    try {
      await persistCharacterOrderUpdate(db, {
        active: Array.isArray(body.active)
          ? body.active.map(Number)
          : [],
        archived: Array.isArray(body.archived)
          ? body.archived.map(Number)
          : [],
      })
      return success('Character order updated.')
    }
    catch (error) {
      return failureFrom(error, 'Failed to update character order.')
    }
  }

  if (characterMatch && request.method === 'DELETE') {
    const id = parsePositiveId(characterMatch[1]!)
    if (!id) {
      return failure('Invalid character identifier.')
    }
    // Cascade delete also cleans R2 objects, so missing IMAGES cannot delete only D1 rows and leave orphans.
    if (!db || !imagesBucket) {
      return missingDbAndImages(Boolean(db), Boolean(imagesBucket))
    }

    let objectKeys: string[]
    try {
      // Commit D1 first: a failure keeps the old 400 semantics and no R2 object has been touched yet.
      objectKeys = await persistCharacterDelete(db, id)
    }
    catch (error) {
      return failureFrom(error, 'Failed to delete character.')
    }

    try {
      for (let offset = 0; offset < objectKeys.length; offset += R2_DELETE_BATCH_LIMIT) {
        await imagesBucket.delete(objectKeys.slice(offset, offset + R2_DELETE_BATCH_LIMIT))
      }
    }
    catch (error) {
      // D1 already committed, so the response must not roll back or 5xx; surviving objects are reclaimed by D1 diff.
      console.warn(`Character ${id} deleted, but R2 cleanup for ${objectKeys.length} object(s) failed.`, error)
    }

    return success('Character deleted.')
  }

  if (request.method === 'POST' && pathname === '/api/admin/commissions') {
    if (exceedsUploadBodyLimit(request)) {
      return failure(UPLOAD_TOO_LARGE_MESSAGE)
    }
    const formDataResult = await readFormData(request)
    if (!formDataResult.ok) {
      return formDataResult.response
    }
    const fields = parseCommissionFieldsFromForm(formDataResult.formData)
    const validation = validateCommissionFields(fields)
    if (validation) {
      return failure(validation)
    }

    const sourceImage = getUploadedSourceImage(formDataResult.formData)
    if (!sourceImage) {
      return failure('Source image is required for new commission entries.')
    }
    if (!db || !imagesBucket) {
      return missingDbAndImages(Boolean(db), Boolean(imagesBucket))
    }

    // Verify target character before hashing/uploading to R2 so an invalid or deleted characterId
    // never leaves an immediate R2 orphan. persistCommissionCreate still re-checks atomically.
    try {
      const existingCharacters = await queryRows<{ id: number }>(
        db,
        'SELECT id FROM characters WHERE id = ? LIMIT 1',
        [fields.characterId],
      )
      if (existingCharacters.length === 0) {
        return failure('Selected character does not exist.')
      }
    }
    catch (error) {
      return failureFrom(error, 'Failed to add commission.')
    }

    const assetKey = `commission-${crypto.randomUUID()}`
    let uploadedSourceImage: Awaited<ReturnType<typeof saveSourceImageToBucket>>
    try {
      uploadedSourceImage = await saveSourceImageToBucket(imagesBucket, {
        commissionFileName: assetKey,
        file: sourceImage,
      })
    }
    catch (error) {
      return failureFrom(error, 'Failed to save source image.')
    }

    try {
      const { characterName } = await persistCommissionCreate(db, {
        ...fields,
        fileName: assetKey,
      }, uploadedSourceImage)
      return success(`Commission dated ${fields.commissionDate} added to ${characterName}.`)
    }
    catch (error) {
      // 保留新对象以覆盖“D1 已提交但响应丢失”的不确定窗口；孤儿对象可安全清理。
      return failureFrom(error, 'Failed to add commission.')
    }
  }

  const commissionMatch = pathname.match(COMMISSION_ITEM_ID_PATTERN)
  if (commissionMatch && request.method === 'PATCH') {
    const id = parsePositiveId(commissionMatch[1]!)
    if (!id) {
      return failure('Invalid commission identifier.')
    }

    const jsonResult = await readJsonBody(request)
    if (!jsonResult.ok) {
      return jsonResult.response
    }
    const body = jsonResult.body
    if (!Object.hasOwn(body, 'workGroupId') || !Object.hasOwn(body, 'partNumber')) {
      return failure('workGroupId and partNumber must be present; use null for standalone commissions.')
    }
    const fields = parseCommissionFieldsFromJson(body)
    const validation = validateCommissionFields(fields)
    if (validation) {
      return failure(validation)
    }
    if (!db) {
      return missingDbBinding()
    }

    try {
      await persistCommissionUpdate(db, { id, ...fields })
      return success(`Commission dated ${fields.commissionDate} updated.`)
    }
    catch (error) {
      return failureFrom(error, 'Failed to update commission.')
    }
  }

  if (commissionMatch && request.method === 'DELETE') {
    const id = parsePositiveId(commissionMatch[1]!)
    if (!id) {
      return failure('Invalid commission identifier.')
    }
    if (!db) {
      return missingDbBinding()
    }

    try {
      await persistCommissionDelete(db, id)
      return success('Commission deleted.')
    }
    catch (error) {
      return failureFrom(error, 'Failed to delete commission.')
    }
  }

  const sourceImageMatch = pathname.match(COMMISSION_SOURCE_IMAGE_ID_PATTERN)
  if (sourceImageMatch && request.method === 'POST') {
    const id = parsePositiveId(sourceImageMatch[1]!)
    if (!id) {
      return failure('Invalid commission identifier.')
    }

    if (exceedsUploadBodyLimit(request)) {
      return failure(UPLOAD_TOO_LARGE_MESSAGE)
    }
    const formDataResult = await readFormData(request)
    if (!formDataResult.ok) {
      return formDataResult.response
    }
    const sourceImage = getUploadedSourceImage(formDataResult.formData)
    if (!sourceImage) {
      return failure('Source image is required.')
    }
    if (!db || !imagesBucket) {
      return missingDbAndImages(Boolean(db), Boolean(imagesBucket))
    }

    try {
      const { fileName: commissionFileName, previousObjectKey } = await persistCommissionSourceImageTarget(db, id)
      const savedSourceImage = await saveSourceImageToBucket(imagesBucket, {
        commissionFileName,
        file: sourceImage,
      })
      try {
        await persistSourceImageMetadata(db, savedSourceImage)
      }
      catch (error) {
        // Only deterministic pre-commit rejection ("Commission not found.") proves no D1 row references the
        // uploaded object; ambiguous D1 failures retain the object to match createCommission's durability contract.
        if (error instanceof Error && error.message === 'Commission not found.') {
          await imagesBucket.delete(savedSourceImage.objectKey).catch((cleanupError) => {
            console.warn('Source image metadata was not saved and the uploaded object could not be removed.', cleanupError)
          })
        }
        return failureFrom(error, 'Failed to update source image metadata.')
      }

      if (previousObjectKey && previousObjectKey !== savedSourceImage.objectKey) {
        await imagesBucket.delete(previousObjectKey).catch((error) => {
          console.warn('已完成图片替换，但旧图片清理失败。', error)
        })
      }
      return success(`Source image for commission ${id} replaced.`)
    }
    catch (error) {
      return failureFrom(error, 'Failed to replace source image.')
    }
  }

  if (request.method === 'PUT' && pathname === '/api/admin/home-opening-plate') {
    const jsonResult = await readJsonBody(request)
    if (!jsonResult.ok) {
      return jsonResult.response
    }

    const body = jsonResult.body
    let commissionIds: number[]
    if (Object.hasOwn(body, 'commissionIds')) {
      const parsedIds = parseOpeningPlateCommissionIds(body.commissionIds, 'commissionIds')
      if (!parsedIds.ok) {
        return parsedIds.response
      }
      commissionIds = parsedIds.ids
    }
    else if (Object.hasOwn(body, 'commissionId')) {
      const rawCommissionId = body.commissionId
      if (rawCommissionId === null) {
        commissionIds = []
      }
      else if (typeof rawCommissionId === 'number' && Number.isSafeInteger(rawCommissionId) && rawCommissionId > 0) {
        commissionIds = [rawCommissionId]
      }
      else {
        return failure('Commission identifier must be a positive integer or null.')
      }
    }
    else {
      return failure('Commission identifier must be a positive integer or null.')
    }

    let expectedCommissionIds: number[] | undefined
    if (Object.hasOwn(body, 'expectedCommissionIds') && body.expectedCommissionIds !== undefined) {
      const parsedExpected = parseOpeningPlateCommissionIds(body.expectedCommissionIds, 'expectedCommissionIds')
      if (!parsedExpected.ok) {
        return parsedExpected.response
      }
      expectedCommissionIds = parsedExpected.ids
    }

    if (!db) {
      return missingDbBinding()
    }

    try {
      const homeOpeningPlate = await persistHomeOpeningPlate(db, commissionIds, {
        expectedCommissionIds,
      })
      return json({
        status: 'success',
        message: homeOpeningPlate.commissionIds.length === 0
          ? 'Home opening plate reset to automatic.'
          : 'Home opening plate saved.',
        commissionId: homeOpeningPlate.commissionId,
        commissionIds: homeOpeningPlate.commissionIds,
        updatedAt: homeOpeningPlate.updatedAt,
        homeOpeningPlate,
      })
    }
    catch (error) {
      if (error instanceof HomeOpeningPlateConflictError) {
        return json({
          status: 'error',
          message: error.message,
          error: error.message,
          homeOpeningPlate: error.homeOpeningPlate,
        }, 409)
      }
      return failureFrom(error, 'Failed to save home opening plate.')
    }
  }

  return null
}

function createAliasBatchRoute<TField extends string>(
  field: TField,
  saveRows: (db: D1DatabaseLike, rows: Array<Record<TField, string> & { aliases: string[] | string }>) => Promise<void>,
  label: string,
) {
  return {
    save: async (db: D1DatabaseLike, body: Record<string, unknown>) => {
      const parsed = parseStructuredArray<Partial<Record<TField, string>> & {
        alias?: string
        aliases?: string[] | string
      }>(body.rows, body.rowsJson)
      const rows = parsed.map(row => ({
        name: row[field] ?? '',
        aliases: row.aliases ?? row.alias ?? '',
      }))
      validateAliasBatchRows(rows)
      await saveRows(
        db,
        rows.map(row => ({ [field]: row.name, aliases: row.aliases }) as Record<TField, string> & { aliases: string[] | string }),
      )
    },
    ok: `${label} saved.`,
    fail: `Failed to save ${label.toLowerCase()}.`,
  }
}

const BATCH_WRITE_ROUTES: Record<string, {
  save: (db: D1DatabaseLike, body: Record<string, unknown>) => Promise<void>
  ok: string
  fail: string
}> = {
  '/api/admin/aliases/batch': createAliasBatchRoute('creatorName', saveCreatorAliasesBatch, 'Creator aliases'),
  '/api/admin/keyword-aliases/batch': createAliasBatchRoute('baseKeyword', saveKeywordAliasesBatch, 'Keyword aliases'),
  '/api/admin/suggestion': {
    save: async (db, body) => {
      const keywords = parseFeaturedKeywords(body)
      if (!keywords) {
        throw new Error('Featured keywords must be sent as a `keywords` array (or a `keywordsJson` JSON array string).')
      }

      await saveHomeFeaturedSearchKeywords(db, keywords)
    },
    ok: 'Home featured keywords saved.',
    fail: 'Failed to save home featured keywords.',
  },
}

function parseAliasSuggestionRequest(body: Record<string, unknown>):
  | { ok: true, kind: AliasSuggestionKind, items: string[] }
  | { ok: false, message: string } {
  const kind = body.kind
  if (kind !== 'character' && kind !== 'creator' && kind !== 'keyword') {
    return { ok: false, message: 'Suggestion kind must be "character", "creator", or "keyword".' }
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    return { ok: false, message: 'Suggestion items must be a non-empty array.' }
  }

  if (body.items.length > MAX_SUGGEST_ITEMS) {
    return { ok: false, message: `At most ${MAX_SUGGEST_ITEMS} items may be suggested per request.` }
  }

  const deduped = new Map<string, string>()
  for (const rawItem of body.items) {
    if (typeof rawItem !== 'string') {
      return { ok: false, message: 'Each suggestion item must be a non-empty string.' }
    }
    if ([...rawItem].some(character => character.charCodeAt(0) <= 0x1F || character.charCodeAt(0) === 0x7F)) {
      return { ok: false, message: 'Each suggestion item must be valid text.' }
    }

    const normalized = kind === 'character'
      ? (normalizeCharacterLocalizedName(rawItem) ?? '')
      : kind === 'creator'
        ? normalizeCreatorName(rawItem)
        : normalizeKeywordBaseTerm(rawItem)
    if (!normalized) {
      return { ok: false, message: 'Each suggestion item must be a non-empty string.' }
    }
    if (normalized.length > MAX_ALIAS_TERM_LENGTH) {
      return { ok: false, message: `Each suggestion item must be ${MAX_ALIAS_TERM_LENGTH} characters or fewer.` }
    }

    const dedupeKey = kind === 'character'
      ? (normalizeCharacterAliasKey(normalized) ?? normalized.toLowerCase())
      : kind === 'creator'
        ? normalized
        : (normalizeKeywordAliasKey(normalized) ?? normalized.toLowerCase())
    if (!deduped.has(dedupeKey)) {
      deduped.set(dedupeKey, normalized)
    }
  }

  return {
    ok: true,
    kind,
    items: [
      ...deduped.values(),
    ],
  }
}

async function handleBatchWriteRequest(request: Request, env: Env, pathname: string) {
  if (request.method !== 'POST') {
    return null
  }

  const route = Object.hasOwn(BATCH_WRITE_ROUTES, pathname)
    ? BATCH_WRITE_ROUTES[pathname]
    : undefined
  if (!route) {
    return null
  }

  const db = resolveD1Database(env.DB)
  if (!db) {
    return missingDbBinding()
  }

  const jsonResult = await readJsonBody(request)
  if (!jsonResult.ok) {
    return jsonResult.response
  }

  try {
    await route.save(db, jsonResult.body)
    return success(route.ok)
  }
  catch (error) {
    return failureFrom(error, route.fail)
  }
}

async function handleRybbitProxy<TOk extends { ok: true }>(
  apiKey: string | undefined,
  load: (key: string) => Promise<TOk | { ok: false, message: string }>,
  format: (result: TOk) => unknown,
) {
  if (!apiKey) {
    return failure('RYBBIT_API_KEY is not configured on the worker.', 503)
  }
  const result = await load(apiKey)
  return result.ok
    ? json(format(result), 200, ANALYTICS_CACHE_CONTROL)
    : failure(result.message, 502)
}

export async function handleAdminApiRequest(
  request: Request,
  env: Env,
  requestUrl = new URL(request.url),
) {
  const { pathname } = requestUrl

  if (request.method === 'GET' && pathname === '/api/admin/health') {
    return json({
      status: 'ok',
      message: 'Admin worker D1/R2 runtime is responding.',
    })
  }

  if (request.method === 'GET' && pathname === '/api/admin/interest') {
    return handleRybbitProxy(env.RYBBIT_API_KEY, loadInterestCounts, result => ({
      since: INTEREST_SINCE,
      counts: result.counts,
    }))
  }

  if (request.method === 'GET' && pathname === '/api/admin/link-clicks') {
    return handleRybbitProxy(env.RYBBIT_API_KEY, loadLinkClicks, result => ({
      since: result.since,
      until: result.until,
      clicks: result.clicks,
    }))
  }

  if (request.method === 'POST' && pathname === '/api/admin/rebuild') {
    if (!env.GITHUB_DISPATCH_TOKEN) {
      return failure('GITHUB_DISPATCH_TOKEN is not configured on the worker.', 503)
    }

    const dispatchedAt = new Date().toISOString()
    try {
      const response = await fetch(
        'https://api.github.com/repos/aozaki-kuro/commission-index/dispatches',
        {
          method: 'POST',
          headers: {
            'Accept': 'application/vnd.github+json',
            'Authorization': `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
            'Content-Type': 'application/json',
            'User-Agent': 'commission-index-admin-worker',
          },
          body: JSON.stringify({
            event_type: 'admin-data-changed',
            client_payload: {
              fact_source_version: dispatchedAt,
            },
          }),
          signal: AbortSignal.timeout(REBUILD_DISPATCH_TIMEOUT_MS),
        },
      )

      if (response.status === 204) {
        return json({ status: 'success', message: 'Web rebuild dispatched to GitHub Actions.', dispatchedAt })
      }

      const text = await response.text().catch(() => '')
      return failure(`GitHub API returned ${response.status}${text
        ? `: ${text}`
        : ''}`, 502)
    }
    catch (error) {
      return failureFrom(error, 'Failed to dispatch rebuild.', 502)
    }
  }

  if (request.method === 'POST' && pathname === '/api/admin/aliases/suggest') {
    const jsonResult = await readJsonBody(request)
    if (!jsonResult.ok) {
      return jsonResult.response
    }

    const parsed = parseAliasSuggestionRequest(jsonResult.body)
    if (!parsed.ok) {
      return failure(parsed.message)
    }

    const db = resolveD1Database(env.DB)
    if (!db) {
      return missingDbBinding()
    }

    try {
      const result = await suggestAliases(db, env, {
        kind: parsed.kind,
        items: parsed.items,
      })
      return result.ok
        ? json(result.data)
        : failure(result.message, 502)
    }
    catch (error) {
      return failureFrom(error, 'Failed to generate alias suggestions.', 500)
    }
  }

  const nativeReadResponse = await handleAdminReadRequest(request, env, requestUrl)
  if (nativeReadResponse) {
    return nativeReadResponse
  }

  const nativeCrudResponse = await handleCrudRequest(request, env, pathname)
  if (nativeCrudResponse) {
    return nativeCrudResponse
  }

  const batchWriteResponse = await handleBatchWriteRequest(request, env, pathname)
  if (batchWriteResponse) {
    return batchWriteResponse
  }

  return notFound()
}
