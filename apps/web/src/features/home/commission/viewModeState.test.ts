// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readCommissionViewMode } from './viewModeState'

describe('viewModeState', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/')
  })

  afterEach(() => {
    window.history.replaceState(null, '', '/')
  })

  it('reads viewMode from all 6 static routes and legacy ?view=timeline', () => {
    window.history.replaceState(null, '', '/')
    expect(readCommissionViewMode(window)).toBe('character')

    window.history.replaceState(null, '', '/timeline/')
    expect(readCommissionViewMode(window)).toBe('timeline')

    window.history.replaceState(null, '', '/zh-tw/timeline/?q=alice')
    expect(readCommissionViewMode(window)).toBe('timeline')

    window.history.replaceState(null, '', '/ja/')
    expect(readCommissionViewMode(window)).toBe('character')

    window.history.replaceState(null, '', '/ja/?view=timeline')
    expect(readCommissionViewMode(window)).toBe('timeline')

    // Path route wins over conflicting legacy query param.
    window.history.replaceState(null, '', '/ja/timeline/?view=character')
    expect(readCommissionViewMode(window)).toBe('timeline')
  })
})
