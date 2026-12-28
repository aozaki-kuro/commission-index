// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountImageFadeIn } from './imageFadeIn'

function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('mountImageFadeIn', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    delete document.documentElement.dataset.imageFade
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('marks already-complete promoted images before enabling fade, skips src-less locked images, and handles load/error without leaving blanks', () => {
    document.body.innerHTML = `
      <div id="w1" data-commission-image><img id="img1" src="/_astro/1.webp" /></div>
      <div id="w2" data-commission-image><img id="img2" src="/_astro/2.webp" /></div>
      <div id="w3" data-commission-image><img id="img3" src="/_astro/3.webp" /></div>
      <div id="wLocked" data-commission-image><img id="imgLocked" /></div>
      <div id="missing" data-commission-image><div>missing</div></div>
    `
    Object.defineProperty(document.getElementById('img1')!, 'complete', { value: true })
    Object.defineProperty(document.getElementById('img2')!, 'complete', { value: false })
    Object.defineProperty(document.getElementById('img3')!, 'complete', { value: false })
    Object.defineProperty(document.getElementById('imgLocked')!, 'complete', { value: true })

    const cleanup = mountImageFadeIn()
    expect(document.documentElement.dataset.imageFade).toBe('on')
    expect(document.getElementById('w1')?.hasAttribute('data-loaded')).toBe(true)
    expect(document.getElementById('w2')?.hasAttribute('data-loaded')).toBe(false)
    expect(document.getElementById('w3')?.hasAttribute('data-loaded')).toBe(false)
    expect(document.getElementById('wLocked')?.hasAttribute('data-loaded')).toBe(false)

    document.getElementById('img2')!.dispatchEvent(new Event('load'))
    document.getElementById('img3')!.dispatchEvent(new Event('error'))
    expect(document.getElementById('w2')?.hasAttribute('data-loaded')).toBe(true)
    expect(document.getElementById('w3')?.hasAttribute('data-loaded')).toBe(true)
    cleanup()
  })

  it('waits for img.decode() before revealing and still reveals when decode rejects', async () => {
    document.body.innerHTML = `
      <div id="w1" data-commission-image><img id="img1" src="/_astro/1.webp" /></div>
      <div id="w2" data-commission-image><img id="img2" src="/_astro/2.webp" /></div>
    `
    const img1 = document.getElementById('img1') as HTMLImageElement
    const img2 = document.getElementById('img2') as HTMLImageElement
    const d1 = createDeferred<void>()
    const d2 = createDeferred<void>()
    Object.defineProperty(img1, 'complete', { value: false })
    Object.defineProperty(img2, 'complete', { value: false })
    Object.defineProperty(img1, 'decode', {
      configurable: true,
      value: vi.fn(() => d1.promise),
    })
    Object.defineProperty(img2, 'decode', {
      configurable: true,
      value: vi.fn(() => d2.promise),
    })

    const cleanup = mountImageFadeIn()
    img1.dispatchEvent(new Event('load'))
    img2.dispatchEvent(new Event('load'))

    expect(document.getElementById('w1')?.hasAttribute('data-loaded')).toBe(false)
    expect(document.getElementById('w2')?.hasAttribute('data-loaded')).toBe(false)

    d1.resolve()
    d2.reject(new Error('decode failed'))
    await Promise.resolve()
    await Promise.resolve()

    expect(document.getElementById('w1')?.hasAttribute('data-loaded')).toBe(true)
    expect(document.getElementById('w2')?.hasAttribute('data-loaded')).toBe(true)
    cleanup()
  })

  it('ignores late decode resolution and events after cleanup', async () => {
    document.body.innerHTML = `
      <div id="w1" data-commission-image><img id="img1" src="/_astro/1.webp" /></div>
      <div id="w2" data-commission-image><img id="img2" src="/_astro/2.webp" /></div>
    `
    const img1 = document.getElementById('img1') as HTMLImageElement
    const img2 = document.getElementById('img2') as HTMLImageElement
    const deferred = createDeferred<void>()
    Object.defineProperty(img1, 'complete', { value: false })
    Object.defineProperty(img2, 'complete', { value: false })
    Object.defineProperty(img1, 'decode', {
      configurable: true,
      value: vi.fn(() => deferred.promise),
    })

    const cleanup = mountImageFadeIn()
    img1.dispatchEvent(new Event('load'))
    cleanup()

    deferred.resolve()
    await Promise.resolve()
    await Promise.resolve()
    img2.dispatchEvent(new Event('load'))

    expect(document.getElementById('w1')?.hasAttribute('data-loaded')).toBe(false)
    expect(document.getElementById('w2')?.hasAttribute('data-loaded')).toBe(false)
  })
})
