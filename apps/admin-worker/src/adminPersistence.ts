import type { CharacterStatus, HomeOpeningPlateAdminData } from '@commission-index/domain'
import {
  dedupeKeywords,
  MAX_FEATURED_KEYWORDS,
  MAX_OPENING_PLATE_POOL_SIZE,
  normalizeAliases,
  normalizeCharacterLocalizedName,
  normalizeCharacterSearchAliases,
  normalizeCreatorName,
  normalizeKeywordAliases,
  normalizeKeywordAliasKey,
  normalizeKeywordBaseTerm,
  parseCharacterAliasesJson,
  splitKeywordTerms,
} from '@commission-index/domain'
import { validateCommissionDate, validateCommissionWorkGroup } from './commissionValidation'

interface D1ResultLike {
  success?: boolean
}

interface D1BatchResultLike<TRow = Record<string, unknown>> extends D1ResultLike {
  results?: TRow[]
}

interface D1ResultSetLike<TRow = Record<string, unknown>> {
  results?: TRow[]
}

interface D1BoundStatementLike {
  all: <TRow = Record<string, unknown>>() => Promise<D1ResultSetLike<TRow>>
  run: () => Promise<D1ResultLike>
}

export interface D1PreparedStatementLike extends D1BoundStatementLike {
  bind: (...values: unknown[]) => D1PreparedStatementLike
}

export interface D1DatabaseLike {
  batch?: (statements: D1PreparedStatementLike[]) => Promise<D1BatchResultLike[]>
  prepare: (query: string) => D1PreparedStatementLike
}

interface CharacterIdRow {
  id: number
  name: string
}

interface CharacterNamePersistenceRow {
  id: number
  name: string
  status: CharacterStatus
  nameJa: string | null
  nameZhTw: string | null
  searchAliasesJson: string | null
}

export interface CreateCharacterInput {
  name: string
  status?: CharacterStatus
  nameJa?: string | null
  nameZhTw?: string | null
  searchAliases?: readonly string[] | string
}

export interface UpdateCharacterInput {
  id: number
  name?: string
  status?: CharacterStatus
  nameJa?: string | null
  nameZhTw?: string | null
  searchAliases?: readonly string[] | string
}

export interface CharacterNamesBatchRowInput {
  id: number
  nameJa?: string | null
  nameZhTw?: string | null
  searchAliases?: readonly string[] | string
}

interface SourceImageObjectKeyRow {
  objectKey: string
}

interface NormalizedCommissionMutation {
  characterId: number
  commissionDate: string
  creatorName: string | null
  workGroupId: string | null
  partNumber: number | null
  description: string | null
  design: string | null
  fileName?: string
  hidden: number
  keyword: string | null
  links: string
}

interface CharacterOrderPayload {
  active: number[]
  archived: number[]
}

interface SourceImageMetadataInput {
  byteSize: number
  commissionFileName: string
  mimeType: string
  objectKey: string
  sha256: string
}

const CREATE_CREATOR_ALIASES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS creator_aliases (
    creator_name TEXT PRIMARY KEY,
    aliases TEXT NOT NULL
  )
`

const CREATE_KEYWORD_ALIASES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS keyword_aliases (
    base_keyword TEXT PRIMARY KEY,
    aliases TEXT NOT NULL
  )
`

const CREATE_HOME_FEATURED_SEARCH_KEYWORDS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS home_featured_search_keywords (
    keyword TEXT PRIMARY KEY,
    sort_order INTEGER NOT NULL
  )
`

// Must stay identical to migrations/0006_home_opening_plate.sql (column order and constraints included).
const CREATE_HOME_OPENING_PLATE_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS home_opening_plate (
    singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
    commission_id INTEGER NOT NULL REFERENCES commissions(id) ON DELETE CASCADE,
    updated_at TEXT NOT NULL
  )
`

// Must stay identical to migrations/0007_home_opening_plate_pool.sql (column order and constraints included).
const CREATE_HOME_OPENING_PLATE_POOL_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS home_opening_plate_pool (
    sort_order INTEGER PRIMARY KEY CHECK (sort_order >= 0 AND sort_order < 5),
    commission_id INTEGER NOT NULL UNIQUE REFERENCES commissions(id) ON DELETE CASCADE,
    updated_at TEXT NOT NULL
  )
`

const SEED_HOME_OPENING_PLATE_POOL_SQL = `
  INSERT OR IGNORE INTO home_opening_plate_pool (sort_order, commission_id, updated_at)
  SELECT 0, commission_id, updated_at
  FROM home_opening_plate
  WHERE singleton_id = 1
    AND NOT EXISTS (SELECT 1 FROM home_opening_plate_pool)
`

const MIRROR_LEGACY_HOME_OPENING_PLATE_OPERATIONS: ReadonlyArray<{ query: string, values?: unknown[] }> = [
  {
    query: 'DELETE FROM home_opening_plate WHERE singleton_id = 1',
  },
  {
    query: `
      INSERT INTO home_opening_plate (singleton_id, commission_id, updated_at)
      SELECT 1, p.commission_id, p.updated_at
      FROM home_opening_plate_pool p
      JOIN commissions c ON c.id = p.commission_id
      LEFT JOIN source_images si_id ON si_id.commission_id = c.id
      LEFT JOIN source_images si_fn ON si_id.commission_id IS NULL AND si_fn.commission_id IS NULL AND si_fn.commission_file_name = c.file_name
      WHERE c.hidden = 0
        AND COALESCE(si_id.object_key, si_fn.object_key) IS NOT NULL
      ORDER BY p.sort_order ASC
      LIMIT 1
    `,
  },
]

export type ResolvedHomeOpeningPlateAdminData = HomeOpeningPlateAdminData & {
  commissionIds: number[]
}

export const HOME_OPENING_PLATE_CONFLICT_MESSAGE = 'Opening plate pool was updated elsewhere. Loaded the latest pool.'

export class HomeOpeningPlateConflictError extends Error {
  readonly homeOpeningPlate: ResolvedHomeOpeningPlateAdminData

  constructor(homeOpeningPlate: ResolvedHomeOpeningPlateAdminData) {
    super(HOME_OPENING_PLATE_CONFLICT_MESSAGE)
    this.name = 'HomeOpeningPlateConflictError'
    this.homeOpeningPlate = homeOpeningPlate
  }
}

export const HOME_OPENING_PLATE_POOL_ELIGIBLE_ROWS_QUERY = `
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

export interface HomeOpeningPlatePoolRow {
  commissionId: number
  updatedAt: string
}

