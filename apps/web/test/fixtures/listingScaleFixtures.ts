import type {
  CharacterAliasEntry,
  CharacterRecord,
  Commission,
  CreatorAliasEntry,
  GeneratedFactSourceContent,
  GeneratedSourceImageManifest,
  KeywordAliasEntry,
} from '@commission-index/domain'
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {
  buildCommissionTimeline,
  GENERATED_FACT_SOURCE_SCHEMA_VERSION,
  GENERATED_FACT_SOURCE_SOURCE,
} from '@commission-index/domain'
import {
  buildCharacterSectionIds,
  buildCommissionEntryAnchorIds,
} from '@lib/characters/nav'

export type ListingScalePreset = 147 | 400 | 1000

export interface ListingAnchorFixtures {
  /** 1. `#<sectionId>` (ASCII slug, CJK fallback `character-<id>`, and slug collision fallback) */
  characterSectionHashes: {
    ascii: string
    cjkFallback: string
    slugCollisionFallback: string
    emptyActive: string
    archived: string
  }
  /** 2. `#title-<sectionId>` */
  characterTitleHashes: {
    ascii: string
    cjkFallback: string
    archived: string
  }
  /** 3. `#<sectionId>-<shortHash>` (standard 7-char, extended >7-char collision pair, archived, undated) */
  entryShortHashes: {
    firstVisible: string
    secondVisibleAcrossGroupBoundary: string
    extendedCollisionA: string
    extendedCollisionB: string
    unaffectedByHiddenPrefix: string
    archived: string
    undated: string
  }
  /** 4. `#<sectionId>-commission-<uuid>` (same-slug & post-rename fallback) */
  legacyUuidHashes: {
    sameSlug: {
      hash: string
      publicId: string
      canonicalAnchorId: string
    }
    renamedCharacterFallback: {
      hash: string
      oldSectionId: string
      currentSectionId: string
      publicId: string
      canonicalAnchorId: string
    }
    archived: {
      hash: string
      publicId: string
      canonicalAnchorId: string
    }
  }
  /** 5. `#<sectionId>-YYYYMMDD` (same-day dedup clusters matching real-world 6 extra same-day works) */
  legacyDateHashes: {
    sameDayPrimaryAnchorId: string
    sameDayDuplicateAnchorIds: string[]
    sameDayHash: string
    totalExtraSameDayWorks: number
  }
  /** 6. `#timeline-year-YYYY` */
  timelineYearHashes: string[]
  /** 7. `#title-timeline-year-YYYY` */
  timelineYearTitleHashes: string[]
}

export interface HiddenLeakSentinels {
  publicIds: string[]
  fileNames: string[]
  keywords: string[]
  creatorNames: string[]
}

export interface ListingScaleFixture {
  label: string
  content: GeneratedFactSourceContent
  manifest: GeneratedSourceImageManifest
  expectedPublicCount: number
  expectedActivePublicCount: number
  expectedArchivedPublicCount: number
  expectedDatedPublicCount: number
  expectedUndatedPublicCount: number
  expectedHiddenCount: number
  anchors: ListingAnchorFixtures
  hiddenSentinels: HiddenLeakSentinels
}

export interface BuildListingScaleFixtureOptions {
  /** Target total number of visible (non-Hidden) commissions. */
  publicCount: number
  /** Target number of visible archived commissions (defaults to ~34% of publicCount, matching 50/147). */
  archivedPublicCount?: number
  /** Whether manifest entries are listed under `files` (for build tests) or `missing` (lightweight). */
  manifestMode?: 'files' | 'missing'
  /** Optional descriptive label. */
  label?: string
}

const CREATOR_POOL = [
  'Mira Okonkwo',
  'Tobias Lindqvist',
  'Yuna Harlow',
  'Sora Takahashi',
  'Elena Vance',
  'Hana Fujimoto',
  'Kaito Ren',
  'Noel Sterling',
] as const

const KEYWORD_POOL = [
  'sailor uniform',
  'rooftop',
  'orchard',
  'kimono',
  'lantern festival',
  'winter coat',
  'space suit',
  '水手服',
  '和服',
  'night sky',
  'rain',
  'cafe',
] as const

