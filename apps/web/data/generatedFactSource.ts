import type {
  GeneratedFactSourceContent,
  GeneratedSourceImageManifest,
} from '@commission-index/domain'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import {
  CANONICAL_UUID_PATTERN,
  GENERATED_FACT_SOURCE_SCHEMA_VERSION,
  MAX_OPENING_PLATE_POOL_SIZE,
} from '@commission-index/domain'

const isDevelopment = process.env.NODE_ENV === 'development'
const generatedDirectoryName = 'generated'
const factSourceDirectoryName = 'fact-source'

let cachedFactSourceContent: GeneratedFactSourceContent | null = null
let cachedSourceImageManifest: GeneratedSourceImageManifest | null = null

/**
 * `FACT_SOURCE_DIR` (visual fixture mode) is absolute, or relative to `apps/web`. The web dev server runs with
 * cwd `apps/web` while repo-root scripts run with the repo root, so a relative value is anchored to `apps/web`
 * either way. When set it is the only source: no fallback to `generated/`, so a real export can never leak in.
 */
function resolveFactSourceDirOverride(): string | null {
  const configured = process.env.FACT_SOURCE_DIR?.trim()
  if (!configured) {
    return null
  }
  if (path.isAbsolute(configured)) {
    return configured
  }
  const cwd = process.cwd()
  const webRoot = fs.existsSync(path.join(cwd, 'astro.config.ts'))
    ? cwd
    : path.join(cwd, 'apps', 'web')
  return path.resolve(webRoot, configured)
}

export function resolveGeneratedFactSourcePath(fileName: string) {
  const overrideDir = resolveFactSourceDirOverride()
  if (overrideDir) {
    return path.join(overrideDir, factSourceDirectoryName, fileName)
  }

  const cwdPath = path.join(process.cwd(), generatedDirectoryName, factSourceDirectoryName, fileName)
  if (fs.existsSync(cwdPath)) {
    return cwdPath
  }

  const workspacePath = path.join(
    process.cwd(),
    'apps',
    'web',
    generatedDirectoryName,
    factSourceDirectoryName,
    fileName,
  )
  if (fs.existsSync(workspacePath)) {
    return workspacePath
  }

  return cwdPath
}

function hasGeneratedFactSourceFile(fileName: string) {
  return fs.existsSync(resolveGeneratedFactSourcePath(fileName))
}

function readGeneratedJsonFile<T>(fileName: string): T {
  const filePath = resolveGeneratedFactSourcePath(fileName)
  if (!hasGeneratedFactSourceFile(fileName)) {
    throw new Error(
      `Generated fact source file not found at ${filePath}. Run \`pnpm run web:fact-source:export\` or \`pnpm run build:web\` first.`,
    )
  }

  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T
  }
  catch (error) {
    const message = error instanceof Error
      ? error.message
      : String(error)
    throw new Error(`Failed to parse generated fact source file ${filePath}: ${message}`)
  }
}