export function mapHomeOpeningPlateRows(rows: HomeOpeningPlatePoolRow[]): ResolvedHomeOpeningPlateAdminData {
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

// Aborts the batch with CHECK constraint failed before any write if the current ordered eligible pool
// no longer matches the caller's expectedCommissionIds (serialized as comma-separated IDs).
const ASSERT_EXPECTED_HOME_OPENING_PLATE_POOL_SQL = `
  INSERT INTO home_opening_plate_pool (sort_order, commission_id, updated_at)
  SELECT -1, 0, ''
  WHERE (
    SELECT COALESCE(
      (
        SELECT group_concat(commission_id, ',')
        FROM (
          SELECT home_opening_plate_pool.commission_id AS commission_id
          FROM home_opening_plate_pool
          JOIN commissions ON commissions.id = home_opening_plate_pool.commission_id
          LEFT JOIN source_images si_id ON si_id.commission_id = commissions.id
          LEFT JOIN source_images si_fn ON si_id.commission_id IS NULL AND si_fn.commission_id IS NULL AND si_fn.commission_file_name = commissions.file_name
          WHERE commissions.hidden = 0
            AND COALESCE(si_id.object_key, si_fn.object_key) IS NOT NULL
          ORDER BY home_opening_plate_pool.sort_order ASC
          LIMIT ${MAX_OPENING_PLATE_POOL_SIZE}
        )
      ),
      ''
    )
  ) != ?
`

// Must stay identical to the table and partial unique index that migrations 0002 + 0004 produce (column order included).
const CREATE_SOURCE_IMAGES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS source_images (
    commission_file_name TEXT PRIMARY KEY,
    object_key TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL,
    byte_size INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    commission_id INTEGER REFERENCES commissions(id) ON DELETE CASCADE
  )
`

const CREATE_SOURCE_IMAGES_COMMISSION_ID_INDEX_SQL = `
  CREATE UNIQUE INDEX IF NOT EXISTS idx_source_images_commission_id
    ON source_images(commission_id)
    WHERE commission_id IS NOT NULL
`

function normalizeCommissionKeyword(value?: string | null) {
  const keywords = splitKeywordTerms(value)
  if (keywords.length === 0) {
    return null
  }

  return normalizeKeywordAliases(keywords).join(', ')
}

function normalizeCommissionMutation(input: {
  characterId: number
  commissionDate: string
  creatorName?: string | null
  workGroupId?: string | null
  partNumber?: number | null
  fileName?: string
  links: string[]
  design?: string | null
  description?: string | null
  keyword?: string | null
  hidden?: boolean
}): NormalizedCommissionMutation {
  const commissionDate = input.commissionDate.trim()
  const dateError = validateCommissionDate(commissionDate)
  if (dateError) {
    throw new Error(dateError)
  }

  const rawWorkGroupId = input.workGroupId?.trim().toLowerCase() || null
  const partNumber = input.partNumber ?? null
  const workGroupError = validateCommissionWorkGroup(rawWorkGroupId, partNumber)
  if (workGroupError) {
    throw new Error(workGroupError)
  }
  const workGroupId = rawWorkGroupId === 'new'
    ? crypto.randomUUID().toLowerCase()
    : rawWorkGroupId

  return {
    characterId: input.characterId,
    commissionDate,
    creatorName: input.creatorName?.trim() || null,
    workGroupId,
    partNumber,
    fileName: input.fileName,
    links: JSON.stringify(input.links),
    design: input.design ?? null,
    description: input.description ?? null,
    keyword: normalizeCommissionKeyword(input.keyword),
    hidden: input.hidden ? 1 : 0,
  }
}

export function resolveD1Database(value: unknown): D1DatabaseLike | null {
  if (!value || typeof value !== 'object') {
    return null
  }

  const candidate = value as { prepare?: unknown }
  if (typeof candidate.prepare !== 'function') {
    return null
  }

  return value as D1DatabaseLike
}

async function runStatement(db: D1DatabaseLike, query: string, values: unknown[] = []) {
  const statement = db.prepare(query)
  const runnable = values.length > 0
    ? statement.bind(...values)
    : statement
  const result = await runnable.run()

  if (result.success === false) {
    throw new Error('D1 write operation failed.')
  }
}

async function runStatementsAtomically(
  db: D1DatabaseLike,
  operations: Array<{ query: string, values?: unknown[] }>,
): Promise<D1BatchResultLike[]> {
  if (operations.length === 0) {
    return []
  }
  const statements = operations.map(({ query, values = [] }) => {
    const statement = db.prepare(query)
    return values.length > 0
      ? statement.bind(...values)
      : statement
  })

  if (!db.batch) {
    throw new Error('D1 batch support is required for atomic write operations.')
  }

  const results = await db.batch(statements)
  if (results.some(result => result.success === false)) {
    throw new Error('D1 write operation failed.')
  }
  return results
}

export async function queryRows<TRow>(
  db: D1DatabaseLike,
  query: string,
  values: unknown[] = [],
): Promise<TRow[]> {
  const statement = values.length > 0
    ? db.prepare(query).bind(...values)
    : db.prepare(query)
  const result = await statement.all<TRow>()
  return Array.isArray(result.results)
    ? result.results
    : []
}

async function queryFirstRow<TRow>(
  db: D1DatabaseLike,
  query: string,
  values: unknown[] = [],
): Promise<TRow | null> {
  const rows = await queryRows<TRow>(db, query, values)
  return rows[0] ?? null
}

/** Execute multiple read queries in a single D1 `batch()` round trip when available. */
export async function queryBatch(
  db: D1DatabaseLike,
  operations: Array<{ query: string, values?: unknown[] }>,
): Promise<unknown[][]> {
  if (operations.length === 0) {
    return []
  }

  const statements = operations.map(({ query, values = [] }) => {
    const statement = db.prepare(query)
    return values.length > 0
      ? statement.bind(...values)
      : statement
  })

  if (db.batch) {
    const results = await db.batch(statements)
    if (results.some(result => result?.success === false)) {
      throw new Error('D1 read operation failed.')
    }
    return results.map(result => (
      Array.isArray(result?.results)
        ? result.results
        : []
    ))
  }

  return Promise.all(statements.map(async (statement) => {
    const result = await statement.all()
    return Array.isArray(result.results)
      ? result.results
      : []
  }))
}

const SOURCE_IMAGES_DDL: ReadonlyArray<{ query: string }> = [
  { query: CREATE_SOURCE_IMAGES_TABLE_SQL },
  { query: CREATE_SOURCE_IMAGES_COMMISSION_ID_INDEX_SQL },
]

const HOME_OPENING_PLATE_DDL: ReadonlyArray<{ query: string }> = [
  { query: CREATE_HOME_OPENING_PLATE_TABLE_SQL },
  { query: CREATE_HOME_OPENING_PLATE_POOL_TABLE_SQL },
  { query: SEED_HOME_OPENING_PLATE_POOL_SQL },
]

const CREATE_TABLE_NAME_PATTERN = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`[]?(\w+)["`\]]?/i
const MISSING_TABLE_NAME_PATTERN = /no such table:\s*(?:main\.)?["`[]?(\w+)["`\]]?/i

function extractCreatedTableNames(
  ddlStatements: ReadonlyArray<{ query: string, values?: unknown[] }>,
) {
  const tableNames = new Set<string>()
  for (const statement of ddlStatements) {
    const match = statement.query.match(CREATE_TABLE_NAME_PATTERN)
    if (match?.[1]) {
      tableNames.add(match[1].toLowerCase())
    }
  }
  return tableNames
}

function isMissingEnsuredTableError(
  error: unknown,
  ensuredTableNames: ReadonlySet<string>,
) {
  if (ensuredTableNames.size === 0) {
    return false
  }
  const match = getErrorText(error).match(MISSING_TABLE_NAME_PATTERN)
  return Boolean(match?.[1] && ensuredTableNames.has(match[1].toLowerCase()))
}

async function runDdlStatements(
  db: D1DatabaseLike,
  ddlStatements: ReadonlyArray<{ query: string, values?: unknown[] }>,
) {
  if (ddlStatements.length === 0) {
    return
  }
  if (ddlStatements.length === 1) {
    const first = ddlStatements[0]!
    await runStatement(db, first.query, first.values)
    return
  }
  if (db.batch) {
    await runStatementsAtomically(db, [...ddlStatements])
    return
  }
  for (const statement of ddlStatements) {
    await runStatement(db, statement.query, statement.values)
  }
}

async function withEnsuredTables<T>(
  db: D1DatabaseLike,
  ddlStatements: ReadonlyArray<{ query: string, values?: unknown[] }>,
  operation: () => Promise<T>,
): Promise<T> {
  if (ddlStatements.length === 0) {
    return operation()
  }
  try {
    return await operation()
  }
  catch (error) {
    if (!isMissingEnsuredTableError(error, extractCreatedTableNames(ddlStatements))) {
      throw error
    }
    await runDdlStatements(db, ddlStatements)
    return operation()
  }
}

export async function ensureHomeOpeningPlateTable(db: D1DatabaseLike) {
  await runDdlStatements(db, HOME_OPENING_PLATE_DDL)
}

export const CHARACTER_CONFLICT_MESSAGE = 'Character was updated elsewhere. Reload and try again.'
export const CHARACTER_NAMES_BATCH_CONFLICT_MESSAGE = 'One or more characters were modified or deleted elsewhere. Reload and try again.'

export class CharacterNotFoundError extends Error {
  constructor() {
    super('Character not found.')
    this.name = 'CharacterNotFoundError'
  }
}

export class CharacterConflictError extends Error {
  constructor(message = CHARACTER_CONFLICT_MESSAGE) {
    super(message)
    this.name = 'CharacterConflictError'
  }
}

const ASSERT_SINGLE_ROW_UPDATED_SQL = `SELECT CASE WHEN changes() != 1 THEN json('{') END`

function assertCharacterStatus(value: unknown): CharacterStatus {
  if (value === 'active' || value === 'archived') {
    return value
  }
  throw new Error('Character status must be "active" or "archived".')
}

export async function createCharacter(
  db: D1DatabaseLike,
  input: CreateCharacterInput,
) {
  const name = input.name.trim()
  if (!name) {
    throw new Error('Character name is required.')
  }

  const status = input.status === undefined
    ? 'active'
    : assertCharacterStatus(input.status)
  const nameJa = normalizeCharacterLocalizedName(input.nameJa)
  const nameZhTw = normalizeCharacterLocalizedName(input.nameZhTw)
  const searchAliases = normalizeCharacterSearchAliases(input.searchAliases ?? [], {
    name,
    nameJa,
    nameZhTw,
  })

  // One statement, so two concurrent creates cannot both read the same max and share a sort_order.
  await runStatement(
    db,
    `
      INSERT INTO characters (name, status, sort_order, name_ja, name_zh_tw, search_aliases)
      SELECT ?, ?, COALESCE(MAX(sort_order), 0) + 1, ?, ?, ?
      FROM characters
    `,
    [
      name,
      status,
      nameJa,
      nameZhTw,
      JSON.stringify(searchAliases),
    ],
  )

  return name
}

export async function updateCharacter(
  db: D1DatabaseLike,
  input: UpdateCharacterInput,
) {
  const hasName = Object.hasOwn(input, 'name') && input.name !== undefined
  const hasStatus = Object.hasOwn(input, 'status') && input.status !== undefined
  const hasNameJa = Object.hasOwn(input, 'nameJa') && input.nameJa !== undefined
  const hasNameZhTw = Object.hasOwn(input, 'nameZhTw') && input.nameZhTw !== undefined
  const hasSearchAliases = Object.hasOwn(input, 'searchAliases') && input.searchAliases !== undefined

  if (!hasName && !hasStatus && !hasNameJa && !hasNameZhTw && !hasSearchAliases) {
    throw new Error('At least one character field must be provided.')
  }

  const trimmedName = hasName
    ? input.name!.trim()
    : null
  if (hasName && !trimmedName) {
    throw new Error('Character name is required.')
  }
  const nextStatusInput = hasStatus
    ? assertCharacterStatus(input.status)
    : null

  // Status-only updates write directly without reading/rewriting name columns.
  if (hasStatus && !hasName && !hasNameJa && !hasNameZhTw && !hasSearchAliases) {
    const updated = await queryFirstRow<{ name: string }>(
      db,
      `
        UPDATE characters
        SET status = ?
        WHERE id = ?
        RETURNING name
      `,
      [nextStatusInput, input.id],
    )
    if (!updated) {
      throw new CharacterNotFoundError()
    }
    return updated.name
  }

  const existing = await queryFirstRow<Omit<CharacterNamePersistenceRow, 'status'>>(
    db,
    `
      SELECT
        id,
        name,
        name_ja as nameJa,
        name_zh_tw as nameZhTw,
        search_aliases as searchAliasesJson
      FROM characters
      WHERE id = ?
      LIMIT 1
    `,
    [input.id],
  )

  if (!existing) {
    throw new CharacterNotFoundError()
  }

  const existingNameJa = existing.nameJa ?? null
  const existingNameZhTw = existing.nameZhTw ?? null
  const existingSearchAliasesJson = existing.searchAliasesJson ?? '[]'
  const nextName = trimmedName ?? existing.name
  const nextNameJa = hasNameJa
    ? normalizeCharacterLocalizedName(input.nameJa)
    : normalizeCharacterLocalizedName(existingNameJa)
  const nextNameZhTw = hasNameZhTw
    ? normalizeCharacterLocalizedName(input.nameZhTw)
    : normalizeCharacterLocalizedName(existingNameZhTw)
  const rawSearchAliases = hasSearchAliases
    ? input.searchAliases!
    : parseCharacterAliasesJson(existingSearchAliasesJson)
  const nextSearchAliases = normalizeCharacterSearchAliases(rawSearchAliases, {
    name: nextName,
    nameJa: nextNameJa,
    nameZhTw: nextNameZhTw,
  })
  const nextSearchAliasesJson = JSON.stringify(nextSearchAliases)

  const setClauses: string[] = []
  const setValues: unknown[] = []
  if (hasName) {
    setClauses.push('name = ?')
    setValues.push(nextName)
  }
  if (hasStatus) {
    setClauses.push('status = ?')
    setValues.push(nextStatusInput)
  }
  if (hasNameJa) {
    setClauses.push('name_ja = ?')
    setValues.push(nextNameJa)
  }
  if (hasNameZhTw) {
    setClauses.push('name_zh_tw = ?')
    setValues.push(nextNameZhTw)
  }
  if (hasSearchAliases || nextSearchAliasesJson !== existingSearchAliasesJson) {
    setClauses.push('search_aliases = ?')
    setValues.push(nextSearchAliasesJson)
  }

  const updated = await queryFirstRow<{ name: string }>(
    db,
    `
      UPDATE characters
      SET ${setClauses.join(', ')}
      WHERE id = ?
        AND name = ?
        AND name_ja IS ?
        AND name_zh_tw IS ?
        AND search_aliases = ?
      RETURNING name
    `,
    [
      ...setValues,
      input.id,
      existing.name,
      existingNameJa,
      existingNameZhTw,
      existingSearchAliasesJson,
    ],
  )

  if (!updated) {
    const stillExists = await queryFirstRow<{ id: number }>(
      db,
      'SELECT id FROM characters WHERE id = ? LIMIT 1',
      [input.id],
    )
    if (!stillExists) {
      throw new CharacterNotFoundError()
    }
    throw new CharacterConflictError()
  }

  return updated.name
}

export async function saveCharacterNamesBatch(
  db: D1DatabaseLike,
  rows: CharacterNamesBatchRowInput[],
) {
  if (!Array.isArray(rows)) {
    throw new TypeError('Character names rows must be an array.')
  }
  if (rows.length > 1000) {
    throw new Error('At most 1000 character name rows may be updated per request.')
  }
  if (rows.length === 0) {
    return
  }

  const seenIds = new Set<number>()
  for (const row of rows) {
    if (typeof row.id !== 'number' || !Number.isSafeInteger(row.id) || row.id <= 0) {
      throw new Error('Character identifier must be a positive integer.')
    }
    if (seenIds.has(row.id)) {
      throw new Error('Character names payload contains duplicate character identifiers.')
    }
    seenIds.add(row.id)
  }

  // D1 caps a statement at 100 bound parameters, so load existing characters with zero bound params.
  const existingRows = await queryRows<Omit<CharacterNamePersistenceRow, 'status'>>(
    db,
    `
      SELECT
        id,
        name,
        name_ja as nameJa,
        name_zh_tw as nameZhTw,
        search_aliases as searchAliasesJson
      FROM characters
    `,
  )
  const existingById = new Map<number, Omit<CharacterNamePersistenceRow, 'status'>>()
  for (const existing of existingRows) {
    existingById.set(Number(existing.id), existing)
  }

  for (const row of rows) {
    if (!existingById.has(row.id)) {
      throw new Error('Character names payload must include existing character identifiers only.')
    }
  }

  const operations: Array<{ query: string, values?: unknown[] }> = []
  for (const row of rows) {
    const hasNameJa = Object.hasOwn(row, 'nameJa') && row.nameJa !== undefined
    const hasNameZhTw = Object.hasOwn(row, 'nameZhTw') && row.nameZhTw !== undefined
    const hasSearchAliases = Object.hasOwn(row, 'searchAliases') && row.searchAliases !== undefined
    if (!hasNameJa && !hasNameZhTw && !hasSearchAliases) {
      continue
    }

    const existing = existingById.get(row.id)!
    const existingNameJa = existing.nameJa ?? null
    const existingNameZhTw = existing.nameZhTw ?? null
    const existingSearchAliasesJson = existing.searchAliasesJson ?? '[]'
    const nextNameJa = hasNameJa
      ? normalizeCharacterLocalizedName(row.nameJa)
      : normalizeCharacterLocalizedName(existingNameJa)
    const nextNameZhTw = hasNameZhTw
      ? normalizeCharacterLocalizedName(row.nameZhTw)
      : normalizeCharacterLocalizedName(existingNameZhTw)
    const rawSearchAliases = hasSearchAliases
      ? row.searchAliases!
      : parseCharacterAliasesJson(existingSearchAliasesJson)
    const nextSearchAliases = normalizeCharacterSearchAliases(rawSearchAliases, {
      name: existing.name,
      nameJa: nextNameJa,
      nameZhTw: nextNameZhTw,
    })
    const nextSearchAliasesJson = JSON.stringify(nextSearchAliases)

    const setClauses: string[] = []
    const setValues: unknown[] = []
    if (hasNameJa) {
      setClauses.push('name_ja = ?')
      setValues.push(nextNameJa)
    }
    if (hasNameZhTw) {
      setClauses.push('name_zh_tw = ?')
      setValues.push(nextNameZhTw)
    }
    if (hasSearchAliases || nextSearchAliasesJson !== existingSearchAliasesJson) {
      setClauses.push('search_aliases = ?')
      setValues.push(nextSearchAliasesJson)
    }

    operations.push(
      {
        query: `
          UPDATE characters
          SET ${setClauses.join(', ')}
          WHERE id = ?
            AND name = ?
            AND name_ja IS ?
            AND name_zh_tw IS ?
            AND search_aliases = ?
        `,
        values: [
          ...setValues,
          row.id,
          existing.name,
          existingNameJa,
          existingNameZhTw,
          existingSearchAliasesJson,
        ],
      },
      { query: ASSERT_SINGLE_ROW_UPDATED_SQL },
    )
  }

  try {
    await runStatementsAtomically(db, operations)
  }
  catch (error) {
    if (/malformed JSON/i.test(getErrorText(error))) {
      throw new CharacterConflictError(CHARACTER_NAMES_BATCH_CONFLICT_MESSAGE)
    }
    throw error
  }
}

export async function updateCharacterOrder(
  db: D1DatabaseLike,
  payload: CharacterOrderPayload,
) {
  const { active, archived } = payload
  if (
    !Array.isArray(active)
    || !Array.isArray(archived)
    || active.some(id => !Number.isSafeInteger(id) || id <= 0)
    || archived.some(id => !Number.isSafeInteger(id) || id <= 0)
  ) {
    throw new Error('Invalid character order payload.')
  }

  const orderedIds = [
    ...active,
    ...archived,
  ]
  if (new Set(orderedIds).size !== orderedIds.length) {
    throw new Error('Character order payload contains duplicate identifiers.')
  }

  if (orderedIds.length === 0) {
    return
  }

  // D1 caps a statement at 100 bound parameters, so neither the existence check nor the updates may bind every id.
  const existingIds = new Set((await queryRows<{ id: number }>(db, 'SELECT id FROM characters'))
    .map(row => Number(row.id)))
  if (orderedIds.some(id => !existingIds.has(id))) {
    throw new Error('Character order payload must include existing character identifiers only.')
  }

  const statuses: CharacterStatus[] = [
    ...active.map(() => 'active' as const),
    ...archived.map(() => 'archived' as const),
  ]
  await runStatementsAtomically(db, orderedIds.map((id, index) => ({
    query: 'UPDATE characters SET sort_order = ?, status = ? WHERE id = ?',
    values: [index + 1, statuses[index], id],
  })))
}

// Rows link to a commission by commission_id (0004) or, for unlinked legacy rows only (commission_id IS NULL),
// by commission_file_name so a row owned by another commission can never be matched by a historical filename.
const CHARACTER_SOURCE_IMAGE_PREDICATE = `(
  commission_id IN (SELECT id FROM commissions WHERE character_id = ?)
  OR (
    commission_id IS NULL
    AND commission_file_name IN (SELECT file_name FROM commissions WHERE character_id = ?)
  )
)`

export async function deleteCharacter(db: D1DatabaseLike, id: number) {
  // Delete source_images with RETURNING inside the same atomic D1 batch as the commission/character deletes:
  // only object_keys actually removed by this transaction are returned for R2 cleanup, so a concurrent
  // commission transfer to another character can never cause a surviving image to be deleted from R2.
  const [, deletedImagesResult, , , deletedCharactersResult] = await withEnsuredTables(
    db,
    [
      ...SOURCE_IMAGES_DDL,
      ...HOME_OPENING_PLATE_DDL,
    ],
    () => runStatementsAtomically(db, [
      { query: SEED_HOME_OPENING_PLATE_POOL_SQL },
      {
        query: `DELETE FROM source_images WHERE ${CHARACTER_SOURCE_IMAGE_PREDICATE} RETURNING object_key AS objectKey`,
        values: [id, id],
      },
      {
        query: 'DELETE FROM home_opening_plate_pool WHERE commission_id IN (SELECT id FROM commissions WHERE character_id = ?)',
        values: [id],
      },
      {
        query: 'DELETE FROM commissions WHERE character_id = ?',
        values: [id],
      },
      {
        query: 'DELETE FROM characters WHERE id = ? RETURNING id',
        values: [id],
      },
      ...MIRROR_LEGACY_HOME_OPENING_PLATE_OPERATIONS,
    ]),
  )

  const deletedCharacters = Array.isArray(deletedCharactersResult?.results)
    ? deletedCharactersResult.results
    : []
  if (deletedCharacters.length === 0) {
    throw new Error('Character not found.')
  }

  const deletedImages = (Array.isArray(deletedImagesResult?.results)
    ? deletedImagesResult.results
    : []) as unknown as SourceImageObjectKeyRow[]

  return [
    ...new Set(deletedImages.map(row => row.objectKey)),
  ]
}

export async function createCommission(
  db: D1DatabaseLike,
  input: {
    characterId: number
    commissionDate: string
    creatorName?: string | null
    workGroupId?: string | null
    partNumber?: number | null
    fileName: string
    links: string[]
    design?: string | null
    description?: string | null
    keyword?: string | null
    hidden?: boolean
  },
  sourceImage: SourceImageMetadataInput,
) {
  const normalizedInput = normalizeCommissionMutation(input)

  const characterRecord = await queryFirstRow<CharacterIdRow>(
    db,
    'SELECT id, name FROM characters WHERE id = ? LIMIT 1',
    [normalizedInput.characterId],
  )

  if (!characterRecord) {
    throw new Error('Selected character does not exist.')
  }

  const publicId = crypto.randomUUID().toLowerCase()
  await withEnsuredTables(db, SOURCE_IMAGES_DDL, () => runStatementsAtomically(db, [
    ...(normalizedInput.workGroupId
      ? [
          {
            query: 'INSERT OR IGNORE INTO commission_groups (id) VALUES (?)',
            values: [normalizedInput.workGroupId],
          },
        ]
      : []),
    {
      query: `
      INSERT INTO commissions (
        public_id,
        character_id,
        commission_date,
        creator_name,
        work_group_id,
        part_number,
        file_name,
        links,
        design,
        description,
        keyword,
        hidden
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      values: [
        publicId,
        characterRecord.id,
        normalizedInput.commissionDate,
        normalizedInput.creatorName,
        normalizedInput.workGroupId,
        normalizedInput.partNumber,
        normalizedInput.fileName,
        normalizedInput.links,
        normalizedInput.design,
        normalizedInput.description,
        normalizedInput.keyword,
        normalizedInput.hidden,
      ],
    },
    {
      // Reclaim an unowned legacy row if present, then insert unconditionally so a row owned by another
      // commission trips the PRIMARY KEY constraint and rolls back the entire batch atomically.
      query: 'DELETE FROM source_images WHERE commission_file_name = ? AND commission_id IS NULL',
      values: [sourceImage.commissionFileName],
    },
    {
      query: `
        INSERT INTO source_images (
          commission_file_name, commission_id, object_key, mime_type, byte_size, sha256, updated_at
        ) VALUES (?, (SELECT id FROM commissions WHERE file_name = ?), ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `,
      values: [
        sourceImage.commissionFileName,
        sourceImage.commissionFileName,
        sourceImage.objectKey,
        sourceImage.mimeType,
        sourceImage.byteSize,
        sourceImage.sha256,
      ],
    },
  ]))

  return {
    characterName: characterRecord.name,
  }
}

