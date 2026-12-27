import type { ReactNode } from 'react'
import { Button } from '@commission-index/ui/button'
import { useFormStatus } from 'react-dom'
import { cn } from '../lib/cn'

interface SubmitButtonProps {
  children: ReactNode
  className?: string
  disabled?: boolean
}

export function SubmitButton({
  children,
  className,
  disabled = false,
}: SubmitButtonProps) {
  const { pending } = useFormStatus()

  return (
    <Button
      type="submit"
      disabled={pending || disabled}
      className={cn('min-w-[150px] shrink-0 whitespace-nowrap', className)}
    >
      {pending ? 'Saving…' : children}
    </Button>
  )
}
