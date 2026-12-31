import type {
  AdminCommissionSearchRow,
  CharacterRow,
  FrostPalette,
  HomeOpeningPlateAdminData,
} from '@commission-index/domain'
import type { CSSProperties } from 'react'
import {
  MAX_OPENING_PLATE_POOL_SIZE,
  sampleFrostPaletteFromRgb2x2,
  sortCommissionsByDate,
} from '@commission-index/domain'

export { MAX_OPENING_PLATE_POOL_SIZE }

export type OpeningPlateMode = 'auto' | 'single' | 'pool'

export type HomeOpeningPlateLike = {
  commissionId?: number | null
  commissionIds?: readonly number[] | null
  updatedAt?: string | null
} | null | undefined

export interface HomeOpeningPlatePoolAdminData extends HomeOpeningPlateAdminData {
  commissionIds: number[]
}

export interface OpeningPlateState {
  mode: OpeningPlateMode
  isRotating: boolean
  curatedCommissions: AdminCommissionSearchRow[]
  curatedCommission: AdminCommissionSearchRow | null
  autoCommission: AdminCommissionSearchRow | null
  effectiveCommissions: AdminCommissionSearchRow[]
  effectiveCommission: AdminCommissionSearchRow | null
  ineligibleIds: number[]
}

export function normalizeOpeningPlateCommissionIds(
  commissionIds: readonly number[] | null | undefined,
  fallbackCommissionId: number | null | undefined = null,
): number[] {
  const raw = Array.isArray(commissionIds)
    ? commissionIds
    : fallbackCommissionId !== null && fallbackCommissionId !== undefined
      ? [fallbackCommissionId]
      : []

  const seen = new Set<number>()
  const normalized: number[] = []
  for (const id of raw) {
    if (
      typeof id === 'number'
      && Number.isSafeInteger(id)
      && id > 0
      && !seen.has(id)
    ) {
      seen.add(id)
      normalized.push(id)
      if (normalized.length >= MAX_OPENING_PLATE_POOL_SIZE) {
        break
      }
    }
  }
  return normalized
}

export function extractOpeningPlateCommissionIds(data: HomeOpeningPlateLike): number[] {
  if (!data) {
    return []
  }
  return normalizeOpeningPlateCommissionIds(data.commissionIds, data.commissionId)
}

export function buildHomeOpeningPlateAdminData(
  commissionIds: readonly number[],
  updatedAt: string | null,
): HomeOpeningPlatePoolAdminData {
  const normalized = normalizeOpeningPlateCommissionIds(commissionIds)
  return {
    commissionId: normalized[0] ?? null,
    commissionIds: normalized,
    updatedAt: normalized.length === 0
      ? null
      : updatedAt,
  }
}

export function areCommissionIdListsEqual(
  left: readonly number[],
  right: readonly number[],
): boolean {
  if (left.length !== right.length) {
    return false
  }
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) {
      return false
    }
  }
  return true
}

export function hasCommissionSourceImage(commission: { sourceImageHash?: string | null }): boolean {
  return Boolean(commission.sourceImageHash?.trim())
}

export function isEligibleOpeningPlate(commission: {
  hidden: boolean
  sourceImageHash?: string | null
}): boolean {
  return !commission.hidden && hasCommissionSourceImage(commission)
}

/**
 * Mirrors the public site's deterministic automatic opening plate fallback:
 * newest visible work with a source image — dated entries use `@commission-index/domain`'s
 * `sortCommissionsByDate` (`commissionDate` descending, then higher `id`), falling back to
 * undated eligible entries (active characters first, character sort order, then higher `id`)
 * only if no dated entry has a source image.
 */
export function resolveAutoOpeningPlate(
  rows: readonly AdminCommissionSearchRow[],
  characters: readonly CharacterRow[] = [],
): AdminCommissionSearchRow | null {
  const eligible = rows.filter(isEligibleOpeningPlate)
  if (eligible.length === 0) {
    return null
  }

  const characterRank = new Map<number, { archived: number, sortOrder: number }>()
  for (const character of characters) {
    characterRank.set(character.id, {
      archived: character.status === 'active'
        ? 0
        : 1,
      sortOrder: character.sortOrder,
    })
  }

  const sorted = eligible.toSorted((left, right) => {
    const leftDate = left.commissionDate?.trim() || null
    const rightDate = right.commissionDate?.trim() || null
    if (leftDate && rightDate) {
      return sortCommissionsByDate(
        { id: left.id, commissionDate: leftDate },
        { id: right.id, commissionDate: rightDate },
      )
    }
    if (leftDate && !rightDate) {
      return -1
    }
    if (!leftDate && rightDate) {
      return 1
    }

    const leftChar = characterRank.get(left.characterId)
    const rightChar = characterRank.get(right.characterId)
    if (leftChar && rightChar) {
      if (leftChar.archived !== rightChar.archived) {
        return leftChar.archived - rightChar.archived
      }
      if (leftChar.sortOrder !== rightChar.sortOrder) {
        return leftChar.sortOrder - rightChar.sortOrder
      }
    }

    return right.id - left.id
  })

  return sorted[0] ?? null
}