export async function updateCommission(
  db: D1DatabaseLike,
  input: {
    id: number
    characterId: number
    commissionDate: string
    creatorName?: string | null
    workGroupId?: string | null
    partNumber?: number | null
    links: string[]
    design?: string | null
    description?: string | null
    keyword?: string | null
    hidden?: boolean
  },
) {
  const normalizedInput = normalizeCommissionMutation(input)
  const [commissionRows, characterRows] = await queryBatch(db, [
    {
      query: `
        SELECT
          character_id as characterId,
          commission_date as commissionDate,
          creator_name as creatorName,
          work_group_id as workGroupId,
          part_number as partNumber,
          links as links,
          design as design,
          description as description,
          keyword as keyword,
          hidden as hidden
        FROM commissions
        WHERE id = ?
        LIMIT 1
      `,
      values: [input.id],
    },
    {
      query: 'SELECT id FROM characters WHERE id = ? LIMIT 1',
      values: [normalizedInput.characterId],
    },
  ]) as [NormalizedCommissionMutation[], Array<{ id: number }>]

  const currentCommission = commissionRows[0] ?? null
  if (!currentCommission) {
    throw new Error('Commission not found.')
  }

  const characterRecord = characterRows[0] ?? null
  if (!characterRecord) {
    throw new Error('Selected character does not exist.')
  }

  normalizedInput.characterId = characterRecord.id

  const isUnchanged
    = currentCommission.characterId === normalizedInput.characterId
      && currentCommission.commissionDate === normalizedInput.commissionDate
      && currentCommission.creatorName === normalizedInput.creatorName
      && currentCommission.workGroupId === normalizedInput.workGroupId
      && (currentCommission.partNumber ?? null) === normalizedInput.partNumber
      && currentCommission.links === normalizedInput.links
      && currentCommission.design === normalizedInput.design
      && currentCommission.description === normalizedInput.description
      && currentCommission.keyword === normalizedInput.keyword
      && Number(currentCommission.hidden) === normalizedInput.hidden

  if (isUnchanged) {
    return false
  }

  const updateOperation = {
    query: `
      UPDATE commissions
      SET
        character_id = ?,
        commission_date = ?,
        creator_name = ?,
        work_group_id = ?,
        part_number = ?,
        links = ?,
        design = ?,
        description = ?,
        keyword = ?,
        hidden = ?
      WHERE id = ?
    `,
    values: [
      normalizedInput.characterId,
      normalizedInput.commissionDate,
      normalizedInput.creatorName,
      normalizedInput.workGroupId,
      normalizedInput.partNumber,
      normalizedInput.links,
      normalizedInput.design,
      normalizedInput.description,
      normalizedInput.keyword,
      normalizedInput.hidden,
      input.id,
    ],
  }

  await withEnsuredTables(
    db,
    normalizedInput.hidden === 1
      ? [
          ...HOME_OPENING_PLATE_DDL,
          ...SOURCE_IMAGES_DDL,
        ]
      : [],
    () => runStatementsAtomically(db, [
      ...(normalizedInput.workGroupId
        ? [
            {
              query: 'INSERT OR IGNORE INTO commission_groups (id) VALUES (?)',
              values: [normalizedInput.workGroupId],
            },
          ]
        : []),
      updateOperation,
      // Atomically seed any legacy-only opening plate, remove a hidden commission from the pool,
      // and mirror the next remaining slot (or Auto) to legacy home_opening_plate so hidden works
      // never leak or resurrect on un-hide and unrelated legacy plates are never wiped.
      ...(normalizedInput.hidden === 1
        ? [
            { query: SEED_HOME_OPENING_PLATE_POOL_SQL },
            {
              query: 'DELETE FROM home_opening_plate_pool WHERE commission_id = ?',
              values: [input.id],
            },
            ...MIRROR_LEGACY_HOME_OPENING_PLATE_OPERATIONS,
          ]
        : []),
    ]),
  )

  return true
}

