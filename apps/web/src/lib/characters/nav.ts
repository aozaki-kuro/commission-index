import type { CharacterNavItem } from '@commission-index/domain'
import fs from 'node:fs'
import process from 'node:process'
import { getGeneratedFactSourceContent, resolveGeneratedFactSourcePath } from '@data/generatedFactSource'
import { kebabCase } from '@lib/utils/strings'

interface CharacterIdentity {
  id: number
  name: string
  sortOrder?: number
}

interface CommissionAnchorIdentity {
  id?: number
  publicId: string
  commissionDate?: string | null
  Hidden?: boolean
}

interface CharacterCommissionAnchorInput extends CharacterIdentity {
  commissions: readonly CommissionAnchorIdentity[]
}

export type { CharacterNavItem }

const MIN_COMMISSION_SHORT_HASH_LENGTH = 7

const STATIC_PAGE_IDS = [
  '--------Description--------',
  'introduction',
  'age-gate-title',
  'age-gate-description',
  'home-controls',
  'character-list',
  'mobile-character-menu',
  'mobile-active-characters',
  'mobile-archived-characters',
  'commission-search',
  'commission-search-input',
  'search-suggestion-list',
  'search-active-bar',
  'search-active-edit',
  'search-active-query-text',
  'search-active-count',
  'search-panel-count',
  'search-panel-clear',
  'search-panel-empty-hint',
  'search-clear',
  'search-popular-keywords',
  'search-keyword-list',
  'search-browse-trigger',
  'search-browse-popover',
  'search-live-region',
  '--------Commissions--------',
] as const

function normalizeCompactPublicId(publicId: string): string {
  return publicId.replaceAll('-', '').trim().toLowerCase()
}

function formatCommissionShortHash(publicId: string): string {
  const compact = normalizeCompactPublicId(publicId)
  return (compact || publicId.trim().toLowerCase()).slice(0, MIN_COMMISSION_SHORT_HASH_LENGTH)
}

/**
 * Create a slug used for section anchors. Not an id on its own: it can be empty or shared by several names,
 * so anchors go through getCharacterSectionId.
 */
export const getCharacterSlug = (name: string): string => kebabCase(name)

/**
 * Assigns every character a non-empty, unique section id keyed by canonical `character.id`.
 * Slugs are derived strictly from the English canonical `character.name` so every existing
 * `#slug` and RSS permalink remains 100% stable across locales; empty/colliding slugs fall back
 * to `character-<id>`, which survives renames.
 */
