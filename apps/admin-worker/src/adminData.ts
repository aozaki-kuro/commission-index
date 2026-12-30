import type {
  AdminAliasesData,
  AdminBootstrapData,
  CharacterAliasRow,
  CharacterRow,
  CharacterStatus,
  CommissionRow,
  CreatorAliasRow,
  HomeSuggestionAdminData,
  KeywordAliasRow,
} from '@commission-index/domain'
import type { D1DatabaseLike, ResolvedHomeOpeningPlateAdminData } from './adminPersistence'
import {
  buildCommissionSearchMetadata,
  buildPopularKeywordPoolFromSuggestTexts,
  dedupeKeywords,
  MAX_FEATURED_KEYWORDS,
  MAX_OPENING_PLATE_POOL_SIZE,
  mergeCharacterAliasRows,
  mergeCreatorAliasRows,
  mergeKeywordAliasRows,
  normalizeCharacterAliasKey,
  normalizeCharacterAliasName,
  normalizeCreatorName,
  normalizeKeywordAliasKey,
  parseCommissionLinksJson,
  splitKeywordTerms,
} from '@commission-index/domain'
import { ensureHomeOpeningPlateTable, queryBatch, queryRows, resolveD1Database } from './adminPersistence'
import { getSourceImageMimeType } from './adminSourceImages'

interface ApiState {
  status: 'success' | 'error'
  message: string
}

interface CharacterCountRow {
  id: number
  name: string
  status: CharacterStatus
  sortOrder: number
  commissionCount: number
}

interface BootstrapCommissionRow {
  id: number
  publicId: string
  characterId: number
  characterName: string
  commissionDate: string | null
  creatorName: string | null
  workGroupId: string | null
  partNumber: number | null
  fileName: string
  links: string
  design?: string | null
  description?: string | null
  keyword?: string | null
  hidden: number
  sourceImageHash: string | null
}

interface SourceImageLookupRow {
  objectKey: string | null
  sha256: string | null
}

interface AliasJsonRow {
  aliasesJson: string
}

interface CreatorAliasJsonRow extends AliasJsonRow {
  creatorName: string
}

interface CharacterAliasJsonRow extends AliasJsonRow {
  characterName: string
}

interface KeywordAliasJsonRow extends AliasJsonRow {
  baseKeyword: string
}

interface SuggestionCommissionRow {
  characterName: string
  commissionDate: string | null
  creatorName: string | null
  fileName: string
  design?: string | null
  description?: string | null
  keyword?: string | null
}

interface FeaturedKeywordRow {
  keyword: string
}

interface HomeOpeningPlateRow {
  commissionId: number
  updatedAt: string
}

interface R2HttpMetadataLike {
  contentType?: string | null
}

interface R2ObjectBodyLike {
  arrayBuffer?: () => Promise<ArrayBuffer>
  // Streaming and revalidation metadata mirror the Cloudflare R2ObjectBody surface;
  // optional here so existing metadata-only test fakes and conditional R2Object hits stay valid.
  body?: ReadableStream | null
  size?: number
  httpEtag?: string
  httpMetadata?: R2HttpMetadataLike
}

interface R2BucketLike {
  get: (key: string, options?: { onlyIf?: Headers }) => Promise<R2ObjectBodyLike | null>
}

const CHARACTER_COMMISSIONS_ID_PATTERN = /^\/api\/admin\/characters\/(\d+)\/commissions$/
const COMMISSION_SOURCE_IMAGE_ID_PATTERN = /^\/api\/admin\/commissions\/(\d+)\/source-image$/
const MAX_POPULAR_KEYWORDS = 240
const HOME_OPENING_PLATE_POOL_QUERY = `
  SELECT
    home_opening_plate_pool.commission_id as commissionId,
    home_opening_plate_pool.updated_at as updatedAt
  FROM home_opening_plate_pool
  JOIN commissions ON commissions.id = home_opening_plate_pool.commission_id
  LEFT JOIN source_images si_id ON si_id.commission_id = commissions.id
  LEFT JOIN source_images si_fn ON si_id.commission_id IS NULL AND si_fn.commission_id IS NULL AND si_fn.commission_file_name = commissions.file_name
  WHERE commissions.hidden = 0
    AND COALESCE(si_id.object_key, si_fn.object_key) IS NOT NULL
  ORDER BY home_opening_plate_pool.sort_order ASC
  LIMIT ${MAX_OPENING_PLATE_POOL_SIZE}
`