export async function deleteCommission(db: D1DatabaseLike, id: number) {
  // Check existence first so deleting a non-existent commission is a zero-side-effect no-op and
  // never clears legacy-only `home_opening_plate` rows when `home_opening_plate_pool` is empty.
  const existing = await queryFirstRow<{ id: number }>(
    db,
    'SELECT id FROM commissions WHERE id = ? LIMIT 1',
    [id],
  )
  if (!existing) {
    return
  }

  await withEnsuredTables(
    db,
    [
      ...SOURCE_IMAGES_DDL,
      ...HOME_OPENING_PLATE_DDL,
    ],
    () => runStatementsAtomically(db, [
      { query: SEED_HOME_OPENING_PLATE_POOL_SQL },
      {
        query: 'DELETE FROM source_images WHERE commission_id = ? OR (commission_id IS NULL AND commission_file_name = (SELECT file_name FROM commissions WHERE id = ?))',
        values: [id, id],
      },
      {
        query: 'DELETE FROM home_opening_plate_pool WHERE commission_id = ?',
        values: [id],
      },
      {
        query: 'DELETE FROM commissions WHERE id = ?',
        values: [id],
      },
      ...MIRROR_LEGACY_HOME_OPENING_PLATE_OPERATIONS,
    ]),
  )
}

