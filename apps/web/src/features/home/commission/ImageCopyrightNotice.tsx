import type { NoticeViewStore } from './commissionImageNoticeShared'
import { cn } from '@commission-index/ui/cn'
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
      }}
      className={cn(
        'menu-glass fixed z-50 max-w-84 px-3 py-2 text-xs text-gray-900 transition-opacity duration-180 motion-reduce:transition-none dark:text-white',
        visible
          ? 'opacity-100'
          : 'pointer-events-none opacity-0',
      )}
    >
      {notice.text}
    </div>
  )
}
