import type {
  CharacterAliasEntry,
  CharacterRecord,
  CreatorAliasEntry,
  GeneratedFactSourceContent,
  GeneratedFactSourceMeta,
  GeneratedSourceImageManifest,
  GeneratedSourceImageManifestFile,
  GeneratedSourceImageManifestMissing,
  KeywordAliasEntry,
} from '@commission-index/domain'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import {
  dedupeKeywords,
  GENERATED_FACT_SOURCE_SCHEMA_VERSION,
  GENERATED_FACT_SOURCE_SOURCE,
  MAX_OPENING_PLATE_POOL_SIZE,
  mergeCharacterAliasRows,
  mergeCreatorAliasRows,
  mergeKeywordAliasRows,
  parseCommissionLinksJson,
} from '@commission-index/domain'
import { getSourceImageMimeType } from '../src/adminSourceImages'
import { mapWithConcurrency, resolveDownloadConcurrency } from './lib/concurrency'
import {
  adminWorkerRoot,
  buildRemoteD1ExecuteArgs,
  downloadR2Object,
  hashFile,
  resolveDefaultBucketName,
  resolveDefaultDatabaseBinding,
  resolveWranglerConfigPath,
  runWranglerOrThrow,
} from './lib/wrangler'

interface ParsedArgs {
  outputRoot: string
  usePreview: boolean
}

interface CharacterRow {
  id: number
  name: string
  status: CharacterRecord['status']
  sortOrder: number
}

interface CommissionRow {
  id: number
  publicId: string
  characterId: number
  commissionDate?: string | null
  creatorName?: string | null
  workGroupId?: string | null
  partNumber?: number | null
  fileName: string
  links?: string | null
  design?: string | null
  description?: string | null
  hidden?: number | null
  keyword?: string | null
}

interface CreatorAliasRow {
  creatorName: string
  aliasesJson?: string | null
  aliases?: string | null
}

interface CharacterAliasRow {
  characterName: string
  aliasesJson?: string | null
  aliases?: string | null
}

interface KeywordAliasRow {
  baseKeyword: string
  aliasesJson?: string | null
  aliases?: string | null
}

interface FeaturedKeywordRow {
  keyword: string
}

interface OpeningPlateRow {
  publicId: string
}

interface SourceImageRow {
  byteSize: number
  commissionId: number
  commissionFileName: string
  mimeType: string
  objectKey: string
  sha256: string
}

interface ExportSourceImagesOptions {
  bucketName: string
  outputImagesDir: string
  sourceImageRows: SourceImageRow[]
}

interface ExportSourceImagesResult {
  files: GeneratedSourceImageManifestFile[]
  missing: GeneratedSourceImageManifestMissing[]
  hasHardFailure: boolean
  downloadedCount: number
  reusedCount: number
}

interface ExportSourceImageTaskResult {
  downloadedCount: number
  file: GeneratedSourceImageManifestFile | null
  hardFailure: boolean
  missing: GeneratedSourceImageManifestMissing | null
  reusedCount: number
}

const invocationCwd = process.cwd()
const wranglerConfigPath = resolveWranglerConfigPath()
const defaultOutputRoot = path.resolve(adminWorkerRoot, '../web/generated')
const defaultDatabaseBinding = resolveDefaultDatabaseBinding()
const defaultBucketName = resolveDefaultBucketName()
const imageOutputDirectoryName = 'source-images'
const factSourceDirectoryName = 'fact-source'

function printHelp() {
  console.log(`
Usage: pnpm run ./scripts/exportWebFactSource.ts [options]

Options:
  --output-root <path>  Override generated output root (default: ../web/generated)
  --preview             Read preview D1 instead of production D1
  --help                Show this message
`.trim())
}

function parseArgs(argv: string[]): ParsedArgs {
  let outputRoot = defaultOutputRoot
  let usePreview = false

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]

    if (arg === '--help') {
      printHelp()
      process.exit(0)
    }

    if (arg === '--preview') {
      usePreview = true
      continue
    }

    if (arg === '--output-root') {
      const nextValue = argv[index + 1]
      if (!nextValue) {
        throw new Error('--output-root requires a path value.')
      }

      outputRoot = path.resolve(invocationCwd, nextValue)
      index += 1
      continue
    }

    throw new Error(`Unknown argument: ${arg}`)
  }

  return { outputRoot, usePreview }
}

