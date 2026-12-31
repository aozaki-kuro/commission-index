import type {
  CreatorAliasEntry,
  KeywordAliasEntry,
} from './aliases'
import type { CharacterRecord } from './content'
import { CANONICAL_UUID_PATTERN } from './uuid'

export const GENERATED_FACT_SOURCE_SCHEMA_VERSION = 4 as const
export const GENERATED_FACT_SOURCE_SOURCE = 'remote-admin-fact-source' as const
export const MAX_OPENING_PLATE_POOL_SIZE = 5 as const

export interface GeneratedFactSourceMeta {
  schemaVersion: typeof GENERATED_FACT_SOURCE_SCHEMA_VERSION
  source: typeof GENERATED_FACT_SOURCE_SOURCE
  exportedAt: string
  revision: string
  databaseBinding: string
  imagesBucket: string
}

export interface GeneratedFactSourceContent {
  meta: GeneratedFactSourceMeta
  characters: CharacterRecord[]
  creatorAliases: CreatorAliasEntry[]
  keywordAliases: KeywordAliasEntry[]
  featuredSearchKeywords: string[]
  openingPlatePublicId: string | null
  openingPlatePublicIds: string[]
}

export interface GeneratedSourceImageManifestFile {
  /** D1 内部关联键；不用于公开页面身份。 */
  commissionId: number
  commissionFileName: string
  objectKey: string
  relativePath: string
  mimeType: string
  byteSize: number | null
  sha256: string
}

export interface GeneratedSourceImageManifestMissing {
  commissionId: number
  commissionFileName: string
  candidateObjectKeys: string[]
  reason: 'not_found' | 'download_failed'
  message?: string
}

export interface GeneratedSourceImageManifest {
  meta: GeneratedFactSourceMeta
  files: GeneratedSourceImageManifestFile[]
  missing: GeneratedSourceImageManifestMissing[]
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
    if (!Object.hasOwn(character, 'nameJa') || (character.nameJa !== null && typeof character.nameJa !== 'string')) {
      throw new Error(`Invalid nameJa for character ID ${characterId}`)
    }
    if (!Object.hasOwn(character, 'nameZhTw') || (character.nameZhTw !== null && typeof character.nameZhTw !== 'string')) {
      throw new Error(`Invalid nameZhTw for character ID ${characterId}`)
    }
    if (
      !Object.hasOwn(character, 'searchAliases')
      || !Array.isArray(character.searchAliases)
      || character.searchAliases.some(alias => typeof alias !== 'string')
    ) {
      throw new Error(`Invalid searchAliases for character ID ${characterId}`)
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
