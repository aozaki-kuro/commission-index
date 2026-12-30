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

  it('promotes only the active multi-slot #opening-plate candidate and demotes back to SSR defaults', () => {
    const opening = document.createElement('div')
    opening.id = 'opening-plate'
    opening.dataset.openingLeadPublicId = 'pub-0'
    opening.innerHTML = [0, 1, 2].map((slot) => {
      const loading = slot === 0
        ? 'eager'
        : 'lazy'
      const fetchPriority = slot === 0
        ? 'high'
        : 'low'
      return `
      <div class="opening-plate-slot" data-lead-slot="${slot}">
        <figure data-opening-lead-plate="true" data-opening-lead-public-id="pub-${slot}">
          <div data-commission-image="true">
            <img
              data-img-k="${encodeDeferredImageSrc(`/_astro/slot-${slot}.webp`)}"
              data-img-s="${encodeDeferredImageSrcSet(`/_astro/slot-${slot}_768.webp 768w, /_astro/slot-${slot}.webp 1280w`)}"
              data-img-a="Slot ${slot} alt"
              alt="Age-restricted preview"
              loading="${loading}"
              fetchpriority="${fetchPriority}"
            />
          </div>
          <a data-locked-href="https://example.com/slot-${slot}" aria-disabled="true" tabindex="-1">Link</a>
        </figure>
      </div>
    `
    }).join('')
    document.body.appendChild(opening)
    document.documentElement.dataset.leadSlot = '1'

    try {
      promoteLockedCommissionDom(opening)

      expect(opening.dataset.openingLeadPublicId).toBe('pub-1')
      const imgs = Array.from(opening.querySelectorAll('img'))
      const links = Array.from(opening.querySelectorAll('a'))

      // Inactive slot 0 & 2 never receive src/srcset or unlocked links
      for (const inactive of [0, 2]) {
        expect(imgs[inactive]!.getAttribute('src')).toBeNull()
        expect(imgs[inactive]!.getAttribute('srcset')).toBeNull()
        expect(imgs[inactive]!.getAttribute('fetchpriority')).toBe('low')
        expect(imgs[inactive]!.getAttribute('loading')).toBe('lazy')
        expect(links[inactive]!.getAttribute('href')).toBeNull()
      }

      // Active slot 1 is promoted with high priority & eager loading
      expect(imgs[1]!.getAttribute('src')).toBe('/_astro/slot-1.webp')
      expect(imgs[1]!.getAttribute('srcset')).toBe('/_astro/slot-1_768.webp 768w, /_astro/slot-1.webp 1280w')
      expect(imgs[1]!.getAttribute('alt')).toBe('Slot 1 alt')
      expect(imgs[1]!.getAttribute('fetchpriority')).toBe('high')
      expect(imgs[1]!.getAttribute('loading')).toBe('eager')
      expect(links[1]!.getAttribute('href')).toBe('https://example.com/slot-1')

      // Demotion clears promoted attributes and restores SSR slot-0 priority defaults
      demoteLockedCommissionDom(opening, 'Age-restricted preview')
      for (const img of imgs) {
        expect(img.getAttribute('src')).toBeNull()
        expect(img.getAttribute('srcset')).toBeNull()
        expect(img.getAttribute('alt')).toBe('Age-restricted preview')
      }
      expect(imgs[0]!.getAttribute('fetchpriority')).toBe('high')
      expect(imgs[0]!.getAttribute('loading')).toBe('eager')
      expect(imgs[1]!.getAttribute('fetchpriority')).toBe('low')
      expect(imgs[1]!.getAttribute('loading')).toBe('lazy')
      expect(links[1]!.getAttribute('href')).toBeNull()
    }
    finally {
      delete document.documentElement.dataset.leadSlot
      opening.remove()
    }
  })

  it('detects very dark frost palettes that need light badge ink under the light-mode scrim', () => {
    expect(isDarkFrostPalette(['#000', '#111', '#111', '#000'])).toBe(true)
    expect(isDarkFrostPalette(['#bbb', '#ccc', '#ddd', '#eee'])).toBe(false)
    expect(isDarkFrostPalette(['#768', '#879', '#678', '#789'])).toBe(false)
    expect(isDarkFrostPalette(undefined)).toBe(false)
  })
})