export function json(payload: unknown, status = 200, cacheControl = 'no-store') {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
    },
  })
}

export function failure(message: string, status = 400) {
  return json({
    status: 'error',
    message,
  } satisfies ApiState, status)
}

export function failureFrom(error: unknown, fallback: string, status = 400) {
  return failure(error instanceof Error
    ? error.message
    : fallback, status)
}

export function success(message: string) {
  return json({ status: 'success', message } satisfies ApiState)
}

export function missingDbBinding() {
  return failure('Admin worker DB binding is required for this route.', 503)
}

function missingImagesBinding() {
  return failure('Admin worker IMAGES binding is required for this route.', 503)
}

function notFound() {
  return new Response('Not Found', {
    status: 404,
    headers: {
      'Cache-Control': 'no-store',
    },
  })
}

export function parsePositiveId(rawValue: string) {
  const id = Number(rawValue)
  return Number.isSafeInteger(id) && id > 0
    ? id
    : null
}

function resolveImagesBucket(value: unknown): R2BucketLike | null {
  if (!value || typeof value !== 'object') {
    return null
  }

  const candidate = value as { get?: unknown }
  if (typeof candidate.get !== 'function') {
    return null
  }

  return value as R2BucketLike
}

function buildCreatorAliasesAdminDataFromCounts(
  creatorCounts: Map<string, number>,
  aliasRows: CreatorAliasJsonRow[],
): CreatorAliasRow[] {
  const aliasMap = mergeCreatorAliasRows(
    aliasRows.map(row => ({ creatorName: row.creatorName, aliases: row.aliasesJson })),
  )
  const allCreatorNames = new Set<string>([
    ...creatorCounts.keys(),
    ...aliasMap.keys(),
  ])

  return Array.from(allCreatorNames, creatorName => ({
    creatorName,
    aliases: aliasMap.get(creatorName) ?? [],
    commissionCount: creatorCounts.get(creatorName) ?? 0,
  }))
    .sort((left, right) => left.creatorName.localeCompare(right.creatorName, 'ja'))
}

function normalizeAliasPriorityKey(value: string) {
  return normalizeCharacterAliasKey(value) ?? value.trim().toLowerCase()
}

function mapCommissionRow(row: BootstrapCommissionRow) {
  return {
    id: Number(row.id),
    publicId: row.publicId,
    characterId: Number(row.characterId),
    characterName: row.characterName,
    commissionDate: row.commissionDate ?? null,
    creatorName: row.creatorName ?? null,
    workGroupId: row.workGroupId ?? null,
    partNumber: row.partNumber == null
      ? null
      : Number(row.partNumber),
    fileName: row.fileName,
    links: row.links ?? '',
    design: row.design ?? null,
    description: row.description ?? null,
    keyword: row.keyword ?? null,
    hidden: Boolean(row.hidden),
    sourceImageHash: row.sourceImageHash ?? null,
  }
}

function mapHomeOpeningPlateRows(rows: HomeOpeningPlateRow[]): ResolvedHomeOpeningPlateAdminData {
  const commissionIds: number[] = []
  let updatedAt: string | null = null

  for (const row of rows) {
    const id = Number(row.commissionId)
    if (!Number.isSafeInteger(id) || id <= 0 || commissionIds.includes(id)) {
      continue
    }
    commissionIds.push(id)
    const rowUpdatedAt = String(row.updatedAt)
    if (updatedAt === null || rowUpdatedAt > updatedAt) {
      updatedAt = rowUpdatedAt
    }
    if (commissionIds.length >= MAX_OPENING_PLATE_POOL_SIZE) {
      break
    }
  }

  return {
    commissionId: commissionIds[0] ?? null,
    commissionIds,
    updatedAt: commissionIds.length > 0
      ? updatedAt
      : null,
  }
}