function executeRemoteStatements(statements: string[], {
  databaseBinding,
  usePreview,
}: {
  databaseBinding: string
  usePreview: boolean
}): unknown[][] {
  const args = buildRemoteD1ExecuteArgs({
    command: statements.join('; '),
    databaseBinding,
    usePreview,
    wranglerConfigPath,
  })

  const stdout = runWranglerOrThrow(args, `query remote D1 (${databaseBinding})`)
  const payload = JSON.parse(stdout) as Array<{ results?: unknown[] }>

  if (!Array.isArray(payload) || payload.length < statements.length) {
    throw new Error('Unexpected D1 JSON payload shape.')
  }

  return payload.map(entry => entry?.results ?? [])
}

function parseLinks(rawValue: unknown): string[] {
  return parseCommissionLinksJson(rawValue
    ? String(rawValue)
    : null)
}

function getLegacySeriesKey(fileName: string) {
  if (!/^\d{8}(?:_|$)/.test(fileName)) {
    return undefined
  }

  return fileName.replace(/\s*\(preview.*?\)$/i, '')
}

function getLegacySeriesKind(fileName: string) {
  return /\s*\(preview\)$/i.test(fileName)
    ? 'preview' as const
    : null
}

function buildCharacterRecords(
  characterRows: CharacterRow[],
  commissionRows: CommissionRow[],
): CharacterRecord[] {
  const characters = new Map<number, CharacterRecord>(
    characterRows.map(row => [
      row.id,
      {
        id: Number(row.id),
        name: String(row.name),
        status: row.status,
        sortOrder: Number(row.sortOrder),
        commissions: [],
      },
    ]),
  )

  for (const row of commissionRows) {
    const character = characters.get(Number(row.characterId))
    if (!character) {
      continue
    }

    const fileName = String(row.fileName)
    const seriesKey = getLegacySeriesKey(fileName)
    character.commissions.push({
      id: Number(row.id),
      publicId: String(row.publicId),
      commissionDate: row.commissionDate
        ? String(row.commissionDate)
        : null,
      creatorName: row.creatorName
        ? String(row.creatorName)
        : null,
      legacySeriesKind: getLegacySeriesKind(fileName),
      workGroupId: row.workGroupId
        ? String(row.workGroupId)
        : null,
      partNumber: row.partNumber == null
        ? null
        : Number(row.partNumber),
      fileName,
      seriesKey,
      seriesOrder: seriesKey
        ? fileName
        : undefined,
      Links: parseLinks(row.links),
      Design: row.design
        ? String(row.design)
        : undefined,
      Description: row.description
        ? String(row.description)
        : undefined,
      Keyword: row.keyword
        ? String(row.keyword)
        : undefined,
      Hidden: Boolean(row.hidden ?? 0),
    })
  }

  return [
    ...characters.values(),
  ].toSorted((left, right) => left.sortOrder - right.sortOrder)
}

function buildCreatorAliases(rows: CreatorAliasRow[]): CreatorAliasEntry[] {
  const aliasMap = mergeCreatorAliasRows(
    rows.map(row => ({
      creatorName: String(row.creatorName),
      aliases: String(row.aliasesJson ?? row.aliases ?? '[]'),
    })),
  )

  return Array.from(aliasMap.entries(), ([creatorName, aliases]) => ({
    creatorName,
    aliases,
  })).toSorted((left, right) => left.creatorName.localeCompare(right.creatorName, 'ja'))
}

function buildCharacterAliases(rows: CharacterAliasRow[]): CharacterAliasEntry[] {
  const aliasMap = mergeCharacterAliasRows(
    rows.map(row => ({
      characterName: String(row.characterName),
      aliases: String(row.aliasesJson ?? row.aliases ?? '[]'),
    })),
  )

  return [
    ...aliasMap.values(),
  ].toSorted((left, right) =>
    left.characterName.localeCompare(right.characterName, 'ja'))
}

function buildKeywordAliases(rows: KeywordAliasRow[]): KeywordAliasEntry[] {
  const aliasMap = mergeKeywordAliasRows(
    rows.map(row => ({
      baseKeyword: String(row.baseKeyword),
      aliases: String(row.aliasesJson ?? row.aliases ?? '[]'),
    })),
  )

  return [
    ...aliasMap.values(),
  ].toSorted((left, right) =>
    left.baseKeyword.localeCompare(right.baseKeyword, 'ja'))
}

function buildFeaturedSearchKeywords(rows: FeaturedKeywordRow[]): string[] {
  return dedupeKeywords(rows.map(row => String(row.keyword)))
}

function buildOpeningPlatePublicIds(rows: OpeningPlateRow[]): string[] {
  const publicIds: string[] = []
  for (const row of rows) {
    const publicId = typeof row.publicId === 'string'
      ? row.publicId.trim()
      : ''
    if (!publicId || publicIds.includes(publicId)) {
      continue
    }
    publicIds.push(publicId)
    if (publicIds.length >= MAX_OPENING_PLATE_POOL_SIZE) {
      break
    }
  }
  return publicIds
}

