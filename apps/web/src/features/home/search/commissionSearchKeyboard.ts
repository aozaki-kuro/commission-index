export interface ListboxOptions {
  inputEl: HTMLInputElement
  listEl: HTMLElement
  scrollContainerEl?: HTMLElement | null
  getItemCount: () => number
  onSelect: (index: number) => void
  onComplete?: (index: number) => boolean
  onSubmit?: () => void
  onDismiss: () => void
}

export interface ListboxController {
  bind: () => void
  unbind: () => void
  setActiveIndex: (index: number) => void
  getActiveIndex: () => number
  reset: () => void
  clear: () => void
}

function getItems(listEl: HTMLElement): NodeListOf<HTMLElement> {
  return listEl.querySelectorAll<HTMLElement>('[role="option"]')
}

// Scroll only the listbox container; Element.scrollIntoView also scrolls the outer page viewport
// whenever suggestions re-render while typing or extend past the fold.
function scrollOptionIntoListView(listEl: HTMLElement, item: HTMLElement) {
  if (listEl.scrollHeight <= listEl.clientHeight)
    return

  const listRect = listEl.getBoundingClientRect()
  const itemRect = item.getBoundingClientRect()
  const scaleY = listEl.offsetHeight > 0 && listRect.height > 0
    ? listRect.height / listEl.offsetHeight
    : 1

  if (itemRect.top < listRect.top) {
    listEl.scrollTop -= (listRect.top - itemRect.top) / scaleY
  }
  else if (itemRect.bottom > listRect.bottom) {
    listEl.scrollTop += (itemRect.bottom - listRect.bottom) / scaleY
  }
}

// WebKit/Safari fires `compositionend` before the confirming `keydown` (with `isComposing: false`
// and `keyCode: 229`), so checking `isComposing` alone misses Safari IME commits.
export function isImeComposingKeyEvent(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229
}

export function createListboxController(options: ListboxOptions): ListboxController {
  const { inputEl, listEl, scrollContainerEl, getItemCount, onSelect, onComplete, onSubmit, onDismiss } = options
  const scrollContainer = scrollContainerEl ?? listEl
  let activeIndex = -1
  let isComposing = false
  let compositionJustEnded = false
  let compositionEndTimerId = 0

  function clearCompositionEndTimer() {
    if (compositionEndTimerId)
      clearTimeout(compositionEndTimerId)
    compositionEndTimerId = 0
  }

  function handleCompositionStart() {
    isComposing = true
    compositionJustEnded = false
    clearCompositionEndTimer()
  }

  function handleCompositionEnd() {
    isComposing = false
    // Same-turn guard for WebKit/third-party IMEs that emit `compositionend` followed by a
    // confirming `keydown` with `isComposing: false` and keyCode 13/27 instead of 229.
    compositionJustEnded = true
    clearCompositionEndTimer()
    compositionEndTimerId = window.setTimeout(() => {
      compositionEndTimerId = 0
      compositionJustEnded = false
    }, 0)
  }

  function setActiveIndex(index: number) {
    const items = getItems(listEl)

    // Clear previous highlight
    if (activeIndex >= 0 && activeIndex < items.length) {
      items[activeIndex].dataset.selected = 'false'
      items[activeIndex].setAttribute('aria-selected', 'false')
    }

    activeIndex = index

    // Set new highlight
    if (index >= 0 && index < items.length) {
      const item = items[index]
      item.dataset.selected = 'true'
      item.setAttribute('aria-selected', 'true')
      scrollOptionIntoListView(scrollContainer, item)
      inputEl.setAttribute('aria-activedescendant', item.id)
    }
    else {
      inputEl.removeAttribute('aria-activedescendant')
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (isComposing || isImeComposingKeyEvent(e)) {
      if (e.key === 'Escape')
        e.stopPropagation()
      return
    }

    if (compositionJustEnded && (e.key === 'Enter' || e.key === 'Escape')) {
      compositionJustEnded = false
      clearCompositionEndTimer()
      if (e.key === 'Escape')
        e.stopPropagation()
      return
    }

    const count = getItemCount()

    switch (e.key) {
      case 'ArrowDown': {
        e.preventDefault()
        if (count === 0)
          return
        const next = activeIndex < count - 1
          ? activeIndex + 1
          : 0
        setActiveIndex(next)
        break
      }
      case 'ArrowUp': {
        e.preventDefault()
        if (count === 0)
          return
        const prev = activeIndex > 0
          ? activeIndex - 1
          : count - 1
        setActiveIndex(prev)
        break
      }
      case 'Tab': {
        if (!e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && activeIndex >= 0 && onComplete?.(activeIndex)) {
          e.preventDefault()
        }
        break
      }
      case 'Enter': {
        if (activeIndex >= 0) {
          e.preventDefault()
          onSelect(activeIndex)
        }
        else if (onSubmit) {
          e.preventDefault()
          onSubmit()
        }
        break
      }
      case 'Escape': {
        e.preventDefault()
        e.stopPropagation()
        onDismiss()
        break
      }
    }
  }

  return {
    bind() {
      inputEl.addEventListener('compositionstart', handleCompositionStart)
      inputEl.addEventListener('compositionend', handleCompositionEnd)
      inputEl.addEventListener('keydown', handleKeydown)
    },
    unbind() {
      inputEl.removeEventListener('compositionstart', handleCompositionStart)
      inputEl.removeEventListener('compositionend', handleCompositionEnd)
      inputEl.removeEventListener('keydown', handleKeydown)
      isComposing = false
      compositionJustEnded = false
      clearCompositionEndTimer()
    },
    setActiveIndex,
    getActiveIndex: () => activeIndex,
    reset() {
      scrollContainer.scrollTop = 0
      const count = getItemCount()
      setActiveIndex(count > 0
        ? 0
        : -1)
    },
    clear() {
      setActiveIndex(-1)
    },
  }
}