export async function getCommissionSourceImageTarget(db: D1DatabaseLike, id: number) {
  const row = await withEnsuredTables(
    db,
    SOURCE_IMAGES_DDL,
    () => queryFirstRow<{
      fileName: string
      previousObjectKey: string | null
    }>(
      db,
      `
        SELECT
          c.file_name AS fileName,
          COALESCE(si_id.object_key, si_fn.object_key) AS previousObjectKey
        FROM commissions c
        LEFT JOIN source_images si_id ON si_id.commission_id = c.id
        LEFT JOIN source_images si_fn ON si_id.commission_id IS NULL AND si_fn.commission_id IS NULL AND si_fn.commission_file_name = c.file_name
        WHERE c.id = ?
        LIMIT 1
      `,
      [id],
    ),
  )

  if (!row?.fileName) {
    throw new Error('Commission not found.')
  }

  return row
}

export async function saveSourceImageMetadata(
  db: D1DatabaseLike,
  input: SourceImageMetadataInput,
) {
  // INSERT ... SELECT writes nothing if the commission was deleted after the caller read its file name,
  // and the conflict WHERE clause refuses to overwrite a row owned by a different non-null commission_id.
  const written = await queryRows<{ commissionFileName: string }>(
    db,
    `
      INSERT INTO source_images (
        commission_file_name,
        commission_id,
        object_key,
        mime_type,
        byte_size,
        sha256,
        updated_at
      )
      SELECT file_name, id, ?, ?, ?, ?, CURRENT_TIMESTAMP FROM commissions WHERE file_name = ?
      ON CONFLICT(commission_file_name) DO UPDATE SET
        commission_id = excluded.commission_id,
        object_key = excluded.object_key,
        mime_type = excluded.mime_type,
        byte_size = excluded.byte_size,
        sha256 = excluded.sha256,
        updated_at = CURRENT_TIMESTAMP
      WHERE source_images.commission_id IS NULL
         OR source_images.commission_id = excluded.commission_id
      RETURNING commission_file_name AS commissionFileName
    `,
    [
      input.objectKey,
      input.mimeType,
      input.byteSize,
      input.sha256,
      input.commissionFileName,
    ],
  )

  if (written.length === 0) {
    const commissionExists = await queryFirstRow<{ id: number }>(
      db,
      'SELECT id FROM commissions WHERE file_name = ? LIMIT 1',
      [input.commissionFileName],
    )
    if (!commissionExists) {
      throw new Error('Commission not found.')
    }
    throw new Error('Source image metadata belongs to a different commission.')
  }
}

