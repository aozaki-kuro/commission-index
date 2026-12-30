import {
  OPENING_PLATE_LAST_SLOT_STORAGE_KEY,
  OPENING_PLATE_PRESERVE_SLOT_STORAGE_KEY,
} from './listingConstants'

export {
  OPENING_PLATE_LAST_SLOT_STORAGE_KEY,
  OPENING_PLATE_PRESERVE_SLOT_STORAGE_KEY,
}

export function clampOpeningPlateSlot(
  raw: string | number | null | undefined,
  slotCount: number,
): number {
  if (slotCount <= 1 || raw === null || raw === undefined)
    return 0
  const parsed = typeof raw === 'number'
    ? raw
    : Number.parseInt(String(raw), 10)
  return Number.isInteger(parsed) && parsed >= 0 && parsed < slotCount
    ? parsed
    : 0
}

export function readDocumentLeadSlot(
  doc: Document | null | undefined,
  slotCount: number,
): number {
  return clampOpeningPlateSlot(doc?.documentElement.dataset.leadSlot, slotCount)
}

/**
 * Persists the current `html[data-lead-slot]` as a one-shot handoff before a native MPA
 * view-switch or locale-switch fallback navigation so the destination route keeps the same plate.
 */
export function persistOpeningPlateSlotForNavigation(
  doc: Document = document,
  win: Window = window,
): boolean {
  const leadSlot = doc.documentElement.dataset.leadSlot
  if (leadSlot === undefined || !/^\d+$/.test(leadSlot))
    return false
  try {
    win.sessionStorage.setItem(OPENING_PLATE_PRESERVE_SLOT_STORAGE_KEY, leadSlot)
    return true
  }
  catch {
    return false
  }
}
