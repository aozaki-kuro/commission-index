// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mountHomeScrollRestore } from './homeScrollRestore'

describe('mountHomeScrollRestore', () => {
  beforeEach(() => {
    sessionStorage.clear()
    history.replaceState(null, '', '/?view=timeline')
    document.documentElement.setAttribute('data-home-scroll-restoring', 'true')
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
  })

  it('persists scroll state on unload and restores it across matching reloads', () => {
    Object.defineProperty(window, 'scrollX', { configurable: true, value: 10 })
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 420 })
    const restoreScrollPosition = vi.fn()

    const firstCleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'navigate',
        restoreScrollPosition,
      },
    })
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)

    window.dispatchEvent(new Event('pagehide'))
    firstCleanup()

    document.documentElement.setAttribute('data-home-scroll-restoring', 'true')
    const secondCleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
      },
    })
    expect(restoreScrollPosition).toHaveBeenCalledWith(window, { x: 10, y: 420 })
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
    expect(sessionStorage.getItem('home:scroll-state')).toBeNull()
    secondCleanup()
  })

  it('skips restore when hash is present or URL differs, and clears stale state', () => {
    sessionStorage.setItem('home:scroll-state', JSON.stringify({
      pathname: '/',
      search: '?view=timeline',
      x: 0,
      y: 300,
    }))
    history.replaceState(null, '', '/?view=timeline#section')
    const restoreScrollPosition = vi.fn()

    const cleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition,
      },
    })
    expect(restoreScrollPosition).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('home:scroll-state')).toBeNull()
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
    cleanup()
  })

  it('reveals shell gracefully when sessionStorage access throws', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    })
    const cleanup = mountHomeScrollRestore({
      deps: {
        readNavigationType: () => 'reload',
        restoreScrollPosition: vi.fn(),
      },
    })
    expect(document.documentElement.hasAttribute('data-home-scroll-restoring')).toBe(false)
    expect(() => window.dispatchEvent(new Event('beforeunload'))).not.toThrow()
    cleanup()
  })
})
