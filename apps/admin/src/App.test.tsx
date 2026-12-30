// @vitest-environment jsdom
import { act, createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, RouteLoadBoundary } from './App'
import { createDomHarness } from './test/domHarness'

const lazyAliases = vi.hoisted(() => {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
})

vi.mock('./components/FloatingRebuildButton', () => ({
  FloatingRebuildButton: () => null,
}))
vi.mock('./pages/AdminOverviewPage', () => ({
  AdminOverviewPage: () => <p>Overview ready</p>,
}))
vi.mock('./pages/AdminAliasesPage', async () => {
  await lazyAliases.promise
  return {
    AdminAliasesPage: () => <p>Aliases ready</p>,
  }
})
vi.mock('./pages/AdminEditPage', () => ({
  AdminEditPage: ({ onReady }: { onReady?: () => void }) => (
    <button type="button" onClick={onReady}>Finish loading edit groups</button>
  ),
}))
vi.mock('./pages/AdminFeaturedPage', () => ({
  AdminFeaturedPage: () => <p>Featured ready</p>,
}))

function FailedRoute(): never {
  throw new Error('Chunk unavailable')
}

describe('route load boundary', () => {
  const dom = createDomHarness()

  afterEach(async () => {
    await dom.unmount()
    vi.useRealTimers()
  })

  it('keeps an in-app recovery action when a route module fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await dom.render(createElement(RouteLoadBoundary, null, createElement(FailedRoute)))

    expect(dom.container.querySelector('[role="alert"]')?.textContent)
      .toContain('This page could not be loaded.')
    expect(dom.container.querySelector('button')?.textContent).toBe('Reload admin')
  })

  it('silently redirects legacy /create route to /edit', async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, '', '/create')

    await dom.render(<App />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(window.location.pathname).toBe('/edit')
    expect(dom.container.querySelector('h1')?.textContent).toBe('Create & Edit')
    expect(dom.container.textContent).toContain('Finish loading edit groups')
  })

  it('silently redirects legacy /suggestion route to /featured', async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, '', '/suggestion')

    await dom.render(<App />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(window.location.pathname).toBe('/featured')
    expect(dom.container.querySelector('h1')?.textContent).toBe('Featured')
    expect(dom.container.textContent).toContain('Featured ready')
    expect(dom.container.querySelector('[aria-current="page"]')?.textContent).toContain('Featured')
  })

  it('慢路由只显示浮动提示，等页面提交或Edit数据就绪后恢复滚动', async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, '', '/')
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(300)

    await dom.render(<App />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(dom.container.textContent).toContain('Overview ready')
    expect(window.history.scrollRestoration).toBe('auto')

    await act(async () => dom.container.querySelector<HTMLAnchorElement>('a[href="/aliases"]')!.click())
    expect(scrollTo).not.toHaveBeenCalled()
    expect(dom.container.textContent).not.toContain('Loading page…')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(240)
    })
    const loading = dom.container.querySelector('[data-notice-viewport="page"] [role="status"]')!
    expect(loading.textContent).toBe('Loading page…')
    expect(dom.container.querySelector('section[aria-busy]')).toBeNull()

    await act(async () => lazyAliases.resolve())
    expect(dom.container.textContent).toContain('Aliases ready')
    expect(window.history.scrollRestoration).toBe('auto')
    expect(scrollTo).toHaveBeenLastCalledWith({ behavior: 'auto', top: 0 })
    expect(dom.container.textContent).not.toContain('Loading page…')
    scrollTo.mockClear()

    await act(async () => dom.container.querySelector<HTMLAnchorElement>('a[href="/edit"]')!.click())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(scrollTo).not.toHaveBeenCalled()
    const ready = [
      ...dom.container.querySelectorAll('button'),
    ].find(button => button.textContent === 'Finish loading edit groups')!
    expect(window.history.scrollRestoration).toBe('manual')
    await act(async () => ready.click())
    expect(scrollTo).toHaveBeenCalledOnce()
    expect(scrollTo).toHaveBeenLastCalledWith({ behavior: 'auto', top: 0 })
    scrollTo.mockClear()

    window.history.replaceState(null, '', '/')
    await act(async () => window.dispatchEvent(new PopStateEvent('popstate')))
    expect(dom.container.textContent).toContain('Overview ready')
    expect(window.history.scrollRestoration).toBe('auto')
    expect(scrollTo).toHaveBeenLastCalledWith({ behavior: 'auto', top: 300 })
    scrollTo.mockClear()
    await act(async () => dom.container.querySelector<HTMLAnchorElement>('a[href="/edit"]')!.click())
    await act(async () => window.dispatchEvent(new WheelEvent('wheel')))
    const cancelledReady = [
      ...dom.container.querySelectorAll('button'),
    ].find(button => button.textContent === 'Finish loading edit groups')!
    await act(async () => cancelledReady.click())
    expect(scrollTo).not.toHaveBeenCalled()
  })
})