function isMissingHomeOpeningPlateTableError(error: unknown) {
  const causeMessage = error instanceof Error && error.cause instanceof Error
    ? error.cause.message
    : ''
  const text = error instanceof Error
    ? `${error.message} ${causeMessage}`
    : String(error)
  return /no such table:\s*home_opening_plate(?:_pool)?\b/i.test(text)
}

async function withHomeOpeningPlateTable<T>(
  db: D1DatabaseLike,
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation()
  }
  catch (error) {
    if (!isMissingHomeOpeningPlateTableError(error)) {
      throw error
    }
    await ensureHomeOpeningPlateTable(db)
    return operation()
  }
}

async function loadAdminBootstrapData(db: D1DatabaseLike): Promise<AdminBootstrapData> {
  const [characterRows, rawRows, creatorAliasRows, openingPlateRows] = await withHomeOpeningPlateTable(db, () => queryBatch(db, [
    {
      query: `
        SELECT
          id,
          name,
          status,
          sort_order as sortOrder
        FROM characters
        ORDER BY sort_order ASC, id ASC
      `,
    },
    {
      query: `
        SELECT
          commissions.id as id,
          commissions.public_id as publicId,
          commissions.character_id as characterId,
          characters.name as characterName,
          commissions.commission_date as commissionDate,
          commissions.creator_name as creatorName,
          commissions.work_group_id as workGroupId,
          commissions.part_number as partNumber,
          commissions.file_name as fileName,
          commissions.links as links,
          commissions.design as design,
          commissions.description as description,
          commissions.keyword as keyword,
          commissions.hidden as hidden,
          COALESCE(si_id.sha256, si_fn.sha256) as sourceImageHash
        FROM commissions
        JOIN characters ON characters.id = commissions.character_id
        LEFT JOIN source_images si_id ON si_id.commission_id = commissions.id
        LEFT JOIN source_images si_fn ON si_id.commission_id IS NULL AND si_fn.commission_id IS NULL AND si_fn.commission_file_name = commissions.file_name
        ORDER BY characters.sort_order ASC, characters.id ASC, commissions.commission_date DESC, commissions.id DESC
      `,
    },
    {
      query: `
        SELECT
          creator_name as creatorName,
          aliases as aliasesJson
        FROM creator_aliases
        ORDER BY creator_name ASC
      `,
    },
    {
      query: HOME_OPENING_PLATE_POOL_QUERY,
    },
  ])) as [
    Array<Omit<CharacterCountRow, 'commissionCount'>>,
    BootstrapCommissionRow[],
    CreatorAliasJsonRow[],
    HomeOpeningPlateRow[],
  ]

  const characterCommissionCounts = new Map<number, number>()
  const creatorCounts = new Map<string, number>()

  for (const row of rawRows) {
    const characterId = Number(row.characterId)
    characterCommissionCounts.set(characterId, (characterCommissionCounts.get(characterId) ?? 0) + 1)

    if (row.creatorName) {
      const creatorName = normalizeCreatorName(row.creatorName)
      if (creatorName) {
        creatorCounts.set(creatorName, (creatorCounts.get(creatorName) ?? 0) + 1)
      }
    }
  }

  const characters: CharacterRow[] = characterRows.map((row) => {
    const id = Number(row.id)
    return {
      id,
      name: row.name,
      status: row.status,
      sortOrder: Number(row.sortOrder),
      commissionCount: characterCommissionCounts.get(id) ?? 0,
    }
  })

  return {
    characters,
    creatorAliases: buildCreatorAliasesAdminDataFromCounts(creatorCounts, creatorAliasRows),
    commissionSearchRows: rawRows.map(mapCommissionRow),
    homeOpeningPlate: mapHomeOpeningPlateRows(openingPlateRows),
  }
}

async function loadHomeOpeningPlateAdminData(db: D1DatabaseLike): Promise<ResolvedHomeOpeningPlateAdminData> {
  const rows = await withHomeOpeningPlateTable(db, () => queryRows<HomeOpeningPlateRow>(db, HOME_OPENING_PLATE_POOL_QUERY))
  return mapHomeOpeningPlateRows(rows)
}

