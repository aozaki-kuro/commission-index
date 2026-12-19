// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearHashIfTargetOffscreen,
  getHashTarget,
  scrollToHashTargetFromHrefWithoutHash,
} from './hashAnchor'

describe('hashAnchor', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    history.replaceState(null, '', '/')
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
  })

  it('scrolls to the active view panel target when the same id appears in an inactive panel', () => {
    document.body.innerHTML = `
      <div data-commission-view-panel data-commission-view-active="false">
        <article id="comm-1"></article>
      </div>
      <div data-commission-view-panel data-commission-view-active="true">
        <article id="comm-1"></article>
      </div>
    `
    const [inactive, active] = document.querySelectorAll<HTMLElement>('#comm-1')
    const inactiveSpy = vi.fn()
    const activeSpy = vi.fn()
    inactive.scrollIntoView = inactiveSpy
    active.scrollIntoView = activeSpy

    expect(scrollToHashTargetFromHrefWithoutHash('https://example.com/#comm-1')).toBe(true)
    expect(inactiveSpy).not.toHaveBeenCalled()
    expect(activeSpy).toHaveBeenCalledOnce()
    expect(scrollToHashTargetFromHrefWithoutHash('#missing')).toBe(false)
  })

  it('clears the hash when target is missing or scrolled offscreen beyond tolerance, but keeps it within tolerance', () => {
    history.replaceState(null, '', '/#target')
    clearHashIfTargetOffscreen()
    expect(window.location.hash).toBe('')

    document.body.innerHTML = `<div id="target"></div>`
    const target = document.getElementById('target')!

    history.replaceState(null, '', '/#target')
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ top: -1, bottom: 200 } as DOMRect)
    clearHashIfTargetOffscreen()
    expect(window.location.hash).toBe('#target')

    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ top: -5, bottom: 200 } as DOMRect)
    clearHashIfTargetOffscreen()
    expect(window.location.hash).toBe('')
  })

  it('resolves legacy #<sectionId>-commission-<uuid> hashes via data-commission-search-key in the active panel only', () => {
    const uuid = '89624188-2054-4ad7-975a-e025e8baa6b3'
    document.body.innerHTML = `
      <div data-commission-view-panel data-commission-view-active="false">
        <article id="studio-k-8962418" data-commission-search-key="studio-k::${uuid}"></article>
      </div>
      <div data-commission-view-panel data-commission-view-active="true">
        <article id="studio-k-8962418" data-commission-search-key="studio-k::${uuid}"></article>
      </div>
    `
    const [inactive, active] = document.querySelectorAll<HTMLElement>('#studio-k-8962418')
    const inactiveSpy = vi.fn()
    const activeSpy = vi.fn()
    inactive.scrollIntoView = inactiveSpy
    active.scrollIntoView = activeSpy

    const legacyHash = `#studio-k-commission-${uuid}`
    expect(getHashTarget(legacyHash)).toBe(active)
    expect(scrollToHashTargetFromHrefWithoutHash(`https://example.com/${legacyHash}`)).toBe(true)
    expect(inactiveSpy).not.toHaveBeenCalled()
    expect(activeSpy).toHaveBeenCalledOnce()

    // Renamed section fallback matches by trailing `::<uuid>` inside the active panel.
    const renamedHash = `#old-name-commission-${uuid}`
    expect(getHashTarget(renamedHash)).toBe(active)

    history.replaceState(null, '', `/${legacyHash}`)
    vi.spyOn(active, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 200 } as DOMRect)
    clearHashIfTargetOffscreen()
    expect(window.location.hash).toBe(legacyHash)

    vi.spyOn(active, 'getBoundingClientRect').mockReturnValue({ top: -10, bottom: 200 } as DOMRect)
    clearHashIfTargetOffscreen()
    expect(window.location.hash).toBe('')

    // Legacy entry only in an inactive panel does not leak through.
    const onlyInactiveUuid = '11111111-2222-4333-8444-555555555555'
    document.body.innerHTML = `
      <div data-commission-view-panel data-commission-view-active="false">
        <article id="alpha-1111111" data-commission-search-key="alpha::${onlyInactiveUuid}"></article>
      </div>
      <div data-commission-view-panel data-commission-view-active="true"></div>
    `
    expect(getHashTarget(`#alpha-commission-${onlyInactiveUuid}`)).toBeNull()
  })
})
