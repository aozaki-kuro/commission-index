import type { HomeViewMode } from '@features/home/store/homeUiStore'
import { Tabs, TabsList, TabsTrigger } from '@commission-index/ui/tabs'
import {
  readCommissionViewMode,
  replaceCommissionViewModeInAddress,
} from '@features/home/commission/viewModeState'
import {
  setHomeViewMode,
  toCommissionViewMode,
  toStoreViewMode,
  useHomeUiState,
} from '@features/home/store/homeUiStore'
import { useCallback, useEffect, useRef } from 'react'

interface MobileViewModeTabsProps {
  byCharacterLabel: string
  byDateLabel: string
}

const MOBILE_TAB_TRIGGER_CLASS
  = 'h-auto px-2 pt-1 pb-2 text-sm/5 font-normal text-gray-500 no-underline transition-[color,opacity] hover:text-gray-500 hover:opacity-70 data-[active]:text-gray-700 data-[active]:hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-400 dark:data-[active]:text-gray-300 dark:data-[active]:hover:text-gray-300'

export function MobileViewModeTabs({
  byCharacterLabel,
  byDateLabel,
}: MobileViewModeTabsProps) {
  const viewMode = useHomeUiState(state => state.viewMode)
  const storeMessages = useHomeUiState(state => state.localeMessages)
  const activeByCharacterLabel = storeMessages?.controls.byCharacter ?? byCharacterLabel
  const activeByDateLabel = storeMessages?.controls.byDate ?? byDateLabel
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const outerRoot = containerRef.current?.closest<HTMLElement>('[data-mobile-view-tabs="true"]')
    if (outerRoot) {
      outerRoot.dataset.mobileViewTabsReady = 'true'
      const pending = outerRoot.dataset.pendingViewMode
      if (pending === 'character' || pending === 'timeline') {
        delete outerRoot.dataset.pendingViewMode
        if (pending !== readCommissionViewMode(window)) {
          replaceCommissionViewModeInAddress(window, pending)
        }
        else {
          setHomeViewMode(toStoreViewMode(pending))
        }
      }
      else {
        setHomeViewMode(toStoreViewMode(readCommissionViewMode(window)))
      }
    }
    else {
      setHomeViewMode(toStoreViewMode(readCommissionViewMode(window)))
    }

    return () => {
      if (outerRoot) {
        delete outerRoot.dataset.mobileViewTabsReady
      }
    }
  }, [])

  const handleValueChange = useCallback((nextValue: unknown) => {
    if (nextValue !== 'character' && nextValue !== 'date')
      return
    const nextMode: HomeViewMode = nextValue
    const nextCommissionMode = toCommissionViewMode(nextMode)
    if (nextCommissionMode !== readCommissionViewMode(window)) {
      replaceCommissionViewModeInAddress(window, nextCommissionMode)
    }
    else {
      setHomeViewMode(nextMode)
    }
  }, [])

  return (
    <div ref={containerRef}>
      <Tabs value={viewMode} onValueChange={handleValueChange}>
        <TabsList variant="line" size="sm">
          <TabsTrigger
            value="character"
            data-mobile-view-mode-toggle="true"
            data-view-mode="character"
            suppressHydrationWarning
            className={MOBILE_TAB_TRIGGER_CLASS}
          >
            {activeByCharacterLabel}
          </TabsTrigger>
          <TabsTrigger
            value="date"
            data-mobile-view-mode-toggle="true"
            data-view-mode="timeline"
            suppressHydrationWarning
            className={MOBILE_TAB_TRIGGER_CLASS}
          >
            {activeByDateLabel}
          </TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  )
}