export interface OpeningPlatePrecomputed {
  autoCommission?: AdminCommissionSearchRow | null
  rowById?: ReadonlyMap<number, AdminCommissionSearchRow>
}

export function resolveOpeningPlateState(
  rows: readonly AdminCommissionSearchRow[],
  curatedCommissionIds: readonly number[] | number | null,
  characters: readonly CharacterRow[] = [],
  precomputed?: OpeningPlatePrecomputed,
): OpeningPlateState {
  const autoCommission = precomputed && 'autoCommission' in precomputed
    ? (precomputed.autoCommission ?? null)
    : resolveAutoOpeningPlate(rows, characters)
  const requestedIds = typeof curatedCommissionIds === 'number' || curatedCommissionIds === null
    ? normalizeOpeningPlateCommissionIds(undefined, curatedCommissionIds)
    : normalizeOpeningPlateCommissionIds(curatedCommissionIds)

  const rowById = precomputed?.rowById ?? new Map(rows.map(row => [row.id, row] as const))
  const curatedCommissions: AdminCommissionSearchRow[] = []
  const ineligibleIds: number[] = []

  for (const id of requestedIds) {
    const row = rowById.get(id)
    if (row && isEligibleOpeningPlate(row)) {
      curatedCommissions.push(row)
    }
    else {
      ineligibleIds.push(id)
    }
  }

  const mode: OpeningPlateMode = curatedCommissions.length >= 2
    ? 'pool'
    : curatedCommissions.length === 1
      ? 'single'
      : 'auto'

  const effectiveCommissions = curatedCommissions.length > 0
    ? curatedCommissions
    : autoCommission
      ? [autoCommission]
      : []

  return {
    mode,
    isRotating: mode === 'pool',
    curatedCommissions,
    curatedCommission: curatedCommissions[0] ?? null,
    autoCommission,
    effectiveCommissions,
    effectiveCommission: effectiveCommissions[0] ?? null,
    ineligibleIds,
  }
}

/**
 * Samples an approximate browser preview of the 2x2 ambient frost palette from a loaded image via
 * an offscreen 2x2 `<canvas>` (browser resampling may differ slightly from Sharp's build-time
 * kernel), delegating RGB quantization to `@commission-index/domain`'s `sampleFrostPaletteFromRgb2x2`.
 * Returns `null` cleanly if canvas 2D is unavailable or tainted by cross-origin restrictions.
 */
export function sampleFrostPaletteFromImageElement(image: HTMLImageElement): FrostPalette | null {
  if (typeof document === 'undefined' || !image.complete || image.naturalWidth === 0 || image.naturalHeight === 0) {
    return null
  }

  try {
    const canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 2
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) {
      return null
    }
    context.drawImage(image, 0, 0, 2, 2)
    const rgba = context.getImageData(0, 0, 2, 2).data
    if (rgba.length < 16) {
      return null
    }
    const rgb = new Uint8Array(12)
    for (let i = 0; i < 4; i += 1) {
      rgb[i * 3] = rgba[i * 4]!
      rgb[i * 3 + 1] = rgba[i * 4 + 1]!
      rgb[i * 3 + 2] = rgba[i * 4 + 2]!
    }
    return sampleFrostPaletteFromRgb2x2(rgb) ?? null
  }
  catch {
    return null
  }
}

/**
 * Samples directly from the visible `<img>` first (zero extra network requests on same-origin);
 * if cross-origin taint blocks `getImageData`, retries once using a detached CORS-anonymous image.
 */
export function sampleFrostPaletteWithCorsFallback(
  image: HTMLImageElement,
  signal?: AbortSignal,
): Promise<FrostPalette | null> {
  const direct = sampleFrostPaletteFromImageElement(image)
  if (direct) {
    return Promise.resolve(direct)
  }

  if (typeof Image === 'undefined' || (!image.currentSrc && !image.src)) {
    return Promise.resolve(null)
  }

  const targetSrc = image.currentSrc || image.src
  return new Promise<FrostPalette | null>((resolve) => {
    if (signal?.aborted) {
      resolve(null)
      return
    }

    const corsImage = new Image()
    let settled = false
    const onAbort = () => {
      if (settled) {
        return
      }
      settled = true
      resolve(null)
    }
    const finish = (palette: FrostPalette | null) => {
      if (settled) {
        return
      }
      settled = true
      signal?.removeEventListener('abort', onAbort)
      resolve(palette)
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    corsImage.crossOrigin = 'anonymous'
    corsImage.decoding = 'async'
    corsImage.onload = () => finish(sampleFrostPaletteFromImageElement(corsImage))
    corsImage.onerror = () => finish(null)
    corsImage.src = targetSrc
  })
}

export function buildOpeningPlateVeilStyle(palette: FrostPalette | null): CSSProperties | undefined {
  if (!palette) {
    return undefined
  }
  return {
    '--lq-a': palette[0],
    '--lq-b': palette[1],
    '--lq-c': palette[2],
    '--lq-d': palette[3],
  } as CSSProperties
}
