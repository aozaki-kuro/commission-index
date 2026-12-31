import { getAdminApiUrl } from './adminApi'

type PreviewVersionListener = (version: number) => void

interface PreviewVersionOverride {
  version: number
  /**
   * `undefined` for legacy plain-numeric entries (no hash recorded; sticky until explicitly cleared/replaced),
   * `null` for entries that replaced a commission without a prior hash,
   * or the prior hash string for hash-aware entries.
   */
  replacedFromHash: string | null | undefined
}

interface CachedPreviewOverride {
  raw: string
  entry: PreviewVersionOverride
}

const STORAGE_KEY_PREFIX = 'admin-preview-image-version:'

// Per-commission listener map keeps updates O(1) without attaching one window listener per thumbnail card.
const listenersByCommissionId = new Map<number, Set<PreviewVersionListener>>()

// Memoize parsed sessionStorage payloads keyed by raw string so unchanged entries skip JSON.parse
// while external setItem/removeItem/clear updates are immediately observed.
const overridesByCommissionId = new Map<number, CachedPreviewOverride>()

function getPreviewImageVersionStorageKey(commissionId: number) {
  return `${STORAGE_KEY_PREFIX}${commissionId}`
}

function parseStoredOverride(raw: string | null): PreviewVersionOverride | null {
  if (!raw) {
    return null
  }
  const numeric = Number(raw)
  if (Number.isFinite(numeric) && numeric > 0) {
    return { version: numeric, replacedFromHash: undefined }
  }
  try {
    const parsed = JSON.parse(raw) as { version?: unknown, replacedFromHash?: unknown }
    if (typeof parsed.version === 'number' && Number.isFinite(parsed.version) && parsed.version > 0) {
      const replacedFromHash = typeof parsed.replacedFromHash === 'string'
        ? parsed.replacedFromHash
        : parsed.replacedFromHash === null
          ? null
          : undefined
      return {
        version: parsed.version,
        replacedFromHash,
      }
    }
  }
  catch {}
  return null
}

function shouldInvalidateOverride(
  entry: PreviewVersionOverride,
  currentSourceImageHash?: string | null,
) {
  return entry.replacedFromHash !== undefined
    && Boolean(currentSourceImageHash)
    && currentSourceImageHash !== entry.replacedFromHash
}

export function getCommissionSourceImageUrl(
  commissionId: number,
  version = 0,
  sourceImageHash?: string | null,
) {
  const url = getAdminApiUrl(`/api/admin/commissions/${commissionId}/source-image`)
  if (version > 0) {
    return `${url}?v=${version}`
  }
  if (sourceImageHash) {
    return `${url}?v=${encodeURIComponent(sourceImageHash)}`
  }
  return url
}

export function readPreviewImageVersion(commissionId: number, currentSourceImageHash?: string | null) {
  if (typeof window === 'undefined') {
    return 0
  }

  const key = getPreviewImageVersionStorageKey(commissionId)
  let raw: string | null
  try {
    raw = window.sessionStorage.getItem(key)
  }
  catch {
    const fallback = overridesByCommissionId.get(commissionId)
    if (!fallback) {
      return 0
    }
    if (shouldInvalidateOverride(fallback.entry, currentSourceImageHash)) {
      overridesByCommissionId.delete(commissionId)
      return 0
    }
    return fallback.entry.version
  }

  if (raw === null) {
    overridesByCommissionId.delete(commissionId)
    return 0
  }

  let cached = overridesByCommissionId.get(commissionId)
  if (!cached || cached.raw !== raw) {
    const parsed = parseStoredOverride(raw)
    if (!parsed) {
      overridesByCommissionId.delete(commissionId)
      return 0
    }
    cached = { raw, entry: parsed }
    overridesByCommissionId.set(commissionId, cached)
  }

  // Once bootstrap delivers a new sourceImageHash different from the one active during replace,
  // drop the timestamp override so the Worker can serve immutable long-term cached images again.
  if (shouldInvalidateOverride(cached.entry, currentSourceImageHash)) {
    overridesByCommissionId.delete(commissionId)
    try {
      window.sessionStorage.removeItem(key)
    }
    catch {}
    return 0
  }

  return cached.entry.version
}

export function publishPreviewImageVersion(
  commissionId: number,
  version: number,
  replacedFromHash: string | null = null,
) {
  if (typeof window === 'undefined') {
    return
  }

  const entry: PreviewVersionOverride = {
    version,
    replacedFromHash,
  }
  const raw = JSON.stringify(entry)
  overridesByCommissionId.set(commissionId, { raw, entry })

  try {
    window.sessionStorage.setItem(getPreviewImageVersionStorageKey(commissionId), raw)
  }
  catch {}

  const listeners = listenersByCommissionId.get(commissionId)
  if (!listeners) {
    return
  }
  for (const listener of listeners) {
    listener(version)
  }
}

export function subscribePreviewImageVersion(commissionId: number, onVersion: PreviewVersionListener) {
  let listeners = listenersByCommissionId.get(commissionId)
  if (!listeners) {
    listeners = new Set()
    listenersByCommissionId.set(commissionId, listeners)
  }
  listeners.add(onVersion)

  return () => {
    listeners.delete(onVersion)
    if (listeners.size === 0) {
      listenersByCommissionId.delete(commissionId)
    }
  }
}