async function loadAdminAliasesData(db: D1DatabaseLike): Promise<AdminAliasesData> {
  const [characterRows, commissionRows, characterAliasRows, creatorAliasRows, keywordAliasRows] = await queryBatch(db, [
    {
      query: `
        SELECT
          id,
          name
        FROM characters
        ORDER BY sort_order ASC, id ASC
      `,
    },
    {
      query: `
        SELECT
          character_id as characterId,
          creator_name as creatorName,
          keyword
        FROM commissions
      `,
    },
    {
      query: `
        SELECT
          character_name as characterName,
          aliases as aliasesJson
        FROM character_aliases
        ORDER BY character_name ASC
      `,
    },
    {
      query: `
        SELECT
          creator_name as creatorName,
          aliases as aliasesJson
        FROM creator_aliases
        ORDER BY creator_name ASC
      `,
    },
    {
      query: `
        SELECT
          base_keyword as baseKeyword,
          aliases as aliasesJson
        FROM keyword_aliases
        ORDER BY base_keyword ASC
      `,
    },
  ]) as [
    Array<{ id: number, name: string }>,
    Array<{ characterId: number, creatorName: string | null, keyword?: string | null }>,
    CharacterAliasJsonRow[],
    CreatorAliasJsonRow[],
    KeywordAliasJsonRow[],
  ]

  const characterCountsById = new Map<number, number>()
  const creatorCounts = new Map<string, number>()
  const keywordCounts = new Map<string, { baseKeyword: string, commissionCount: number }>()

  for (const row of commissionRows) {
    const characterId = Number(row.characterId)
    characterCountsById.set(characterId, (characterCountsById.get(characterId) ?? 0) + 1)

    if (row.creatorName) {
      const creatorName = normalizeCreatorName(row.creatorName)
      if (creatorName) {
        creatorCounts.set(creatorName, (creatorCounts.get(creatorName) ?? 0) + 1)
      }
    }

    const uniqueTerms = new Set(splitKeywordTerms(row.keyword))
    uniqueTerms.forEach((term) => {
      const key = normalizeKeywordAliasKey(term)
      if (!key) {
        return
      }

      const previous = keywordCounts.get(key)
      keywordCounts.set(key, {
        baseKeyword: previous?.baseKeyword ?? term,
        commissionCount: (previous?.commissionCount ?? 0) + 1,
      })
    })
  }

  const characterCounts = new Map<string, { characterName: string, commissionCount: number }>()
  for (const row of characterRows) {
    const characterName = normalizeCharacterAliasName(row.name)
    if (!characterName) {
      continue
    }

    const key = normalizeCharacterAliasKey(characterName)
    if (!key) {
      continue
    }

    const previous = characterCounts.get(key)
    characterCounts.set(key, {
      characterName: previous?.characterName ?? characterName,
      commissionCount: (previous?.commissionCount ?? 0) + (characterCountsById.get(Number(row.id)) ?? 0),
    })
  }

  const characterAliasMap = mergeCharacterAliasRows(
    characterAliasRows.map(row => ({ characterName: row.characterName, aliases: row.aliasesJson })),
  )
  const characterAliases: CharacterAliasRow[] = Array.from(
    new Set<string>([
      ...characterCounts.keys(),
      ...characterAliasMap.keys(),
    ]),
    key => ({
      characterName: characterAliasMap.get(key)?.characterName ?? characterCounts.get(key)?.characterName ?? '',
      aliases: characterAliasMap.get(key)?.aliases ?? [],
      commissionCount: characterCounts.get(key)?.commissionCount ?? 0,
    }),
  )
    .filter(row => Boolean(row.characterName))
    .sort((left, right) => left.characterName.localeCompare(right.characterName, 'ja'))

  const creatorAliases = buildCreatorAliasesAdminDataFromCounts(creatorCounts, creatorAliasRows)

  const keywordAliasMap = mergeKeywordAliasRows(
    keywordAliasRows.map(row => ({ baseKeyword: row.baseKeyword, aliases: row.aliasesJson })),
  )
  const keywordAliases: KeywordAliasRow[] = Array.from(
    new Set<string>([
      ...keywordCounts.keys(),
      ...keywordAliasMap.keys(),
    ]),
    keywordKey => ({
      baseKeyword: keywordAliasMap.get(keywordKey)?.baseKeyword ?? keywordCounts.get(keywordKey)?.baseKeyword ?? '',
      aliases: keywordAliasMap.get(keywordKey)?.aliases ?? [],
      commissionCount: keywordCounts.get(keywordKey)?.commissionCount ?? 0,
    }),
  )
    .filter(row => Boolean(row.baseKeyword))
    .sort((left, right) => left.baseKeyword.localeCompare(right.baseKeyword, 'ja'))

  const usedKeys = new Set(
    characterAliases
      .map(row => normalizeAliasPriorityKey(row.characterName))
      .filter((key): key is string => Boolean(key)),
  )

  const filteredCreatorAliases = creatorAliases.filter((row) => {
    const key = normalizeAliasPriorityKey(row.creatorName)
    if (!key || usedKeys.has(key)) {
      return false
    }

    usedKeys.add(key)
    return true
  })

  const filteredKeywordAliases = keywordAliases.filter((row) => {
    const key = normalizeAliasPriorityKey(row.baseKeyword)
    if (!key || usedKeys.has(key)) {
      return false
    }

    usedKeys.add(key)
    return true
  })

  return {
    characterAliases,
    creatorAliases: filteredCreatorAliases,
    keywordAliases: filteredKeywordAliases,
  }
}

