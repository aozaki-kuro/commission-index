// @vitest-environment jsdom
import { makeMockRect } from '@features/home/testUtils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearPreHydrationViewSwitchIntent,
  persistPreHydrationViewSwitchIntent,
  resolveListEntryScrollY,
  resolveViewSwitchScrollPlan,
  VIEW_SWITCH_LIST_ENTRY_TOP_GAP_PX,
  VIEW_SWITCH_SCROLL_INTENT_STORAGE_KEY,
} from './viewSwitchScroll'

describe('viewSwitchScroll', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="commission-search"></div><div id="--------Commissions--------"></div>'
    sessionStorage.clear()
    window.history.replaceState(null, '', '/')
    vi.stubGlobal('scrollY', 0)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    sessionStorage.clear()
    document.body.innerHTML = ''
  })

  it('preserves scrollY for inline-tabs and shallow scroll, and lands deep sidebar/menu switches at list entry', () => {
    const searchEl = document.getElementById('commission-search')!
    const listRoot = document.getElementById('--------Commissions--------')!

    vi.stubGlobal('scrollY', 620)
    vi.spyOn(listRoot, 'getBoundingClientRect').mockReturnValue(makeMockRect(-120, 2120))
    expect(resolveViewSwitchScrollPlan({ source: 'inline-tabs' })).toEqual({ mode: 'preserve', targetY: null, capturedScrollY: 620 })

    vi.stubGlobal('scrollY', 500)
    vi.spyOn(searchEl, 'getBoundingClientRect').mockReturnValue(makeMockRect(-10, 40))
    vi.spyOn(listRoot, 'getBoundingClientRect').mockReturnValue(makeMockRect(42, 2358))
    expect(resolveViewSwitchScrollPlan({ source: 'sidebar' })).toEqual({ mode: 'preserve', targetY: null, capturedScrollY: 500 })

    vi.stubGlobal('scrollY', 1400)
    vi.spyOn(searchEl, 'getBoundingClientRect').mockReturnValue(makeMockRect(-920, 60))
    vi.spyOn(listRoot, 'getBoundingClientRect').mockReturnValue(makeMockRect(-800, 2400))
    const expectedY = 1400 - 920 - VIEW_SWITCH_LIST_ENTRY_TOP_GAP_PX
    expect(resolveListEntryScrollY(window, document)).toBe(expectedY)
    expect(resolveViewSwitchScrollPlan({ source: 'sidebar' })).toEqual({ mode: 'list-entry', targetY: expectedY, capturedScrollY: 1400 })
    expect(resolveViewSwitchScrollPlan({ source: 'mobile-menu' })).toEqual({ mode: 'list-entry', targetY: expectedY, capturedScrollY: 1400 })
  })

  it.each([
    [
      'preserve scrolled',
      '/timeline/?q=rain',
      { mode: 'preserve' as const, targetY: null, capturedScrollY: 540 },
      true,
      {
        pathname: '/timeline/',
        search: '?q=rain',
        mode: 'preserve',
        y: 540,
      },
    ],
    [
      'hash skips intent',
      '/timeline/#alice-1234567',
      { mode: 'list-entry' as const, targetY: 456, capturedScrollY: 1800 },
      false,
      null,
    ],
    [
      'top without query skips',
      '/timeline/',
      { mode: 'preserve' as const, targetY: null, capturedScrollY: 0 },
      false,
      null,
    ],
    [
      'top with ?q= persists y=0',
      '/timeline/?q=rain',
      { mode: 'preserve' as const, targetY: null, capturedScrollY: 0 },
      true,
      {
        pathname: '/timeline/',
        search: '?q=rain',
        mode: 'preserve',
        y: 0,
      },
    ],
    [
      'list-entry persists targetY',
      '/ja/timeline/',
      { mode: 'list-entry' as const, targetY: 420, capturedScrollY: 2000 },
      true,
      {
        pathname: '/ja/timeline/',
        search: '',
        mode: 'list-entry',
        y: 420,
      },
    ],
  ])('persistPreHydrationViewSwitchIntent (%s)', (_label, targetHref, plan, expectedSaved, expectedPayload) => {
    expect(persistPreHydrationViewSwitchIntent({ targetHref, plan })).toBe(expectedSaved)
    const raw = sessionStorage.getItem(VIEW_SWITCH_SCROLL_INTENT_STORAGE_KEY)
    if (expectedPayload) {
      expect(JSON.parse(raw!)).toMatchObject(expectedPayload)
    }
    else {
      expect(raw).toBeNull()
    }
  })

  it('clears intents and degrades safely when sessionStorage throws', () => {
    persistPreHydrationViewSwitchIntent({
      targetHref: '/timeline/',
      plan: { mode: 'preserve', targetY: null, capturedScrollY: 200 },
    })
    clearPreHydrationViewSwitchIntent(window)
    expect(sessionStorage.getItem(VIEW_SWITCH_SCROLL_INTENT_STORAGE_KEY)).toBeNull()

    const blocked = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('sessionStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
    expect(persistPreHydrationViewSwitchIntent({
      targetHref: '/timeline/',
      plan: { mode: 'preserve', targetY: null, capturedScrollY: 300 },
    })).toBe(false)
    expect(() => clearPreHydrationViewSwitchIntent(window)).not.toThrow()
  })
})
