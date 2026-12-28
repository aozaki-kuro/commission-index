// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  decodeDeferredImageSrc,
  decodeDeferredImageSrcSet,
  demoteLockedCommissionDom,
  encodeDeferredImageSrc,
  encodeDeferredImageSrcSet,
  isDarkFrostPalette,
  isImageActuallyLoaded,
  promoteLockedCommissionDom,
} from './commissionImageKey'

describe('commissionImageKey', () => {
  it('encodes production /_astro/*.webp URLs without slashes or image extensions (reader-mode safe)', () => {
    const src = '/_astro/hero.Bx3f9a_Z12345.webp'
    const srcSet = '/_astro/hero.Bx3f9a_Z768.webp 768w, /_astro/hero.Bx3f9a_Z1080.webp 1080w, /_astro/hero.Bx3f9a_Z1280.webp 1280w'

    const encodedSrc = encodeDeferredImageSrc(src)
    const encodedSrcSet = encodeDeferredImageSrcSet(srcSet)

    expect(encodedSrc).toBe('a:hero.Bx3f9a_Z12345')
    expect(encodedSrc).not.toMatch(/\/|\.webp\b|https?:/i)
    expect(encodedSrcSet).toBe('a:hero.Bx3f9a_Z768@768|hero.Bx3f9a_Z1080@1080|hero.Bx3f9a_Z1280@1280')
    expect(encodedSrcSet).not.toMatch(/\/|\.webp\b|\bw\b|https?:/i)

    expect(decodeDeferredImageSrc(encodedSrc)).toBe(src)
    expect(decodeDeferredImageSrcSet(encodedSrcSet)).toBe(srcSet)
  })

  it('round-trips arbitrary dev /_image URLs via base64url fallback without slashes or extensions', () => {
    const devSrc = '/_image?href=%2Fgenerated%2Fsource-images%2F1.png&w=1280&f=webp'
    const devSrcSet = `${devSrc} 768w, ${devSrc}&w=1080 1080w`

    const encodedSrc = encodeDeferredImageSrc(devSrc)
    const encodedSrcSet = encodeDeferredImageSrcSet(devSrcSet)

    expect(encodedSrc.startsWith('u:')).toBe(true)
    expect(encodedSrc).not.toMatch(/\/|\.webp\b|\.png\b/i)
    expect(encodedSrcSet.startsWith('u:')).toBe(true)
    expect(encodedSrcSet).not.toMatch(/\/|\.webp\b|\.png\b/i)

    expect(decodeDeferredImageSrc(encodedSrc)).toBe(devSrc)
    expect(decodeDeferredImageSrcSet(encodedSrcSet)).toBe(devSrcSet)
  })

  it('promotes and demotes commission DOM images and external links cleanly', () => {
    const container = document.createElement('div')
    const src = '/_astro/sample.abc_Z1280.webp'
    const srcSet = '/_astro/sample.abc_Z768.webp 768w, /_astro/sample.abc_Z1280.webp 1280w'
    container.innerHTML = `
      <div data-commission-image="true">
        <img
          data-img-k="${encodeDeferredImageSrc(src)}"
          data-img-s="${encodeDeferredImageSrcSet(srcSet)}"
          data-img-a="Alice — Artist (2026/01/01)"
          sizes="(max-width: 768px) 92vw, 640px"
          alt="Age-restricted preview"
          width="1280"
          height="525"
        />
      </div>
      <a data-locked-href="https://twitter.com/example/status/1" aria-disabled="true" tabindex="-1">Twitter</a>
    `

    const img = container.querySelector('img')!
    const link = container.querySelector('a')!

    expect(img.getAttribute('src')).toBeNull()
    expect(isImageActuallyLoaded(img)).toBe(false)
    expect(link.getAttribute('href')).toBeNull()

    promoteLockedCommissionDom(container)
    expect(img.getAttribute('srcset')).toBe(srcSet)
    expect(img.getAttribute('src')).toBe(src)
    expect(img.getAttribute('alt')).toBe('Alice — Artist (2026/01/01)')
    expect(link.getAttribute('href')).toBe('https://twitter.com/example/status/1')
    expect(link.getAttribute('aria-disabled')).toBeNull()
    expect(link.getAttribute('tabindex')).toBeNull()

    demoteLockedCommissionDom(container, 'Age-restricted preview')
    expect(img.getAttribute('src')).toBeNull()
    expect(img.getAttribute('srcset')).toBeNull()
    expect(img.getAttribute('alt')).toBe('Age-restricted preview')
    expect(link.getAttribute('href')).toBeNull()
    expect(link.getAttribute('aria-disabled')).toBe('true')
    expect(link.getAttribute('tabindex')).toBe('-1')
  })

  it('detects very dark frost palettes that need light badge ink under the light-mode scrim', () => {
    expect(isDarkFrostPalette(['#000', '#111', '#111', '#000'])).toBe(true)
    expect(isDarkFrostPalette(['#bbb', '#ccc', '#ddd', '#eee'])).toBe(false)
    expect(isDarkFrostPalette(['#768', '#879', '#678', '#789'])).toBe(false)
    expect(isDarkFrostPalette(undefined)).toBe(false)
  })
})
