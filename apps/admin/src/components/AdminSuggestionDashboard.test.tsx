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

  it('drags keywords to the very top and bottom with unclipped indicators and ignores no-op / WebKit child dragleave', async () => {
    const makeDragEvent = (type: string, init: { clientX?: number, clientY?: number, relatedTarget?: EventTarget | null } = {}) => {
      const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent
      Object.defineProperties(event, {
        clientX: { value: init.clientX ?? 0 },
        clientY: { value: init.clientY ?? 0 },
        relatedTarget: { value: init.relatedTarget ?? null },
        dataTransfer: {
          value: {
            dropEffect: 'none',
            effectAllowed: 'uninitialized',
            setData: vi.fn(),
          },
        },
      })
      return event
    }

    await render(['Lucia', 'Kanaut Nishe', 'isj'], ['Lucia', 'Kanaut Nishe', 'isj'])

    const heading = container.querySelector<HTMLElement>('#suggestion-order-title')!
    const dragZone = heading.parentElement!.parentElement!
    const scrollBox = container.querySelector<HTMLElement>('[role="list"]')!.parentElement!
    const items = [
      ...container.querySelectorAll<HTMLElement>('[data-drag-item-index]'),
    ]
    dragZone.getBoundingClientRect = () => ({
      left: 0,
      top: 60,
      right: 300,
      bottom: 320,
      width: 300,
      height: 260,
      x: 0,
      y: 60,
      toJSON: () => ({}),
    })
    scrollBox.getBoundingClientRect = () => ({
      left: 0,
      top: 100,
      right: 300,
      bottom: 320,
      width: 300,
      height: 220,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    })
    items.forEach((item, index) => {
      const top = 100 + index * 52
      item.getBoundingClientRect = () => ({
        left: 0,
        top,
        right: 300,
        bottom: top + 52,
        width: 300,
        height: 52,
        x: 0,
        y: top,
        toJSON: () => ({}),
      })
    })

    const kanautHandle = container.querySelector<HTMLButtonElement>('button[aria-label="Drag Kanaut Nishe"]')!
    await act(async () => kanautHandle.dispatchEvent(makeDragEvent('dragstart')))

    // Lower half of Lucia is a no-op slot for Kanaut Nishe; do not show a misleading line below it.
    await act(async () => items[0].dispatchEvent(makeDragEvent('dragover', { clientX: 20, clientY: 140 })))
    expect(container.querySelector('[data-drop-indicator]')).toBeNull()

    // Upper half of Lucia targets index 0 with an unclipped top indicator inside item 0.
    await act(async () => items[0].dispatchEvent(makeDragEvent('dragover', { clientX: 20, clientY: 110 })))
    const topIndicator = items[0].querySelector('[data-drop-indicator]')
    expect(topIndicator).not.toBeNull()
    expect(topIndicator?.className).toContain('top-0.5')

    // Safari-style dragleave (relatedTarget: null) strictly inside the container keeps the indicator intact,
    // while leaving onto the exact border pixel clears it.
    await act(async () => items[0].dispatchEvent(makeDragEvent('dragleave', { clientX: 20, clientY: 110, relatedTarget: null })))
    expect(items[0].querySelector('[data-drop-indicator]')).not.toBeNull()
    await act(async () => items[0].dispatchEvent(makeDragEvent('dragleave', { clientX: 20, clientY: 60, relatedTarget: null })))
    expect(container.querySelector('[data-drop-indicator]')).toBeNull()

    // Overshooting slightly above the first row (into the section header) still drops at index 0 when unscrolled.
    await act(async () => heading.dispatchEvent(makeDragEvent('dragover', { clientX: 20, clientY: 85 })))
    expect(items[0].querySelector('[data-drop-indicator]')).not.toBeNull()
    await act(async () => heading.dispatchEvent(makeDragEvent('drop', { clientX: 20, clientY: 85 })))
    expect(values()).toEqual(['Kanaut Nishe', 'Lucia', 'isj'])

    // When scrolled down (scrollTop > 0), dragging onto the header above the viewport must not blind-drop.
    Object.defineProperty(scrollBox, 'scrollTop', { value: 60, configurable: true })
    const scrolledItems = [
      ...container.querySelectorAll<HTMLElement>('[data-drag-item-index]'),
    ]
    scrolledItems.forEach((item, index) => {
      const top = 40 + index * 52
      item.getBoundingClientRect = () => ({
        left: 0,
        top,
        right: 300,
        bottom: top + 52,
        width: 300,
        height: 52,
        x: 0,
        y: top,
        toJSON: () => ({}),
      })
    })
    const isjHandle = container.querySelector<HTMLButtonElement>('button[aria-label="Drag isj"]')!
    await act(async () => isjHandle.dispatchEvent(makeDragEvent('dragstart')))
    await act(async () => heading.dispatchEvent(makeDragEvent('dragover', { clientX: 20, clientY: 85 })))
    expect(container.querySelector('[data-drop-indicator]')).toBeNull()
    await act(async () => heading.dispatchEvent(makeDragEvent('drop', { clientX: 20, clientY: 85 })))
    expect(values()).toEqual(['Kanaut Nishe', 'Lucia', 'isj'])

    // Now reset scroll and drag the first item ("Kanaut Nishe") down to the very bottom.
    Object.defineProperty(scrollBox, 'scrollTop', { value: 0, configurable: true })
    const nextItems = [
      ...container.querySelectorAll<HTMLElement>('[data-drag-item-index]'),
    ]
    nextItems.forEach((item, index) => {
      const top = 100 + index * 52
      item.getBoundingClientRect = () => ({
        left: 0,
        top,
        right: 300,
        bottom: top + 52,
        width: 300,
        height: 52,
        x: 0,
        y: top,
        toJSON: () => ({}),
      })
    })
    const firstHandle = container.querySelector<HTMLButtonElement>('button[aria-label="Drag Kanaut Nishe"]')!
    await act(async () => firstHandle.dispatchEvent(makeDragEvent('dragstart')))
    await act(async () => nextItems[2].dispatchEvent(makeDragEvent('dragover', { clientX: 20, clientY: 245 })))
    const bottomIndicator = nextItems[2].querySelector('[data-drop-indicator]')
    expect(bottomIndicator).not.toBeNull()
    expect(bottomIndicator?.className).toContain('bottom-0.5')
    await act(async () => dragZone.dispatchEvent(makeDragEvent('drop', { clientX: 20, clientY: 245 })))
    expect(values()).toEqual(['Lucia', 'isj', 'Kanaut Nishe'])
  })
})
