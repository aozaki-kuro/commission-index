// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getCommissionSourceImageUrl,
  publishPreviewImageVersion,
  readPreviewImageVersion,
  subscribePreviewImageVersion,
} from './sourceImagePreview'

describe('sourceImagePreview storage sync and legacy migration', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
  })

  it('keeps legacy plain-numeric overrides sticky across hash reads until cleared or replaced', () => {
    window.sessionStorage.setItem('admin-preview-image-version:42', '1700000000000')
    expect(readPreviewImageVersion(42, 'sha256-existing')).toBe(1700000000000)
    expect(window.sessionStorage.getItem('admin-preview-image-version:42')).toBe('1700000000000')

    // Replacing with a hash-aware override enables invalidation once a newer hash arrives.
    publishPreviewImageVersion(42, 1700000005000, 'sha256-existing')
    expect(readPreviewImageVersion(42, 'sha256-existing')).toBe(1700000005000)
    expect(readPreviewImageVersion(42, 'sha256-new')).toBe(0)
    expect(window.sessionStorage.getItem('admin-preview-image-version:42')).toBeNull()
  })

  it('reflects external sessionStorage additions, updates, and clears immediately', () => {
    expect(readPreviewImageVersion(7, 'sha256-a')).toBe(0)

    // External addition after initial read is observed.
    window.sessionStorage.setItem(
      'admin-preview-image-version:7',
      JSON.stringify({ version: 1001, replacedFromHash: 'sha256-a' }),
    )
    expect(readPreviewImageVersion(7, 'sha256-a')).toBe(1001)

    // External replacement updates cached version.
    window.sessionStorage.setItem(
      'admin-preview-image-version:7',
      JSON.stringify({ version: 2002, replacedFromHash: 'sha256-a' }),
    )
    expect(readPreviewImageVersion(7, 'sha256-a')).toBe(2002)

    // External clear removes cached entry.
    window.sessionStorage.clear()
    expect(readPreviewImageVersion(7, 'sha256-a')).toBe(0)
  })

  it('notifies subscribers on publish and formats versioned URLs', () => {
    const listener = vi.fn()
    const unsubscribe = subscribePreviewImageVersion(9, listener)

    publishPreviewImageVersion(9, 12345, null)
    expect(listener).toHaveBeenCalledWith(12345)
    expect(readPreviewImageVersion(9, null)).toBe(12345)
    // Null replacedFromHash invalidates once the first hash arrives.
    expect(readPreviewImageVersion(9, 'sha256-first')).toBe(0)

    unsubscribe()
    publishPreviewImageVersion(9, 67890, 'sha256-first')
    expect(listener).toHaveBeenCalledTimes(1)

    expect(getCommissionSourceImageUrl(9, 67890, 'sha256-first')).toContain('/api/admin/commissions/9/source-image?v=67890')
    expect(getCommissionSourceImageUrl(9, 0, 'sha256-first')).toContain('/api/admin/commissions/9/source-image?v=sha256-first')
  })
})
