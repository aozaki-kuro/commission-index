export interface NoticeState {
  left: number
  top: number
  text: string
  transformOrigin?: string
}

export interface NoticeViewSnapshot {
  notice: NoticeState | null
  visible: boolean
}

export interface NoticeViewStore {
  getSnapshot: () => NoticeViewSnapshot
  getServerSnapshot: () => NoticeViewSnapshot
  subscribe: (listener: () => void) => () => void
}

const NOTICE_OFFSET = 14
const NOTICE_MIN_OFFSET = 12
const NOTICE_WIDTH = 356
const NOTICE_HEIGHT = 120
const IMAGE_CONTAINER_SELECTOR = '[data-commission-image="true"]'

export function buildNoticeFromContextMenu(event: MouseEvent, win: Window): NoticeState | null {
  const target = event.target
  if (!(target instanceof Element))
    return null

  // Suppress copyright notice while commission images remain locked behind the AgeGate veil.
  const doc = target.ownerDocument
  if (doc?.documentElement.dataset.ageConfirmed !== 'true')
    return null

  const trigger = target.closest<HTMLElement>(IMAGE_CONTAINER_SELECTOR)
  if (!trigger)
    return null

  const altText = trigger.dataset.commissionAlt?.trim()
  if (!altText)
    return null

  event.preventDefault()
  const maxLeft = Math.max(NOTICE_MIN_OFFSET, win.innerWidth - NOTICE_WIDTH)
  const maxTop = Math.max(NOTICE_MIN_OFFSET, win.innerHeight - NOTICE_HEIGHT)
  const left = Math.min(event.clientX + NOTICE_OFFSET, maxLeft)
  const top = Math.min(event.clientY + NOTICE_OFFSET, maxTop)
  const originX = Math.max(0, Math.min(NOTICE_WIDTH, Math.round(event.clientX - left)))
  const originY = Math.max(0, Math.min(NOTICE_HEIGHT, Math.round(event.clientY - top)))

  return {
    left,
    top,
    text: altText,
    transformOrigin: `${originX}px ${originY}px`,
  }
}
