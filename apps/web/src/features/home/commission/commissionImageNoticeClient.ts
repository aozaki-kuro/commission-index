import type { NoticeState } from './commissionImageNoticeShared'
import { AGE_GATE_STATE_EVENT } from '@features/home/warning/ageGate'
import { buildNoticeFromContextMenu } from './commissionImageNoticeShared'

const NOTICE_FADE_MS = 180
const NOTICE_HIDE_MS = 2200
const NOTICE_HOST_SELECTOR = '[data-commission-image-notice-host="true"]'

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

  let noticeEl: HTMLDivElement | null = null
  let hideTimerId: number | null = null
  let removeTimerId: number | null = null
  let animationFrameIds: number[] = []
  let activeNotice: NoticeState | null = null
  let isVisible = false
  let disposed = false

  const renderNotice = (notice: NoticeState | null, visible: boolean) => {
    if (!notice) {
      noticeEl?.remove()
      noticeEl = null
      return
    }
    if (!noticeEl) {
      const el = doc.createElement('div')
      el.setAttribute('role', 'status')
      el.setAttribute('aria-live', 'polite')
      el.dataset.commissionImageNotice = 'true'
      host.appendChild(el)
      noticeEl = el
    }
    noticeEl.dataset.state = visible ? 'open' : 'closed'
    noticeEl.className = visible ? 'copyright-notice is-open' : 'copyright-notice'
    noticeEl.style.left = `${notice.left}px`
    noticeEl.style.top = `${notice.top}px`
    if (notice.transformOrigin) {
      noticeEl.style.transformOrigin = notice.transformOrigin
    }
    else {
      noticeEl.style.removeProperty('transform-origin')
    }
    if (noticeEl.textContent !== notice.text) {
      noticeEl.textContent = notice.text
    }
  }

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
    renderNotice(activeNotice, false)

    if (removeTimerId !== null) {
      win.clearTimeout(removeTimerId)
    }
    removeTimerId = win.setTimeout(() => {
      removeTimerId = null
      activeNotice = null
      renderNotice(null, false)
    }, NOTICE_FADE_MS)
  }

  const isAgeConfirmed = () => doc.documentElement.dataset.ageConfirmed === 'true'

  const openNotice = (notice: NoticeState, scheduleHide: boolean) => {
    if (disposed || !isAgeConfirmed())
      return
    clearTimers()

    activeNotice = notice
    isVisible = false
    renderNotice(notice, false)

    // Two frames ensure the mounted closed state commits before transitioning to `.is-open`.
    const firstId = win.requestAnimationFrame(() => {
      const secondId = win.requestAnimationFrame(() => {
        animationFrameIds = []
        if (disposed || activeNotice !== notice || !isAgeConfirmed()) {
          if (!disposed && activeNotice === notice)
            closeNotice()
          return
        }
        isVisible = true
        renderNotice(notice, true)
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
    renderNotice(null, false)
    host.remove()
  }
}
