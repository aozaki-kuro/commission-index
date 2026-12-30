// @vitest-environment jsdom
import { AGE_GATE_STATE_EVENT } from '@features/home/warning/ageGate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountFloatingButtonsAutoHide } from './floatingButtonsAutoHide'

describe('floatingButtonsAutoHide (Afterlight corner triggers)', () => {
  let originalScrollY: PropertyDescriptor | undefined
  let originalInnerHeight: PropertyDescriptor | undefined
  let originalScrollHeight: PropertyDescriptor | undefined
  let scrollY = 0

  const restoreDescriptor = (target: object, key: PropertyKey, descriptor?: PropertyDescriptor) => {
    if (descriptor)
      Object.defineProperty(target, key, descriptor)
    else
      Reflect.deleteProperty(target, key)
  }

  beforeEach(() => {
    scrollY = 0
    document.body.innerHTML = `
      <div class="corner-left" id="corner-left">
        <button type="button" class="bare-trigger" id="open-index-btn">Index</button>
      </div>
      <div class="corner-right" id="corner-right">
        <button type="button" class="bare-trigger" id="corner-find">Find</button>
        <button type="button" class="bare-trigger" id="theme-corner-btn">◐</button>
      </div>
    `

    originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')
    originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight')
    originalScrollHeight = Object.getOwnPropertyDescriptor(document.documentElement, 'scrollHeight')
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => scrollY,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 844,
    })
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: 3000,
    })

    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })))
  })

  afterEach(() => {
    restoreDescriptor(window, 'scrollY', originalScrollY)
    restoreDescriptor(window, 'innerHeight', originalInnerHeight)
    restoreDescriptor(document.documentElement, 'scrollHeight', originalScrollHeight)
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('keeps corners bare at scroll-top, adds frosted wash past 12px, hides downward past 72px, and restores on upward scroll', () => {
    const left = document.getElementById('corner-left')!
    const right = document.getElementById('corner-right')!

    const dispose = mountFloatingButtonsAutoHide()
    expect(left.classList.contains('is-scrolled')).toBe(false)
    expect(right.classList.contains('is-scrolled')).toBe(false)
    expect(left.classList.contains('is-scroll-hidden')).toBe(false)

    // Scroll to 40px: frosted paper wash turns on, still visible (<= 72px).
    scrollY = 40
    window.dispatchEvent(new Event('scroll'))
    expect(left.classList.contains('is-scrolled')).toBe(true)
    expect(right.classList.contains('is-scrolled')).toBe(true)
    expect(left.classList.contains('is-scroll-hidden')).toBe(false)

    // Scroll down past 72px: corners hide cleanly.
    scrollY = 140
    window.dispatchEvent(new Event('scroll'))
    expect(left.classList.contains('is-scroll-hidden')).toBe(true)
    expect(right.classList.contains('is-scroll-hidden')).toBe(true)

    // Micro jitter (< 6px) does not flip visibility.
    scrollY = 136
    window.dispatchEvent(new Event('scroll'))
    expect(left.classList.contains('is-scroll-hidden')).toBe(true)

    // Upward scroll (>= 6px): corners restore immediately.
    scrollY = 120
    window.dispatchEvent(new Event('scroll'))
    expect(left.classList.contains('is-scroll-hidden')).toBe(false)
    expect(right.classList.contains('is-scroll-hidden')).toBe(false)

    // Return to top (<= 12px): pure transparent bare text again.
    scrollY = 0
    window.dispatchEvent(new Event('scroll'))
    expect(left.classList.contains('is-scrolled')).toBe(false)
    expect(left.classList.contains('is-scroll-hidden')).toBe(false)

    dispose()
  })

  it('clears hidden state when transitioning mobile -> desktop -> mobile and when AgeGate closes', () => {
    const mediaListeners: Array<(event: MediaQueryListEvent) => void> = []
    let isDesktop = false
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      get matches() {
        return isDesktop
      },
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
        mediaListeners.push(listener)
      },
      removeEventListener: vi.fn(),
    })))

    const left = document.getElementById('corner-left')!
    const dispose = mountFloatingButtonsAutoHide()

    scrollY = 200
    window.dispatchEvent(new Event('scroll'))
    expect(left.classList.contains('is-scroll-hidden')).toBe(true)

    // AgeGate close restores corners immediately.
    window.dispatchEvent(new CustomEvent(AGE_GATE_STATE_EVENT, {
      detail: { open: false },
    }))
    expect(left.classList.contains('is-scroll-hidden')).toBe(false)

    // Hide again, then switch to desktop -> classes reset.
    scrollY = 320
    window.dispatchEvent(new Event('scroll'))
    expect(left.classList.contains('is-scroll-hidden')).toBe(true)

    isDesktop = true
    for (const listener of mediaListeners)
      listener({ matches: true } as MediaQueryListEvent)
    expect(left.classList.contains('is-scrolled')).toBe(false)
    expect(left.classList.contains('is-scroll-hidden')).toBe(false)

    // Returning to mobile restores scrolled wash cleanly without stale hidden state.
    isDesktop = false
    for (const listener of mediaListeners)
      listener({ matches: false } as MediaQueryListEvent)
    expect(left.classList.contains('is-scrolled')).toBe(true)
    expect(left.classList.contains('is-scroll-hidden')).toBe(false)

    dispose()
  })
})