export function buildCharacterSectionIds(characters: readonly CharacterIdentity[]): Map<number, string> {
  const ordered = characters.toSorted((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
  const ids = new Map<number, string>()
  const taken = new Set<string>()
  const needsFallback: CharacterIdentity[] = []

  for (const character of ordered) {
    const slug = getCharacterSlug(character.name)
    if (slug && !taken.has(slug)) {
      taken.add(slug)
      ids.set(character.id, slug)
    }
    else {
      needsFallback.push(character)
    }
  }
  // Fallbacks are assigned after every slug, so a name that slugs to `character-<n>` keeps its existing id.
  for (const character of needsFallback) {
    const base = `character-${character.id}`
    let id = base
    for (let suffix = 2; taken.has(id); suffix += 1) {
      id = `${base}-${suffix}`
    }
    taken.add(id)
    ids.set(character.id, id)
  }
  return ids
}

/**
 * Assigns each visible commission a unique GitHub-style short hash (minimum 7 hex chars), extending the prefix when
 * another visible commission shares it or when `<sectionId>-<hash>` collides with a reserved DOM id. Hidden
 * commissions are excluded so they cannot alter public anchor lengths.
 */
function buildCommissionShortHashes(
  characters: readonly CharacterCommissionAnchorInput[],
  existingSectionIds?: ReadonlyMap<number, string>,
): Map<string, string> {
  const sectionIds = existingSectionIds ?? buildCharacterSectionIds(characters)
  const reservedIds = new Set<string>(STATIC_PAGE_IDS)
  const visibleEntries: Array<{
    id?: number
    publicId: string
    compactId: string
    sectionId: string
  }> = []

  for (const character of characters) {
    const sectionId = sectionIds.get(character.id) ?? fallbackSectionId(character.name)
    reservedIds.add(sectionId)
    reservedIds.add(`title-${sectionId}`)

    for (const commission of character.commissions) {
      if (commission.Hidden === true)
        continue

      const compactDate = commission.commissionDate?.replaceAll('-', '') ?? ''
      if (compactDate) {
        const year = commission.commissionDate!.slice(0, 4)
        reservedIds.add(`timeline-year-${year}`)
        reservedIds.add(`title-timeline-year-${year}`)
        reservedIds.add(`${sectionId}-${compactDate}`)
      }

      visibleEntries.push({
        id: commission.id,
        publicId: commission.publicId,
        compactId: normalizeCompactPublicId(commission.publicId),
        sectionId,
      })
    }
  }

  visibleEntries.sort((a, b) => (a.id ?? 0) - (b.id ?? 0) || a.publicId.localeCompare(b.publicId))

  const prefixCounts = new Map<string, number>()
  for (const entry of visibleEntries) {
    const minLen = Math.min(MIN_COMMISSION_SHORT_HASH_LENGTH, entry.compactId.length)
    for (let len = minLen; len <= entry.compactId.length; len += 1) {
      const prefix = entry.compactId.slice(0, len)
      prefixCounts.set(prefix, (prefixCounts.get(prefix) ?? 0) + 1)
    }
  }

  const shortHashes = new Map<string, string>()
  const usedAnchors = new Set<string>()
  for (const entry of visibleEntries) {
    const minLen = Math.min(MIN_COMMISSION_SHORT_HASH_LENGTH, entry.compactId.length)
    let chosenShortHash = ''
    let chosenAnchor = ''

    for (let len = minLen; len <= entry.compactId.length; len += 1) {
      if (len === 0)
        continue
      const prefix = entry.compactId.slice(0, len)
      if ((prefixCounts.get(prefix) ?? 0) > 1 && len < entry.compactId.length)
        continue
      const candidateAnchor = `${entry.sectionId}-${prefix}`
      if (!reservedIds.has(candidateAnchor) && !usedAnchors.has(candidateAnchor)) {
        chosenShortHash = prefix
        chosenAnchor = candidateAnchor
        break
      }
    }

    if (!chosenAnchor) {
      const baseHash = entry.compactId || entry.publicId.trim().toLowerCase() || 'entry'
      for (let suffix = 2; ; suffix += 1) {
        const candidateShortHash = `${baseHash}-${suffix}`
        const candidateAnchor = `${entry.sectionId}-${candidateShortHash}`
        if (!reservedIds.has(candidateAnchor) && !usedAnchors.has(candidateAnchor)) {
          chosenShortHash = candidateShortHash
          chosenAnchor = candidateAnchor
          break
        }
      }
    }

    usedAnchors.add(chosenAnchor)
    shortHashes.set(entry.publicId, chosenShortHash)
  }

  return shortHashes
}

/**
 * Returns `<sectionId>-<shortHash>` for every visible commission.
 */
export function buildCommissionEntryAnchorIds(
  characters: readonly CharacterCommissionAnchorInput[],
): Map<string, string> {
  const sectionIds = buildCharacterSectionIds(characters)
  const shortHashes = buildCommissionShortHashes(characters, sectionIds)
  const anchors = new Map<string, string>()

  for (const character of characters) {
    const sectionId = sectionIds.get(character.id) ?? fallbackSectionId(character.name)
    for (const commission of character.commissions) {
      if (commission.Hidden === true)
        continue
      const shortHash = shortHashes.get(commission.publicId)
      if (shortHash) {
        anchors.set(commission.publicId, `${sectionId}-${shortHash}`)
      }
    }
  }

  return anchors
}

const EMPTY_FACT_SOURCE_ANCHORS = {
  key: '',
  sectionIdsById: new Map<number, string>(),
  sectionIdsByName: new Map<string, string>(),
  shortHashes: new Map<string, string>(),
}
let cachedFactSourceAnchors: {
  key: string
  sectionIdsById: Map<number, string>
  sectionIdsByName: Map<string, string>
  shortHashes: Map<string, string>
} | null = null

const isDevelopment = process.env.NODE_ENV === 'development'

function readFactSourceAnchors() {
  // Unit tests pass synthetic character lists/IDs and must never read ambient on-disk fact-source files.
  if (process.env.VITEST) {
    return EMPTY_FACT_SOURCE_ANCHORS
  }
  if (!isDevelopment && cachedFactSourceAnchors) {
    return cachedFactSourceAnchors
  }

  const contentPath = resolveGeneratedFactSourcePath('content.json')
  // Unit tests run without an export; the build always has one, since export precedes it.
  if (!fs.existsSync(contentPath))
    return EMPTY_FACT_SOURCE_ANCHORS
  // Dev re-reads the fact source on every call, and this runs once per rendered anchor: key on the file instead.
  const key = isDevelopment
    ? `${contentPath}:${fs.statSync(contentPath).mtimeMs}`
    : contentPath
  if (cachedFactSourceAnchors?.key !== key) {
    const characters = getGeneratedFactSourceContent().characters
    const sectionIdsById = buildCharacterSectionIds(characters)
    const sectionIdsByName = new Map<string, string>()
    for (const character of characters) {
      const sectionId = sectionIdsById.get(character.id)
      if (sectionId) {
        sectionIdsByName.set(character.name, sectionId)
      }
    }
    cachedFactSourceAnchors = {
      key,
      sectionIdsById,
      sectionIdsByName,
      shortHashes: buildCommissionShortHashes(characters, sectionIdsById),
    }
  }
  return cachedFactSourceAnchors
}

/**
 * Names outside the fact source (e.g. the intro block) keep their slug; an empty slug falls back to the name with
 * whitespace dashed, which is a valid HTML id and still unique per name.
 */
function fallbackSectionId(name: string): string {
  return getCharacterSlug(name) || `character-${name.trim().replace(/\s+/g, '-')}`
}

/**
 * Canonical character section id lookup by integer `characterId`.
 */
export function getCharacterSectionIdById(characterId: number, fallbackName?: string): string {
  const fromFactSource = readFactSourceAnchors().sectionIdsById.get(characterId)
  if (fromFactSource)
    return fromFactSource
  return fallbackName
    ? fallbackSectionId(fallbackName)
    : `character-${characterId}`
}

export function getCharacterTitleIdById(characterId: number, fallbackName?: string): string {
  return `title-${getCharacterSectionIdById(characterId, fallbackName)}`
}

export function getCharacterSectionHashById(characterId: number, fallbackName?: string): string {
  return `#${getCharacterSectionIdById(characterId, fallbackName)}`
}

/**
 * Canonical entry anchor lookup by integer `characterId` + `publicId`.
 */
export function getCommissionEntryAnchorIdByCharacterId(
  characterId: number,
  publicId: string,
  fallbackName?: string,
): string {
  const sectionId = getCharacterSectionIdById(characterId, fallbackName)
  const shortHash = readFactSourceAnchors().shortHashes.get(publicId) ?? formatCommissionShortHash(publicId)
  return `${sectionId}-${shortHash}`
}

/**
 * Section id corresponds to the wrapper element id. The only producer of character anchor ids: title ids, hashes,
 * entry anchors and RSS links all derive from it.
 */
export function getCharacterSectionId(name: string): string {
  return readFactSourceAnchors().sectionIdsByName.get(name) ?? fallbackSectionId(name)
}

/**
 * Title id is used for heading anchors.
 */
export const getCharacterTitleId = (name: string): string => `title-${getCharacterSectionId(name)}`

/**
 * Section hash anchors to the listing wrapper.
 */
export const getCharacterSectionHash = (name: string): string => `#${getCharacterSectionId(name)}`

/**
 * Entry anchor shared by the character and timeline panels.
 */
export function getCommissionEntryAnchorId(characterName: string, publicId: string): string {
  const sectionId = getCharacterSectionId(characterName)
  const shortHash = readFactSourceAnchors().shortHashes.get(publicId) ?? formatCommissionShortHash(publicId)
  return `${sectionId}-${shortHash}`
}

/**
 * Normalize character entries to navigation metadata keyed by canonical `character.id`.
 */
export function buildCharacterNavItems(characters: readonly CharacterIdentity[]): CharacterNavItem[] {
  return characters.map((character) => {
    const sectionId = getCharacterSectionIdById(character.id, character.name)
    const titleId = `title-${sectionId}`

    return {
      displayName: character.name,
      sectionId,
      titleId,
      sectionHash: `#${sectionId}`,
      titleHash: `#${titleId}`,
    }
  })
}
