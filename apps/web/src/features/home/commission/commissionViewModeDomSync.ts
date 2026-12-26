import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import { readCommissionViewMode } from '@features/home/commission/viewModeState'
import { COMMISSION_VIEW_MODE_CHANGE_EVENT, COMMISSION_VIEW_PANEL_SHOWN_EVENT } from '@features/home/events'
import { homeUiStore, toCommissionViewMode, toStoreViewMode } from '@features/home/store/homeUiStoreCore'
import { prefersReducedMotion } from '@lib/utils/prefersReducedMotion'

const PANEL_SELECTOR = '[data-commission-view-panel]'
const FADE_OUT_MS = 150
const FADE_IN_MS = 200
const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)'

interface MountCommissionViewModeDomSyncOptions {
  win?: Window
  doc?: Document
}

export function mountCommissionViewModeDomSync({
  win = window,
  doc = document,
}: MountCommissionViewModeDomSyncOptions = {}) {
  // Timers, rAFs and listeners of the transition in flight. A new sync cancels them: left running, a stale
  // fade-out would hide the panel the newer sync just showed.
  let pendingCancels: Array<() => void> = []
  const cancelPendingTransition = () => {
    for (const cancel of pendingCancels)
      cancel()
    pendingCancels = []
  }
  const later = (task: () => void, ms: number) => {
    const id = win.setTimeout(task, ms)
    pendingCancels.push(() => win.clearTimeout(id))
  }
  const nextFrame = (task: () => void) => {
    const id = win.requestAnimationFrame(task)
    pendingCancels.push(() => win.cancelAnimationFrame(id))
  }
  const onceTransitionEnd = (element: HTMLElement, task: () => void) => {
    const handleTransitionEnd = (event: TransitionEvent) => {
      if (event.target !== element || event.propertyName !== 'opacity')
        return
      element.removeEventListener('transitionend', handleTransitionEnd)
      task()
    }
    element.addEventListener('transitionend', handleTransitionEnd)
    pendingCancels.push(() => element.removeEventListener('transitionend', handleTransitionEnd))
  }
  // 各视图各自记住滚动位置：没打开过的视图从顶部开始，而不是继承另一个视图的 scrollY
  const savedScrollY = new Map<string, number>()

  const restoreScrollFor = (mode: string) => {
    win.scrollTo({ top: savedScrollY.get(mode) ?? 0, left: win.scrollX, behavior: 'instant' })
  }

  const applyInstant = (panels: NodeListOf<HTMLElement>, mode: string) => {
    for (const panel of panels) {
      const panelMode = panel.dataset.commissionViewPanel
      if (panelMode !== 'character' && panelMode !== 'timeline')
        continue
      const isActive = panelMode === mode
      panel.dataset.commissionViewActive = isActive ? 'true' : 'false'
      panel.classList.toggle('hidden', !isActive)
      panel.style.removeProperty('opacity')
      panel.style.removeProperty('transition')
    }
  }

  const syncPanels = (mode: CommissionViewMode) => {
    cancelPendingTransition()
    const panels = doc.querySelectorAll<HTMLElement>(PANEL_SELECTOR)

    let outgoing: HTMLElement | null = null
    let incoming: HTMLElement | null = null

    for (const panel of panels) {
      const panelMode = panel.dataset.commissionViewPanel
      if (panelMode !== 'character' && panelMode !== 'timeline')
        continue
      if (panelMode === mode)
        incoming = panel
      else if (panel.dataset.commissionViewActive === 'true')
        outgoing = panel
    }

    if (!outgoing || !incoming || outgoing === incoming || prefersReducedMotion(win)) {
      const outgoingMode = outgoing && incoming && outgoing !== incoming
        ? outgoing.dataset.commissionViewPanel
        : undefined
      const switched = outgoingMode !== undefined
      if (outgoingMode)
        savedScrollY.set(outgoingMode, win.scrollY)
      applyInstant(panels, mode)
      if (switched) {
        restoreScrollFor(mode)
        win.dispatchEvent(new Event(COMMISSION_VIEW_PANEL_SHOWN_EVENT))
      }
      return
    }

    // 必须在隐藏 outgoing 前读取，隐藏后文档变短会被浏览器钳制 scrollY
    savedScrollY.set(outgoing.dataset.commissionViewPanel!, win.scrollY)

    outgoing.style.transition = `opacity ${FADE_OUT_MS}ms ease-out`
    outgoing.style.opacity = '0'

    let outDone = false
    const onOutDone = () => {
      if (outDone)
        return
      outDone = true

      outgoing.classList.add('hidden')
      outgoing.dataset.commissionViewActive = 'false'
      outgoing.style.removeProperty('transition')
      outgoing.style.removeProperty('opacity')

      incoming.style.opacity = '0'
      incoming.classList.remove('hidden')
      incoming.dataset.commissionViewActive = 'true'
      restoreScrollFor(mode)
      win.dispatchEvent(new Event(COMMISSION_VIEW_PANEL_SHOWN_EVENT))

      nextFrame(() => {
        incoming.style.transition = `opacity ${FADE_IN_MS}ms ${EASE_OUT}`
        nextFrame(() => {
          incoming.style.opacity = '1'

          let inDone = false
          const cleanup = () => {
            if (inDone)
              return
            inDone = true
            incoming.style.removeProperty('transition')
            incoming.style.removeProperty('opacity')
          }

          onceTransitionEnd(incoming, cleanup)
          later(cleanup, FADE_IN_MS + 50)
        })
      })
    }

    onceTransitionEnd(outgoing, onOutDone)
    later(onOutDone, FADE_OUT_MS + 50)
  }

  let lastStoreViewMode = homeUiStore.getSnapshot().viewMode

  const syncPanelsByMode = () => {
    const mode = readCommissionViewMode(win)
    const nextStoreViewMode = toStoreViewMode(mode)
    lastStoreViewMode = nextStoreViewMode
    homeUiStore.setViewMode(nextStoreViewMode)
    syncPanels(mode)
  }

  const unsubscribeStore = homeUiStore.subscribe(() => {
    const nextStoreViewMode = homeUiStore.getSnapshot().viewMode
    if (nextStoreViewMode === lastStoreViewMode)
      return
    lastStoreViewMode = nextStoreViewMode
    syncPanels(toCommissionViewMode(nextStoreViewMode))
  })
  const unregisterSwapCleanup = homeUiStore.registerSwapCleanup(cancelPendingTransition)

  win.addEventListener('popstate', syncPanelsByMode)
  win.addEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, syncPanelsByMode)
  syncPanelsByMode()

  return () => {
    unsubscribeStore()
    unregisterSwapCleanup()
    win.removeEventListener('popstate', syncPanelsByMode)
    win.removeEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, syncPanelsByMode)
    cancelPendingTransition()
  }
}
