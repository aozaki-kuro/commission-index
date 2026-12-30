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
      <nav class="mobile-top-lang" id="mobile-top-lang">
        <a href="/" data-locale="en" aria-current="page">EN</a>
        <a href="/zh-tw/" data-locale="zh-tw">繁</a>
        <a href="/ja/" data-locale="ja">日</a>
      </nav>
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

  it('hides mobile top-left Index while #directory is intersecting and reveals it once scrolled past', () => {
    const dir = document.createElement('section')
    dir.id = 'directory'
    dir.getBoundingClientRect = () => ({
      top: 340,
      bottom: 520,
      left: 0,
      right: 390,
      width: 390,
      height: 180,
      x: 0,
      y: 340,
      toJSON: () => ({}),
    })
    document.body.appendChild(dir)

    const callbacks: IntersectionObserverCallback[] = []
    const disconnectSpy = vi.fn()
    const observeSpy = vi.fn()
    class MockIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        callbacks.push(cb)
      }

      observe = observeSpy
      disconnect = disconnectSpy
      unobserve = vi.fn()
      takeRecords = () => []
      root = null
      rootMargin = ''
      thresholds = [0]
    }
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)

    const left = document.getElementById('corner-left')!
    const topLang = document.getElementById('mobile-top-lang')!
    const dispose = mountFloatingButtonsAutoHide()

    // Initial synchronous rect check marks Index hidden on Screen 1 and keeps top-left language interactive.
    expect(observeSpy).toHaveBeenCalledWith(dir)
    expect(left.classList.contains('is-directory-visible')).toBe(true)
    expect(topLang.hasAttribute('inert')).toBe(false)
    expect(topLang.getAttribute('aria-hidden')).toBeNull()

    // Scrolling past #directory clears is-directory-visible so Index can appear and top-left language yields.
    callbacks[0]?.(
      [
        { isIntersecting: false } as IntersectionObserverEntry,
      ],
      {} as IntersectionObserver,
    )
    expect(left.classList.contains('is-directory-visible')).toBe(false)
    expect(topLang.hasAttribute('inert')).toBe(true)
    expect(topLang.getAttribute('aria-hidden')).toBe('true')

    // Scrolling back up into #directory hides Index again and restores top-left language.
    callbacks[0]?.(
      [
        { isIntersecting: true } as IntersectionObserverEntry,
      ],
      {} as IntersectionObserver,
    )
    expect(left.classList.contains('is-directory-visible')).toBe(true)
    expect(topLang.hasAttribute('inert')).toBe(false)
    expect(topLang.getAttribute('aria-hidden')).toBeNull()

    // While Index retains keyboard focus when scrolling back to the top, top-left language stays
    // inert/hidden to prevent overlap, then restores as soon as Index loses focus.
    const indexBtn = document.getElementById('open-index-btn')!
    callbacks[0]?.(
      [
        { isIntersecting: false } as IntersectionObserverEntry,
      ],
      {} as IntersectionObserver,
    )
    indexBtn.focus()
    callbacks[0]?.(
      [
        { isIntersecting: true } as IntersectionObserverEntry,
      ],
      {} as IntersectionObserver,
    )
    expect(left.classList.contains('is-directory-visible')).toBe(true)
    expect(topLang.hasAttribute('inert')).toBe(true)
    expect(topLang.getAttribute('aria-hidden')).toBe('true')

    indexBtn.blur()
    expect(topLang.hasAttribute('inert')).toBe(false)
    expect(topLang.getAttribute('aria-hidden')).toBeNull()

    dispose()
    expect(disconnectSpy).toHaveBeenCalled()
    expect(left.classList.contains('is-directory-visible')).toBe(false)
  })

  it('preserves pre-applied is-directory-visible without flashing off before measuring #directory and gates transitions until post-mount rAF', () => {
    const dir = document.createElement('section')
    dir.id = 'directory'
    const left = document.getElementById('corner-left')!
    left.classList.add('is-directory-visible')
    document.documentElement.dataset.cornerBoot = 'hide-left'

    let classDuringMeasure: boolean | null = null
    dir.getBoundingClientRect = () => {
      classDuringMeasure = left.classList.contains('is-directory-visible')
      return {
        top: 340,
        bottom: 520,
        left: 0,
        right: 390,
        width: 390,
        height: 180,
        x: 0,
        y: 340,
        toJSON: () => ({}),
      }
    }
    document.body.appendChild(dir)

    const rafCallbacks: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb)
      return rafCallbacks.length
    })

    const dispose = mountFloatingButtonsAutoHide()
    expect(classDuringMeasure).toBe(true)
    expect(left.classList.contains('is-directory-visible')).toBe(true)
    expect(document.documentElement.dataset.cornerBoot).toBeUndefined()
    expect(document.documentElement.dataset.cornerTransitions).toBeUndefined()

    for (const cb of rafCallbacks)
      cb(16)
    expect(document.documentElement.dataset.cornerTransitions).toBe('on')

    dispose()
    expect(document.documentElement.dataset.cornerTransitions).toBeUndefined()
  })
})
