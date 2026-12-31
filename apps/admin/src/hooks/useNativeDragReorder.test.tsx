// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDomHarness } from '../test/domHarness'
import { useNativeDragReorder } from './useNativeDragReorder'

function DragListHarness({
  items,
  onReorder,
}: {
  items: string[]
  onReorder: (from: number, to: number) => void
}) {
  const {
    containerProps,
    dragHandleProps,
    dragItemAttr,
    draggingIndex,
    dropIndicatorIndex,
  } = useNativeDragReorder({
    itemCount: items.length,
    onReorder,
  })

  return (
    <div
      data-testid="list"
      data-dragging-index={draggingIndex ?? ''}
      data-drop-index={dropIndicatorIndex ?? ''}
      {...containerProps}
    >
      {items.map((item, index) => (
        <div key={item} {...dragItemAttr(index)}>
          <button type="button" aria-label={`Drag ${item}`} {...dragHandleProps(index)}>
            Drag
          </button>
          <span>{item}</span>
        </div>
      ))}
    </div>
  )
}

function createDragEvent(type: string, options: {
  clientX?: number
  clientY?: number
  dataTransfer: Partial<DataTransfer>
}) {
  const event = new Event(type, { bubbles: true, cancelable: true }) as Event & {
    clientX: number
    clientY: number
    dataTransfer: Partial<DataTransfer>
  }
  Object.defineProperties(event, {
    clientX: { value: options.clientX ?? 0 },
    clientY: { value: options.clientY ?? 0 },
    dataTransfer: { value: options.dataTransfer },
  })
  return event
}

describe('useNativeDragReorder', () => {
  const dom = createDomHarness()

  afterEach(async () => {
    vi.restoreAllMocks()
    await dom.unmount()
  })

  it('uses the full drag item element with clamped pointer offsets for setDragImage and clears state on dragend', async () => {
    const onReorder = vi.fn()
    await dom.render(<DragListHarness items={['Alpha', 'Beta']} onReorder={onReorder} />)

    const row = dom.container.querySelector<HTMLElement>('[data-drag-item-index="1"]')!
    const handle = dom.container.querySelector<HTMLButtonElement>('button[aria-label="Drag Beta"]')!
    const list = dom.container.querySelector<HTMLElement>('[data-testid="list"]')!

    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({
      x: 100,
      y: 200,
      left: 100,
      top: 200,
      right: 300,
      bottom: 240,
      width: 200,
      height: 40,
      toJSON: () => ({}),
    } as DOMRect)

    const setData = vi.fn()
    const setDragImage = vi.fn()

    // In-bounds pointer coordinates anchor the row under the pointer.
    await act(async () => {
      handle.dispatchEvent(createDragEvent('dragstart', {
        clientX: 124,
        clientY: 215,
        dataTransfer: { effectAllowed: 'none', setData, setDragImage },
      }))
    })
    expect(setData).toHaveBeenCalledWith('text/plain', '1')
    expect(setDragImage).toHaveBeenCalledWith(row, 24, 15)
    expect(list.dataset.draggingIndex).toBe('1')

    // Drag cancel via dragend resets drag state without reordering.
    await act(async () => {
      handle.dispatchEvent(createDragEvent('dragend', {
        dataTransfer: { setData },
      }))
    })
    expect(list.dataset.draggingIndex).toBe('')
    expect(onReorder).not.toHaveBeenCalled()

    // Out-of-bounds coordinates clamp cleanly to the item box, and zero coordinates fall back to (16, height / 2).
    setDragImage.mockClear()
    await act(async () => {
      handle.dispatchEvent(createDragEvent('dragstart', {
        clientX: 450,
        clientY: 50,
        dataTransfer: { effectAllowed: 'none', setData, setDragImage },
      }))
    })
    expect(setDragImage).toHaveBeenCalledWith(row, 200, 0)

    setDragImage.mockClear()
    await act(async () => {
      handle.dispatchEvent(createDragEvent('dragstart', {
        clientX: 0,
        clientY: 0,
        dataTransfer: { effectAllowed: 'none', setData, setDragImage },
      }))
    })
    expect(setDragImage).toHaveBeenCalledWith(row, 16, 20)
  })

  it('starts dragging cleanly when dataTransfer.setDragImage is unavailable', async () => {
    const onReorder = vi.fn()
    await dom.render(<DragListHarness items={['Alpha', 'Beta']} onReorder={onReorder} />)

    const row = dom.container.querySelector<HTMLElement>('[data-drag-item-index="0"]')!
    const handle = dom.container.querySelector<HTMLButtonElement>('button[aria-label="Drag Alpha"]')!
    const list = dom.container.querySelector<HTMLElement>('[data-testid="list"]')!

    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 180,
      bottom: 40,
      width: 180,
      height: 40,
      toJSON: () => ({}),
    } as DOMRect)

    const setData = vi.fn()
    await act(async () => {
      handle.dispatchEvent(createDragEvent('dragstart', {
        clientX: 12,
        clientY: 10,
        dataTransfer: { effectAllowed: 'none', setData },
      }))
    })
    expect(setData).toHaveBeenCalledWith('text/plain', '0')
    expect(list.dataset.draggingIndex).toBe('0')
  })
})