function ensureOutputImagePath(outputImagesDir: string, fileName: string): string {
  const safeName = path.basename(fileName)
  if (safeName !== fileName) {
    throw new Error(`Unsafe source image filename: ${fileName}`)
  }

  return path.join(outputImagesDir, safeName)
}

export function getLocalImageName(commissionFileName: string, objectKey: string) {
  const extension = path.posix.extname(objectKey).toLowerCase()
  if (!['.jpg', '.jpeg', '.png'].includes(extension)) {
    throw new Error(`不支持的源图扩展名：${objectKey}`)
  }
  const fileName = `${commissionFileName}${extension}`
  ensureOutputImagePath('.', fileName)
  return fileName
}

function compareCodeUnits(left: string, right: string) {
  return left < right
    ? -1
    : left > right
      ? 1
      : 0
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`
  }
  if (value && typeof value === 'object') {
    return `{${Object.entries(value).filter(([, entry]) => entry !== undefined).toSorted(([a], [b]) => compareCodeUnits(a, b)).map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

type SnapshotContentInput = Omit<GeneratedFactSourceContent, 'meta'> & { meta: Omit<GeneratedFactSourceMeta, 'revision'> }
type SnapshotManifestInput = Omit<GeneratedSourceImageManifest, 'meta'> & { meta: Omit<GeneratedFactSourceMeta, 'revision'> }

export function createSnapshot(content: SnapshotContentInput, manifest: SnapshotManifestInput) {
  // 时间和既有 revision 不参与内容身份；数组顺序属于业务数据，必须保留。
  const stableMeta = {
    schemaVersion: content.meta.schemaVersion,
    source: content.meta.source,
    databaseBinding: content.meta.databaseBinding,
    imagesBucket: content.meta.imagesBucket,
  }
  const revision = createHash('sha256').update(canonicalJson({
    content: { ...content, meta: stableMeta },
    manifest: { ...manifest, meta: stableMeta },
  })).digest('hex')
  return {
    content: {
      ...content,
      meta: { ...content.meta, revision },
    },
    manifest: {
      ...manifest,
      meta: { ...manifest.meta, revision },
    },
  }
}

export function verifyExistingSnapshot(outputRoot: string, expectedRevision?: string) {
  const snapshotDir = path.join(outputRoot, factSourceDirectoryName)
  const content = JSON.parse(readFileSync(path.join(snapshotDir, 'content.json'), 'utf8')) as GeneratedFactSourceContent
  const manifest = JSON.parse(readFileSync(path.join(snapshotDir, 'source-images-manifest.json'), 'utf8')) as GeneratedSourceImageManifest
  const revision = createSnapshot(content, manifest).content.meta.revision
  if (content.meta.revision !== revision || manifest.meta.revision !== revision || (expectedRevision && expectedRevision !== revision)) {
    throw new Error('事实源 revision 不匹配，请重新导出完整快照。')
  }
  for (const file of manifest.files) {
    const localName = getLocalImageName(file.commissionFileName, file.objectKey)
    const expectedPath = path.posix.join(imageOutputDirectoryName, localName)
    if (file.relativePath !== expectedPath || hashFile(path.join(outputRoot, expectedPath)) !== file.sha256) {
      throw new Error(`事实源图片校验失败：作品 #${file.commissionId}`)
    }
  }
  return revision
}

function writeJsonFile(filePath: string, payload: unknown) {
  mkdirSync(path.dirname(filePath), { recursive: true })
  writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
}

// Downloaded and reused records must take mimeType from the same source, or meta.revision would depend on whether
// the image happened to be cached locally.
function resolveManifestMimeType(objectKey: string, storedMimeType?: string) {
  const mimeType = storedMimeType || getSourceImageMimeType(objectKey)
  if (!mimeType) {
    throw new Error(`不支持的源图扩展名：${objectKey}`)
  }
  return mimeType
}

export function buildSourceImageFileRecord(
  commissionFileName: string,
  objectKey: string,
  filePath: string,
  commissionId: number,
  storedMimeType?: string,
  precomputed?: { byteSize: number, sha256: string },
): GeneratedSourceImageManifestFile {
  const byteSize = precomputed?.byteSize ?? statSync(filePath).size
  const sha256 = precomputed?.sha256 ?? hashFile(filePath)

  return {
    commissionId,
    commissionFileName,
    objectKey,
    relativePath: path.posix.join(imageOutputDirectoryName, getLocalImageName(commissionFileName, objectKey)),
    mimeType: resolveManifestMimeType(objectKey, storedMimeType),
    byteSize,
    sha256,
  }
}

function buildSourceImageRowMap(rows: SourceImageRow[]) {
  const byId = new Map<number, SourceImageRow>()
  for (const row of rows) {
    if (byId.has(row.commissionId)) {
      throw new Error(`重复的 source_images commission_id：${row.commissionId}`)
    }
    byId.set(row.commissionId, row)
  }
  return byId
}

// 作品缺少 source_images 行属于数据完整性错误而非瞬时失败：必须整体中止导出，
// 不能记入 missing 后继续，否则该作品的图片会从快照里静默消失。
function assertSourceImageMetadataComplete(
  expectedImages: ExpectedSourceImage[],
  sourceImageRowMap: Map<number, SourceImageRow>,
) {
  // Logs of a public repository are public: name works by their integer id, never by the internal asset name,
  // which can carry a date and a creator, including for hidden works.
  const missingIds = expectedImages
    .filter(image => !sourceImageRowMap.has(image.commissionId))
    .map(image => `#${image.commissionId}`)
  if (missingIds.length > 0) {
    throw new Error(`作品缺少 source_images 元数据，无法定位 R2 对象：${missingIds.join(', ')}`)
  }
}

export function resolveReusableSourceImageRecord(
  outputImagesDir: string,
  sourceImageRow?: SourceImageRow,
): GeneratedSourceImageManifestFile | null {
  if (!sourceImageRow) {
    return null
  }

  const localName = getLocalImageName(sourceImageRow.commissionFileName, sourceImageRow.objectKey)
  const outputPath = ensureOutputImagePath(outputImagesDir, localName)
  if (!existsSync(outputPath)) {
    return null
  }

  const fileStats = statSync(outputPath)
  if (fileStats.size !== sourceImageRow.byteSize) {
    return null
  }

  if (hashFile(outputPath) !== sourceImageRow.sha256) {
    return null
  }

  return {
    commissionId: sourceImageRow.commissionId,
    commissionFileName: sourceImageRow.commissionFileName,
    objectKey: sourceImageRow.objectKey,
    relativePath: path.posix.join(imageOutputDirectoryName, localName),
    mimeType: resolveManifestMimeType(sourceImageRow.objectKey, sourceImageRow.mimeType),
    byteSize: sourceImageRow.byteSize,
    sha256: sourceImageRow.sha256,
  }
}

function cleanupStaleSourceImages(outputImagesDir: string, retainedObjectKeys: Set<string>) {
  if (!existsSync(outputImagesDir)) {
    return
  }

  for (const entry of readdirSync(outputImagesDir, { withFileTypes: true })) {
    if (!entry.isFile()) {
      continue
    }

    if (!retainedObjectKeys.has(entry.name)) {
      rmSync(path.join(outputImagesDir, entry.name), { force: true })
    }
  }
}

function buildMeta({
  databaseBinding,
  imagesBucket,
  exportedAt = new Date().toISOString(),
}: {
  databaseBinding: string
  imagesBucket: string
  exportedAt?: string
}): Omit<GeneratedFactSourceMeta, 'revision'> {
  return {
    schemaVersion: GENERATED_FACT_SOURCE_SCHEMA_VERSION,
    source: GENERATED_FACT_SOURCE_SOURCE,
    exportedAt,
    databaseBinding,
    imagesBucket,
  }
}

interface ExpectedSourceImage {
  commissionId: number
  commissionFileName: string
}

function listExpectedSourceImages(characters: CharacterRecord[]): ExpectedSourceImage[] {
  const byId = new Map<number, ExpectedSourceImage>()
  const fileNames = new Set<string>()

  for (const character of characters) {
    for (const commission of character.commissions) {
      if (!Number.isSafeInteger(commission.id) || commission.id <= 0 || byId.has(commission.id)) {
        throw new Error(`事实源作品 ID 无效或重复：${commission.id}`)
      }
      if (fileNames.has(commission.fileName)) {
        throw new Error(`事实源作品 fileName 重复，无法稳定映射本地图片：${commission.fileName}`)
      }
      fileNames.add(commission.fileName)
      byId.set(commission.id, {
        commissionId: commission.id,
        commissionFileName: commission.fileName,
      })
    }
  }

  return [
    ...byId.values(),
  ].toSorted((left, right) => left.commissionFileName.localeCompare(right.commissionFileName))
}

async function downloadSourceImageObject(
  bucketName: string,
  objectKey: string,
  outputPath: string,
) {
  return downloadR2Object({
    bucketName,
    objectKey,
    outputPath,
    wranglerConfigPath,
  })
}

async function exportSourceImages(
  expectedImages: ExpectedSourceImage[],
  options: ExportSourceImagesOptions,
): Promise<ExportSourceImagesResult> {
  mkdirSync(options.outputImagesDir, { recursive: true })
  const stagingDirectory = mkdtempSync(path.join(options.outputImagesDir, '.export-'))
  try {
    const result = await stageSourceImages(expectedImages, options, stagingDirectory)
    if (!result.hasHardFailure) {
      const retainedNames = new Set(result.files.map(file => path.posix.basename(file.relativePath)))
      for (const name of readdirSync(stagingDirectory)) {
        renameSync(path.join(stagingDirectory, name), ensureOutputImagePath(options.outputImagesDir, name))
      }
      cleanupStaleSourceImages(options.outputImagesDir, retainedNames)
    }
    return result
  }
  finally {
    rmSync(stagingDirectory, { recursive: true, force: true })
  }
}

async function stageSourceImages(
  expectedImages: ExpectedSourceImage[],
  { bucketName, outputImagesDir, sourceImageRows }: ExportSourceImagesOptions,
  stagingDirectory: string,
): Promise<ExportSourceImagesResult> {
  const files: GeneratedSourceImageManifestFile[] = []
  const missing: GeneratedSourceImageManifestMissing[] = []
  const sourceImageRowMap = buildSourceImageRowMap(sourceImageRows)
  assertSourceImageMetadataComplete(expectedImages, sourceImageRowMap)
  let downloadedCount = 0
  let reusedCount = 0

  const downloadConcurrency = resolveDownloadConcurrency()
  const resolvedDownloadConcurrency = expectedImages.length === 0
    ? 0
    : Math.min(downloadConcurrency, expectedImages.length)
  console.log(`Materializing ${expectedImages.length} source image(s) (concurrency=${resolvedDownloadConcurrency})...`)

  const taskResults = await mapWithConcurrency(
    expectedImages,
    downloadConcurrency,
    async ({ commissionId, commissionFileName }, index): Promise<ExportSourceImageTaskResult> => {
      const progressLabel = `[${index + 1}/${expectedImages.length}] #${commissionId}`
      const sourceImageRow = sourceImageRowMap.get(commissionId)
      // 完整性已在上方断言；这里的空值判断只为类型收窄。
      if (!sourceImageRow || sourceImageRow.commissionFileName !== commissionFileName) {
        throw new Error(`source_images commission_id ${commissionId} 的文件映射与作品快照不一致。`)
      }
      const reusableRecord = resolveReusableSourceImageRecord(outputImagesDir, sourceImageRow)
      if (reusableRecord) {
        return {
          downloadedCount: 0,
          file: reusableRecord,
          hardFailure: false,
          missing: null,
          reusedCount: 1,
        }
      }

      // R2 对象身份只来自 D1 的 object_key，不再按文件名猜测根目录 key。
      const { objectKey } = sourceImageRow
      console.log(`  ↓ ${progressLabel}`)
      const outputPath = ensureOutputImagePath(stagingDirectory, getLocalImageName(commissionFileName, objectKey))
      const tempOutputPath = `${outputPath}.${process.pid}.${index}.download`
      rmSync(tempOutputPath, { force: true })

      const downloadResult = await downloadSourceImageObject(bucketName, objectKey, tempOutputPath)
      if (downloadResult.ok) {
        const precomputed = downloadResult.byteSize !== undefined && downloadResult.sha256 !== undefined
          ? { byteSize: downloadResult.byteSize, sha256: downloadResult.sha256 }
          : undefined
        const record = buildSourceImageFileRecord(commissionFileName, objectKey, tempOutputPath, commissionId, sourceImageRow.mimeType, precomputed)
        if (sourceImageRow.sha256 === record.sha256 && sourceImageRow.byteSize === record.byteSize) {
          renameSync(tempOutputPath, outputPath)
          console.log(`  ✓ ${progressLabel} -> ${objectKey}`)
          return {
            downloadedCount: 1,
            file: record,
            hardFailure: false,
            missing: null,
            reusedCount: 0,
          }
        }
        rmSync(tempOutputPath, { force: true })
        const mismatchMessage = `图片内容与读取的 D1 快照不一致：作品 #${commissionId}`
        console.error(`  ✗ ${progressLabel}: ${mismatchMessage}`)
        return {
          downloadedCount: 0,
          file: null,
          hardFailure: true,
          missing: {
            commissionId,
            commissionFileName,
            candidateObjectKeys: [objectKey],
            reason: 'download_failed',
            message: mismatchMessage,
          },
          reusedCount: 0,
        }
      }

      rmSync(tempOutputPath, { force: true })

      if (!downloadResult.missing) {
        console.error(`  ✗ ${progressLabel}: ${downloadResult.message}`)
        return {
          downloadedCount: 0,
          file: null,
          hardFailure: true,
          missing: {
            commissionId,
            commissionFileName,
            candidateObjectKeys: [objectKey],
            reason: 'download_failed',
            message: downloadResult.message || undefined,
          },
          reusedCount: 0,
        }
      }

      console.error(`  ✗ ${progressLabel}: no candidate found in R2`)
      return {
        downloadedCount: 0,
        file: null,
        hardFailure: true,
        missing: {
          commissionId,
          commissionFileName,
          candidateObjectKeys: [objectKey],
          reason: 'not_found',
        },
        reusedCount: 0,
      }
    },
  )

  let hasHardFailure = false
  for (const result of taskResults) {
    if (result.file) {
      files.push(result.file)
    }

    if (result.missing) {
      missing.push(result.missing)
    }

    downloadedCount += result.downloadedCount
    reusedCount += result.reusedCount
    hasHardFailure = hasHardFailure || result.hardFailure
  }

  return {
    files,
    missing,
    hasHardFailure,
    downloadedCount,
    reusedCount,
  }
}

const factSourceSnapshotTables = [
  {
    fields: ['id', 'name', 'status', 'sortOrder'],
    query: 'SELECT id, name, status, sort_order as sortOrder FROM characters ORDER BY sort_order ASC, id ASC',
  },
  {
    fields: [
      'id',
      'publicId',
      'characterId',
      'commissionDate',
      'creatorName',
      'workGroupId',
      'partNumber',
      'fileName',
      'links',
      'design',
      'description',
      'hidden',
      'keyword',
    ],
    query: 'SELECT id, public_id as publicId, character_id as characterId, commission_date as commissionDate, creator_name as creatorName, work_group_id as workGroupId, part_number as partNumber, file_name as fileName, links, design, description, hidden, keyword FROM commissions ORDER BY character_id ASC, commission_date DESC, id DESC',
  },
  {
    fields: ['creatorName', 'aliasesJson'],
    query: 'SELECT creator_name as creatorName, aliases as aliasesJson FROM creator_aliases ORDER BY creator_name ASC',
  },
  {
    fields: ['characterName', 'aliasesJson'],
    query: 'SELECT character_name as characterName, aliases as aliasesJson FROM character_aliases ORDER BY character_name ASC',
  },
  {
    fields: ['baseKeyword', 'aliasesJson'],
    query: 'SELECT base_keyword as baseKeyword, aliases as aliasesJson FROM keyword_aliases ORDER BY base_keyword ASC',
  },
  {
    fields: ['keyword', 'sortOrder'],
    query: 'SELECT keyword, sort_order as sortOrder FROM home_featured_search_keywords ORDER BY sort_order ASC, keyword ASC',
  },
  {
    fields: [
      'commissionId',
      'commissionFileName',
      'objectKey',
      'mimeType',
      'byteSize',
      'sha256',
    ],
    query: 'SELECT commissions.id as commissionId, commissions.file_name as commissionFileName, COALESCE(si_id.object_key, si_fn.object_key) as objectKey, COALESCE(si_id.mime_type, si_fn.mime_type) as mimeType, COALESCE(si_id.byte_size, si_fn.byte_size) as byteSize, COALESCE(si_id.sha256, si_fn.sha256) as sha256 FROM commissions LEFT JOIN source_images si_id ON si_id.commission_id = commissions.id LEFT JOIN source_images si_fn ON si_id.commission_id IS NULL AND si_fn.commission_id IS NULL AND si_fn.commission_file_name = commissions.file_name WHERE COALESCE(si_id.object_key, si_fn.object_key) IS NOT NULL ORDER BY commissions.id ASC',
  },
  {
    fields: ['publicId'],
    query: `SELECT commissions.public_id as publicId FROM home_opening_plate_pool JOIN commissions ON commissions.id = home_opening_plate_pool.commission_id LEFT JOIN source_images si_id ON si_id.commission_id = commissions.id LEFT JOIN source_images si_fn ON si_id.commission_id IS NULL AND si_fn.commission_id IS NULL AND si_fn.commission_file_name = commissions.file_name WHERE commissions.hidden = 0 AND COALESCE(si_id.object_key, si_fn.object_key) IS NOT NULL ORDER BY home_opening_plate_pool.sort_order ASC LIMIT ${MAX_OPENING_PLATE_POOL_SIZE}`,
  },
]

const legacyOpeningPlateSnapshotTable = {
  fields: ['publicId'],
  query: 'SELECT commissions.public_id as publicId FROM home_opening_plate JOIN commissions ON commissions.id = home_opening_plate.commission_id LEFT JOIN source_images si_id ON si_id.commission_id = commissions.id LEFT JOIN source_images si_fn ON si_id.commission_id IS NULL AND si_fn.commission_id IS NULL AND si_fn.commission_file_name = commissions.file_name WHERE home_opening_plate.singleton_id = 1 AND commissions.hidden = 0 AND COALESCE(si_id.object_key, si_fn.object_key) IS NOT NULL LIMIT 1',
}

function buildSnapshotSql(tables: Array<{ fields: string[], query: string }>) {
  return `SELECT ${tables.map(({ fields, query }, index) =>
    `(SELECT json_group_array(json_object(${fields.map(field => `'${field}', ${field}`).join(', ')})) FROM (${query})) AS table${index}`,
  ).join(', ')}`
}

// 一个 SELECT 读取全部 D1 表，避免跨语句拼接不同时间的业务状态。
export const factSourceSnapshotSql = buildSnapshotSql(factSourceSnapshotTables)

// Read-only fallback snapshot for remote D1 instances with migration 0006 applied but before migration 0007 creates home_opening_plate_pool.
export const factSourceSnapshotSqlWithLegacyOpeningPlate = buildSnapshotSql([
  ...factSourceSnapshotTables.slice(0, -1),
  legacyOpeningPlateSnapshotTable,
])

// Read-only fallback snapshot for remote D1 instances before migration 0006 creates home_opening_plate.
export const factSourceSnapshotSqlWithoutOpeningPlate = buildSnapshotSql(factSourceSnapshotTables.slice(0, -1))

function isMissingHomeOpeningPlatePoolTableError(error: unknown) {
  const message = error instanceof Error
    ? error.message
    : String(error)
  return /no such table:\s*home_opening_plate_pool\b/i.test(message)
}

function isMissingHomeOpeningPlateTableError(error: unknown) {
  const message = error instanceof Error
    ? error.message
    : String(error)
  return /no such table:\s*home_opening_plate\b/i.test(message)
}

function loadRemoteFactSource({
  databaseBinding,
  usePreview,
}: {
  databaseBinding: string
  usePreview: boolean
}): Omit<GeneratedFactSourceContent, 'meta'> & { sourceImages: SourceImageRow[] } {
  let snapshotRows: unknown[][]
  let hasOpeningPlateTable = true
  try {
    snapshotRows = executeRemoteStatements([factSourceSnapshotSql], { databaseBinding, usePreview })
  }
  catch (error) {
    if (isMissingHomeOpeningPlatePoolTableError(error)) {
      try {
        snapshotRows = executeRemoteStatements([factSourceSnapshotSqlWithLegacyOpeningPlate], { databaseBinding, usePreview })
      }
      catch (legacyError) {
        if (!isMissingHomeOpeningPlateTableError(legacyError)) {
          throw legacyError
        }
        hasOpeningPlateTable = false
        snapshotRows = executeRemoteStatements([factSourceSnapshotSqlWithoutOpeningPlate], { databaseBinding, usePreview })
      }
    }
    else {
      throw error
    }
  }

  const snapshot = snapshotRows[0]?.[0] as Record<string, string> | undefined
  if (!snapshot) {
    throw new Error('D1 未返回完整事实源快照。')
  }

  const [
    rawCharacterRows,
    rawCommissionRows,
    rawCreatorAliasRows,
    rawCharacterAliasRows,
    rawKeywordAliasRows,
    rawFeaturedKeywordRows,
    rawSourceImageRows,
    rawOpeningPlateRows = [],
  ] = factSourceSnapshotTables.map((_, index) => (
    !hasOpeningPlateTable && index === factSourceSnapshotTables.length - 1
      ? []
      : JSON.parse(snapshot[`table${index}`]) as unknown[]
  ))

  const characters = buildCharacterRecords(
    rawCharacterRows as CharacterRow[],
    rawCommissionRows as CommissionRow[],
  )
  const openingPlatePublicIds = buildOpeningPlatePublicIds(rawOpeningPlateRows as OpeningPlateRow[])

  return {
    characters,
    creatorAliases: buildCreatorAliases(rawCreatorAliasRows as CreatorAliasRow[]),
    characterAliases: buildCharacterAliases(rawCharacterAliasRows as CharacterAliasRow[]),
    keywordAliases: buildKeywordAliases(rawKeywordAliasRows as KeywordAliasRow[]),
    featuredSearchKeywords: buildFeaturedSearchKeywords(rawFeaturedKeywordRows as FeaturedKeywordRow[]),
    openingPlatePublicId: openingPlatePublicIds[0] ?? null,
    openingPlatePublicIds,
    sourceImages: (rawSourceImageRows as SourceImageRow[]).map(row => ({
      byteSize: Number(row.byteSize),
      commissionId: Number(row.commissionId),
      commissionFileName: String(row.commissionFileName),
      mimeType: String(row.mimeType),
      objectKey: String(row.objectKey),
      sha256: String(row.sha256),
    })),
  }
}

export async function main(argv: string[] = process.argv.slice(2)) {
  const { outputRoot, usePreview } = parseArgs(argv)
  if (process.env.FACT_SOURCE_USE_EXISTING_SNAPSHOT === '1') {
    console.log(`复用已校验事实源快照 revision=${verifyExistingSnapshot(outputRoot, process.env.WEB_BUILD_CACHE_TOKEN)}`)
    return
  }
  const factSourceDir = path.join(outputRoot, factSourceDirectoryName)
  const outputImagesDir = path.join(outputRoot, imageOutputDirectoryName)

  // Sampled before each D1 SELECT whose result is exported, so confirmation cannot accept a
  // snapshot whose read began before a publish request (the retry re-read samples again).
  let snapshotReadStartedAt = new Date().toISOString()
  // A replace-image commits D1 before deleting the old R2 object, so an exporter that read the
  // pre-replacement snapshot can 404 on the old key; re-read D1 once and retry to close that window.
  // A hash/size mismatch is not that race (versioned keys are immutable) and stays a hard failure.
  let factSource = loadRemoteFactSource({
    databaseBinding: defaultDatabaseBinding,
    usePreview,
  })
  let imageExport = await exportSourceImages(listExpectedSourceImages(factSource.characters), {
    bucketName: defaultBucketName,
    outputImagesDir,
    sourceImageRows: factSource.sourceImages,
  })

  if (imageExport.missing.some(entry => entry.reason === 'not_found')) {
    console.log('R2 缺少部分 object_key（可能刚换图），重取一次 D1 快照后重试导出。')
    snapshotReadStartedAt = new Date().toISOString()
    factSource = loadRemoteFactSource({
      databaseBinding: defaultDatabaseBinding,
      usePreview,
    })
    imageExport = await exportSourceImages(listExpectedSourceImages(factSource.characters), {
      bucketName: defaultBucketName,
      outputImagesDir,
      sourceImageRows: factSource.sourceImages,
    })
  }

  if (imageExport.hasHardFailure) {
    throw new Error('图片导出失败，未提交新的事实源快照。')
  }

  const meta = buildMeta({
    databaseBinding: defaultDatabaseBinding,
    imagesBucket: defaultBucketName,
    exportedAt: snapshotReadStartedAt,
  })
  const content = {
    meta,
    characters: factSource.characters,
    creatorAliases: factSource.creatorAliases,
    characterAliases: factSource.characterAliases,
    keywordAliases: factSource.keywordAliases,
    featuredSearchKeywords: factSource.featuredSearchKeywords,
    openingPlatePublicId: factSource.openingPlatePublicId,
    openingPlatePublicIds: factSource.openingPlatePublicIds,
  } satisfies SnapshotContentInput
  const snapshot = createSnapshot(content, { meta, files: imageExport.files, missing: imageExport.missing })
  writeJsonFile(path.join(factSourceDir, 'content.json'), snapshot.content)
  writeJsonFile(path.join(factSourceDir, 'source-images-manifest.json'), snapshot.manifest)

  console.log(
    [
      `Exported generated fact source to ${outputRoot}`,
      `revision=${snapshot.content.meta.revision}`,
      `characters=${factSource.characters.length}`,
      `creatorAliases=${factSource.creatorAliases.length}`,
      `characterAliases=${factSource.characterAliases.length}`,
      `keywordAliases=${factSource.keywordAliases.length}`,
      `featuredKeywords=${factSource.featuredSearchKeywords.length}`,
      `openingPlate=${factSource.openingPlatePublicIds.length > 0
        ? factSource.openingPlatePublicIds.join(',')
        : 'auto'}`,
      `materializedImages=${imageExport.files.length}`,
      `downloadedImages=${imageExport.downloadedCount}`,
      `reusedImages=${imageExport.reusedCount}`,
      `missingImages=${imageExport.missing.length}`,
    ].join(' | '),
  )
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error) => {
    console.error(error instanceof Error
      ? error.message
      : String(error))
    process.exitCode = 1
  })
}
