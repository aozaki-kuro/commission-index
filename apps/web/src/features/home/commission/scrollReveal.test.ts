// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountImageFadeIn } from './imageFadeIn'
import { mountScrollReveal } from './scrollReveal'

interface MockObserver {
  callback: IntersectionObserverCallback
  observed: Element[]
  unobserve: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
}

describe('scrollReveal and imageFadeIn', () => {
  let observers: MockObserver[] = []

  beforeEach(() => {
    observers = []
    document.body.innerHTML = ''
    delete document.documentElement.dataset.imageFade
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })))
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 1
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', class {
      observed: Element[] = []
      unobserve = vi.fn((el: Element) => {
        this.observed = this.observed.filter(item => item !== el)
      })

      disconnect = vi.fn()
      callback: IntersectionObserverCallback

      constructor(cb: IntersectionObserverCallback) {
        this.callback = cb
        observers.push(this)
      }

      observe(el: Element) {
        this.observed.push(el)
      }
    })
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
      return (this.closest('.hidden')
        ? []
        : [{}]) as unknown as DOMRectList
    })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('reveals above-fold entries immediately and animates below-fold entries via IntersectionObserver', () => {
    document.body.innerHTML = `
      <div data-commission-view-panel="character" data-commission-view-active="true">
        <article id="above" data-commission-entry="true"></article>
        <article id="below" data-commission-entry="true"></article>
      </div>
    `
    const above = document.getElementById('above')!
    const below = document.getElementById('below')!
    vi.spyOn(above, 'getBoundingClientRect').mockReturnValue({ top: 100 } as DOMRect)
    vi.spyOn(below, 'getBoundingClientRect').mockReturnValue({ top: 1200 } as DOMRect)

    const cleanup = mountScrollReveal()

    expect(above.hasAttribute('data-revealed')).toBe(true)
    expect(above.style.opacity).toBe('')
    expect(below.hasAttribute('data-revealed')).toBe(false)
    expect(below.style.opacity).toBe('0')
    expect(observers[0]?.observed).toEqual([below])

    observers[0].callback(
      [
        { target: below, isIntersecting: true } as unknown as IntersectionObserverEntry,
      ],
      observers[0] as unknown as IntersectionObserver,
    )
    expect(below.hasAttribute('data-revealed')).toBe(true)
    expect(below.classList.contains('animate-reveal-up')).toBe(true)
    below.dispatchEvent(new Event('animationend'))
    expect(below.style.opacity).toBe('')

    cleanup()
    expect(observers[0].disconnect).toHaveBeenCalledOnce()
  })

  it('skips hiding and observing when prefers-reduced-motion matches', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
    document.body.innerHTML = '<article id="below" data-commission-entry="true"></article>'
    const below = document.getElementById('below')!
    vi.spyOn(below, 'getBoundingClientRect').mockReturnValue({ top: 1200 } as DOMRect)

    const cleanup = mountScrollReveal()
    expect(below.style.opacity).toBe('')
    expect(observers).toHaveLength(0)
    cleanup()
  })

  it('mountImageFadeIn marks already-complete images before enabling fade and handles load/error without leaving blanks', () => {
    document.body.innerHTML = `
      <div id="w1" data-commission-image><img id="img1" /></div>
      <div id="w2" data-commission-image><img id="img2" /></div>
      <div id="w3" data-commission-image><img id="img3" /></div>
    `
    Object.defineProperty(document.getElementById('img1')!, 'complete', { value: true })
    Object.defineProperty(document.getElementById('img2')!, 'complete', { value: false })
    Object.defineProperty(document.getElementById('img3')!, 'complete', { value: false })

    const cleanup = mountImageFadeIn()
    expect(document.documentElement.dataset.imageFade).toBe('on')
    expect(document.getElementById('w1')?.hasAttribute('data-loaded')).toBe(true)
    expect(document.getElementById('w2')?.hasAttribute('data-loaded')).toBe(false)

    document.getElementById('img2')!.dispatchEvent(new Event('load'))
    document.getElementById('img3')!.dispatchEvent(new Event('error'))
    expect(document.getElementById('w2')?.hasAttribute('data-loaded')).toBe(true)
    expect(document.getElementById('w3')?.hasAttribute('data-loaded')).toBe(true)
    cleanup()
  })
})
