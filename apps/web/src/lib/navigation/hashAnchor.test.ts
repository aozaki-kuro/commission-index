// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearHashIfTargetOffscreen,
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
})
