// @vitest-environment jsdom
import { makeMockRect } from '@features/home/testUtils'
import { AGE_GATE_STATE_EVENT } from '@features/home/warning/ageGate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountFloatingButtonsAutoHide } from './floatingButtonsAutoHide'

function stubProp(target: object, key: PropertyKey, descriptor: PropertyDescriptor) {
  const prev = Object.getOwnPropertyDescriptor(target, key)
  Object.defineProperty(target, key, { configurable: true, ...descriptor })
  return () => {
    if (prev)
      Object.defineProperty(target, key, prev)
    else
      Reflect.deleteProperty(target, key)
  }
}

describe('floatingButtonsAutoHide (Afterlight corner triggers)', () => {
  let scrollY = 0
  let restorers: Array<() => void> = []
  let rafQueue: FrameRequestCallback[] = []

  const flushRaf = () => {
    const pending = rafQueue
    rafQueue = []
    for (const cb of pending) cb(16)
  }

  const scrollTo = (y: number) => {
    scrollY = y
    window.dispatchEvent(new Event('scroll'))
    flushRaf()
  }

  beforeEach(() => {
    scrollY = 0
    rafQueue = []
    document.body.innerHTML = `
      <div class="corner-left" id="corner-left"><button type="button" id="open-index-btn">Index</button></div>
      <nav class="mobile-top-lang" id="mobile-top-lang"><a href="/" data-locale="en" aria-current="page">EN</a></nav>
      <div class="corner-right" id="corner-right"><button type="button" id="corner-find">Find</button></div>
    `
    restorers = [
      stubProp(window, 'scrollY', {
        get: () => scrollY,
      }),
      stubProp(window, 'innerHeight', { value: 844 }),
      stubProp(document.documentElement, 'scrollHeight', { value: 3000 }),
    ]
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })))
  })

  afterEach(() => {
    while (restorers.length > 0) restorers.pop()?.()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('tracks scrolled wash (>12px), downward hide (>72px + 6px deadzone), upward restore, and rAF coalescing', () => {
    const left = document.getElementById('corner-left')!
    const right = document.getElementById('corner-right')!
    const dispose = mountFloatingButtonsAutoHide()
    expect(left.classList.contains('is-scrolled')).toBe(false)

    scrollTo(40)
    expect(left.classList.contains('is-scrolled')).toBe(true)
    expect(left.classList.contains('is-scroll-hidden')).toBe(false)

    scrollTo(140)
    expect(left.classList.contains('is-scroll-hidden')).toBe(true)
    expect(right.classList.contains('is-scroll-hidden')).toBe(true)

    scrollTo(136) // < 6px deadzone
    expect(left.classList.contains('is-scroll-hidden')).toBe(true)

    scrollTo(120)
    expect(left.classList.contains('is-scroll-hidden')).toBe(false)

    scrollTo(0)
    expect(left.classList.contains('is-scrolled')).toBe(false)
    dispose()
  })

  it('resets state on mobile/desktop media changes and AgeGate close', () => {
    const listeners: Array<(e: MediaQueryListEvent) => void> = []
    let isDesktop = false
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      get matches() { return isDesktop },
      addEventListener: (_: string, l: (e: MediaQueryListEvent) => void) => listeners.push(l),
      removeEventListener: vi.fn(),
    })))

    const left = document.getElementById('corner-left')!
    const dispose = mountFloatingButtonsAutoHide()

    scrollTo(200)
    expect(left.classList.contains('is-scroll-hidden')).toBe(true)

    window.dispatchEvent(new CustomEvent(AGE_GATE_STATE_EVENT, {
      detail: { open: false },
    }))
    expect(left.classList.contains('is-scroll-hidden')).toBe(false)

    scrollTo(320)
    expect(left.classList.contains('is-scroll-hidden')).toBe(true)

    isDesktop = true
    listeners.forEach(l => l({ matches: true } as MediaQueryListEvent))
    expect(left.classList.contains('is-scrolled')).toBe(false)
    expect(left.classList.contains('is-scroll-hidden')).toBe(false)

    isDesktop = false
    listeners.forEach(l => l({ matches: false } as MediaQueryListEvent))
    expect(left.classList.contains('is-scrolled')).toBe(true)
    expect(left.classList.contains('is-scroll-hidden')).toBe(false)
    dispose()
  })

  it('toggles is-directory-visible & #mobile-top-lang inert via IntersectionObserver + keyboard focus, preserving zero-flash boot', () => {
    const dir = document.createElement('section')
    dir.id = 'directory'
    const left = document.getElementById('corner-left')!
    const topLang = document.getElementById('mobile-top-lang')!
    left.classList.add('is-directory-visible')
    document.documentElement.dataset.cornerBoot = 'hide-left'

    let classDuringMeasure = false
    dir.getBoundingClientRect = () => {
      classDuringMeasure = left.classList.contains('is-directory-visible')
      return makeMockRect(340, 180)
    }
    document.body.appendChild(dir)

    const callbacks: IntersectionObserverCallback[] = []
    const disconnect = vi.fn()
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: IntersectionObserverCallback) { callbacks.push(cb) }
      observe = vi.fn()
      disconnect = disconnect
      unobserve = vi.fn()
    })

    const dispose = mountFloatingButtonsAutoHide()
    expect(classDuringMeasure).toBe(true)
    expect(document.documentElement.dataset.cornerBoot).toBeUndefined()
    expect(document.documentElement.dataset.cornerTransitions).toBeUndefined()
    flushRaf()
    expect(document.documentElement.dataset.cornerTransitions).toBe('on')
    expect(left.classList.contains('is-directory-visible')).toBe(true)
    expect(topLang.hasAttribute('inert')).toBe(false)

    const notify = (isIntersecting: boolean) =>
      callbacks[0]?.([
        { isIntersecting } as IntersectionObserverEntry,
      ], {} as IntersectionObserver)

    notify(false)
    expect(left.classList.contains('is-directory-visible')).toBe(false)
    expect(topLang.hasAttribute('inert')).toBe(true)

    // Keyboard focus inside cornerLeft keeps topLang inert even when directory re-enters viewport.
    const indexBtn = document.getElementById('open-index-btn')!
    indexBtn.focus()
    notify(true)
    expect(topLang.hasAttribute('inert')).toBe(true)
    indexBtn.blur()
    expect(topLang.hasAttribute('inert')).toBe(false)

    dispose()
    expect(disconnect).toHaveBeenCalled()
    expect(document.documentElement.dataset.cornerTransitions).toBeUndefined()
  })
})