interface AliasTableConfig {
  name: 'creator_aliases' | 'keyword_aliases'
  keyColumn: 'creator_name' | 'base_keyword'
  createTableSql: string
  normalizeName: (value: string) => string | null
  // Key that merges submitted rows; `normalizeKey(storedName)` must produce the same key for a stored row.
  mergeKey: (normalizedName: string) => string | null
  normalizeKey: (storedName: string) => string | null
  normalizeAliases: (aliases: string[] | string) => string[]
}

// Fixed table configs only: the table and column names are interpolated into SQL.
const CREATOR_ALIAS_TABLE: AliasTableConfig = {
  name: 'creator_aliases',
  keyColumn: 'creator_name',
  createTableSql: CREATE_CREATOR_ALIASES_TABLE_SQL,
  normalizeName: normalizeCreatorName,
  // Creator keys stay case-sensitive; only the `(part N)` suffix that reads strip is folded.
  mergeKey: name => name,
  normalizeKey: normalizeCreatorName,
  normalizeAliases,
}

const KEYWORD_ALIAS_TABLE: AliasTableConfig = {
  name: 'keyword_aliases',
  keyColumn: 'base_keyword',
  createTableSql: CREATE_KEYWORD_ALIASES_TABLE_SQL,
  normalizeName: normalizeKeywordBaseTerm,
  mergeKey: normalizeKeywordAliasKey,
  normalizeKey: normalizeKeywordAliasKey,
  normalizeAliases: normalizeKeywordAliases,
}

