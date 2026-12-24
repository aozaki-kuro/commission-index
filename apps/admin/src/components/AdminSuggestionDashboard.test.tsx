// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { saveHomeFeaturedKeywordsAction } from '../lib/adminActions'
import { readCachedAdminJson } from '../lib/adminApi'
import { markPendingRebuild } from '../lib/pendingRebuildSignal'
import { createDomHarness } from '../test/domHarness'
import { AdminSuggestionDashboard } from './AdminSuggestionDashboard'

vi.mock('../lib/adminActions', () => ({
  saveHomeFeaturedKeywordsAction: vi.fn(),
}))
vi.mock('../lib/pendingRebuildSignal', () => ({
  markPendingRebuild: vi.fn(),
}))

function makeDragEvent(type: string, init: { clientX?: number, clientY?: number, relatedTarget?: EventTarget | null } = {}) {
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

function mockRect(element: HTMLElement, top: number, height: number) {
  element.getBoundingClientRect = () => ({
    left: 0,
    top,
    right: 300,
    bottom: top + height,
    width: 300,
    height,
    x: 0,
    y: top,
    toJSON: () => ({}),
  })
}

describe('suggestion editor', () => {
  const dom = createDomHarness()

  const render = (featuredKeywords: string[], keywordOptions: string[], isReady = true) =>
    dom.render(<AdminSuggestionDashboard featuredKeywords={featuredKeywords} keywordOptions={keywordOptions} isReady={isReady} isLoading={!isReady} />)

  const values = () => JSON.parse(dom.container.querySelector<HTMLInputElement>('input[name="keywordsJson"]')!.value)
  const click = async (label: string) => {
    const button = dom.container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
    await act(async () => button.click())
  }

  afterEach(async () => {
    await dom.unmount()
  })

  it('keeps form mounted during loading, preserves dirty drafts on background refresh, and ignores Enter in filter', async () => {
    await render([], [], false)
    const form = dom.container.querySelector('form')
    expect(dom.container.textContent).not.toContain('No featured keywords.')
    expect(dom.container.querySelector('fieldset')?.disabled).toBe(true)

    await render(['Summer', 'Winter'], ['Summer', 'Winter'])
    expect(dom.container.querySelector('form')).toBe(form)
    await click('Move Winter up')
    expect(values()).toEqual(['Winter', 'Summer'])

    await render(['Remote'], ['Summer', 'Winter', 'Remote'])
    expect(values()).toEqual(['Winter', 'Summer'])

    vi.mocked(saveHomeFeaturedKeywordsAction).mockClear()
    const filter = dom.container.querySelector<HTMLInputElement>('input[aria-label="Search keywords"]')!
    const enter = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' })
    await act(async () => filter.dispatchEvent(enter))
    expect(enter.defaultPrevented).toBe(true)
    expect(saveHomeFeaturedKeywordsAction).not.toHaveBeenCalled()
  })

  it('enforces the six-keyword cap, caches saved order, and retains draft on error vs refresh on success', async () => {
    await render(['A', 'B', 'C', 'D', 'E', 'F'], ['A', 'B', 'C', 'D', 'E', 'F', 'G'])
    const pool = () => [
      ...dom.container.querySelectorAll<HTMLButtonElement>('button[aria-pressed]'),
    ]
    expect(pool().find(b => b.textContent === 'G')?.disabled).toBe(true)
    await act(async () => pool().find(b => b.textContent === 'A')!.click())
    await act(async () => pool().find(b => b.textContent === 'G')!.click())
    expect(values()).toEqual(['B', 'C', 'D', 'E', 'F', 'G'])

    await dom.unmount()
    vi.mocked(saveHomeFeaturedKeywordsAction).mockResolvedValueOnce({ status: 'error', message: 'Offline' })
    await render(['Summer', 'Winter'], ['Summer', 'Winter'])
    await click('Move Winter up')
    await act(async () => dom.container.querySelector('form')!.requestSubmit())
    await render(['Remote'], ['Summer', 'Winter', 'Remote'])
    expect(values()).toEqual(['Winter', 'Summer'])

    vi.mocked(saveHomeFeaturedKeywordsAction).mockResolvedValueOnce({ status: 'success', message: 'Saved' })
    vi.mocked(markPendingRebuild).mockClear()
    await act(async () => dom.container.querySelector('form')!.requestSubmit())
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
      const button = dom.container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
      button.focus()
      await act(async () => button.click())
    }
    const live = () => dom.container.querySelector('[data-keyword-order-status]')

    await render(['A', 'B', 'C'], ['A', 'B', 'C'])
    expect(live()?.getAttribute('aria-live')).toBe('polite')
    await pressMove('Move A down')
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Move A down'))
    expect(live()?.textContent).toBe('A moved to position 2 of 3.')

    await pressMove('Move A down')
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Move A up'))
    expect(live()?.textContent).toBe('A moved to position 3 of 3.')
  })

  it('ignores no-op slots, Safari child dragleave, and scrolled-header blind drops', async () => {
    await render(['Lucia', 'Kanaut Nishe', 'isj'], ['Lucia', 'Kanaut Nishe', 'isj'])

    const heading = dom.container.querySelector<HTMLElement>('#suggestion-order-title')!
    const dragZone = heading.parentElement!.parentElement!
    const scrollBox = dom.container.querySelector<HTMLElement>('[role="list"]')!.parentElement!
    const items = [
      ...dom.container.querySelectorAll<HTMLElement>('[data-drag-item-index]'),
    ]
    mockRect(dragZone, 60, 260)
    mockRect(scrollBox, 100, 220)
    items.forEach((item, index) => mockRect(item, 100 + index * 52, 52))

    const kanautHandle = dom.container.querySelector<HTMLButtonElement>('button[aria-label="Drag Kanaut Nishe"]')!
    await act(async () => kanautHandle.dispatchEvent(makeDragEvent('dragstart')))

    // Lower half of Lucia is a no-op slot for Kanaut Nishe.
    await act(async () => items[0].dispatchEvent(makeDragEvent('dragover', { clientX: 20, clientY: 140 })))
    expect(dom.container.querySelector('[data-drop-indicator]')).toBeNull()

    // Safari-style dragleave (relatedTarget: null) strictly inside keeps indicator; exact border clears it.
    await act(async () => items[0].dispatchEvent(makeDragEvent('dragover', { clientX: 20, clientY: 110 })))
    expect(items[0].querySelector('[data-drop-indicator]')).not.toBeNull()
    await act(async () => items[0].dispatchEvent(makeDragEvent('dragleave', { clientX: 20, clientY: 110, relatedTarget: null })))
    expect(items[0].querySelector('[data-drop-indicator]')).not.toBeNull()
    await act(async () => items[0].dispatchEvent(makeDragEvent('dragleave', { clientX: 20, clientY: 60, relatedTarget: null })))
    expect(dom.container.querySelector('[data-drop-indicator]')).toBeNull()

    // When scrolled down (scrollTop > 0), dragging onto the header above the viewport must not blind-drop.
    Object.defineProperty(scrollBox, 'scrollTop', { value: 60, configurable: true })
    items.forEach((item, index) => mockRect(item, 40 + index * 52, 52))
    await act(async () => heading.dispatchEvent(makeDragEvent('dragover', { clientX: 20, clientY: 85 })))
    expect(dom.container.querySelector('[data-drop-indicator]')).toBeNull()
    await act(async () => heading.dispatchEvent(makeDragEvent('drop', { clientX: 20, clientY: 85 })))
    expect(values()).toEqual(['Lucia', 'Kanaut Nishe', 'isj'])
  })
})
