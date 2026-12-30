import type { NoticeViewStore } from './commissionImageNoticeShared'
import { useSyncExternalStore } from 'react'

interface ImageCopyrightNoticeProps {
  store: NoticeViewStore
}

export function ImageCopyrightNotice({ store }: ImageCopyrightNoticeProps) {
  const { notice, visible } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  )

  if (!notice)
    return null

  return (
    <div
      role="status"
      aria-live="polite"
      data-commission-image-notice="true"
      data-state={visible ? 'open' : 'closed'}
      style={{
        left: `${notice.left}px`,
        top: `${notice.top}px`,
        ...(notice.transformOrigin
          ? { transformOrigin: notice.transformOrigin }
          : null),
      }}
      className={visible ? 'copyright-notice is-open' : 'copyright-notice'}
    >
      {notice.text}
    </div>
  )
}