async function loadHomeSuggestionAdminData(db: D1DatabaseLike): Promise<HomeSuggestionAdminData> {
  const [featuredRows, commissionRows, creatorAliasRows, characterAliasRows, keywordAliasRows] = await queryBatch(db, [
    {
      query: `
        SELECT keyword
        FROM home_featured_search_keywords
        ORDER BY sort_order ASC
        LIMIT ?
      `,
      values: [MAX_FEATURED_KEYWORDS],
    },
    {
      query: `
        SELECT
          characters.name as characterName,
          commissions.commission_date as commissionDate,
          commissions.creator_name as creatorName,
          commissions.file_name as fileName,
          commissions.design as design,
          commissions.description as description,
          commissions.keyword as keyword
        FROM commissions
        JOIN characters ON characters.id = commissions.character_id
        WHERE commissions.hidden = 0
      `,
    },
    {
      query: `
        SELECT
          creator_name as creatorName,
          aliases as aliasesJson
        FROM creator_aliases
      `,
    },
    {
      query: `
        SELECT
          character_name as characterName,
          aliases as aliasesJson
        FROM character_aliases
        ORDER BY character_name ASC
      `,
    },
    {
      query: `
        SELECT
          base_keyword as baseKeyword,
          aliases as aliasesJson
        FROM keyword_aliases
        ORDER BY base_keyword ASC
      `,
    },
  ]) as [
    FeaturedKeywordRow[],
    SuggestionCommissionRow[],
    CreatorAliasJsonRow[],
    CharacterAliasJsonRow[],
    KeywordAliasJsonRow[],
  ]

  const featuredKeywords = dedupeKeywords(
    featuredRows.map(row => row.keyword),
    MAX_FEATURED_KEYWORDS,
  )

  const creatorAliasesMap = mergeCreatorAliasRows(
    creatorAliasRows.map(row => ({ creatorName: row.creatorName, aliases: row.aliasesJson })),
  )
  const characterAliasesMap = new Map(
    Array.from(
      mergeCharacterAliasRows(characterAliasRows.map(row => ({ characterName: row.characterName, aliases: row.aliasesJson }))).entries(),
      ([key, row]) => [key, row.aliases],
    ),
  )
  const keywordAliasesMap = new Map(
    Array.from(
      mergeKeywordAliasRows(keywordAliasRows.map(row => ({ baseKeyword: row.baseKeyword, aliases: row.aliasesJson }))).entries(),
      ([key, row]) => [key, row.aliases],
    ),
  )

  const suggestTexts = commissionRows.map(row => (
    buildCommissionSearchMetadata({
      characterName: row.characterName,
      commissionDate: row.commissionDate,
      creatorName: row.creatorName,
      fileName: row.fileName,
      design: row.design ?? null,
      description: row.description ?? null,
      keyword: row.keyword ?? null,
      characterAliasesMap,
      creatorAliasesMap,
      keywordAliasesMap,
      creatorSuggestionMode: 'normalized',
      creatorSearchTextMode: 'normalized',
    }).searchSuggestionText
  ))

  return {
    featuredKeywords,
    keywordOptions: buildPopularKeywordPoolFromSuggestTexts(suggestTexts, MAX_POPULAR_KEYWORDS),
  }
}