// Alias tables are keyed by the exact stored name, but reads merge rows by each type's normalized key. A save must
// therefore replace every stored row with the submitted key, or a differently cased/spaced duplicate survives the
// save, keeps contributing aliases to reads, and can never be deleted through the API.
async function replaceAliasRowsAtomically(
  db: D1DatabaseLike,
  table: AliasTableConfig,
  rows: Map<string, { name: string, aliases: string[] }>,
) {
  if (rows.size === 0) {
    return
  }

  const storedNames = await queryRows<{ name: string }>(
    db,
    `SELECT ${table.keyColumn} AS name FROM ${table.name}`,
  )
  const storedNamesByKey = new Map<string, string[]>()
  for (const stored of storedNames) {
    const normalizedKey = table.normalizeKey(stored.name)
    if (!normalizedKey) {
      continue
    }
    const existing = storedNamesByKey.get(normalizedKey)
    if (existing) {
      existing.push(stored.name)
    }
    else {
      storedNamesByKey.set(normalizedKey, [stored.name])
    }
  }

  const operations: Array<{ query: string, values?: unknown[] }> = []
  for (const [key, row] of rows) {
    for (const storedName of storedNamesByKey.get(key) ?? []) {
      operations.push({
        query: `DELETE FROM ${table.name} WHERE ${table.keyColumn} = ?`,
        values: [storedName],
      })
    }
    if (row.aliases.length > 0) {
      operations.push({
        query: `INSERT INTO ${table.name} (${table.keyColumn}, aliases) VALUES (?, ?)`,
        values: [
          row.name,
          JSON.stringify(row.aliases),
        ],
      })
    }
  }

  await runStatementsAtomically(db, operations)
}

async function saveAliasRowsBatch(
  db: D1DatabaseLike,
  table: AliasTableConfig,
  rows: Array<{ name: string, aliases: string[] | string }>,
) {
  const mergedRows = new Map<string, { name: string, aliases: string[] }>()

  rows.forEach((row) => {
    const name = table.normalizeName(row.name)
    if (!name) {
      return
    }

    const key = table.mergeKey(name)
    if (!key) {
      return
    }

    const aliases = table.normalizeAliases(row.aliases)
    const previous = mergedRows.get(key)
    mergedRows.set(key, {
      name: previous?.name ?? name,
      aliases: table.normalizeAliases([
        ...(previous?.aliases ?? []),
        ...aliases,
      ]),
    })
  })

  await withEnsuredTables(
    db,
    [
      { query: table.createTableSql },
    ],
    () => replaceAliasRowsAtomically(db, table, mergedRows),
  )
}

export async function saveCreatorAliasesBatch(
  db: D1DatabaseLike,
  rows: Array<{ creatorName: string, aliases: string[] | string }>,
) {
  await saveAliasRowsBatch(db, CREATOR_ALIAS_TABLE, rows.map(row => ({ name: row.creatorName, aliases: row.aliases })))
}

export async function saveKeywordAliasesBatch(
  db: D1DatabaseLike,
  rows: Array<{ baseKeyword: string, aliases: string[] | string }>,
) {
  await saveAliasRowsBatch(db, KEYWORD_ALIAS_TABLE, rows.map(row => ({ name: row.baseKeyword, aliases: row.aliases })))
}

export async function saveHomeFeaturedSearchKeywords(db: D1DatabaseLike, keywords: string[]) {
  const normalizedKeywords = dedupeKeywords(keywords, MAX_FEATURED_KEYWORDS)

  const operations: Array<{ query: string, values?: unknown[] }> = [
    { query: 'DELETE FROM home_featured_search_keywords' },
  ]
  if (normalizedKeywords.length > 0) {
    const placeholders = normalizedKeywords.map(() => '(?, ?)').join(', ')
    const values = normalizedKeywords.flatMap((keyword, index) => [keyword, index + 1])
    operations.push({
      query: `INSERT INTO home_featured_search_keywords (keyword, sort_order) VALUES ${placeholders}`,
      values,
    })
  }
  await withEnsuredTables(
    db,
    [
      { query: CREATE_HOME_FEATURED_SEARCH_KEYWORDS_TABLE_SQL },
    ],
    () => runStatementsAtomically(db, operations),
  )
}

function getErrorText(error: unknown) {
  const causeMessage = error instanceof Error && error.cause instanceof Error
    ? error.cause.message
    : ''
  return error instanceof Error
    ? `${error.message} ${causeMessage}`
    : String(error)
}