function isCommissionDate(value: unknown): value is string | null {
  if (value === null) {
    return true
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false
  }

  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function validateGeneratedFactSourceSnapshot(
  contentValue: unknown,
  manifestValue: unknown,
): asserts contentValue is GeneratedFactSourceContent {
  if (!isRecord(contentValue)) {
    throw new Error('Generated fact-source content has an invalid shape.')
  }
  const contentMeta = contentValue.meta
  if (!isRecord(contentMeta)) {
    throw new Error('Generated fact-source content has an invalid shape.')
  }
  const content = contentValue
  if (contentMeta.schemaVersion !== GENERATED_FACT_SOURCE_SCHEMA_VERSION) {
    throw new Error(`Unsupported generated fact-source schema version: ${contentMeta.schemaVersion}`)
  }
  if (!Array.isArray(content.characters)) {
    throw new TypeError('Generated fact-source content has an invalid characters list.')
  }
  if (
    Object.hasOwn(content, 'openingPlatePublicId')
    && content.openingPlatePublicId !== null
    && content.openingPlatePublicId !== undefined
    && (typeof content.openingPlatePublicId !== 'string' || !CANONICAL_UUID_PATTERN.test(content.openingPlatePublicId))
  ) {
    throw new Error(`Invalid openingPlatePublicId in generated fact source: ${String(content.openingPlatePublicId)}`)
  }
  if (
    Object.hasOwn(content, 'openingPlatePublicIds')
    && content.openingPlatePublicIds !== undefined
  ) {
    if (!Array.isArray(content.openingPlatePublicIds) || content.openingPlatePublicIds.length > MAX_OPENING_PLATE_POOL_SIZE) {
      throw new Error(
        `Invalid openingPlatePublicIds in generated fact source: expected an array of up to ${MAX_OPENING_PLATE_POOL_SIZE} UUIDs.`,
      )
    }
    const seenOpeningPlateIds = new Set<string>()
    for (const entry of content.openingPlatePublicIds) {
      if (
        typeof entry !== 'string'
        || !CANONICAL_UUID_PATTERN.test(entry)
        || seenOpeningPlateIds.has(entry)
      ) {
        throw new Error(`Invalid or duplicate openingPlatePublicIds entry in generated fact source: ${String(entry)}`)
      }
      seenOpeningPlateIds.add(entry)
    }
  }

  const ids = new Set<number>()
  const publicIds = new Set<string>()
  const characterIds = new Set<number>()
  const characterNames = new Set<string>()
  const fileNameById = new Map<number, string>()
  for (const character of content.characters) {
    if (!isRecord(character) || !Array.isArray(character.commissions)) {
      throw new Error('Generated fact-source content has an invalid character record.')
    }
    // Section anchors fall back to `character-<id>` and are keyed by name (D1: integer primary key, name NOT NULL UNIQUE).
    const characterId = character.id
    if (!Number.isSafeInteger(characterId) || (characterId as number) <= 0 || characterIds.has(characterId as number)) {
      throw new Error(`Invalid or duplicate character ID in generated fact source: ${characterId}`)
    }
    if (typeof character.name !== 'string' || characterNames.has(character.name)) {
      throw new Error(`Invalid or duplicate character name for character ID ${characterId}`)
    }
    characterIds.add(characterId as number)
    characterNames.add(character.name)
    for (const commission of character.commissions) {
      if (!isRecord(commission)) {
        throw new Error('Generated fact-source content has an invalid commission record.')
      }
      const id = commission.id
      if (!Number.isSafeInteger(id) || (id as number) <= 0 || ids.has(id as number)) {
        throw new Error(`Invalid or duplicate commission ID in generated fact source: ${id}`)
      }
      const publicId = commission.publicId
      if (typeof publicId !== 'string' || !CANONICAL_UUID_PATTERN.test(publicId) || publicIds.has(publicId)) {
        throw new Error(`Invalid or duplicate public commission ID in generated fact source: ${publicId}`)
      }
      if (!Object.hasOwn(commission, 'commissionDate') || !isCommissionDate(commission.commissionDate)) {
        throw new Error(`Invalid commission date for ID ${id}`)
      }
      if (!Object.hasOwn(commission, 'creatorName') || (commission.creatorName !== null && typeof commission.creatorName !== 'string')) {
        throw new Error(`Invalid creator name for ID ${id}`)
      }
      if (commission.seriesKey != null && typeof commission.seriesKey !== 'string') {
        throw new Error(`Invalid legacy series key for ID ${id}`)
      }
      if (commission.seriesOrder != null && typeof commission.seriesOrder !== 'string') {
        throw new Error(`Invalid legacy series order for ID ${id}`)
      }
      const workGroupId = commission.workGroupId
      const partNumber = commission.partNumber
      if (!Object.hasOwn(commission, 'workGroupId') || (workGroupId !== null && (typeof workGroupId !== 'string' || !CANONICAL_UUID_PATTERN.test(workGroupId)))) {
        throw new Error(`Invalid work group ID for commission ID ${id}`)
      }
      if (!Object.hasOwn(commission, 'partNumber') || (partNumber !== null && (!Number.isSafeInteger(partNumber) || (partNumber as number) <= 0))) {
        throw new Error(`Invalid part number for commission ID ${id}`)
      }
      if ((workGroupId === null) !== (partNumber === null)) {
        throw new Error(`Work group ID and part number must be set together for commission ID ${id}`)
      }
      if (commission.legacySeriesKind != null && commission.legacySeriesKind !== 'preview') {
        throw new Error(`Invalid legacy series kind for commission ID ${id}`)
      }
      if (typeof commission.fileName !== 'string' || !commission.fileName) {
        throw new Error(`Invalid source-image key for ID ${id}`)
      }
      ids.add(id as number)
      publicIds.add(publicId)
      fileNameById.set(id as number, commission.fileName)
    }
  }

  if (!isRecord(manifestValue)) {
    throw new Error('Generated source-image manifest has an invalid shape.')
  }
  const manifestMeta = manifestValue.meta
  if (!isRecord(manifestMeta)) {
    throw new Error('Generated source-image manifest has an invalid shape.')
  }
  const manifest = manifestValue
  if (manifestMeta.schemaVersion !== GENERATED_FACT_SOURCE_SCHEMA_VERSION) {
    throw new Error(`Unsupported source-image manifest schema version: ${manifestMeta.schemaVersion}`)
  }
  if (typeof contentMeta.revision !== 'string' || typeof manifestMeta.revision !== 'string' || contentMeta.revision !== manifestMeta.revision) {
    throw new Error('Generated fact-source content and source-image manifest revisions do not match.')
  }
  if (!Array.isArray(manifest.files) || !Array.isArray(manifest.missing)) {
    throw new TypeError('Generated source-image manifest has an invalid files list.')
  }
  const imageIds = new Set<number>()
  const imageFileNames = new Set<string>()
  for (const image of [
    ...manifest.files,
    ...manifest.missing,
  ]) {
    if (!isRecord(image) || !Number.isSafeInteger(image.commissionId) || (image.commissionId as number) <= 0) {
      throw new Error('Generated source-image manifest has an invalid commission ID.')
    }
    const id = image.commissionId as number
    const fileName = image.commissionFileName
    if (imageIds.has(id)) {
      throw new Error(`Duplicate source-image manifest commission ID: ${id}`)
    }
    if (typeof fileName !== 'string' || fileName !== fileNameById.get(id)) {
      throw new Error(`Source-image manifest mapping does not match commission ID ${id}.`)
    }
    if (imageFileNames.has(fileName)) {
      throw new Error(`Duplicate source-image manifest fileName: ${fileName}`)
    }
    imageIds.add(id)
    imageFileNames.add(fileName)
  }
  if (imageIds.size !== fileNameById.size) {
    throw new Error('Source-image manifest does not cover every commission ID.')
  }
}

export function getGeneratedFactSourceContent(): GeneratedFactSourceContent {
  if (!isDevelopment && cachedFactSourceContent) {
    return cachedFactSourceContent
  }

  const content = readGeneratedJsonFile<GeneratedFactSourceContent>('content.json')
  const manifest = readGeneratedJsonFile<GeneratedSourceImageManifest>('source-images-manifest.json')
  validateGeneratedFactSourceSnapshot(content, manifest)
  cachedSourceImageManifest = manifest
  if (!isDevelopment) {
    cachedFactSourceContent = content
  }
  return content
}

export function getGeneratedSourceImageManifest(): GeneratedSourceImageManifest {
  if (!isDevelopment && cachedSourceImageManifest) {
    return cachedSourceImageManifest
  }
  getGeneratedFactSourceContent()
  return cachedSourceImageManifest!
}

/** IDs of commissions flagged `Hidden`; their source images must never enter the build graph. */
export function collectHiddenCommissionIds(content: GeneratedFactSourceContent): Set<number> {
  return new Set(
    content.characters.flatMap(character => character.commissions)
      .filter(commission => commission.Hidden === true)
      .map(commission => commission.id),
  )
}
