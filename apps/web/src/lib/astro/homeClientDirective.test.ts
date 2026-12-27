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
    vi.useRealTimers()
    vi.restoreAllMocks()
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      writable: true,
      value: 0,
    })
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

  it('does not hydrate AgeGateDialog on Tab after the visitor already confirmed via the static shield, and wakes on panel pointerover/focusin while open', async () => {
    mockMatchMedia({ '(min-width: 64rem)': true, '(max-width: 63.999rem)': false })
    document.documentElement.dataset.ageGateInitial = 'open'
    document.documentElement.dataset.ageGateOpen = 'true'
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive')
    const img = document.createElement('img')
    img.setAttribute('fetchpriority', 'high')
    Object.defineProperty(img, 'complete', { value: false, configurable: true })
    document.body.appendChild(img)

    const { default: directive } = await import('./homeClientDirective')
    const confirmedHydrate = vi.fn(async () => {})
    const confirmedLoad = vi.fn(async () => confirmedHydrate)
    const el = document.createElement('astro-island')
    directive(confirmedLoad, { name: 'AgeGateDialog', value: 'age-gate' }, el)

    // Visitor confirms via static shield before Tab or LCP completion.
    delete document.documentElement.dataset.ageGateInitial
    document.documentElement.dataset.ageGateOpen = 'false'

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    img.dispatchEvent(new Event('load'))
    await new Promise(resolve => setTimeout(resolve, 150))
    expect(confirmedLoad).not.toHaveBeenCalled()

    // While still open, hovering or focusing the static shield panel wakes Base UI AgeGateDialog immediately.
    document.documentElement.dataset.ageGateInitial = 'open'
    document.documentElement.dataset.ageGateOpen = 'true'
    const panel = document.createElement('section')
    panel.setAttribute('data-age-gate-panel', '')
    const confirmBtn = document.createElement('button')
    panel.appendChild(confirmBtn)
    document.body.appendChild(panel)

    const hoverHydrate = vi.fn(async () => {})
    const hoverLoad = vi.fn(async () => hoverHydrate)
    directive(hoverLoad, { name: 'AgeGateDialog', value: 'age-gate' }, el)
    confirmBtn.dispatchEvent(new Event('pointerover', { bubbles: true }))
    await vi.waitFor(() => expect(hoverHydrate).toHaveBeenCalledOnce())

    const focusHydrate = vi.fn(async () => {})
    const focusLoad = vi.fn(async () => focusHydrate)
    directive(focusLoad, { name: 'AgeGateDialog', value: 'age-gate' }, el)
    confirmBtn.dispatchEvent(new Event('focusin', { bubbles: true }))
    await vi.waitFor(() => expect(focusHydrate).toHaveBeenCalledOnce())
  })

  it('skips scroll wake while AgeGate is open and commits after close if scrolled or deep', async () => {
    mockMatchMedia({ '(min-width: 64rem)': true, '(max-width: 63.999rem)': false })
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 0 })
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive')
    document.documentElement.dataset.ageGateInitial = 'open'
    document.documentElement.dataset.ageGateOpen = 'true'

    const img = document.createElement('img')
    img.setAttribute('fetchpriority', 'high')
    Object.defineProperty(img, 'complete', { value: true, configurable: true })
    img.decode = vi.fn(async () => {})
    document.body.appendChild(img)

    const { default: directive } = await import('./homeClientDirective')
    const hydrate = vi.fn(async () => {})
    const load = vi.fn(async () => hydrate)
    const el = document.createElement('astro-island')
    document.body.appendChild(el)

    directive(load, { name: 'DesktopSidebarNav', value: 'desktop-sidebar' }, el)

    window.dispatchEvent(new Event('scroll'))
    window.dispatchEvent(new Event('scrollend'))
    await new Promise(resolve => setTimeout(resolve, 160))
    expect(load).not.toHaveBeenCalled()

    // Closing the gate commits the deferred scroll wake recorded while the gate was open.
    delete document.documentElement.dataset.ageGateInitial
    document.documentElement.dataset.ageGateOpen = 'false'
    window.dispatchEvent(new CustomEvent('age-gate-state-change', {
      detail: { open: false },
    }))
    await vi.waitFor(() => expect(hydrate).toHaveBeenCalledOnce(), { timeout: 2000 })

    // If the visitor did NOT scroll while AgeGate was open (and scrollY === 0), closing stays idle.
    document.documentElement.dataset.ageGateInitial = 'open'
    document.documentElement.dataset.ageGateOpen = 'true'
    const idleHydrate = vi.fn(async () => {})
    const idleLoad = vi.fn(async () => idleHydrate)
    directive(idleLoad, { name: 'DesktopSidebarNav', value: 'desktop-sidebar' }, el)
    delete document.documentElement.dataset.ageGateInitial
    document.documentElement.dataset.ageGateOpen = 'false'
    window.dispatchEvent(new CustomEvent('age-gate-state-change', {
      detail: { open: false },
    }))
    await new Promise(resolve => setTimeout(resolve, 160))
    expect(idleLoad).not.toHaveBeenCalled()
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

    // mobile-tabs wakes immediately on initial ?q= and on home:search-active-change.
    const queryTabsHydrate = vi.fn(async () => {})
    const queryTabsLoad = vi.fn(async () => queryTabsHydrate)
    window.history.replaceState(null, '', '/?q=Lucia')
    directive(queryTabsLoad, { name: 'MobileViewModeTabs', value: 'mobile-tabs' }, el)
    await vi.waitFor(() => expect(queryTabsHydrate).toHaveBeenCalledOnce())
    window.history.replaceState(null, '', '/')

    const eventTabsHydrate = vi.fn(async () => {})
    const eventTabsLoad = vi.fn(async () => eventTabsHydrate)
    directive(eventTabsLoad, { name: 'MobileViewModeTabs', value: 'mobile-tabs' }, el)
    expect(eventTabsLoad).not.toHaveBeenCalled()
    window.dispatchEvent(new CustomEvent('home:search-active-change', {
      detail: { active: true },
    }))
    await vi.waitFor(() => expect(eventTabsHydrate).toHaveBeenCalledOnce())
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

  it('does not auto-hydrate DesktopSidebarNav at scrollY === 0 after LCP finishes loading', async () => {
    mockMatchMedia({ '(min-width: 64rem)': true, '(max-width: 63.999rem)': false })
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 0 })
    const { default: directive } = await import('./homeClientDirective')

    vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete')
    const img = document.createElement('img')
    img.setAttribute('fetchpriority', 'high')
    Object.defineProperty(img, 'complete', { value: true, configurable: true })
    document.body.appendChild(img)

    const hydrate = vi.fn(async () => {})
    const load = vi.fn(async () => hydrate)
    const el = document.createElement('astro-island')
    document.body.appendChild(el)

    directive(load, { name: 'DesktopSidebarNav', value: 'desktop-sidebar' }, el)
    window.dispatchEvent(new Event('load'))
    await new Promise(resolve => setTimeout(resolve, 200))
    expect(load).not.toHaveBeenCalled()
    expect(hydrate).not.toHaveBeenCalled()
  })

  it('prefetches immediately on user scroll, ignores loading-phase scroll, hydrates after scroll idle, and reuses the warm promise on direct click', async () => {
    mockMatchMedia({ '(min-width: 64rem)': true, '(max-width: 63.999rem)': false })
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 0 })
    const readyStateSpy = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading')
    const { default: directive } = await import('./homeClientDirective')

    const img = document.createElement('img')
    img.setAttribute('fetchpriority', 'high')
    Object.defineProperty(img, 'complete', { value: true, configurable: true })
    img.decode = vi.fn(async () => {})
    document.body.appendChild(img)

    const scrollHydrate = vi.fn(async () => {})
    const scrollLoad = vi.fn(async () => scrollHydrate)
    const scrollEl = document.createElement('astro-island')
    document.body.appendChild(scrollEl)

    directive(scrollLoad, { name: 'DesktopSidebarNav', value: 'desktop-sidebar' }, scrollEl)

    // Programmatic scroll during HTML parsing is ignored.
    window.dispatchEvent(new Event('scroll'))
    expect(scrollLoad).not.toHaveBeenCalled()

    // User scroll once interactive prefetches immediately without hydrating during active scroll.
    readyStateSpy.mockReturnValue('interactive')
    window.dispatchEvent(new Event('scroll'))
    expect(scrollLoad).toHaveBeenCalledOnce()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(scrollHydrate).not.toHaveBeenCalled()

    // Scrolling again or per-frame `scrollend` resets the 140ms debounce instead of hydrating mid-scroll.
    window.dispatchEvent(new Event('scroll'))
    expect(scrollLoad).toHaveBeenCalledOnce()
    window.dispatchEvent(new Event('scrollend'))
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(scrollHydrate).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(scrollHydrate).toHaveBeenCalledOnce(), { timeout: 2000 })

    // Direct interaction during debounce cancels the timer and reuses the warm load() promise.
    const clickHydrate = vi.fn(async () => {})
    const clickLoad = vi.fn(async () => clickHydrate)
    const clickEl = document.createElement('astro-island')
    document.body.appendChild(clickEl)
    directive(clickLoad, { name: 'DesktopSidebarNav', value: 'desktop-sidebar' }, clickEl)

    window.dispatchEvent(new Event('scroll'))
    expect(clickLoad).toHaveBeenCalledOnce()
    expect(clickHydrate).not.toHaveBeenCalled()

    clickEl.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await vi.waitFor(() => expect(clickHydrate).toHaveBeenCalledOnce())
    expect(clickLoad).toHaveBeenCalledOnce()
  })

  it('waits for priority image load and decode() on deep-scroll restore even if window load fires first', async () => {
    mockMatchMedia({ '(min-width: 64rem)': true, '(max-width: 63.999rem)': false })
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 840 })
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

  it('re-checks scroll quietness inside the idle slice when scrolling resumes during LCP wait', async () => {
    mockMatchMedia({ '(min-width: 64rem)': true, '(max-width: 63.999rem)': false })
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 420 })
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
    // User resumes scrolling while priority image decode() is still pending.
    window.dispatchEvent(new Event('scroll'))
    expect(load).toHaveBeenCalledOnce()
    resolveDecode()

    // Right after decode() finishes, scroll quiet window (<140ms) has not elapsed yet.
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(hydrate).not.toHaveBeenCalled()

    // Once the remaining quiet window finishes, hydration commits cleanly.
    await vi.waitFor(() => expect(hydrate).toHaveBeenCalledOnce(), { timeout: 2000 })
  })
})