const YEARS = [2026, 2025, 2024, 2023, 2022] as const

function deterministicUuid(seedHexPrefix: string, index: number): string {
  const prefix = seedHexPrefix.toLowerCase().replace(/[^0-9a-f]/g, '').padEnd(8, '0').slice(0, 8)
  const tail = index.toString(16).padStart(12, '0').slice(-12)
  const mid = (index & 0x0FFF).toString(16).padStart(3, '0')
  return `${prefix}-0000-4${mid}-8000-${tail}`
}

function deterministicDate(index: number): string {
  const year = YEARS[index % YEARS.length]!
  const month = ((Math.floor(index / YEARS.length) * 3 + index) % 12) + 1
  const day = ((index * 7 + 3) % 27) + 1
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function computeSnapshotRevision(characters: readonly CharacterRecord[]): string {
  return createHash('sha256')
    .update(JSON.stringify(characters))
    .digest('hex')
    .slice(0, 16)
}

/**
 * Builds a deterministic, schema-v3-valid synthetic fact-source dataset covering:
 * - All 7 anchor formats (section, title, shortHash incl. >7-char collision, legacy UUID + rename fallback,
 *   legacy YYYYMMDD same-day dedup with 6 extra same-day works, timeline-year, title-timeline-year)
 * - Undated works (`commissionDate: null`)
 * - Empty character groups (active & archived) + 1-item first visible character group (LCP / eager 2nd boundary)
 * - Hidden isolation (interleaved in active & archived groups, plus a 7-char UUID prefix collision with a public entry)
 * - Multi-part works (`workGroupId`/`partNumber`) and anonymous creators (`creatorName: null`)
 * - Arbitrary scale up to 147 / 400 / 1,000+ public commissions
 */
export function buildListingScaleFixture(
  options: BuildListingScaleFixtureOptions,
): ListingScaleFixture {
  const targetPublicCount = options.publicCount
  if (!Number.isSafeInteger(targetPublicCount) || targetPublicCount < 18) {
    throw new Error(`Listing scale fixture requires publicCount >= 18 to cover all edge cases (got ${targetPublicCount}).`)
  }

  const targetArchivedPublicCount = options.archivedPublicCount
    ?? Math.max(4, Math.round(targetPublicCount * (50 / 147)))
  const targetActivePublicCount = targetPublicCount - targetArchivedPublicCount
  if (targetActivePublicCount < 14 || targetArchivedPublicCount < 4) {
    throw new Error(
      `Invalid active/archived split (${targetActivePublicCount}/${targetArchivedPublicCount}); need at least 14 active and 4 archived.`,
    )
  }

  const manifestMode = options.manifestMode ?? 'files'
  let nextCommissionId = 1001
  const allocateId = () => nextCommissionId++

  const hiddenSentinels: HiddenLeakSentinels = {
    publicIds: [],
    fileNames: [],
    keywords: [],
    creatorNames: [],
  }

  const makeHiddenCommission = (tag: string, prefixHex: string, commissionDate: string | null): Commission => {
    const id = allocateId()
    const publicId = deterministicUuid(prefixHex, id)
    const fileName = `hidden-sentinel-file-${tag}-${id}`
    const keyword = `HIDDEN_SENTINEL_KEYWORD_${tag.toUpperCase()}`
    const creatorName = `Hidden Sentinel Artist ${tag}`
    hiddenSentinels.publicIds.push(publicId)
    hiddenSentinels.fileNames.push(fileName)
    hiddenSentinels.keywords.push(keyword)
    hiddenSentinels.creatorNames.push(creatorName)
    return {
      id,
      publicId,
      commissionDate,
      creatorName,
      workGroupId: null,
      partNumber: null,
      fileName,
      Links: [],
      Keyword: keyword,
      Description: `Hidden sentinel description ${tag}`,
      Hidden: true,
    }
  }

  const workGroupId = deterministicUuid('90010000', 1)

  // Character 1 (active, empty): verifies empty active group (`toBeAnnounced`) and skipping empty groups for LCP.
  const emptyActiveChar: CharacterRecord = {
    id: 1,
    name: 'Pending Horizon',
    status: 'active',
    sortOrder: 1,
    commissions: [],
  }

  // Character 2 (active, exactly 1 public + 1 hidden): verifies 1-item first visible group LCP + eager-2nd boundary.
  const soloFirstPublicId = deterministicUuid('a1000001', 1)
  const soloFirstChar: CharacterRecord = {
    id: 2,
    name: 'Solo First',
    status: 'active',
    sortOrder: 2,
    commissions: [
      {
        id: allocateId(),
        publicId: soloFirstPublicId,
        commissionDate: '2026-02-14',
        creatorName: 'Mira Okonkwo',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-solo-first-001',
        Links: ['https://www.pixiv.net/artworks/100000001'],
        Keyword: 'sailor uniform, rooftop',
        Description: 'First visible commission in a single-item character group.',
      },
      makeHiddenCommission('solo-active', 'f1000001', '2026-03-01'),
    ],
  }

  // Character 3 (active, ASCII slug): carries multi-part, same-day 3-way cluster (2 extra),
  // extended >7-char shortHash collision pair, hidden prefix collision test, anonymous creator, undated work.
  const lumiFirstId = allocateId()
  const lumiFirstPublicId = deterministicUuid('b2000001', lumiFirstId)
  const collisionAId = allocateId()
  const collisionAPublicId = deterministicUuid('deadbee0', collisionAId)
  const collisionBId = allocateId()
  const collisionBPublicId = deterministicUuid('deadbee1', collisionBId)
  const hiddenPrefixTargetId = allocateId()
  const hiddenPrefixTargetPublicId = deterministicUuid('cafe1230', hiddenPrefixTargetId)
  const sameDayCluster1Id = allocateId()
  const sameDayCluster1PublicId = deterministicUuid('c3000001', sameDayCluster1Id)
  const sameDayCluster2Id = allocateId()
  const sameDayCluster2PublicId = deterministicUuid('c3000002', sameDayCluster2Id)
  const sameDayCluster3Id = allocateId()
  const sameDayCluster3PublicId = deterministicUuid('c3000003', sameDayCluster3Id)
  const undatedActiveId = allocateId()
  const undatedActivePublicId = deterministicUuid('d4000001', undatedActiveId)

  const lumiChar: CharacterRecord = {
    id: 3,
    name: 'Lumi Verde',
    status: 'active',
    sortOrder: 3,
    commissions: [
      {
        id: lumiFirstId,
        publicId: lumiFirstPublicId,
        commissionDate: '2025-11-10',
        creatorName: 'Mira Okonkwo',
        workGroupId,
        partNumber: 1,
        fileName: 'fixture-lumi-001',
        Links: ['https://x.com/example/status/1', 'https://example.org/gallery/1'],
        Keyword: 'sailor uniform, 水手服',
        Description: 'Second overall visible commission across group boundary.',
      },
      {
        id: collisionAId,
        publicId: collisionAPublicId,
        commissionDate: '2025-09-20',
        creatorName: 'Tobias Lindqvist',
        workGroupId,
        partNumber: 2,
        fileName: 'fixture-lumi-collision-a',
        Links: [],
        Keyword: 'orchard, rooftop',
      },
      {
        id: collisionBId,
        publicId: collisionBPublicId,
        commissionDate: '2025-09-21',
        creatorName: 'Yuna Harlow',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-lumi-collision-b',
        Links: [],
        Keyword: 'orchard',
      },
      {
        id: hiddenPrefixTargetId,
        publicId: hiddenPrefixTargetPublicId,
        commissionDate: '2025-07-04',
        creatorName: null,
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-lumi-hidden-prefix-public',
        Links: [],
        Keyword: 'lantern festival',
      },
      // Hidden commission sharing first 7 hex chars (`cafe123`) with hiddenPrefixTargetPublicId.
      // Must NOT cause the public commission's shortHash to extend beyond 7 chars.
      makeHiddenCommission('prefix-collision', 'cafe1239', '2025-07-05'),
      // Same-day 3-way cluster (2 extra same-day works for Lumi Verde on 2024-08-02).
      {
        id: sameDayCluster1Id,
        publicId: sameDayCluster1PublicId,
        commissionDate: '2024-08-02',
        creatorName: 'Tobias Lindqvist',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-lumi-sameday-1',
        Links: [],
        Keyword: 'summer, rooftop',
      },
      {
        id: sameDayCluster2Id,
        publicId: sameDayCluster2PublicId,
        commissionDate: '2024-08-02',
        creatorName: 'Sora Takahashi',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-lumi-sameday-2',
        Links: [],
        Keyword: 'summer, cafe',
      },
      {
        id: sameDayCluster3Id,
        publicId: sameDayCluster3PublicId,
        commissionDate: '2024-08-02',
        creatorName: 'Elena Vance',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-lumi-sameday-3',
        Links: [],
        Keyword: 'summer, night sky',
      },
      // Undated commission (present in Character view, excluded from Timeline view).
      {
        id: undatedActiveId,
        publicId: undatedActivePublicId,
        commissionDate: null,
        creatorName: 'Hana Fujimoto',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-lumi-undated',
        Links: [],
        Keyword: 'undated sketch, kimono',
        Description: 'Undated concept illustration.',
      },
    ],
  }

  // Character 4 (active, all-CJK name -> `character-4` fallback) with 2 same-day pairs (2 extra same-day works).
  const cjkChar: CharacterRecord = {
    id: 4,
    name: '白雪',
    status: 'active',
    sortOrder: 4,
    commissions: [
      {
        id: allocateId(),
        publicId: deterministicUuid('e5000001', 1),
        commissionDate: '2024-05-12',
        creatorName: 'Yuna Harlow',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-cjk-sameday-a1',
        Links: [],
        Keyword: 'kimono, 和服',
      },
      {
        id: allocateId(),
        publicId: deterministicUuid('e5000002', 2),
        commissionDate: '2024-05-12',
        creatorName: 'Kaito Ren',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-cjk-sameday-a2',
        Links: [],
        Keyword: 'kimono, rain',
      },
      {
        id: allocateId(),
        publicId: deterministicUuid('e5000003', 3),
        commissionDate: '2023-12-25',
        creatorName: 'Noel Sterling',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-cjk-sameday-b1',
        Links: [],
        Keyword: 'winter coat',
      },
      {
        id: allocateId(),
        publicId: deterministicUuid('e5000004', 4),
        commissionDate: '2023-12-25',
        creatorName: 'Mira Okonkwo',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-cjk-sameday-b2',
        Links: [],
        Keyword: 'winter coat, night sky',
      },
    ],
  }

  // Character 5 (active, colliding ASCII slug `Lumi_Verde` -> `character-5` fallback) with 1 same-day pair (1 extra).
  const slugCollisionChar: CharacterRecord = {
    id: 5,
    name: 'Lumi_Verde',
    status: 'active',
    sortOrder: 5,
    commissions: [
      {
        id: allocateId(),
        publicId: deterministicUuid('e6000001', 1),
        commissionDate: '2023-06-15',
        creatorName: 'Sora Takahashi',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-slug-collision-1',
        Links: [],
        Keyword: 'cafe, rain',
      },
      {
        id: allocateId(),
        publicId: deterministicUuid('e6000002', 2),
        commissionDate: '2023-06-15',
        creatorName: 'Elena Vance',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-slug-collision-2',
        Links: [],
        Keyword: 'cafe, rooftop',
      },
    ],
  }

  // Character 6 (archived, empty) to cover empty archived section edge case.
  const emptyArchivedChar: CharacterRecord = {
    id: 6,
    name: 'Silent Archive',
    status: 'archived',
    sortOrder: 6,
    commissions: [],
  }

  // Character 7 (archived) with 1 same-day pair (6th total extra same-day work), 1 undated archived work, and 1 hidden.
  const archivedMainFirstId = allocateId()
  const archivedMainFirstPublicId = deterministicUuid('a7000001', archivedMainFirstId)
  const archivedMainChar: CharacterRecord = {
    id: 7,
    name: 'Orion Vale',
    status: 'archived',
    sortOrder: 7,
    commissions: [
      {
        id: archivedMainFirstId,
        publicId: archivedMainFirstPublicId,
        commissionDate: '2022-10-27',
        creatorName: 'Tobias Lindqvist',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-orion-sameday-1',
        Links: [],
        Keyword: 'space suit, rooftop',
      },
      {
        id: allocateId(),
        publicId: deterministicUuid('a7000002', 2),
        commissionDate: '2022-10-27',
        creatorName: 'Mira Okonkwo',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-orion-sameday-2',
        Links: [],
        Keyword: 'space suit, night sky',
      },
      {
        id: allocateId(),
        publicId: deterministicUuid('a7000003', 3),
        commissionDate: '2022-05-09',
        creatorName: 'Hana Fujimoto',
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-orion-003',
        Links: [],
        Keyword: 'space suit',
      },
      {
        id: allocateId(),
        publicId: deterministicUuid('a7000004', 4),
        commissionDate: null,
        creatorName: null,
        workGroupId: null,
        partNumber: null,
        fileName: 'fixture-orion-undated',
        Links: [],
        Keyword: 'undated archive sketch',
      },
      makeHiddenCommission('archived', 'f7000009', '2022-01-11'),
    ],
  }

  const activeScaleChars: CharacterRecord[] = [
    emptyActiveChar,
    soloFirstChar,
    lumiChar,
    cjkChar,
    slugCollisionChar,
    {
      id: 8,
      name: '枫霜 Kaede',
      status: 'active',
      sortOrder: 8,
      commissions: [],
    },
    {
      id: 9,
      name: 'Vespera Sol',
      status: 'active',
      sortOrder: 9,
      commissions: [],
    },
  ]

  const archivedScaleChars: CharacterRecord[] = [
    emptyArchivedChar,
    archivedMainChar,
    {
      id: 10,
      name: 'Cinder Moss',
      status: 'archived',
      sortOrder: 10,
      commissions: [],
    },
    {
      id: 11,
      name: 'Aurelia Mist',
      status: 'archived',
      sortOrder: 11,
      commissions: [],
    },
    {
      id: 12,
      name: 'Noctis Wren',
      status: 'archived',
      sortOrder: 12,
      commissions: [],
    },
  ]

  const currentActivePublic = activeScaleChars.reduce(
    (sum, char) => sum + char.commissions.filter(c => c.Hidden !== true).length,
    0,
  )
  const currentArchivedPublic = archivedScaleChars.reduce(
    (sum, char) => sum + char.commissions.filter(c => c.Hidden !== true).length,
    0,
  )

  // Fill remaining active commissions deterministically across non-solo active characters (preserving emptyActiveChar & soloFirstChar).
  const activeFillTargets = [
    lumiChar,
    cjkChar,
    slugCollisionChar,
    activeScaleChars[5]!,
    activeScaleChars[6]!,
  ]
  const remainingActive = targetActivePublicCount - currentActivePublic
  for (let i = 0; i < remainingActive; i++) {
    const target = activeFillTargets[i % activeFillTargets.length]!
    const id = allocateId()
    const isUndated = i > 0 && i % 47 === 0
    const kw1 = KEYWORD_POOL[i % KEYWORD_POOL.length]!
    const kw2 = KEYWORD_POOL[(i + 5) % KEYWORD_POOL.length]!
    target.commissions.push({
      id,
      publicId: deterministicUuid(`1a${(i + 1).toString(16).padStart(6, '0')}`, id),
      commissionDate: isUndated
        ? null
        : deterministicDate(i + 10),
      creatorName: i % 19 === 0
        ? null
        : CREATOR_POOL[i % CREATOR_POOL.length]!,
      workGroupId: null,
      partNumber: null,
      fileName: `fixture-active-${String(id).padStart(4, '0')}`,
      Links: i % 3 === 0
        ? [`https://example.org/work/${id}`]
        : [],
      Keyword: `${kw1}, ${kw2}`,
      Description: i % 4 === 0
        ? `Synthetic active commission #${id}`
        : undefined,
    })
  }

  // Fill remaining archived commissions deterministically across non-empty archived characters (preserving emptyArchivedChar).
  const archivedFillTargets = [
    archivedMainChar,
    archivedScaleChars[2]!,
    archivedScaleChars[3]!,
    archivedScaleChars[4]!,
  ]
  const remainingArchived = targetArchivedPublicCount - currentArchivedPublic
  for (let i = 0; i < remainingArchived; i++) {
    const target = archivedFillTargets[i % archivedFillTargets.length]!
    const id = allocateId()
    const isUndated = i > 0 && i % 53 === 0
    const kw1 = KEYWORD_POOL[(i + 3) % KEYWORD_POOL.length]!
    const kw2 = KEYWORD_POOL[(i + 8) % KEYWORD_POOL.length]!
    target.commissions.push({
      id,
      publicId: deterministicUuid(`2b${(i + 1).toString(16).padStart(6, '0')}`, id),
      commissionDate: isUndated
        ? null
        : deterministicDate(i + 200),
      creatorName: i % 23 === 0
        ? null
        : CREATOR_POOL[(i + 2) % CREATOR_POOL.length]!,
      workGroupId: null,
      partNumber: null,
      fileName: `fixture-archived-${String(id).padStart(4, '0')}`,
      Links: [],
      Keyword: `${kw1}, ${kw2}`,
    })
  }

  const characters: CharacterRecord[] = [
    ...activeScaleChars,
    ...archivedScaleChars,
  ]

  const allCommissions = characters.flatMap(character => character.commissions)
  const publicCommissions = allCommissions.filter(commission => commission.Hidden !== true)
  const hiddenCommissions = allCommissions.filter(commission => commission.Hidden === true)
  const datedPublicCommissions = publicCommissions.filter(commission => Boolean(commission.commissionDate))
  const undatedPublicCommissions = publicCommissions.filter(commission => !commission.commissionDate)

  const revision = computeSnapshotRevision(characters)
  const meta = {
    schemaVersion: GENERATED_FACT_SOURCE_SCHEMA_VERSION,
    source: GENERATED_FACT_SOURCE_SOURCE,
    exportedAt: '2026-01-01T00:00:00.000Z',
    revision,
    databaseBinding: 'synthetic-fixture',
    imagesBucket: 'synthetic-fixture',
  }

  const creatorAliases: CreatorAliasEntry[] = [
    {
      creatorName: 'Mira Okonkwo',
      aliases: ['mira_o'],
    },
    {
      creatorName: 'Tobias Lindqvist',
      aliases: ['tobias_l'],
    },
  ]
  const characterAliases: CharacterAliasEntry[] = [
    {
      characterName: 'Lumi Verde',
      aliases: ['Lumi'],
    },
    {
      characterName: '白雪',
      aliases: ['Shirayuki'],
    },
  ]
  const keywordAliases: KeywordAliasEntry[] = [
    {
      baseKeyword: 'sailor uniform',
      aliases: ['seifuku', '水手服'],
    },
    {
      baseKeyword: 'kimono',
      aliases: ['和服'],
    },
  ]
  const featuredSearchKeywords = [
    'sailor uniform',
    'rooftop',
    'orchard',
    'kimono',
    'space suit',
  ]

  const content: GeneratedFactSourceContent = {
    meta,
    characters,
    creatorAliases,
    characterAliases,
    keywordAliases,
    featuredSearchKeywords,
  }

  const manifest: GeneratedSourceImageManifest = manifestMode === 'files'
    ? {
        meta,
        files: allCommissions.map((commission) => {
          const sha256 = createHash('sha256').update(commission.fileName).digest('hex')
          return {
            commissionId: commission.id,
            commissionFileName: commission.fileName,
            objectKey: `source-images/${sha256}-${commission.publicId}.png`,
            relativePath: `source-images/${commission.fileName}.png`,
            mimeType: 'image/png',
            byteSize: 128,
            sha256,
          }
        }),
        missing: [],
      }
    : {
        meta,
        files: [],
        missing: allCommissions.map(commission => ({
          commissionId: commission.id,
          commissionFileName: commission.fileName,
          candidateObjectKeys: [],
          reason: 'not_found' as const,
        })),
      }

  // Compute reference anchors using the exact production nav & timeline builders.
  const sectionIds = buildCharacterSectionIds(characters)
  const entryAnchors = buildCommissionEntryAnchorIds(characters)

  const lumiSectionId = sectionIds.get(lumiChar.name)!
  const cjkSectionId = sectionIds.get(cjkChar.name)!
  const slugCollisionSectionId = sectionIds.get(slugCollisionChar.name)!
  const emptyActiveSectionId = sectionIds.get(emptyActiveChar.name)!
  const archivedSectionId = sectionIds.get(archivedMainChar.name)!

  const publicCommissionMap = new Map(
    characters.map(character => [
      character.name,
      {
        Character: character.name,
        Commissions: character.commissions.filter(commission => commission.Hidden !== true),
      },
    ]),
  )
  const { groups: timelineGroups } = buildCommissionTimeline(publicCommissionMap)

  // Count total extra same-day works across all characters (verifying same-day dedup coverage).
  let totalExtraSameDayWorks = 0
  for (const character of characters) {
    const seenDates = new Set<string>()
    for (const commission of character.commissions) {
      if (commission.Hidden === true || !commission.commissionDate)
        continue
      if (seenDates.has(commission.commissionDate)) {
        totalExtraSameDayWorks += 1
      }
      else {
        seenDates.add(commission.commissionDate)
      }
    }
  }

  const lumiFirstAnchor = entryAnchors.get(lumiFirstPublicId)!
  const archivedFirstAnchor = entryAnchors.get(archivedMainFirstPublicId)!

  const anchors: ListingAnchorFixtures = {
    characterSectionHashes: {
      ascii: `#${lumiSectionId}`,
      cjkFallback: `#${cjkSectionId}`,
      slugCollisionFallback: `#${slugCollisionSectionId}`,
      emptyActive: `#${emptyActiveSectionId}`,
      archived: `#${archivedSectionId}`,
    },
    characterTitleHashes: {
      ascii: `#title-${lumiSectionId}`,
      cjkFallback: `#title-${cjkSectionId}`,
      archived: `#title-${archivedSectionId}`,
    },
    entryShortHashes: {
      firstVisible: `#${entryAnchors.get(soloFirstPublicId)!}`,
      secondVisibleAcrossGroupBoundary: `#${lumiFirstAnchor}`,
      extendedCollisionA: `#${entryAnchors.get(collisionAPublicId)!}`,
      extendedCollisionB: `#${entryAnchors.get(collisionBPublicId)!}`,
      unaffectedByHiddenPrefix: `#${entryAnchors.get(hiddenPrefixTargetPublicId)!}`,
      archived: `#${archivedFirstAnchor}`,
      undated: `#${entryAnchors.get(undatedActivePublicId)!}`,
    },
    legacyUuidHashes: {
      sameSlug: {
        hash: `#${lumiSectionId}-commission-${lumiFirstPublicId}`,
        publicId: lumiFirstPublicId,
        canonicalAnchorId: lumiFirstAnchor,
      },
      renamedCharacterFallback: {
        hash: `#legacy-renamed-lumi-commission-${lumiFirstPublicId}`,
        oldSectionId: 'legacy-renamed-lumi',
        currentSectionId: lumiSectionId,
        publicId: lumiFirstPublicId,
        canonicalAnchorId: lumiFirstAnchor,
      },
      archived: {
        hash: `#${archivedSectionId}-commission-${archivedMainFirstPublicId}`,
        publicId: archivedMainFirstPublicId,
        canonicalAnchorId: archivedFirstAnchor,
      },
    },
    legacyDateHashes: {
      sameDayPrimaryAnchorId: entryAnchors.get(sameDayCluster1PublicId)!,
      sameDayDuplicateAnchorIds: [
        entryAnchors.get(sameDayCluster2PublicId)!,
        entryAnchors.get(sameDayCluster3PublicId)!,
      ],
      sameDayHash: `#${lumiSectionId}-20240802`,
      totalExtraSameDayWorks,
    },
    timelineYearHashes: timelineGroups.map(group => `#${group.sectionId}`),
    timelineYearTitleHashes: timelineGroups.map(group => `#${group.titleId}`),
  }

  return {
    label: options.label ?? `scale-${targetPublicCount}`,
    content,
    manifest,
    expectedPublicCount: publicCommissions.length,
    expectedActivePublicCount: activeScaleChars.reduce(
      (sum, char) => sum + char.commissions.filter(c => c.Hidden !== true).length,
      0,
    ),
    expectedArchivedPublicCount: archivedScaleChars.reduce(
      (sum, char) => sum + char.commissions.filter(c => c.Hidden !== true).length,
      0,
    ),
    expectedDatedPublicCount: datedPublicCommissions.length,
    expectedUndatedPublicCount: undatedPublicCommissions.length,
    expectedHiddenCount: hiddenCommissions.length,
    anchors,
    hiddenSentinels,
  }
}

/** Compact fixture covering all 7 anchor formats, undated, empty groups, and Hidden isolation for fast tests. */
export function createAnchorMatrixFixture(manifestMode: 'files' | 'missing' = 'files'): ListingScaleFixture {
  return buildListingScaleFixture({
    publicCount: 19,
    archivedPublicCount: 4,
    manifestMode,
    label: 'anchor-matrix',
  })
}

/** Current production baseline scale: 147 public commissions (97 active, 50 archived) + 3 Hidden records. */
export function createBaseline147Fixture(manifestMode: 'files' | 'missing' = 'files'): ListingScaleFixture {
  return buildListingScaleFixture({
    publicCount: 147,
    archivedPublicCount: 50,
    manifestMode,
    label: 'baseline-147',
  })
}

/** Mid-scale inflection dataset: 400 public commissions + 3 Hidden records. */
export function createScale400Fixture(manifestMode: 'files' | 'missing' = 'files'): ListingScaleFixture {
  return buildListingScaleFixture({
    publicCount: 400,
    archivedPublicCount: 136,
    manifestMode,
    label: 'scale-400',
  })
}

/** High-scale stress dataset: 1,000 public commissions + 3 Hidden records. */
export function createScale1000Fixture(manifestMode: 'files' | 'missing' = 'files'): ListingScaleFixture {
  return buildListingScaleFixture({
    publicCount: 1000,
    archivedPublicCount: 340,
    manifestMode,
    label: 'scale-1000',
  })
}

export function createListingScaleFixturePreset(
  preset: ListingScalePreset,
  manifestMode: 'files' | 'missing' = 'files',
): ListingScaleFixture {
  switch (preset) {
    case 147:
      return createBaseline147Fixture(manifestMode)
    case 400:
      return createScale400Fixture(manifestMode)
    case 1000:
      return createScale1000Fixture(manifestMode)
  }
}

/** Materialize a synthetic fixture into `<targetDir>/fact-source/{content,source-images-manifest}.json`. */
export async function writeListingFixtureToDir(
  fixture: ListingScaleFixture,
  targetDir: string,
): Promise<{ factSourceDir: string, contentPath: string, manifestPath: string }> {
  const factSourceDir = path.join(targetDir, 'fact-source')
  await fs.mkdir(factSourceDir, { recursive: true })
  const contentPath = path.join(factSourceDir, 'content.json')
  const manifestPath = path.join(factSourceDir, 'source-images-manifest.json')
  await Promise.all([
    fs.writeFile(contentPath, JSON.stringify(fixture.content), 'utf8'),
    fs.writeFile(manifestPath, JSON.stringify(fixture.manifest), 'utf8'),
  ])
  return { factSourceDir, contentPath, manifestPath }
}
