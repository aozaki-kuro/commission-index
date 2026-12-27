// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function mockMatchMedia(matchesMap: Record<string, boolean>) {
  const listeners = new Map<string, Set<() => void>>()
  const stub = vi.fn((query: string) => {
    const queryListeners = listeners.get(query) ?? new Set<() => void>()
    listeners.set(query, queryListeners)
    const mql = {
      media: query,
      get matches() {
        return Boolean(matchesMap[query])
      },
      onchange: null,
      addEventListener: vi.fn((_event: string, cb: () => void) => {
        queryListeners.add(cb)
      }),
      removeEventListener: vi.fn((_event: string, cb: () => void) => {
        queryListeners.delete(cb)
      }),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }
    return mql
  })
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: stub,
  })
  return {
    setMatch(query: string, value: boolean) {
      matchesMap[query] = value
      for (const cb of [
        ...(listeners.get(query) ?? []),
      ]) {
        cb()
      }
    },
  }
}

describe('homeClientDirective', () => {
  beforeEach(() => {
    vi.resetModules()
    document.body.innerHTML = ''
    document.documentElement.removeAttribute('data-age-gate-initial')
    document.documentElement.removeAttribute('data-age-gate-open')
    document.documentElement.removeAttribute('data-search-pending-keyword')
    document.documentElement.removeAttribute('data-search-pending-open')
    localStorage.clear()
    window.history.replaceState(null, '', '/')
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('skips AgeGateDialog hydration completely when age gate is already confirmed, wakes on storage event, and catches pre-listener cross-tab clears', async () => {
    mockMatchMedia({ '(min-width: 64rem)': true, '(max-width: 63.999rem)': false })
    localStorage.setItem('hasConfirmedAge', String(Date.now()))
    const { default: directive } = await import('./homeClientDirective')

    const hydrate = vi.fn(async () => {})
    const load = vi.fn(async () => hydrate)
    const el = document.createElement('astro-island')

    directive(load, { name: 'AgeGateDialog', value: 'age-gate' }, el)
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(load).not.toHaveBeenCalled()

    // Cross-tab storage reset wakes the dialog on demand.
    window.dispatchEvent(new StorageEvent('storage', { key: 'hasConfirmedAge' }))
    await vi.waitFor(() => expect(hydrate).toHaveBeenCalledOnce())

    // If another tab cleared localStorage between <head> and directive registration, re-check wakes immediately.
    localStorage.removeItem('hasConfirmedAge')
    const raceHydrate = vi.fn(async () => {})
    const raceLoad = vi.fn(async () => raceHydrate)
    directive(raceLoad, { name: 'AgeGateDialog', value: 'age-gate' }, el)
    await vi.waitFor(() => expect(raceHydrate).toHaveBeenCalledOnce())
  })

  it('does not hydrate AgeGateDialog on Tab after the visitor already confirmed via the static shield', async () => {
    mockMatchMedia({ '(min-width: 64rem)': true, '(max-width: 63.999rem)': false })
    document.documentElement.dataset.ageGateInitial = 'open'
    document.documentElement.dataset.ageGateOpen = 'true'
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive')
    const img = document.createElement('img')
    img.setAttribute('fetchpriority', 'high')
    Object.defineProperty(img, 'complete', { value: false, configurable: true })
    document.body.appendChild(img)

    const { default: directive } = await import('./homeClientDirective')
    const hydrate = vi.fn(async () => {})
    const load = vi.fn(async () => hydrate)
    const el = document.createElement('astro-island')
    directive(load, { name: 'AgeGateDialog', value: 'age-gate' }, el)

    // Visitor confirms via static shield before Tab or LCP completion.
    delete document.documentElement.dataset.ageGateInitial
    document.documentElement.dataset.ageGateOpen = 'false'

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    img.dispatchEvent(new Event('load'))
    await new Promise(resolve => setTimeout(resolve, 150))
    expect(load).not.toHaveBeenCalled()
  })

  it('skips DesktopSidebarNav on mobile viewports and skips mobile islands on desktop viewports', async () => {
    const media = mockMatchMedia({ '(min-width: 64rem)': true, '(max-width: 63.999rem)': false })
    const { default: directive } = await import('./homeClientDirective')

    const mobileMenuHydrate = vi.fn(async () => {})
    const mobileMenuLoad = vi.fn(async () => mobileMenuHydrate)
    const mobileTabsHydrate = vi.fn(async () => {})
    const mobileTabsLoad = vi.fn(async () => mobileTabsHydrate)
    const el = document.createElement('astro-island')
    document.body.appendChild(el)

    directive(mobileMenuLoad, { name: 'MobileNavCapsuleAndMenu', value: 'mobile-menu' }, el)
    directive(mobileTabsLoad, { name: 'MobileViewModeTabs', value: 'mobile-tabs' }, el)
    await new Promise(resolve => setTimeout(resolve, 120))

    expect(mobileMenuLoad).not.toHaveBeenCalled()
    expect(mobileTabsLoad).not.toHaveBeenCalled()

    // Resizing below 64rem activates mobile islands on interaction immediately.
    media.setMatch('(max-width: 63.999rem)', true)
    el.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await vi.waitFor(() => expect(mobileTabsHydrate).toHaveBeenCalledOnce())
  })

  it('hydrates SearchSpotlightIsland immediately on ?q= or Cmd+K without waiting for LCP', async () => {
    mockMatchMedia({ '(min-width: 64rem)': true, '(max-width: 63.999rem)': false })
    const { default: directive } = await import('./homeClientDirective')

    const hydrate = vi.fn(async () => {})
    const load = vi.fn(async () => hydrate)
    const el = document.createElement('astro-island')
    document.body.appendChild(el)

    // Keep readyState interactive with an unloaded high-priority img so post-LCP idle would wait.
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive')
    const img = document.createElement('img')
    img.setAttribute('fetchpriority', 'high')
    Object.defineProperty(img, 'complete', { value: false, configurable: true })
    document.body.appendChild(img)

    directive(load, { name: 'SearchSpotlightIsland', value: 'search' }, el)
    expect(load).not.toHaveBeenCalled()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }))
    await vi.waitFor(() => expect(hydrate).toHaveBeenCalledOnce())
  })

  it('defers DesktopSidebarNav hydration until the LCP priority image finishes loading', async () => {
    mockMatchMedia({ '(min-width: 64rem)': true, '(max-width: 63.999rem)': false })
    const { default: directive } = await import('./homeClientDirective')

    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive')
    const img = document.createElement('img')
    img.setAttribute('fetchpriority', 'high')
    Object.defineProperty(img, 'complete', { value: false, configurable: true })
    document.body.appendChild(img)

    const hydrate = vi.fn(async () => {})
    const load = vi.fn(async () => hydrate)
    const el = document.createElement('astro-island')
    document.body.appendChild(el)

    directive(load, { name: 'DesktopSidebarNav', value: 'desktop-sidebar' }, el)
    await new Promise(resolve => setTimeout(resolve, 120))
    expect(load).not.toHaveBeenCalled()

    // Once the LCP image finishes loading, staggered idle hydration kicks in.
    img.dispatchEvent(new Event('load'))
    await vi.waitFor(() => expect(hydrate).toHaveBeenCalledOnce(), { timeout: 2000 })
  })

  it('waits for priority image decode() even if window load fires first', async () => {
    mockMatchMedia({ '(min-width: 64rem)': true, '(max-width: 63.999rem)': false })
    const { default: directive } = await import('./homeClientDirective')

    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive')
    let resolveDecode!: () => void
    const decodePromise = new Promise<void>((resolve) => {
      resolveDecode = resolve
    })
    const img = document.createElement('img')
    img.setAttribute('fetchpriority', 'high')
    Object.defineProperty(img, 'complete', { value: true, configurable: true })
    img.decode = vi.fn(() => decodePromise)
    document.body.appendChild(img)

    const hydrate = vi.fn(async () => {})
    const load = vi.fn(async () => hydrate)
    const el = document.createElement('astro-island')
    document.body.appendChild(el)

    directive(load, { name: 'DesktopSidebarNav', value: 'desktop-sidebar' }, el)
    window.dispatchEvent(new Event('load'))
    await new Promise(resolve => setTimeout(resolve, 120))
    expect(load).not.toHaveBeenCalled()

    resolveDecode()
    await vi.waitFor(() => expect(hydrate).toHaveBeenCalledOnce(), { timeout: 2000 })
  })
})
