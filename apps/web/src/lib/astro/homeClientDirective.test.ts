// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('homeClientDirective (client:home="search")', () => {
  beforeEach(() => {
    vi.resetModules()
    document.body.innerHTML = ''
    document.documentElement.removeAttribute('data-search-pending-keyword')
    document.documentElement.removeAttribute('data-search-pending-open')
    Reflect.deleteProperty(window, '__homePreBootQueue')
    window.history.replaceState(null, '', '/')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    Reflect.deleteProperty(window, '__homePreBootQueue')
  })

  it('does not auto-hydrate SearchSpotlightIsland at scrollY === 0 after load', async () => {
    const { default: directive } = await import('./homeClientDirective')

    const hydrate = vi.fn(async () => {})
    const load = vi.fn(async () => hydrate)
    const el = document.createElement('astro-island')
    document.body.appendChild(el)

    directive(load, { name: 'SearchSpotlightIsland', value: 'search' }, el)
    window.dispatchEvent(new Event('load'))
    await new Promise(resolve => setTimeout(resolve, 120))

    expect(load).not.toHaveBeenCalled()
    expect(hydrate).not.toHaveBeenCalled()
  })

  it('hydrates immediately on ?q=, __afterlightPreBoot.pendingSearchOpen, Find/Index click, or Cmd+K', async () => {
    const { default: directive } = await import('./homeClientDirective')

    // 1. Cmd+K keyboard shortcut
    const keyHydrate = vi.fn(async () => {})
    const keyLoad = vi.fn(async () => keyHydrate)
    const el1 = document.createElement('astro-island')
    document.body.appendChild(el1)
    directive(keyLoad, { name: 'SearchSpotlightIsland', value: 'search' }, el1)
    expect(keyLoad).not.toHaveBeenCalled()

    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'k',
      metaKey: true,
      bubbles: true,
    }))
    await vi.waitFor(() => expect(keyHydrate).toHaveBeenCalledOnce())

    // 2. Corner Find button click
    const clickHydrate = vi.fn(async () => {})
    const clickLoad = vi.fn(async () => clickHydrate)
    const el2 = document.createElement('astro-island')
    const findBtn = document.createElement('button')
    findBtn.dataset.openFind = 'true'
    document.body.append(el2, findBtn)
    directive(clickLoad, { name: 'SearchSpotlightIsland', value: 'search' }, el2)
    expect(clickLoad).not.toHaveBeenCalled()

    findBtn.click()
    await vi.waitFor(() => expect(clickHydrate).toHaveBeenCalledOnce())

    // 3. Streaming early-<body> pre-boot queue wakes immediately on mount
    const preBootHydrate = vi.fn(async () => {})
    const preBootLoad = vi.fn(async () => preBootHydrate)
    ;(window as Window & { __homePreBootQueue?: { searchOpen?: unknown } }).__homePreBootQueue = {
      searchOpen: { focusInput: true },
    }
    const el3 = document.createElement('astro-island')
    document.body.appendChild(el3)
    directive(preBootLoad, { name: 'SearchSpotlightIsland', value: 'search' }, el3)
    await vi.waitFor(() => expect(preBootHydrate).toHaveBeenCalledOnce())
  })
})
