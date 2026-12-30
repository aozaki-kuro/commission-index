// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  clampOpeningPlateSlot,
  OPENING_PLATE_PRESERVE_SLOT_STORAGE_KEY,
  persistOpeningPlateSlotForNavigation,
  readDocumentLeadSlot,
} from './openingPlateSlot'

describe('openingPlateSlot', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    delete document.documentElement.dataset.leadSlot
  })

  afterEach(() => {
    window.sessionStorage.clear()
    delete document.documentElement.dataset.leadSlot
  })

  it('clamps slot indices and reads html[data-lead-slot] safely to 0..slotCount-1', () => {
    expect(clampOpeningPlateSlot('2', 5)).toBe(2)
    expect(clampOpeningPlateSlot('9', 3)).toBe(0)
    expect(clampOpeningPlateSlot('-1', 3)).toBe(0)
    expect(clampOpeningPlateSlot('abc', 3)).toBe(0)
    expect(clampOpeningPlateSlot('1', 1)).toBe(0)

    expect(readDocumentLeadSlot(document, 3)).toBe(0)
    document.documentElement.dataset.leadSlot = '2'
    expect(readDocumentLeadSlot(document, 3)).toBe(2)
    expect(readDocumentLeadSlot(document, 2)).toBe(0)
  })

  it('persists valid html[data-lead-slot] for MPA fallback navigation and ignores missing/invalid values', () => {
    expect(persistOpeningPlateSlotForNavigation(document, window)).toBe(false)
    expect(window.sessionStorage.getItem(OPENING_PLATE_PRESERVE_SLOT_STORAGE_KEY)).toBeNull()

    document.documentElement.dataset.leadSlot = 'invalid'
    expect(persistOpeningPlateSlotForNavigation(document, window)).toBe(false)

    document.documentElement.dataset.leadSlot = '2'
    expect(persistOpeningPlateSlotForNavigation(document, window)).toBe(true)
    expect(window.sessionStorage.getItem(OPENING_PLATE_PRESERVE_SLOT_STORAGE_KEY)).toBe('2')
  })
})
