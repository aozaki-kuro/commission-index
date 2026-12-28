import type { NoticeState, NoticeViewSnapshot, NoticeViewStore } from './commissionImageNoticeShared'
import { AGE_GATE_STATE_EVENT } from '@features/home/warning/ageGate'
import { ensureLazyUiStyle } from '@styles/injectLazyUiStyle'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { buildNoticeFromContextMenu } from './commissionImageNoticeShared'
import { ImageCopyrightNotice } from './ImageCopyrightNotice'

ensureLazyUiStyle()

const NOTICE_FADE_MS = 180
const NOTICE_HIDE_MS = 2200
const NOTICE_HOST_SELECTOR = '[data-commission-image-notice-host="true"]'
const SERVER_SNAPSHOT: NoticeViewSnapshot = Object.freeze({ notice: null, visible: false })

function createNoticeViewStore(): NoticeViewStore & {
  setSnapshot: (next: NoticeViewSnapshot) => void
} {
  let snapshot: NoticeViewSnapshot = SERVER_SNAPSHOT
  const listeners = new Set<() => void>()

  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => SERVER_SNAPSHOT,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setSnapshot: (next) => {
      snapshot = Object.freeze(next)
      for (const listener of [...listeners]) {
        listener()
      }
    },
  }
}

export function mountCommissionImageNoticeClient(
  initialNotice: NoticeState | null = null,
  win: Window = window,
  doc: Document = document,
) {
  const host = doc.querySelector<HTMLDivElement>(NOTICE_HOST_SELECTOR) ?? doc.createElement('div')
  host.dataset.commissionImageNoticeHost = 'true'
  if (!host.isConnected) {
    doc.body.appendChild(host)
  }

  const noticeStore = createNoticeViewStore()
  const root = createRoot(host)
  root.render(createElement(ImageCopyrightNotice, { store: noticeStore }))

  let hideTimerId: number | null = null
  let removeTimerId: number | null = null
  let animationFrameIds: number[] = []
  let activeNotice: NoticeState | null = null
  let isVisible = false
  let disposed = false

  const cancelPendingOpenFrames = () => {
    if (animationFrameIds.length === 0)
      return
    for (const id of animationFrameIds)
      win.cancelAnimationFrame(id)
    animationFrameIds = []
  }

  const clearTimers = () => {
    if (hideTimerId !== null) {
      win.clearTimeout(hideTimerId)
      hideTimerId = null
    }
    if (removeTimerId !== null) {
      win.clearTimeout(removeTimerId)
      removeTimerId = null
    }
    cancelPendingOpenFrames()
  }

  const closeNotice = () => {
    cancelPendingOpenFrames()
    if (hideTimerId !== null) {
      win.clearTimeout(hideTimerId)
      hideTimerId = null
    }
    if (!activeNotice && !isVisible)
      return

    isVisible = false
    noticeStore.setSnapshot({ notice: activeNotice, visible: false })

    if (removeTimerId !== null) {
      win.clearTimeout(removeTimerId)
    }
    removeTimerId = win.setTimeout(() => {
      removeTimerId = null
      activeNotice = null
      noticeStore.setSnapshot({ notice: null, visible: false })
    }, NOTICE_FADE_MS)
  }

  const isAgeConfirmed = () => doc.documentElement.dataset.ageConfirmed === 'true'

  const openNotice = (notice: NoticeState, scheduleHide: boolean) => {
    if (disposed || !isAgeConfirmed())
      return
    clearTimers()

    activeNotice = notice
    isVisible = false
    noticeStore.setSnapshot({ notice, visible: false })

    // Two frames ensure the mounted `opacity-0` state commits before transitioning to `opacity-100`.
    const firstId = win.requestAnimationFrame(() => {
      const secondId = win.requestAnimationFrame(() => {
        animationFrameIds = []
        if (disposed || activeNotice !== notice || !isAgeConfirmed()) {
          if (!disposed && activeNotice === notice)
            closeNotice()
          return
        }
        isVisible = true
        noticeStore.setSnapshot({ notice, visible: true })
      })
      animationFrameIds = [secondId]
    })
    animationFrameIds = [firstId]

    if (scheduleHide) {
      hideTimerId = win.setTimeout(() => {
        hideTimerId = null
        closeNotice()
      }, NOTICE_HIDE_MS)
    }
  }

  const onContextMenu = (event: MouseEvent) => {
    const notice = buildNoticeFromContextMenu(event, win)
    if (!notice)
      return
    openNotice(notice, true)
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0)
      return
    const target = event.target as Node | null
    if (target && host.contains(target))
      return
    closeNotice()
  }

  const onScrollOrWheel = () => {
    closeNotice()
  }

  const onAgeGateStateChange = (event: Event) => {
    const detail = (event as CustomEvent<{ open?: boolean } | undefined>).detail
    if (detail?.open === true) {
      closeNotice()
    }
  }

  doc.addEventListener('contextmenu', onContextMenu)
  win.addEventListener('pointerdown', onPointerDown)
  win.addEventListener('wheel', onScrollOrWheel, { passive: true })
  win.addEventListener('scroll', onScrollOrWheel, { passive: true })
  win.addEventListener(AGE_GATE_STATE_EVENT, onAgeGateStateChange)

  if (initialNotice && isAgeConfirmed()) {
    openNotice(initialNotice, true)
  }

  return () => {
    if (disposed)
      return
    disposed = true
    doc.removeEventListener('contextmenu', onContextMenu)
    win.removeEventListener('pointerdown', onPointerDown)
    win.removeEventListener('wheel', onScrollOrWheel)
    win.removeEventListener('scroll', onScrollOrWheel)
    win.removeEventListener(AGE_GATE_STATE_EVENT, onAgeGateStateChange)
    clearTimers()
    root.unmount()
    host.remove()
  }
}
