import type { DragEvent, RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

interface UseNativeDragReorderOptions {
  itemCount: number
  onReorder: (fromIndex: number, toIndex: number) => void
  disabled?: boolean
  scrollContainerRef?: RefObject<HTMLElement | null>
}

export type DragHandleProps
  = | { 'aria-disabled': true, 'draggable': false }
    | { draggable: true, onDragEnd: () => void, onDragStart: (e: DragEvent) => void }

export function arrayMove<T>(array: T[], fromIndex: number, toIndex: number): T[] {
  const next = [...array]
  const [removed] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, removed)
  return next
}

const DRAG_ITEM_ATTR = 'data-drag-item-index'

function isNoOpDrop(draggingIndex: number, dropIndex: number): boolean {
  return dropIndex === draggingIndex || dropIndex === draggingIndex + 1
}

export function useNativeDragReorder({
  itemCount,
  onReorder,
  disabled = false,
  scrollContainerRef,
}: UseNativeDragReorderOptions) {
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null)
  const [dropIndicatorIndex, setDropIndicatorIndex] = useState<number | null>(null)
  const draggingIndexRef = useRef<number | null>(null)
  const dropIndicatorIndexRef = useRef<number | null>(null)
  const containerRef = useRef<HTMLElement | null>(null)

  const setContainerRef = useCallback((node: HTMLElement | null) => {
    containerRef.current = node
  }, [])

  const clearDragState = useCallback(() => {
    draggingIndexRef.current = null
    dropIndicatorIndexRef.current = null
    setDraggingIndex(null)
    setDropIndicatorIndex(null)
  }, [])

  if (disabled && (draggingIndex !== null || dropIndicatorIndex !== null)) {
    setDraggingIndex(null)
    setDropIndicatorIndex(null)
  }

  useEffect(() => {
    if (disabled) {
      draggingIndexRef.current = null
      dropIndicatorIndexRef.current = null
    }
  }, [disabled])

  const updateDropIndicator = useCallback((nextIndex: number | null) => {
    if (dropIndicatorIndexRef.current === nextIndex)
      return
    dropIndicatorIndexRef.current = nextIndex
    setDropIndicatorIndex(nextIndex)
  }, [])

  const computeDropIndex = useCallback((clientY: number, currentDraggingIndex: number): number | null => {
    const container = containerRef.current
    if (!container)
      return null

    const items = container.querySelectorAll<HTMLElement>(`[${DRAG_ITEM_ATTR}]`)
    if (items.length === 0)
      return null

    const scrollEl = scrollContainerRef?.current ?? null
    const scrollRect = scrollEl?.getBoundingClientRect() ?? null
    // Avoid blind drops onto scrolled-off items when dragging outside a scrolled viewport.
    if (scrollEl && scrollRect) {
      if (clientY < scrollRect.top && scrollEl.scrollTop > 0)
        return null
      if (clientY > scrollRect.bottom && scrollEl.scrollTop + scrollEl.clientHeight < scrollEl.scrollHeight - 1)
        return null
    }

    let rawDropIndex = itemCount
    for (const item of items) {
      const index = Number(item.getAttribute(DRAG_ITEM_ATTR))
      const rect = item.getBoundingClientRect()
      if (scrollRect) {
        if (rect.bottom <= scrollRect.top)
          continue
        if (rect.top >= scrollRect.bottom) {
          rawDropIndex = index
          break
        }
      }
      const midpoint = rect.top + rect.height / 2

      if (clientY < midpoint) {
        rawDropIndex = index
        break
      }
    }

    return isNoOpDrop(currentDraggingIndex, rawDropIndex)
      ? null
      : rawDropIndex
  }, [itemCount, scrollContainerRef])

  const dragHandleProps = useCallback((index: number) => {
    if (disabled) {
      return {
        'aria-disabled': true as const,
        'draggable': false as const,
      }
    }

    return {
      draggable: true as const,
      onDragStart: (e: DragEvent) => {
        e.dataTransfer.effectAllowed = 'move'
        // Set minimal data so the drag is recognized
        e.dataTransfer.setData('text/plain', String(index))
        const dragItem = e.currentTarget instanceof HTMLElement
          ? e.currentTarget.closest<HTMLElement>(`[${DRAG_ITEM_ATTR}]`)
          : null
        if (dragItem && typeof e.dataTransfer.setDragImage === 'function') {
          const rect = dragItem.getBoundingClientRect()
          if (rect.width > 0 && rect.height > 0) {
            const offsetX = e.clientX > 0
              ? Math.max(0, Math.min(rect.width, e.clientX - rect.left))
              : 16
            const offsetY = e.clientY > 0
              ? Math.max(0, Math.min(rect.height, e.clientY - rect.top))
              : rect.height / 2
            e.dataTransfer.setDragImage(dragItem, offsetX, offsetY)
          }
        }
        draggingIndexRef.current = index
        dropIndicatorIndexRef.current = null
        setDraggingIndex(index)
        setDropIndicatorIndex(null)
      },
      onDragEnd: () => {
        clearDragState()
      },
    }
  }, [clearDragState, disabled])

  const containerProps = {
    ref: setContainerRef,
    onDragOver: (e: DragEvent) => {
      const currentDraggingIndex = draggingIndexRef.current
      if (disabled) {
        if (currentDraggingIndex !== null || dropIndicatorIndexRef.current !== null)
          clearDragState()
        return
      }
      if (currentDraggingIndex === null)
        return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      const targetIndex = computeDropIndex(e.clientY, currentDraggingIndex)
      updateDropIndicator(targetIndex)
    },
    onDragLeave: (e: DragEvent) => {
      const container = containerRef.current
      if (!container)
        return
      if (e.relatedTarget instanceof Node && container.contains(e.relatedTarget))
        return
      // WebKit/Safari often reports relatedTarget as null when crossing child elements.
      if (e.relatedTarget === null && (e.clientX !== 0 || e.clientY !== 0)) {
        const rect = container.getBoundingClientRect()
        if (
          e.clientX > rect.left
          && e.clientX < rect.right
          && e.clientY > rect.top
          && e.clientY < rect.bottom
        ) {
          return
        }
      }
      updateDropIndicator(null)
    },
    onDrop: (e: DragEvent) => {
      const currentDraggingIndex = draggingIndexRef.current
      if (disabled || currentDraggingIndex === null) {
        clearDragState()
        return
      }
      e.preventDefault()

      const currentDropIndex = dropIndicatorIndexRef.current
      if (currentDropIndex === null) {
        clearDragState()
        return
      }

      // Convert dropIndicatorIndex (visual position) to actual move target
      let toIndex = currentDropIndex
      // If dropping below the original position, adjust because the dragged
      // item will be removed first, shifting indices down
      if (toIndex > currentDraggingIndex) {
        toIndex -= 1
      }

      if (toIndex !== currentDraggingIndex) {
        onReorder(currentDraggingIndex, toIndex)
      }

      clearDragState()
    },
  }

  return {
    containerProps,
    dragHandleProps,
    dragItemAttr: (index: number) => ({ [DRAG_ITEM_ATTR]: index }),
    draggingIndex,
    dropIndicatorIndex,
  }
}
