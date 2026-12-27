// @vitest-environment jsdom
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
    document.body.innerHTML = ''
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

  it('always preserves scrollY for inline-tabs regardless of scroll depth', () => {
    document.body.innerHTML = `
      <div id="commission-search"></div>
      <div id="--------Commissions--------"></div>
    `
    const listRoot = document.getElementById('--------Commissions--------')!
    vi.spyOn(listRoot, 'getBoundingClientRect').mockReturnValue({
      top: -120,
      bottom: 2000,
      height: 2120,
    } as DOMRect)
    vi.stubGlobal('scrollY', 620)

    const plan = resolveViewSwitchScrollPlan({ source: 'inline-tabs' })
    expect(plan).toEqual({
      mode: 'preserve',
      targetY: null,
      capturedScrollY: 620,
    })
  })

  it('preserves scrollY when shared chrome / list top is still visible, and lands at search entry when deep in list', () => {
    document.body.innerHTML = `
      <div id="commission-search"></div>
      <div id="--------Commissions--------"></div>
    `
    const searchEl = document.getElementById('commission-search')!
    const listRoot = document.getElementById('--------Commissions--------')!

    // Shallow scroll: search bar just scrolled past top (-10px), but list root is still visible (+42px).
    vi.stubGlobal('scrollY', 500)
    vi.spyOn(searchEl, 'getBoundingClientRect').mockReturnValue({
      top: -10,
      bottom: 30,
      height: 40,
    } as DOMRect)
    vi.spyOn(listRoot, 'getBoundingClientRect').mockReturnValue({
      top: 42,
      bottom: 2400,
      height: 2358,
    } as DOMRect)

    expect(resolveViewSwitchScrollPlan({ source: 'sidebar' })).toEqual({
      mode: 'preserve',
      targetY: null,
      capturedScrollY: 500,
    })

    // Deep scroll: list root top is above viewport (-800px), search bar is at -920px (docY = 1400 - 920 = 480).
    vi.stubGlobal('scrollY', 1400)
    vi.spyOn(searchEl, 'getBoundingClientRect').mockReturnValue({
      top: -920,
      bottom: -860,
      height: 60,
    } as DOMRect)
    vi.spyOn(listRoot, 'getBoundingClientRect').mockReturnValue({
      top: -800,
      bottom: 1600,
      height: 2400,
    } as DOMRect)

    const expectedEntryY = 1400 - 920 - VIEW_SWITCH_LIST_ENTRY_TOP_GAP_PX
    expect(resolveListEntryScrollY(window, document)).toBe(expectedEntryY)
    expect(resolveViewSwitchScrollPlan({ source: 'sidebar' })).toEqual({
      mode: 'list-entry',
      targetY: expectedEntryY,
      capturedScrollY: 1400,
    })
    expect(resolveViewSwitchScrollPlan({ source: 'mobile-menu' })).toEqual({
      mode: 'list-entry',
      targetY: expectedEntryY,
      capturedScrollY: 1400,
    })
  })

  it('persists one-shot pre-hydration intents cleanly, skips hashes and top preserves, and tolerates blocked storage', () => {
    const saved = persistPreHydrationViewSwitchIntent({
      targetHref: '/timeline/?q=rain',
      plan: { mode: 'preserve', targetY: null, capturedScrollY: 540 },
    })
    expect(saved).toBe(true)
    const parsed = JSON.parse(sessionStorage.getItem(VIEW_SWITCH_SCROLL_INTENT_STORAGE_KEY)!) as Record<string, unknown>
    expect(parsed).toMatchObject({
      pathname: '/timeline/',
      search: '?q=rain',
      mode: 'preserve',
      y: 540,
    })
    expect(typeof parsed.createdAt).toBe('number')

    // Work-level #hash clears intent and does not persist.
    expect(persistPreHydrationViewSwitchIntent({
      targetHref: '/timeline/#alice-1234567',
      plan: { mode: 'list-entry', targetY: 456, capturedScrollY: 1800 },
    })).toBe(false)
    expect(sessionStorage.getItem(VIEW_SWITCH_SCROLL_INTENT_STORAGE_KEY)).toBeNull()

    // Preserve at y === 0 without ?q= skips persistence.
    expect(persistPreHydrationViewSwitchIntent({
      targetHref: '/timeline/',
      plan: { mode: 'preserve', targetY: null, capturedScrollY: 0 },
    })).toBe(false)
    expect(sessionStorage.getItem(VIEW_SWITCH_SCROLL_INTENT_STORAGE_KEY)).toBeNull()

    // Preserve at y === 0 WITH ?q= persists zero-offset intent so destination skips Tier 4 ?q= auto-jump.
    expect(persistPreHydrationViewSwitchIntent({
      targetHref: '/timeline/?q=rain',
      plan: { mode: 'preserve', targetY: null, capturedScrollY: 0 },
    })).toBe(true)
    expect(JSON.parse(sessionStorage.getItem(VIEW_SWITCH_SCROLL_INTENT_STORAGE_KEY)!)).toMatchObject({
      pathname: '/timeline/',
      search: '?q=rain',
      mode: 'preserve',
      y: 0,
    })

    // list-entry persists targetY.
    expect(persistPreHydrationViewSwitchIntent({
      targetHref: '/ja/timeline/',
      plan: { mode: 'list-entry', targetY: 420, capturedScrollY: 2000 },
    })).toBe(true)
    expect(JSON.parse(sessionStorage.getItem(VIEW_SWITCH_SCROLL_INTENT_STORAGE_KEY)!)).toMatchObject({
      pathname: '/ja/timeline/',
      search: '',
      mode: 'list-entry',
      y: 420,
    })

    clearPreHydrationViewSwitchIntent(window)
    expect(sessionStorage.getItem(VIEW_SWITCH_SCROLL_INTENT_STORAGE_KEY)).toBeNull()

    // Blocked storage degrades safely.
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    })
    expect(persistPreHydrationViewSwitchIntent({
      targetHref: '/timeline/',
      plan: { mode: 'preserve', targetY: null, capturedScrollY: 300 },
    })).toBe(false)
    expect(() => clearPreHydrationViewSwitchIntent(window)).not.toThrow()
  })
})
