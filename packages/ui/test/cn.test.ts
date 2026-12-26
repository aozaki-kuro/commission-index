import { describe, expect, it } from 'vitest'
import { cn } from '../src/lib/cn'

describe('cn', () => {
  it('keeps custom text-caption font-size when merging text colors', () => {
    expect(cn('text-caption text-gray-600', 'text-gray-900')).toBe('text-caption text-gray-900')
  })

  it('keeps custom text-2xs font-size when merging text colors', () => {
    expect(cn('text-2xs text-gray-500', 'text-gray-900')).toBe('text-2xs text-gray-900')
  })

  it('resolves conflicts between standard and custom font-size utilities', () => {
    expect(cn('text-sm', 'text-caption')).toBe('text-caption')
    expect(cn('text-caption', 'text-sm')).toBe('text-sm')
    expect(cn('text-sm', 'text-2xs')).toBe('text-2xs')
    expect(cn('text-2xs', 'text-xs')).toBe('text-xs')
  })

  it('resolves spacing conflicts and filters falsy clsx inputs', () => {
    const isCompact = false
    expect(cn('px-2', 'px-4')).toBe('px-4')
    expect(cn('h-9', isCompact && 'h-8', undefined, null, ['px-2', 'px-4'])).toBe('h-9 px-4')
  })
})