function validateHomeOpeningPlateCommissionIds(commissionIds: number[], fieldName: string) {
  if (commissionIds.length > MAX_OPENING_PLATE_POOL_SIZE) {
    throw new Error(`At most ${MAX_OPENING_PLATE_POOL_SIZE} commissions can be set in the opening plate pool.`)
  }
  const seen = new Set<number>()
  for (const commissionId of commissionIds) {
    if (typeof commissionId !== 'number' || !Number.isSafeInteger(commissionId) || commissionId <= 0) {
      throw new Error('Commission identifier must be a positive integer.')
    }
    if (seen.has(commissionId)) {
      throw new Error(`Opening plate ${fieldName} must not contain duplicates.`)
    }
    seen.add(commissionId)
  }
}

async function loadCurrentHomeOpeningPlate(db: D1DatabaseLike): Promise<ResolvedHomeOpeningPlateAdminData> {
  const [, rowsResult] = await withEnsuredTables(
    db,
    [
      ...HOME_OPENING_PLATE_DDL,
      ...SOURCE_IMAGES_DDL,
    ],
    () => runStatementsAtomically(db, [
      { query: SEED_HOME_OPENING_PLATE_POOL_SQL },
      { query: HOME_OPENING_PLATE_POOL_ELIGIBLE_ROWS_QUERY },
    ]),
  )
  const rows = Array.isArray(rowsResult?.results)
    ? (rowsResult.results as unknown as HomeOpeningPlatePoolRow[])
    : []
  return mapHomeOpeningPlateRows(rows)
}

export interface SaveHomeOpeningPlateOptions {
  expectedCommissionIds?: number[]
}

export async function saveHomeOpeningPlate(
  db: D1DatabaseLike,
  input: number[] | number | null,
  options: SaveHomeOpeningPlateOptions = {},
): Promise<ResolvedHomeOpeningPlateAdminData> {
  const commissionIds = Array.isArray(input)
    ? input
    : input === null
      ? []
      : [input]

  validateHomeOpeningPlateCommissionIds(commissionIds, 'commissionIds')
  if (options.expectedCommissionIds !== undefined) {
    validateHomeOpeningPlateCommissionIds(options.expectedCommissionIds, 'expectedCommissionIds')
  }

  const expectedGuardOperations: Array<{ query: string, values?: unknown[] }> = options.expectedCommissionIds === undefined
    ? []
    : [
        { query: SEED_HOME_OPENING_PLATE_POOL_SQL },
        {
          query: ASSERT_EXPECTED_HOME_OPENING_PLATE_POOL_SQL,
          values: [
            options.expectedCommissionIds.join(','),
          ],
        },
      ]

  const requiredDdl = options.expectedCommissionIds !== undefined || commissionIds.length > 0
    ? [
        ...HOME_OPENING_PLATE_DDL,
        ...SOURCE_IMAGES_DDL,
      ]
    : HOME_OPENING_PLATE_DDL

  if (commissionIds.length === 0) {
    try {
      await withEnsuredTables(db, requiredDdl, () => runStatementsAtomically(db, [
        ...expectedGuardOperations,
        { query: 'DELETE FROM home_opening_plate_pool' },
        { query: 'DELETE FROM home_opening_plate WHERE singleton_id = 1' },
      ]))
      return {
        commissionId: null,
        commissionIds: [],
        updatedAt: null,
      }
    }
    catch (error) {
      if (options.expectedCommissionIds !== undefined && /CHECK constraint failed/i.test(getErrorText(error))) {
        throw new HomeOpeningPlateConflictError(await loadCurrentHomeOpeningPlate(db))
      }
      throw error
    }
  }

  const updatedAt = new Date().toISOString()

  // Validate optimistic concurrency (optional CHECK guard) and existence/visibility/source_images
  // (NOT NULL on commission_id) inside the atomic batch so stale or ineligible writes roll back completely.
  try {
    await withEnsuredTables(db, requiredDdl, () => runStatementsAtomically(db, [
      ...expectedGuardOperations,
      { query: 'DELETE FROM home_opening_plate_pool' },
      ...commissionIds.map((commissionId, sortOrder) => ({
        query: `
          INSERT INTO home_opening_plate_pool (sort_order, commission_id, updated_at)
          VALUES (
            ?,
            (
              SELECT c.id
              FROM commissions c
              LEFT JOIN source_images si_id ON si_id.commission_id = c.id
              LEFT JOIN source_images si_fn ON si_id.commission_id IS NULL AND si_fn.commission_id IS NULL AND si_fn.commission_file_name = c.file_name
              WHERE c.id = ?
                AND c.hidden = 0
                AND COALESCE(si_id.object_key, si_fn.object_key) IS NOT NULL
              LIMIT 1
            ),
            ?
          )
        `,
        values: [sortOrder, commissionId, updatedAt],
      })),
      {
        query: `
          INSERT INTO home_opening_plate (singleton_id, commission_id, updated_at)
          VALUES (1, ?, ?)
          ON CONFLICT(singleton_id) DO UPDATE SET
            commission_id = excluded.commission_id,
            updated_at = excluded.updated_at
        `,
        values: [commissionIds[0], updatedAt],
      },
    ]))

    return {
      commissionId: commissionIds[0]!,
      commissionIds: [...commissionIds],
      updatedAt,
    }
  }
  catch (error) {
    const errorText = getErrorText(error)
    if (options.expectedCommissionIds !== undefined && /CHECK constraint failed/i.test(errorText)) {
      throw new HomeOpeningPlateConflictError(await loadCurrentHomeOpeningPlate(db))
    }
    if (!/NOT NULL constraint failed/i.test(errorText)) {
      throw error
    }

    const placeholders = commissionIds.map(() => '?').join(', ')
    const candidateRows = await queryRows<{ id: number, hidden: number, objectKey: string | null }>(
      db,
      `
        SELECT
          c.id AS id,
          c.hidden AS hidden,
          COALESCE(si_id.object_key, si_fn.object_key) AS objectKey
        FROM commissions c
        LEFT JOIN source_images si_id ON si_id.commission_id = c.id
        LEFT JOIN source_images si_fn ON si_id.commission_id IS NULL AND si_fn.commission_id IS NULL AND si_fn.commission_file_name = c.file_name
        WHERE c.id IN (${placeholders})
      `,
      commissionIds,
    )
    const candidateById = new Map<number, { id: number, hidden: number, objectKey: string | null }>()
    for (const row of candidateRows) {
      candidateById.set(Number(row.id), row)
    }

    for (const commissionId of commissionIds) {
      const candidate = candidateById.get(commissionId)
      if (!candidate) {
        throw new Error('Commission not found.')
      }
      if (Number(candidate.hidden) !== 0) {
        throw new Error('Hidden commissions cannot be set as the opening plate.')
      }
      if (!candidate.objectKey) {
        throw new Error('Opening plate commission must have a source image.')
      }
    }

    throw new Error('Failed to save home opening plate.')
  }
}
