// @vitest-environment jsdom
import type { initSearchController as InitSearchControllerFn } from './commissionSearchController'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountCommissionSearchIsland, SEARCH_ISLAND_IDLE_FALLBACK_DELAY_MS } from './commissionSearchIsland'

function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function mountSearchDom() {
  document.body.innerHTML = `
    <div id="commission-search">
      <input id="commission-search-input" />
      <ul id="search-keyword-list">
        <li><button type="button" data-keyword="Summer">Summer</button></li>
      </ul>
      <div id="search-browse-popover">
        <button type="button" data-browse-term="Rain" data-browse-scope="Aster">Rain</button>
      </div>
    </div>
  `
}

describe('mountCommissionSearchIsland', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mountSearchDom()
    vi.stubGlobal('requestIdleCallback', undefined as unknown as typeof requestIdleCallback)
    Object.defineProperty(window, 'requestIdleCallback', { configurable: true, writable: true, value: undefined })
    // Delete so `'requestIdleCallback' in window` exercises timer fallback deterministically.
    Reflect.deleteProperty(window, 'requestIdleCallback')
  })

  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('defers controller loading until idle timeout or early input interaction', async () => {
    const initSearchController = vi.fn(() => vi.fn())
    const importController = vi.fn(async () => ({ initSearchController }))

    const cleanup = mountCommissionSearchIsland({ importController })
    expect(importController).not.toHaveBeenCalled()

    vi.advanceTimersByTime(SEARCH_ISLAND_IDLE_FALLBACK_DELAY_MS)
    await vi.waitFor(() => {
      expect(initSearchController).toHaveBeenCalledTimes(1)
    })
    cleanup()

    const initEarly = vi.fn(() => vi.fn())
    const importEarly = vi.fn(async () => ({ initSearchController: initEarly }))
    const cleanupEarly = mountCommissionSearchIsland({ importController: importEarly })
    document.getElementById('commission-search-input')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await vi.waitFor(() => {
      expect(initEarly).toHaveBeenCalledTimes(1)
    })
    cleanupEarly()
  })

  it('queues early chip and browse clicks for initSearchController handoff', async () => {
    const initSearchController = vi.fn(() => vi.fn())
    const cleanup = mountCommissionSearchIsland({
      importController: async () => ({ initSearchController }),
    })

    document.querySelector<HTMLElement>('[data-keyword="Summer"]')!.click()
    await vi.waitFor(() => {
      expect(initSearchController).toHaveBeenCalledWith(
        document.getElementById('commission-search'),
        { pendingKeyword: 'Summer' },
      )
    })
    cleanup()

    mountSearchDom()
    const initBrowse = vi.fn(() => vi.fn())
    const cleanupBrowse = mountCommissionSearchIsland({
      importController: async () => ({ initSearchController: initBrowse }),
    })
    document.querySelector<HTMLElement>('[data-browse-term="Rain"]')!.click()
    await vi.waitFor(() => {
      expect(initBrowse).toHaveBeenCalledWith(
        document.getElementById('commission-search'),
        { pendingKeyword: 'Rain', pendingScope: 'Aster' },
      )
    })
    cleanupBrowse()
  })

  it('cancels scheduled idle load and ignores late chunk resolution after teardown', async () => {
    const deferred = createDeferred<{ initSearchController: typeof InitSearchControllerFn }>()
    const initSearchController = vi.fn<typeof InitSearchControllerFn>()
    const cleanup = mountCommissionSearchIsland({
      importController: () => deferred.promise,
    })

    document.querySelector<HTMLElement>('[data-keyword="Summer"]')!.click()
    cleanup()
    deferred.resolve({ initSearchController })
    await Promise.resolve()

    expect(initSearchController).not.toHaveBeenCalled()
  })

  it('loads the controller immediately on Cmd+K and `/` outside editable fields, ignoring age-gate state', async () => {
    const initModK = vi.fn(() => vi.fn())
    const cleanupModK = mountCommissionSearchIsland({
      importController: async () => ({ initSearchController: initModK }),
    })

    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'k',
      metaKey: true,
      bubbles: true,
      cancelable: true,
    }))
    await vi.waitFor(() => {
      expect(initModK).toHaveBeenCalledWith(
        document.getElementById('commission-search'),
        {
          pendingOpen: { mode: 'auto', toggle: false },
        },
      )
    })
    cleanupModK()

    mountSearchDom()
    const initSlash = vi.fn(() => vi.fn())
    const cleanupSlash = mountCommissionSearchIsland({
      importController: async () => ({ initSearchController: initSlash }),
    })
    // `/` while focused inside an input must not trigger global open.
    const input = document.getElementById('commission-search-input')!
    input.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }))
    expect(initSlash).not.toHaveBeenCalled()

    // While age gate is open, Cmd+K must be ignored.
    document.documentElement.dataset.ageGateOpen = 'true'
    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'k',
      metaKey: true,
      bubbles: true,
      cancelable: true,
    }))
    expect(initSlash).not.toHaveBeenCalled()
    delete document.documentElement.dataset.ageGateOpen

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }))
    await vi.waitFor(() => {
      expect(initSlash).toHaveBeenCalledWith(
        document.getElementById('commission-search'),
        {
          pendingOpen: { mode: 'auto', toggle: false },
        },
      )
    })
    cleanupSlash()
  })

  it('queues pendingOpen when the popover opens natively before the controller loads', async () => {
    const initNative = vi.fn(() => vi.fn())
    const cleanup = mountCommissionSearchIsland({
      importController: async () => ({ initSearchController: initNative }),
    })

    const popover = document.getElementById('search-browse-popover')!
    const toggleEvent = new Event('toggle')
    Object.defineProperty(toggleEvent, 'newState', { value: 'open' })
    popover.dispatchEvent(new Event('beforetoggle'))
    popover.dispatchEvent(toggleEvent)

    await vi.waitFor(() => {
      expect(initNative).toHaveBeenCalledWith(
        document.getElementById('commission-search'),
        {
          pendingOpen: { mode: 'anchored' },
        },
      )
    })
    cleanup()
  })
})
