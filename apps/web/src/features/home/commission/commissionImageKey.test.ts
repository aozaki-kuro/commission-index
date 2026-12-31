// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  decodeDeferredImageSrc,
  decodeDeferredImageSrcSet,
  demoteLockedCommissionDom,
  encodeDeferredImageSrc,
  encodeDeferredImageSrcSet,
  isImageActuallyLoaded,
  promoteLockedCommissionDom,
} from './commissionImageKey'

describe('commissionImageKey', () => {
  it('encodes production /_astro/*.webp and dev /_image URLs without slashes or extensions (Reader-Mode safe)', () => {
    const prodSrc = '/_astro/hero.Bx3f9a_Z12345.webp'
    const prodSrcSet = '/_astro/hero.Bx3f9a_Z768.webp 768w, /_astro/hero.Bx3f9a_Z1280.webp 1280w'
    const encProd = encodeDeferredImageSrc(prodSrc)
    const encProdSet = encodeDeferredImageSrcSet(prodSrcSet)
    expect(encProd).toBe('a:hero.Bx3f9a_Z12345')
    expect(encProd).not.toMatch(/\/|\.webp\b|https?:/i)
    expect(encProdSet).toBe('a:hero.Bx3f9a_Z768@768|hero.Bx3f9a_Z1280@1280')
    expect(encProdSet).not.toMatch(/\/|\.webp\b|\bw\b|https?:/i)
    expect(decodeDeferredImageSrc(encProd)).toBe(prodSrc)
    expect(decodeDeferredImageSrcSet(encProdSet)).toBe(prodSrcSet)

    const devSrc = '/_image?href=%2Fgenerated%2Fsource-images%2F1.png&w=1280&f=webp'
    const devSrcSet = `${devSrc} 768w, ${devSrc}&w=1080 1080w`
    const encDev = encodeDeferredImageSrc(devSrc)
    const encDevSet = encodeDeferredImageSrcSet(devSrcSet)
    expect(encDev.startsWith('u:')).toBe(true)
    expect(encDev).not.toMatch(/\/|\.webp\b|\.png\b/i)
    expect(encDevSet.startsWith('u:')).toBe(true)
    expect(encDevSet).not.toMatch(/\/|\.webp\b|\.png\b/i)
    expect(decodeDeferredImageSrc(encDev)).toBe(devSrc)
    expect(decodeDeferredImageSrcSet(encDevSet)).toBe(devSrcSet)
  })

  it('promotes and demotes commission DOM images and external links cleanly', () => {
    const container = document.createElement('div')
    const src = '/_astro/sample.abc_Z1280.webp'
    const srcSet = '/_astro/sample.abc_Z768.webp 768w, /_astro/sample.abc_Z1280.webp 1280w'
    container.innerHTML = `
      <div data-commission-image="true">
        <img data-img-k="${encodeDeferredImageSrc(src)}" data-img-s="${encodeDeferredImageSrcSet(srcSet)}"
          data-img-a="Alice — Artist (2026/01/01)" alt="Age-restricted preview" />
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

  it('promotes ONLY the active multi-slot #opening-plate candidate and demotes back to SSR slot-0 defaults', () => {
    const opening = document.createElement('div')
    opening.id = 'opening-plate'
    opening.dataset.openingLeadPublicId = 'pub-0'
    opening.innerHTML = [0, 1, 2].map(slot => `
      <div class="opening-plate-slot" data-lead-slot="${slot}">
        <figure data-opening-lead-plate="true" data-opening-lead-public-id="pub-${slot}">
          <div data-commission-image="true">
            <img data-img-k="${encodeDeferredImageSrc(`/_astro/slot-${slot}.webp`)}"
              data-img-s="${encodeDeferredImageSrcSet(`/_astro/slot-${slot}_768.webp 768w, /_astro/slot-${slot}.webp 1280w`)}"
              data-img-a="Slot ${slot} alt" alt="Age-restricted preview"
              loading="${slot === 0
                ? 'eager'
                : 'lazy'}" fetchpriority="${slot === 0
                ? 'high'
                : 'low'}" />
          </div>
          <a data-locked-href="https://example.com/slot-${slot}" aria-disabled="true" tabindex="-1">Link</a>
        </figure>
      </div>
    `).join('')
    document.body.appendChild(opening)
    document.documentElement.dataset.leadSlot = '1'

    try {
      promoteLockedCommissionDom(opening)
      expect(opening.dataset.openingLeadPublicId).toBe('pub-1')
      const imgs = Array.from(opening.querySelectorAll('img'))
      const links = Array.from(opening.querySelectorAll('a'))

      for (const inactive of [0, 2]) {
        expect(imgs[inactive]!.getAttribute('src')).toBeNull()
        expect(imgs[inactive]!.getAttribute('srcset')).toBeNull()
        expect(imgs[inactive]!.getAttribute('fetchpriority')).toBe('low')
        expect(imgs[inactive]!.getAttribute('loading')).toBe('lazy')
        expect(links[inactive]!.getAttribute('href')).toBeNull()
      }

      expect(imgs[1]!.getAttribute('src')).toBe('/_astro/slot-1.webp')
      expect(imgs[1]!.getAttribute('srcset')).toBe('/_astro/slot-1_768.webp 768w, /_astro/slot-1.webp 1280w')
      expect(imgs[1]!.getAttribute('alt')).toBe('Slot 1 alt')
      expect(imgs[1]!.getAttribute('fetchpriority')).toBe('high')
      expect(imgs[1]!.getAttribute('loading')).toBe('eager')
      expect(links[1]!.getAttribute('href')).toBe('https://example.com/slot-1')

      demoteLockedCommissionDom(opening, 'Age-restricted preview')
      for (const img of imgs) {
        expect(img.getAttribute('src')).toBeNull()
        expect(img.getAttribute('srcset')).toBeNull()
      }
      expect(imgs[0]!.getAttribute('fetchpriority')).toBe('high')
      expect(imgs[1]!.getAttribute('fetchpriority')).toBe('low')
      expect(links[1]!.getAttribute('href')).toBeNull()
    }
    finally {
      delete document.documentElement.dataset.leadSlot
      opening.remove()
    }
  })
})
