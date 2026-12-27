import { getAdminApiUrl } from './adminApi'

type PreviewVersionListener = (version: number) => void

// Per-commission listener map keeps updates O(1) without attaching one window listener per thumbnail card.
const listenersByCommissionId = new Map<number, Set<PreviewVersionListener>>()

function getPreviewImageVersionStorageKey(commissionId: number) {
  return `admin-preview-image-version:${commissionId}`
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

export function readPreviewImageVersion(commissionId: number) {
  if (typeof window === 'undefined') {
    return 0
  }

  try {
    const parsed = Number(window.sessionStorage.getItem(getPreviewImageVersionStorageKey(commissionId)))
    return Number.isFinite(parsed) && parsed > 0
      ? parsed
      : 0
  }
  catch {
    return 0
  }
}

export function publishPreviewImageVersion(commissionId: number, version: number) {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.sessionStorage.setItem(getPreviewImageVersionStorageKey(commissionId), String(version))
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