async function loadCharacterCommissions(
  db: D1DatabaseLike,
  characterId: number,
): Promise<CommissionRow[]> {
  const rows = await queryRows<BootstrapCommissionRow>(
    db,
    `
      SELECT
        commissions.id as id,
        commissions.public_id as publicId,
        commissions.character_id as characterId,
        characters.name as characterName,
        commissions.commission_date as commissionDate,
        commissions.creator_name as creatorName,
        commissions.work_group_id as workGroupId,
        commissions.part_number as partNumber,
        commissions.file_name as fileName,
        commissions.links as links,
        commissions.design as design,
        commissions.description as description,
        commissions.keyword as keyword,
        commissions.hidden as hidden,
        COALESCE(si_id.sha256, si_fn.sha256) as sourceImageHash
      FROM commissions
      JOIN characters ON characters.id = commissions.character_id
      LEFT JOIN source_images si_id ON si_id.commission_id = commissions.id
      LEFT JOIN source_images si_fn ON si_id.commission_id IS NULL AND si_fn.commission_id IS NULL AND si_fn.commission_file_name = commissions.file_name
      WHERE commissions.character_id = ?
      ORDER BY commissions.commission_date DESC, commissions.id DESC
    `,
    [characterId],
  )

  return rows.map(row => ({
    ...mapCommissionRow(row),
    links: parseCommissionLinksJson(row.links),
  }))
}

async function loadCommissionSourceImageResponse(
  bucket: R2BucketLike,
  db: D1DatabaseLike | null,
  commissionId: number,
  requestUrl: URL,
  requestHeaders: Headers,
) {
  if (!db) {
    return missingDbBinding()
  }
  // Resolve the object key and sha256 from the same winning source_images row (id-first precedence).
  const [sourceRow] = await queryRows<SourceImageLookupRow>(
    db,
    `
      SELECT
        COALESCE(si_id.object_key, si_fn.object_key) AS objectKey,
        COALESCE(si_id.sha256, si_fn.sha256) AS sha256
      FROM commissions c
      LEFT JOIN source_images si_id ON si_id.commission_id = c.id
      LEFT JOIN source_images si_fn ON si_id.commission_id IS NULL AND si_fn.commission_id IS NULL AND si_fn.commission_file_name = c.file_name
      WHERE c.id = ?
      LIMIT 1
    `,
    [commissionId],
  )
  // 对象身份只来自 D1 的 object_key：没有 source_images 行的作品视为无图，
  // 不再按 `<file_name>.<ext>` 探测桶根目录的旧 key。
  const key = sourceRow?.objectKey
  if (!key) {
    return notFound()
  }

  const ifNoneMatch = requestHeaders.get('If-None-Match')
  const object = ifNoneMatch
    ? await bucket.get(key, { onlyIf: requestHeaders })
    : await bucket.get(key)
  if (!object) {
    return notFound()
  }

  const contentType = getSourceImageMimeType(key, object)
  if (!contentType) {
    await object.body?.cancel()
    return failure('Stored source image is not a JPEG or PNG.', 500)
  }

  const requestedVersion = requestUrl.searchParams.get('v')?.trim() ?? ''
  const isImmutableVersion = Boolean(requestedVersion && sourceRow?.sha256 && requestedVersion === sourceRow.sha256)
  const headers = new Headers({
    'Content-Type': contentType,
    // Hash-verified `?v=<sha256>` requests are immutable for that image version; unversioned or mismatched
    // queries must revalidate so a replaced image is never stale.
    'Cache-Control': isImmutableVersion
      ? 'private, max-age=31536000, immutable'
      : 'private, no-cache',
  })
  if (object.httpEtag) {
    headers.set('ETag', object.httpEtag)
  }
  const isConditionalNotModified = Boolean(
    (object.httpEtag && matchesIfNoneMatch(ifNoneMatch, object.httpEtag))
    || (ifNoneMatch && object.body === undefined && typeof object.arrayBuffer !== 'function'),
  )
  if (isConditionalNotModified) {
    // Release any fetched body; the client reuses its cached copy.
    await object.body?.cancel()
    return new Response(null, { status: 304, headers })
  }
  if (object.size !== undefined) {
    headers.set('Content-Length', String(object.size))
  }
  const body = object.body ?? (object.arrayBuffer
    ? await object.arrayBuffer()
    : null)
  return new Response(body, { status: 200, headers })
}

