import { Button } from '@commission-index/ui/button'
import { IconCheck } from '@tabler/icons-react'
import { useWebsiteRebuildStatus } from '../hooks/useWebsiteRebuildStatus'
import { cn } from '../lib/cn'
import { queueWebsiteRebuild } from '../lib/websiteRebuild'
import { FloatingNotice } from './FloatingNotice'

export function FloatingRebuildButton() {
  const { hasPending, message, status } = useWebsiteRebuildStatus()
  if (!hasPending && status === 'idle')
    return null

  const label = status === 'pending'
    ? 'Checking…'
    : status === 'success'
      ? 'Updated'
      : status === 'error' || status === 'unconfirmed'
        ? 'Retry'
        : 'Rebuild'

  const toneStyles = status === 'error' || status === 'unconfirmed'
    ? 'border-red-300 text-red-600 hover:border-red-400 hover:text-red-700 dark:border-red-700 dark:text-red-300 dark:hover:border-red-600 dark:hover:text-red-200'
    : status === 'success'
      ? 'border-emerald-300 text-emerald-700 dark:border-emerald-700 dark:text-emerald-300'
      : 'border-amber-400 text-amber-700 hover:border-amber-500 hover:text-amber-800 dark:border-amber-500 dark:text-amber-300 dark:hover:border-amber-400 dark:hover:text-amber-200'

  return (
    <FloatingNotice tone={status === 'error' || status === 'unconfirmed'
      ? 'error'
      : status === 'success'
        ? 'success'
        : 'warning'}
    >
      <div className="flex min-w-0 items-center justify-between gap-4">
        <p className="min-w-0 text-caption text-inherit">
          {message ?? (status === 'error'
            ? 'Rebuild could not be queued.'
            : status === 'success'
              ? 'Website updated and confirmed live.'
              : status === 'pending'
                ? 'Waiting for the public site to confirm the update.'
                : 'Saved changes are ready to publish.')}
        </p>
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => void queueWebsiteRebuild()}
          disabled={status === 'pending'}
          className={cn('shrink-0 bg-card pointer-coarse:min-h-11', toneStyles)}
        >
          {status === 'success' && <IconCheck className="size-3.5" stroke={1.8} aria-hidden="true" />}
          {label}
        </Button>
      </div>
    </FloatingNotice>
  )
}
