// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { saveHomeFeaturedKeywordsAction } from '../lib/adminActions'
import { readCachedAdminJson } from '../lib/adminApi'
import { markPendingRebuild } from '../lib/pendingRebuildSignal'
import { AdminSuggestionDashboard } from './AdminSuggestionDashboard'

vi.mock('../lib/adminActions', () => ({
  saveHomeFeaturedKeywordsAction: vi.fn(),
}))
vi.mock('../lib/pendingRebuildSignal', () => ({
  markPendingRebuild: vi.fn(),
}))

describe('suggestion editor', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  async function render(featuredKeywords: string[], keywordOptions: string[], isReady = true) {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    if (!container) {
      container = document.createElement('div')
      document.body.append(container)
      root = createRoot(container)
    }
    await act(async () => root.render(<AdminSuggestionDashboard featuredKeywords={featuredKeywords} keywordOptions={keywordOptions} isReady={isReady} isLoading={!isReady} />))
  }

  const values = () => JSON.parse(container.querySelector<HTMLInputElement>('input[name="keywordsJson"]')!.value)
  const click = async (label: string) => {
    const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
    await act(async () => button.click())
  }

  afterEach(async () => {
    await act(async () => root?.unmount())
    container?.remove()
    container = undefined!
  })

  it('keeps form mounted during loading, preserves dirty drafts on background refresh, and ignores Enter in filter', async () => {
    await render([], [], false)
    const form = container.querySelector('form')
    expect(container.textContent).not.toContain('No featured keywords.')
    expect(container.querySelector('fieldset')?.disabled).toBe(true)

    await render(['Summer', 'Winter'], ['Summer', 'Winter'])
    expect(container.querySelector('form')).toBe(form)
    await click('Move Winter up')
    expect(values()).toEqual(['Winter', 'Summer'])

    await render(['Remote'], ['Summer', 'Winter', 'Remote'])
    expect(values()).toEqual(['Winter', 'Summer'])

    vi.mocked(saveHomeFeaturedKeywordsAction).mockClear()
    const filter = container.querySelector<HTMLInputElement>('input[aria-label="Search keywords"]')!
    const enter = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' })
    await act(async () => filter.dispatchEvent(enter))
    expect(enter.defaultPrevented).toBe(true)
    expect(saveHomeFeaturedKeywordsAction).not.toHaveBeenCalled()
  })

  it('enforces the six-keyword cap, caches saved order, and retains draft on error vs refresh on success', async () => {
    await render(['A', 'B', 'C', 'D', 'E', 'F'], ['A', 'B', 'C', 'D', 'E', 'F', 'G'])
    const pool = () => [
      ...container.querySelectorAll<HTMLButtonElement>('button[aria-pressed]'),
    ]
    expect(pool().find(b => b.textContent === 'G')?.disabled).toBe(true)
    await act(async () => pool().find(b => b.textContent === 'A')!.click())
    await act(async () => pool().find(b => b.textContent === 'G')!.click())
    expect(values()).toEqual(['B', 'C', 'D', 'E', 'F', 'G'])

    // Fresh unmount/remount for clean save-flow state
    await act(async () => root.unmount())
    container.remove()
    container = undefined!
    vi.mocked(saveHomeFeaturedKeywordsAction).mockResolvedValueOnce({ status: 'error', message: 'Offline' })
    await render(['Summer', 'Winter'], ['Summer', 'Winter'])
    await click('Move Winter up')
    await act(async () => container.querySelector('form')!.requestSubmit())
    await render(['Remote'], ['Summer', 'Winter', 'Remote'])
    expect(values()).toEqual(['Winter', 'Summer'])

    vi.mocked(saveHomeFeaturedKeywordsAction).mockResolvedValueOnce({ status: 'success', message: 'Saved' })
    vi.mocked(markPendingRebuild).mockClear()
    await act(async () => container.querySelector('form')!.requestSubmit())
    expect(markPendingRebuild).toHaveBeenCalledOnce()
    expect(readCachedAdminJson('/api/admin/suggestion')).toEqual({
      featuredKeywords: ['Winter', 'Summer'],
      keywordOptions: ['Summer', 'Winter', 'Remote'],
    })
    await render(['Remote'], ['Summer', 'Winter', 'Remote'])
    expect(values()).toEqual(['Remote'])
  })

  it('retains move-button focus, flips to the opposite control at bounds, and announces positions politely', async () => {
    const pressMove = async (label: string) => {
      const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
      button.focus()
      await act(async () => button.click())
    }
    const live = () => container.querySelector('[data-keyword-order-status]')

    await render(['A', 'B', 'C'], ['A', 'B', 'C'])
    expect(live()?.getAttribute('aria-live')).toBe('polite')
    await pressMove('Move A down')
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Move A down'))
    expect(live()?.textContent).toBe('A moved to position 2 of 3.')

    await pressMove('Move A down')
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Move A up'))
    expect(live()?.textContent).toBe('A moved to position 3 of 3.')
  })
})
