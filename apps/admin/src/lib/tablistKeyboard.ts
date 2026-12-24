import type { KeyboardEvent, RefObject } from 'react'

interface HandleTabListKeyDownOptions<T extends string> {
  activeTab: T
  event: KeyboardEvent<HTMLDivElement>
  getTabId: (tab: T) => string
  includeVertical?: boolean
  onSelect: (tab: T) => void
  tablistRef: RefObject<HTMLDivElement | null>
  tabs: readonly T[]
}

export function handleTabListKeyDown<T extends string>({
  activeTab,
  event,
  getTabId,
  includeVertical = false,
  onSelect,
  tablistRef,
  tabs,
}: HandleTabListKeyDownOptions<T>) {
  const currentIndex = tabs.indexOf(activeTab)
  let nextIndex: number | null = null

  if (event.key === 'ArrowRight' || (includeVertical && event.key === 'ArrowDown')) {
    nextIndex = (currentIndex + 1) % tabs.length
  }
  else if (event.key === 'ArrowLeft' || (includeVertical && event.key === 'ArrowUp')) {
    nextIndex = (currentIndex - 1 + tabs.length) % tabs.length
  }
  else if (event.key === 'Home') {
    nextIndex = 0
  }
  else if (event.key === 'End') {
    nextIndex = tabs.length - 1
  }

  if (nextIndex === null) {
    return
  }

  event.preventDefault()
  const nextTab = tabs[nextIndex]
  onSelect(nextTab)
  tablistRef.current?.querySelector<HTMLButtonElement>(`#${getTabId(nextTab)}`)?.focus()
}
