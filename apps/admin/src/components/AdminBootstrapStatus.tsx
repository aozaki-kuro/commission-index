import { Button } from '@commission-index/ui/button'
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@commission-index/ui/collapsible'
import { useState } from 'react'
import { FloatingNotice } from './FloatingNotice'

interface AdminBootstrapStatusProps {
  errorMessage: string | null
  isLoading: boolean
  hasPayload: boolean
  onRetry: () => void
}

export function AdminBootstrapStatus(props: AdminBootstrapStatusProps) {
  if (!props.errorMessage) {
    return null
  }

  return <BootstrapError key={props.errorMessage} {...props} />
}

function BootstrapError({ errorMessage, isLoading, hasPayload, onRetry }: AdminBootstrapStatusProps) {
  const [dismissed, setDismissed] = useState(false)
  if (dismissed) {
    return null
  }

  return (
    <FloatingNotice tone="error" onDismiss={() => setDismissed(true)}>
      <Collapsible>
        <CollapsibleTrigger className="cursor-pointer rounded-sm text-left font-medium pointer-coarse:min-h-11">
          {hasPayload ? 'Refresh failed. Showing saved data.' : 'Admin data could not be loaded.'}
        </CollapsibleTrigger>
        <CollapsiblePanel keepMounted>
          <p className="mt-2 whitespace-pre-wrap text-caption text-inherit">{errorMessage}</p>
        </CollapsiblePanel>
      </Collapsible>
      <Button
        type="button"
        variant="link"
        size="xs"
        onClick={onRetry}
        disabled={isLoading}
        className="mt-2 text-inherit decoration-current/60 pointer-coarse:min-h-11"
      >
        {isLoading ? 'Retrying…' : 'Try again'}
      </Button>
    </FloatingNotice>
  )
}
