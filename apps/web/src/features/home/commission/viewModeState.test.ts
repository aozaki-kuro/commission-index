// @vitest-environment jsdom
import { COMMISSION_VIEW_MODE_CHANGE_EVENT } from '@features/home/events'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  pushCommissionViewModeInAddress,
  readCommissionViewMode,
  replaceCommissionViewModeInAddress,
  subscribeCommissionViewMode,
} from './viewModeState'

describe('viewModeState', () => {
  beforeEach(() => {
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    window.history.replaceState(null, '', '/')
  })

  afterEach(() => {
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    vi.restoreAllMocks()
  })

  it('reads viewMode from all 6 static routes and legacy ?view=timeline', () => {
    window.history.replaceState(null, '', '/')
    expect(readCommissionViewMode(window)).toBe('character')

    window.history.replaceState(null, '', '/timeline/')
    expect(readCommissionViewMode(window)).toBe('timeline')

    window.history.replaceState(null, '', '/zh-tw/timeline/?q=alice')
    expect(readCommissionViewMode(window)).toBe('timeline')

    window.history.replaceState(null, '', '/ja/')
    expect(readCommissionViewMode(window)).toBe('character')

    window.history.replaceState(null, '', '/ja/?view=timeline')
    expect(readCommissionViewMode(window)).toBe('timeline')

    // Path route wins over conflicting legacy query param.
    window.history.replaceState(null, '', '/ja/timeline/?view=character')
    expect(readCommissionViewMode(window)).toBe('timeline')
  })

  it('delegates replace and push view switches to homeLocation with cross-view hash filtering', () => {
    const events: string[] = []
    const unsubscribe = subscribeCommissionViewMode(mode => events.push(mode), window)

    window.history.replaceState(null, '', '/ja/?q=rain#studio-k')
    replaceCommissionViewModeInAddress(window, 'timeline')
    expect(window.location.pathname).toBe('/ja/timeline/')
    expect(window.location.search).toBe('?q=rain')
    expect(window.location.hash).toBe('')
    expect(homeUiStore.getSnapshot().viewMode).toBe('date')

    // Work-level hash is preserved on push switch back to character view.
    window.history.replaceState(null, '', '/ja/timeline/?q=rain#studio-k-8962418')
    const pushSpy = vi.spyOn(window.history, 'pushState')
    const onEvent = vi.fn()
    window.addEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, onEvent)

    const commit = pushCommissionViewModeInAddress(window, 'character')
    expect(pushSpy).toHaveBeenCalledOnce()
    expect(window.location.pathname).toBe('/ja/')
    expect(window.location.search).toBe('?q=rain')
    expect(window.location.hash).toBe('#studio-k-8962418')
    expect(homeUiStore.getSnapshot().viewMode).toBe('character')
    expect(commit.viewChanged).toBe(true)
    expect(onEvent).toHaveBeenCalledOnce()
    expect(events).toEqual(['timeline', 'character'])

    window.removeEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, onEvent)
    unsubscribe()
  })
})