function stripWeakEtagPrefix(value: string) {
  const trimmed = value.trim()
  return trimmed.startsWith('W/') || trimmed.startsWith('w/')
    ? trimmed.slice(2).trimStart()
    : trimmed
}

function matchesIfNoneMatch(headerValue: string | null, etag: string) {
  if (!headerValue) {
    return false
  }
  const normalizedEtag = stripWeakEtagPrefix(etag)
  return headerValue
    .split(',')
    .some((value) => {
      const trimmed = value.trim()
      return trimmed === '*' || trimmed === etag || stripWeakEtagPrefix(trimmed) === normalizedEtag
    })
}

interface AdminReadEnv {
  DB?: unknown
  IMAGES?: unknown
}

export async function handleAdminReadRequest(
  request: Request,
  env: AdminReadEnv,
  requestUrl = new URL(request.url),
) {
  if (request.method !== 'GET') {
    return null
  }

  const { pathname } = requestUrl
  const db = resolveD1Database(env.DB)

  const commissionImageMatch = pathname.match(COMMISSION_SOURCE_IMAGE_ID_PATTERN)
  if (commissionImageMatch) {
    const bucket = resolveImagesBucket(env.IMAGES)
    if (!bucket) {
      return missingImagesBinding()
    }
    const commissionId = parsePositiveId(commissionImageMatch[1]!)
    if (!commissionId) {
      return failure('Invalid commission identifier.')
    }
    try {
      return await loadCommissionSourceImageResponse(bucket, db, commissionId, requestUrl, request.headers)
    }
    catch (error) {
      return failureFrom(error, 'Failed to load source image.', 500)
    }
  }

  if (pathname === '/api/admin/bootstrap') {
    if (!db) {
      return missingDbBinding()
    }

    try {
      return json(await loadAdminBootstrapData(db))
    }
    catch (error) {
      return failureFrom(error, 'Failed to load admin bootstrap data.', 500)
    }
  }

  if (pathname === '/api/admin/aliases/bootstrap') {
    if (!db) {
      return missingDbBinding()
    }

    try {
      return json(await loadAdminAliasesData(db))
    }
    catch (error) {
      return failureFrom(error, 'Failed to load admin aliases data.', 500)
    }
  }

  if (pathname === '/api/admin/suggestion') {
    if (!db) {
      return missingDbBinding()
    }

    try {
      return json(await loadHomeSuggestionAdminData(db))
    }
    catch (error) {
      return failureFrom(error, 'Failed to load suggestion data.', 500)
    }
  }

  if (pathname === '/api/admin/home-opening-plate') {
    if (!db) {
      return missingDbBinding()
    }

    try {
      return json(await loadHomeOpeningPlateAdminData(db))
    }
    catch (error) {
      return failureFrom(error, 'Failed to load home opening plate.', 500)
    }
  }

  const characterCommissionsMatch = pathname.match(CHARACTER_COMMISSIONS_ID_PATTERN)
  if (characterCommissionsMatch) {
    if (!db) {
      return missingDbBinding()
    }

    const characterId = parsePositiveId(characterCommissionsMatch[1]!)
    if (!characterId) {
      return failure('Invalid character identifier.')
    }

    try {
      return json({
        commissions: await loadCharacterCommissions(db, characterId),
      })
    }
    catch (error) {
      return failureFrom(error, 'Failed to load commissions.', 500)
    }
  }

  return null
}
